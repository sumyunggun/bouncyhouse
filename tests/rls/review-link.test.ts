import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ID, as, asSuperuser, createTestDb, errorOf, type Sql, type TestDb, type Tx } from './harness';
import { createOutboxStore } from '../../supabase/functions/_shared/email/outbox.ts';
import { sendPending } from '../../supabase/functions/_shared/email/sender.ts';
import type { MailTransport, OutgoingEmail } from '../../supabase/functions/_shared/email/transport.ts';

// Review via tokenized link (issue #42). After the event, the daily sweep
// queue_review_requests() gives each eligible Booking one review_requests
// row, holding only the SHA-256 of a random token, and queues one email
// carrying the link. submit_review() turns a valid, unused, unexpired link
// into one pending Review for that link's Booking, and every way a link
// can be unusable answers the same. The token leaves the outbox payload
// once the email is sent or given up on, and never reaches events_log.

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
  await db.sql`insert into settings (key, value) values ('site_url', 'https://bouncy.example')`;
});

afterAll(async () => {
  await db?.drop();
});

const SITE = 'https://bouncy.example';
const LINK = /^https:\/\/bouncy\.example\/review\/([A-Za-z0-9_-]{43})$/;

interface BookingOptions {
  name?: string;
  email?: string | null;
  // Days from today, South African date; negative is in the past.
  eventInDays?: number;
  status?: string;
  isActive?: boolean;
}

// A Booking inserted as the superuser, its event date relative to today in
// South Africa.
async function booking(sql: Sql | Tx, options: BookingOptions = {}): Promise<string> {
  const [row] = await sql`
    insert into bookings (customer_name, customer_contact, customer_email, event_date, status, is_active)
    values (
      ${options.name ?? 'Thandi Review Customer'},
      '+27555555555',
      ${options.email === undefined ? 'thandi@example.test' : options.email},
      (now() at time zone 'Africa/Johannesburg')::date + ${options.eventInDays ?? -1}::int,
      ${options.status ?? 'pending'},
      ${options.isActive ?? true}
    )
    returning id`;
  return row['id'] as string;
}

const sweep = async (sql: Sql | Tx): Promise<number> => {
  const [row] = await sql`select public.queue_review_requests() as n`;
  return row['n'] as number;
};

async function reviewEmails(sql: Sql | Tx, bookingId: string) {
  return sql`
    select template, idempotency_key, to_address, payload, status::text as status
    from email_outbox where booking_id = ${bookingId} and template = 'review_request'`;
}

// The token in the review link queued for a Booking.
async function tokenFor(sql: Sql | Tx, bookingId: string): Promise<string> {
  const [email] = await reviewEmails(sql, bookingId);
  const match = LINK.exec(String((email['payload'] as Record<string, unknown>)['secret_review_url']));
  if (!match) throw new Error('no review link queued');
  return match[1];
}

// A Booking whose review link has been queued, and its token, all inside
// the actor's transaction.
async function linked(tx: Tx, options: BookingOptions = {}): Promise<{ bookingId: string; token: string }> {
  return asSuperuser(tx, async () => {
    const bookingId = await booking(tx, options);
    await sweep(tx);
    return { bookingId, token: await tokenFor(tx, bookingId) };
  });
}

const submit = (sql: Sql | Tx, token: string, rating: number | null = 5, body: string | null = 'Lovely castle', name: string | null = 'Thandi') =>
  sql`select public.submit_review(token => ${token}, rating => ${rating}, body => ${body}, display_name => ${name})`;

const GENERIC = 'this review link is no longer valid';

// The error a statement raised, with the transaction still usable after.
async function refused(tx: Tx, run: () => Promise<unknown>): Promise<Error & { code?: string }> {
  await tx`savepoint refused`;
  const err = await errorOf(run());
  await tx`rollback to savepoint refused`;
  return err;
}

async function reviewsFor(tx: Tx, bookingId: string) {
  return asSuperuser(
    tx,
    () => tx`
      select r.text, r.rating, r.display_name, r.status::text as status, r.booking_id, r.review_request_id, r.created_by
      from reviews r where r.booking_id = ${bookingId}`,
  );
}

describe('the daily sweep queues one review link per eligible Booking', () => {
  test('an eligible Booking gets one review request and one email with its link', async () => {
    await as(db.sql, 'anon', async (tx) => {
      const { bookingId, token } = await linked(tx, { name: 'Thandi Mokoena', email: '  thandi@example.test ' });
      await asSuperuser(tx, async () => {
        const [email] = await reviewEmails(tx, bookingId);
        expect(email['idempotency_key']).toBe(`review_request:${bookingId}`);
        expect(email['to_address']).toBe('thandi@example.test');
        expect(email['status']).toBe('pending');
        const [dates] = await tx`
          select to_char((now() at time zone 'Africa/Johannesburg')::date - 1, 'YYYY-MM-DD') as event_date,
                 to_char((now() at time zone 'Africa/Johannesburg')::date - 1 + 60, 'YYYY-MM-DD') as expires_on`;
        expect(email['payload']).toEqual({
          customer_name: 'Thandi Mokoena',
          event_date: dates['event_date'],
          expires_on: dates['expires_on'],
          secret_review_url: `${SITE}/review/${token}`,
        });

        const requests = await tx`
          select token_hash, used_at,
                 expires_at = (((now() at time zone 'Africa/Johannesburg')::date - 1 + 61)::timestamp at time zone 'Africa/Johannesburg') as expires_end_of_day_60,
                 token_hash = encode(sha256(convert_to(${token}, 'UTF8')), 'hex') as hash_matches
          from review_requests where booking_id = ${bookingId}`;
        expect(requests.length).toBe(1);
        expect(requests[0]['hash_matches']).toBe(true);
        expect(requests[0]['expires_end_of_day_60']).toBe(true);
        expect(requests[0]['used_at']).toBeNull();
      });
    });
  });

  test('the table never holds the token itself', async () => {
    await as(db.sql, 'anon', async (tx) => {
      const { bookingId, token } = await linked(tx);
      const [row] = await asSuperuser(tx, () => tx`select count(*)::int as n from review_requests r where r::text like ${'%' + token + '%'} and booking_id = ${bookingId}`);
      expect(row['n']).toBe(0);
    });
  });

  test('every token is different and carries 256 bits as 43 URL-safe characters', async () => {
    await as(db.sql, 'anon', async (tx) => {
      const tokens = await asSuperuser(tx, async () => {
        const ids = [];
        for (let i = 0; i < 5; i++) ids.push(await booking(tx, { email: `many${i}@example.test` }));
        await sweep(tx);
        return Promise.all(ids.map((id) => tokenFor(tx, id)));
      });
      expect(new Set(tokens).size).toBe(5);
      for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });
  });

  test('a second sweep queues nothing more', async () => {
    await as(db.sql, 'anon', async (tx) => {
      await asSuperuser(tx, async () => {
        const bookingId = await booking(tx);
        expect(await sweep(tx)).toBe(1);
        expect(await sweep(tx)).toBe(0);
        expect((await reviewEmails(tx, bookingId)).length).toBe(1);
        const [row] = await tx`select count(*)::int as n from review_requests where booking_id = ${bookingId}`;
        expect(row['n']).toBe(1);
      });
    });
  });

  const INELIGIBLE: [string, BookingOptions][] = [
    ['its event is today', { eventInDays: 0 }],
    ['its event is still to come', { eventInDays: 3 }],
    ['its event was more than 14 days ago', { eventInDays: -15 }],
    ['it has no email address', { email: null }],
    ['its email address is blank', { email: '   ' }],
    ['its email address is undeliverable', { email: 'two@at@example.test' }],
    ['it is deactivated', { isActive: false }],
    ['it was cancelled', { status: 'cancelled' }],
    ['it was rejected', { status: 'rejected' }],
  ];
  for (const [why, options] of INELIGIBLE) {
    test(`a Booking is not asked for a Review when ${why}`, async () => {
      await as(db.sql, 'anon', async (tx) => {
        await asSuperuser(tx, async () => {
          const bookingId = await booking(tx, options);
          expect(await sweep(tx)).toBe(0);
          expect((await reviewEmails(tx, bookingId)).length).toBe(0);
          const [row] = await tx`select count(*)::int as n from review_requests where booking_id = ${bookingId}`;
          expect(row['n']).toBe(0);
        });
      });
    });
  }

  test('the oldest event still asked about is 14 days ago', async () => {
    await as(db.sql, 'anon', async (tx) => {
      await asSuperuser(tx, async () => {
        const bookingId = await booking(tx, { eventInDays: -14 });
        expect(await sweep(tx)).toBe(1);
        expect((await reviewEmails(tx, bookingId)).length).toBe(1);
      });
    });
  });

  test('a Booking that already has a Review is not asked for another', async () => {
    await as(db.sql, 'anon', async (tx) => {
      await asSuperuser(tx, async () => {
        const bookingId = await booking(tx);
        await tx`insert into reviews (booking_id, text, rating) values (${bookingId}, 'Entered by Admin', 5)`;
        expect(await sweep(tx)).toBe(0);
      });
    });
  });

  test('today is the South African date, whatever the session time zone', async () => {
    for (const zone of ['UTC', 'Pacific/Kiritimati', 'America/Los_Angeles']) {
      await as(db.sql, 'anon', async (tx) => {
        await asSuperuser(tx, async () => {
          await tx.unsafe(`set local time zone '${zone}'`);
          const [row] = await tx`select public.sa_today() = (now() at time zone 'Africa/Johannesburg')::date as same`;
          expect(row['same']).toBe(true);
        });
      });
    }
  });

  for (const value of [null, 'http://bouncy.example', 'https://bouncy.example/path', 'javascript:alert(1)', '']) {
    test(`with site_url ${JSON.stringify(value)} the sweep refuses and queues nothing`, async () => {
      await as(db.sql, 'anon', async (tx) => {
        await asSuperuser(tx, async () => {
          if (value === null) await tx`delete from settings where key = 'site_url'`;
          else await tx`update settings set value = ${value} where key = 'site_url'`;
          const bookingId = await booking(tx);
          const err = await refused(tx, () => sweep(tx));
          expect(err.message).toContain('site_url');
          expect((await reviewEmails(tx, bookingId)).length).toBe(0);
        });
      });
    });
  }

  test('a trailing slash on site_url is dropped', async () => {
    await as(db.sql, 'anon', async (tx) => {
      await asSuperuser(tx, async () => {
        await tx`update settings set value = 'https://bouncy.example/' where key = 'site_url'`;
        const bookingId = await booking(tx);
        await sweep(tx);
        expect(await tokenFor(tx, bookingId)).toMatch(/^[A-Za-z0-9_-]{43}$/);
      });
    });
  });

  test('two sweeps running at once queue exactly one link per Booking', async () => {
    const bookingId = await booking(db.sql, { email: 'race@example.test' });
    try {
      const [a, b] = await Promise.all([sweep(db.sql), sweep(db.sql)]);
      expect(a + b).toBe(1);
      expect((await reviewEmails(db.sql, bookingId)).length).toBe(1);
      const [row] = await db.sql`select count(*)::int as n from review_requests where booking_id = ${bookingId}`;
      expect(row['n']).toBe(1);
    } finally {
      await db.sql`delete from email_outbox where booking_id = ${bookingId}`;
      await db.sql`delete from review_requests where booking_id = ${bookingId}`;
      await db.sql`delete from bookings where id = ${bookingId}`;
    }
  });
});

describe('the public cannot queue mail or read the links', () => {
  for (const actor of ['anon', 'nonstaff', 'admin', 'writer'] as const) {
    test(`${actor} cannot run the sweep or the internal helpers`, async () => {
      for (const call of [
        'select public.queue_review_requests()',
        `select public.review_token_hash('x')`,
        'select public.sa_today()',
        `select public.without_secrets('{}'::jsonb)`,
      ]) {
        const err = await as(db.sql, actor, (tx) => errorOf(tx.unsafe(call)));
        expect(err.message).toContain('permission denied for function');
      }
    });
  }

  for (const actor of ['anon', 'nonstaff', 'writer', 'accounting'] as const) {
    test(`${actor} reads no review requests`, async () => {
      const rows = await as(db.sql, actor, async (tx) => {
        await linked(tx);
        return tx`select * from review_requests`.catch(() => []);
      });
      expect(rows.length).toBe(0);
    });
  }

  test('Admin reads the review requests, which hold no token', async () => {
    const rows = await as(db.sql, 'admin', async (tx) => {
      await linked(tx);
      return tx`select token_hash from review_requests`;
    });
    expect(rows.length).toBeGreaterThan(0);
  });

  test('the sweep is not SECURITY DEFINER, and the public functions are, with a fixed search_path', async () => {
    const rows = await db.sql`
      select p.proname, p.prosecdef, p.proconfig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('queue_review_requests', 'submit_review', 'review_link_greeting')
      order by p.proname`;
    expect(rows.map((r) => [r['proname'], r['prosecdef'], r['proconfig']])).toEqual([
      ['queue_review_requests', false, ['search_path=""']],
      ['review_link_greeting', true, ['search_path=""']],
      ['submit_review', true, ['search_path=""']],
    ]);
  });

  test('only anon and authenticated may call submit_review and review_link_greeting', async () => {
    for (const fn of ['public.submit_review(text, integer, text, text)', 'public.review_link_greeting(text)']) {
      const rows = await db.sql`
        select r.rolname from pg_roles r
        where r.rolname in ('anon', 'authenticated', 'service_role', 'public_probe')
          and has_function_privilege(r.oid, ${fn}::regprocedure, 'EXECUTE')
        order by r.rolname`;
      expect(rows.map((r) => r['rolname'])).toEqual(['anon', 'authenticated']);
      const [acl] = await db.sql`
        select bool_or(a.grantee = 0) as to_public
        from pg_proc p cross join lateral aclexplode(p.proacl) a
        where p.oid = ${fn}::regprocedure`;
      expect(acl['to_public']).toBe(false);
    }
  });
});

describe('submit_review', () => {
  for (const actor of ['anon', 'nonstaff'] as const) {
    test(`${actor}: a valid link saves one pending Review for its own Booking and is then spent`, async () => {
      await as(db.sql, actor, async (tx) => {
        const { bookingId, token } = await linked(tx);
        await submit(tx, token, 4, '  The castle was a hit.  ', '  Thandi M  ');
        const reviews = await reviewsFor(tx, bookingId);
        expect(reviews.length).toBe(1);
        const [review] = reviews;
        expect(review['text']).toBe('The castle was a hit.');
        expect(review['rating']).toBe(4);
        expect(review['display_name']).toBe('Thandi M');
        expect(review['status']).toBe('pending');
        expect(review['created_by']).toBe(actor === 'anon' ? null : ID.nonstaff);
        const [request] = await asSuperuser(tx, () => tx`select id, used_at is not null as used from review_requests where booking_id = ${bookingId}`);
        expect(review['review_request_id']).toBe(request['id']);
        expect(request['used']).toBe(true);
      });
    });
  }

  test('a blank display name is saved as none', async () => {
    await as(db.sql, 'anon', async (tx) => {
      const { bookingId, token } = await linked(tx);
      await submit(tx, token, 5, 'Great', '   ');
      const [review] = await reviewsFor(tx, bookingId);
      expect(review['display_name']).toBeNull();
    });
  });

  test('a link gives a Review for its own Booking only', async () => {
    await as(db.sql, 'anon', async (tx) => {
      const first = await linked(tx, { email: 'first@example.test' });
      const second = await linked(tx, { email: 'second@example.test' });
      await submit(tx, first.token);
      expect((await reviewsFor(tx, first.bookingId)).length).toBe(1);
      expect((await reviewsFor(tx, second.bookingId)).length).toBe(0);
    });
  });

  // Every way a link can be unusable, each made from a fresh valid link.
  const UNUSABLE: [string, (tx: Tx, link: { bookingId: string; token: string }) => Promise<string>][] = [
    ['unknown', async () => 'A'.repeat(43)],
    ['empty', async () => ''],
    ['one character off', async (_tx, { token }) => token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A')],
    ['already used', async (tx, { token }) => {
      await submit(tx, token);
      return token;
    }],
    ['expired', async (tx, { bookingId, token }) => {
      await asSuperuser(tx, () => tx`update review_requests set expires_at = now() where booking_id = ${bookingId}`);
      return token;
    }],
    ['for a Booking whose event is moved to today', async (tx, { bookingId, token }) => {
      await asSuperuser(tx, () => tx`update bookings set event_date = public.sa_today() where id = ${bookingId}`);
      return token;
    }],
    ['for a deactivated Booking', async (tx, { bookingId, token }) => {
      await asSuperuser(tx, () => tx`update bookings set is_active = false where id = ${bookingId}`);
      return token;
    }],
    ['deactivated', async (tx, { bookingId, token }) => {
      await asSuperuser(tx, () => tx`update review_requests set is_active = false where booking_id = ${bookingId}`);
      return token;
    }],
  ];

  test('every unusable link gets the same answer and saves nothing', async () => {
    const answers = new Set<string>();
    for (const [why, spoil] of UNUSABLE) {
      await as(db.sql, 'anon', async (tx) => {
        const link = await linked(tx);
        const token = await spoil(tx, link);
        const before = (await reviewsFor(tx, link.bookingId)).length;
        const err = await refused(tx, () => submit(tx, token));
        answers.add(JSON.stringify({ message: err.message, code: err.code }));
        expect(`${why}: ${err.message}`).toBe(`${why}: ${GENERIC}`);
        expect((await reviewsFor(tx, link.bookingId)).length).toBe(before);
      });
    }
    expect([...answers]).toEqual([JSON.stringify({ message: GENERIC, code: '22023' })]);
  });

  test('a link is valid until its expiry and not at it', async () => {
    await as(db.sql, 'anon', async (tx) => {
      const { bookingId, token } = await linked(tx);
      await asSuperuser(tx, () => tx`update review_requests set expires_at = now() + interval '1 millisecond' where booking_id = ${bookingId}`);
      await submit(tx, token);
      expect((await reviewsFor(tx, bookingId)).length).toBe(1);
    });
    await as(db.sql, 'anon', async (tx) => {
      const { bookingId, token } = await linked(tx);
      await asSuperuser(tx, () => tx`update review_requests set expires_at = now() where booking_id = ${bookingId}`);
      expect((await refused(tx, () => submit(tx, token))).message).toBe(GENERIC);
    });
  });

  const INVALID: [string, number | null, string | null, string | null][] = [
    ['a rating of 0', 0, 'Fine', null],
    ['a rating of 6', 6, 'Fine', null],
    ['no rating', null, 'Fine', null],
    ['no text', 5, null, null],
    ['blank text', 5, '   ', null],
    ['text over 2000 characters', 5, 'x'.repeat(2001), null],
    ['a display name over 60 characters', 5, 'Fine', 'n'.repeat(61)],
  ];
  for (const [what, rating, body, name] of INVALID) {
    test(`${what} is refused and leaves the link unused`, async () => {
      await as(db.sql, 'anon', async (tx) => {
        const { bookingId, token } = await linked(tx);
        const err = await refused(tx, () => submit(tx, token, rating, body, name));
        expect(err.code).toBe('23514');
        const [request] = await asSuperuser(tx, () => tx`select used_at from review_requests where booking_id = ${bookingId}`);
        expect(request['used_at']).toBeNull();
        expect((await reviewsFor(tx, bookingId)).length).toBe(0);
      });
    });
  }

  test('validation answers the same for a valid and an unknown link', async () => {
    const answers = await as(db.sql, 'anon', async (tx) => {
      const { token } = await linked(tx);
      const a = await refused(tx, () => submit(tx, token, 9));
      const b = await refused(tx, () => submit(tx, 'A'.repeat(43), 9));
      return [a.message, b.message];
    });
    expect(answers[0]).toBe(answers[1]);
  });

  test('a refused submission does not spend the link', async () => {
    await as(db.sql, 'anon', async (tx) => {
      const { bookingId, token } = await linked(tx);
      await refused(tx, () => submit(tx, token, 9));
      await submit(tx, token);
      expect((await reviewsFor(tx, bookingId)).length).toBe(1);
    });
  });

  test('exactly 2000 characters and a 60-character name are accepted', async () => {
    await as(db.sql, 'anon', async (tx) => {
      const { bookingId, token } = await linked(tx);
      await submit(tx, token, 1, 'x'.repeat(2000), 'n'.repeat(60));
      expect((await reviewsFor(tx, bookingId)).length).toBe(1);
    });
  });

  test('two submissions with the same link at the same time: one wins, the other gets the generic answer', async () => {
    const bookingId = await booking(db.sql, { email: 'concurrent@example.test' });
    try {
      await sweep(db.sql);
      const token = await tokenFor(db.sql, bookingId);
      const results = await Promise.allSettled([
        submitAsAnon(db.sql, token, 'first'),
        submitAsAnon(db.sql, token, 'second'),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled').length).toBe(1);
      const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      expect(rejected.map((r) => (r.reason as Error).message)).toEqual([GENERIC]);
      const [row] = await db.sql`select count(*)::int as n from reviews where booking_id = ${bookingId}`;
      expect(row['n']).toBe(1);
    } finally {
      await db.sql`delete from reviews where booking_id = ${bookingId}`;
      await db.sql`delete from email_outbox where booking_id = ${bookingId}`;
      await db.sql`delete from review_requests where booking_id = ${bookingId}`;
      await db.sql`delete from bookings where id = ${bookingId}`;
    }
  });

  test('the database allows one Review per link even outside submit_review', async () => {
    await as(db.sql, 'anon', async (tx) => {
      const { bookingId, token } = await linked(tx);
      await submit(tx, token);
      const err = await asSuperuser(tx, () =>
        refused(tx, () => tx`insert into reviews (booking_id, text, review_request_id) select ${bookingId}, 'again', id from review_requests where booking_id = ${bookingId}`),
      );
      expect(err.message).toContain('reviews_review_request_id_unique');
    });
  });
});

// Commits on its own connection, as a PostgREST request would.
async function submitAsAnon(sql: Sql, token: string, body: string): Promise<void> {
  const tx = await sql.reserve();
  try {
    await tx`begin`;
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ role: 'anon' })}, true)`;
    await tx.unsafe('set local role anon');
    await submit(tx, token, 5, body, null);
    await tx`select pg_sleep(0.2)`;
    await tx`commit`;
  } catch (err) {
    await tx`rollback`.catch(() => undefined);
    throw err;
  } finally {
    tx.release();
  }
}

describe('review_link_greeting', () => {
  test('a usable link answers with the first name only', async () => {
    const answer = await as(db.sql, 'anon', async (tx) => {
      const { token } = await linked(tx, { name: '  Thandi   Mokoena ' });
      const [row] = await tx`select public.review_link_greeting(${token}) as g`;
      return row['g'];
    });
    expect(answer).toEqual({ first_name: 'Thandi' });
  });

  test('a long first name is cut to 40 characters', async () => {
    const answer = await as(db.sql, 'anon', async (tx) => {
      const { token } = await linked(tx, { name: 'N'.repeat(80) });
      const [row] = await tx`select public.review_link_greeting(${token}) as g`;
      return row['g'];
    });
    expect(answer).toEqual({ first_name: 'N'.repeat(40) });
  });

  test('every unusable link answers null', async () => {
    await as(db.sql, 'anon', async (tx) => {
      const used = await linked(tx);
      await submit(tx, used.token);
      const expired = await linked(tx);
      await asSuperuser(tx, () => tx`update review_requests set expires_at = now() where booking_id = ${expired.bookingId}`);
      for (const token of ['A'.repeat(43), '', used.token, expired.token]) {
        const [row] = await tx`select public.review_link_greeting(${token}) as g`;
        expect(row['g']).toBeNull();
      }
    });
  });
});

describe('moderation of a Review sent through a link', () => {
  test('the public cannot see it while pending; the Content Writer can, and approving it shows it', async () => {
    const bookingId = await booking(db.sql, { email: 'moderate@example.test' });
    try {
      await sweep(db.sql);
      const token = await tokenFor(db.sql, bookingId);
      await submitAsAnon(db.sql, token, 'Moderate me');
      const anonBefore = await as(db.sql, 'anon', (tx) => tx`select id from reviews where booking_id = ${bookingId}`);
      expect(anonBefore.length).toBe(0);
      await as(db.sql, 'writer', async (tx) => {
        const seen = await tx`select id, display_name from reviews where booking_id = ${bookingId}`;
        expect(seen.length).toBe(1);
        const updated = await tx`update reviews set status = 'approved' where booking_id = ${bookingId}`;
        expect(updated.count).toBe(1);
        await switchToAnon(tx);
        const after = await tx`select text from reviews where booking_id = ${bookingId}`;
        expect(after.map((r) => r['text'])).toEqual(['Moderate me']);
      });
    } finally {
      await db.sql`delete from reviews where booking_id = ${bookingId}`;
      await db.sql`delete from email_outbox where booking_id = ${bookingId}`;
      await db.sql`delete from review_requests where booking_id = ${bookingId}`;
      await db.sql`delete from bookings where id = ${bookingId}`;
    }
  });

  for (const [column, value] of [
    ['display_name', `'Someone else'`],
    ['review_request_id', 'null'],
    ['text', `'Edited'`],
  ] as const) {
    test(`the Content Writer cannot change ${column}`, async () => {
      await as(db.sql, 'writer', async (tx) => {
        const { bookingId, token } = await linked(tx);
        await submit(tx, token);
        const err = await refused(tx, () => tx.unsafe(`update reviews set ${column} = ${value} where booking_id = '${bookingId}'`));
        expect(err.message).toContain('only reviews.status may be changed');
      });
    });
  }

  test('the seeded Reviews keep their existing visibility', async () => {
    const rows = await as(db.sql, 'anon', (tx) => tx`select id from reviews`);
    expect(rows.map((r) => r['id'])).toEqual([ID.reviewApproved]);
  });
});

async function switchToAnon(tx: Tx): Promise<void> {
  await tx`select set_config('request.jwt.claims', ${JSON.stringify({ role: 'anon' })}, true)`;
  await tx.unsafe('set local role anon');
}

describe('the token leaves the outbox once the email is done with', () => {
  class RecordingTransport implements MailTransport {
    readonly sent: OutgoingEmail[] = [];
    failWith: string | null = null;
    async send(message: OutgoingEmail): Promise<void> {
      if (this.failWith) throw new Error(this.failWith);
      this.sent.push(message);
    }
  }

  async function queuedLink(email: string): Promise<{ bookingId: string; token: string }> {
    const bookingId = await booking(db.sql, { email });
    await db.sql`delete from email_outbox`;
    await sweep(db.sql);
    return { bookingId, token: await tokenFor(db.sql, bookingId) };
  }

  async function payloadOf(bookingId: string) {
    const [row] = await db.sql`select payload, status::text as status from email_outbox where booking_id = ${bookingId}`;
    return row;
  }

  async function eventsMention(token: string): Promise<number> {
    const [row] = await db.sql`select count(*)::int as n from events_log where changes::text like ${'%' + token + '%'}`;
    return row['n'] as number;
  }

  test('a sent review email keeps everything but the link', async () => {
    const { bookingId, token } = await queuedLink('sent@example.test');
    const transport = new RecordingTransport();
    const result = await sendPending({ store: createOutboxStore(db.sql), transport, from: 'shop@example.test' });
    expect(result.sent).toBe(1);
    expect(transport.sent[0].text).toContain(`${SITE}/review/${token}`);
    const row = await payloadOf(bookingId);
    expect(row['status']).toBe('sent');
    expect(Object.keys(row['payload'] as object).sort()).toEqual(['customer_name', 'event_date', 'expires_on']);
    expect(await eventsMention(token)).toBe(0);
  });

  test('a retried email keeps its link until it is given up on', async () => {
    const { bookingId, token } = await queuedLink('retry@example.test');
    const transport = new RecordingTransport();
    transport.failWith = 'mailbox unavailable';
    await sendPending({ store: createOutboxStore(db.sql), transport, from: 'shop@example.test' });
    expect((await payloadOf(bookingId))['payload']).toHaveProperty('secret_review_url');
    await db.sql`update email_outbox set attempts = 5, next_attempt_at = now() where booking_id = ${bookingId}`;
    await sendPending({ store: createOutboxStore(db.sql), transport, from: 'shop@example.test' });
    const row = await payloadOf(bookingId);
    expect(row['status']).toBe('failed');
    expect(row['payload']).not.toHaveProperty('secret_review_url');
    expect(await eventsMention(token)).toBe(0);
  });

  test('a review email that cannot be rendered fails at once without its link', async () => {
    const { bookingId, token } = await queuedLink('broken@example.test');
    await db.sql`update email_outbox set payload = payload - 'customer_name' where booking_id = ${bookingId}`;
    await sendPending({ store: createOutboxStore(db.sql), transport: new RecordingTransport(), from: 'shop@example.test' });
    const row = await payloadOf(bookingId);
    expect(row['status']).toBe('failed');
    expect(row['payload']).not.toHaveProperty('secret_review_url');
    expect(await eventsMention(token)).toBe(0);
  });

  test('the events log never records a link, from the queueing on', async () => {
    const { token } = await queuedLink('logged@example.test');
    expect(await eventsMention(token)).toBe(0);
    const [row] = await db.sql`
      select changes from events_log where table_name = 'email_outbox' and changes -> 'template' = '"review_request"'
      order by id desc limit 1`;
    expect(row['changes']['payload']).not.toHaveProperty('secret_review_url');
    expect(row['changes']['payload']).toHaveProperty('customer_name');
  });

  for (const [template, payload] of [
    [
      'booking_confirmation',
      { customer_name: 'C', event_date: '2028-03-04', delivery_zone: null, items: [{ name: 'Castle', quantity: 1 }] },
    ],
    [
      'staff_new_booking',
      {
        customer_name: 'C',
        event_date: '2028-03-04',
        delivery_zone: null,
        item_count: 1,
        admin_url: `${SITE}/admin/bookings`,
      },
    ],
  ] as const) {
    test(`a ${template} payload is left as it was when sent`, async () => {
      await db.sql`delete from email_outbox`;
      const [row] = await db.sql`
        insert into email_outbox (template, idempotency_key, to_address, payload)
        values (${template}, 'redaction-control', 'c@example.test', ${JSON.stringify(payload)}::jsonb)
        returning id`;
      await sendPending({ store: createOutboxStore(db.sql), transport: new RecordingTransport(), from: 'shop@example.test' });
      const [after] = await db.sql`select payload, status::text as status from email_outbox where id = ${row['id']}`;
      expect(after['status']).toBe('sent');
      expect(after['payload']).toEqual(payload);
    });
  }
});

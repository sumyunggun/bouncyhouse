import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { ACTORS, ID, as, asSuperuser, createTestDb, errorOf, type Actor, type TestDb, type Tx } from './harness';
import { createOutboxStore } from '../../supabase/functions/_shared/email/outbox.ts';
import { sendPending } from '../../supabase/functions/_shared/email/sender.ts';
import type { MailTransport, OutgoingEmail } from '../../supabase/functions/_shared/email/transport.ts';
import { MAX_ATTEMPTS } from '../../supabase/functions/_shared/email/retry.ts';

// The booking confirmation email (issue #37): submit_booking() queues one
// email_outbox row in its own transaction when the Customer gave an email
// address, through queue_booking_confirmation(), which the public cannot
// use to queue mail of its own or to read anything back. The sender's
// store claims each row once, however many senders run at the same time.

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db?.drop();
});

const submit = (
  tx: Tx,
  name: string,
  email: string | null,
  options: { items?: unknown; zone?: string | null; key?: string | null; eventDate?: string } = {},
) =>
  tx`select public.submit_booking(
       customer_name => ${name},
       customer_contact => '+27555555555',
       customer_email => ${email},
       event_date => ${options.eventDate ?? '2028-03-04'}::date,
       delivery_zone_id => ${options.zone === undefined ? ID.zone : options.zone},
       items => ${JSON.stringify(
         options.items ?? [
           { catalog_item_id: ID.catalogItemLeaf, quantity: 2 },
           { catalog_item_id: ID.catalogItemPromo, quantity: 1 },
         ],
       )}::jsonb,
       idempotency_key => ${options.key ?? null}
     )`;

// The outbox rows queued for the named customer's Bookings, read as the
// superuser from inside the actor's transaction.
async function queued(tx: Tx, name: string) {
  return asSuperuser(
    tx,
    () => tx`
      select o.template, o.idempotency_key, o.booking_id, o.to_address, o.payload, o.status::text as status,
             o.attempts, o.is_active, b.id as booking
      from email_outbox o join bookings b on b.id = o.booking_id
      where o.template = 'booking_confirmation' and b.customer_name = ${name}`,
  );
}

async function bookingCount(tx: Tx, name: string): Promise<number> {
  return asSuperuser(tx, async () => {
    const [row] = await tx`select count(*)::int as n from bookings where customer_name = ${name}`;
    return row['n'] as number;
  });
}

describe('submit_booking queues a confirmation email', () => {
  for (const actor of ['anon', 'nonstaff'] as const) {
    test(`${actor}: an email address queues exactly one confirmation with the items, date and zone`, async () => {
      const rows = await as(db.sql, actor, async (tx) => {
        await submit(tx, `Email Customer ${actor}`, 'customer@example.test');
        return queued(tx, `Email Customer ${actor}`);
      });
      expect(rows.length).toBe(1);
      const [row] = rows;
      expect(row['template']).toBe('booking_confirmation');
      expect(row['idempotency_key']).toBe(`booking_confirmation:${row['booking']}`);
      expect(row['booking_id']).toBe(row['booking']);
      expect(row['to_address']).toBe('customer@example.test');
      expect(row['status']).toBe('pending');
      expect(row['attempts']).toBe(0);
      expect(row['is_active']).toBe(true);
      expect(row['payload']).toEqual({
        customer_name: `Email Customer ${actor}`,
        event_date: '2028-03-04',
        delivery_zone: 'Local',
        items: [
          { name: 'Cabana Tent', quantity: 1 },
          { name: 'Generator', quantity: 2 },
        ],
      });
    });
  }

  test('no email address queues nothing, and the Booking is still saved', async () => {
    const result = await as(db.sql, 'anon', async (tx) => {
      await submit(tx, 'No Email Customer', null);
      return { rows: await queued(tx, 'No Email Customer'), bookings: await bookingCount(tx, 'No Email Customer') };
    });
    expect(result.bookings).toBe(1);
    expect(result.rows).toEqual([]);
  });

  test('a blank email address queues nothing', async () => {
    const rows = await as(db.sql, 'anon', async (tx) => {
      await submit(tx, 'Blank Email Customer', '   ');
      return queued(tx, 'Blank Email Customer');
    });
    expect(rows).toEqual([]);
  });

  test('surrounding spaces are trimmed from the address', async () => {
    const rows = await as(db.sql, 'anon', async (tx) => {
      await submit(tx, 'Spaced Email Customer', '  spaced@example.test ');
      return queued(tx, 'Spaced Email Customer');
    });
    expect(rows.map((r) => r['to_address'])).toEqual(['spaced@example.test']);
  });

  for (const address of ['victim@example.test\r\nBcc: everyone@example.test', 'not-an-address', 'a@b', 'x;y@example.test']) {
    test(`an undeliverable address (${JSON.stringify(address)}) queues nothing, and the Booking is still saved`, async () => {
      const result = await as(db.sql, 'anon', async (tx) => {
        await submit(tx, 'Odd Email Customer', address);
        return { rows: await queued(tx, 'Odd Email Customer'), bookings: await bookingCount(tx, 'Odd Email Customer') };
      });
      expect(result.bookings).toBe(1);
      expect(result.rows).toEqual([]);
    });
  }

  test('a Booking outside every Delivery Zone has no zone in the email', async () => {
    const rows = await as(db.sql, 'anon', async (tx) => {
      await submit(tx, 'POA Email Customer', 'poa@example.test', { zone: null });
      return queued(tx, 'POA Email Customer');
    });
    expect(rows.map((r) => r['payload']['delivery_zone'])).toEqual([null]);
  });

  test('a retried submission with the same idempotency key queues no second email', async () => {
    const key = crypto.randomUUID();
    const rows = await as(db.sql, 'anon', async (tx) => {
      await submit(tx, 'Retry Email Customer', 'retry@example.test', { key });
      await submit(tx, 'Retry Email Customer', 'retry@example.test', { key });
      return queued(tx, 'Retry Email Customer');
    });
    expect(rows.length).toBe(1);
  });

  test('a refused submission leaves no email behind', async () => {
    const count = await as(db.sql, 'anon', async (tx) => {
      await tx`savepoint before_submit`;
      await errorOf(
        submit(tx, 'Refused Email Customer', 'refused@example.test', {
          items: [{ catalog_item_id: ID.catalogItem, quantity: 99 }],
        }),
      );
      await tx`rollback to savepoint before_submit`;
      return asSuperuser(tx, async () => {
        const [row] = await tx`select count(*)::int as n from email_outbox where to_address = 'refused@example.test'`;
        return row['n'] as number;
      });
    });
    expect(count).toBe(0);
  });

  test('the public cannot read the queued email back', async () => {
    const err = await errorOf(
      as(db.sql, 'anon', async (tx) => {
        await submit(tx, 'Curious Customer', 'curious@example.test');
        return tx`select * from email_outbox`;
      }),
    );
    expect(err.message).toContain('permission denied for table email_outbox');
  });
});

describe('queue_booking_confirmation cannot be used to queue mail', () => {
  // Gives a seeded Booking with no email queued an address, so a misuse
  // would have something to send to.
  const withAddress = (tx: Tx) =>
    asSuperuser(tx, () => tx`update bookings set customer_email = 'owner@example.test' where id = ${ID.bookingLeaf}`);

  const outboxFor = (tx: Tx, bookingId: string) =>
    asSuperuser(tx, async () => {
      const [row] = await tx`select count(*)::int as n from email_outbox where template = 'booking_confirmation' and booking_id = ${bookingId}`;
      return row['n'] as number;
    });

  test('takes only a Booking id, returns nothing, and is SECURITY DEFINER with a fixed search_path', async () => {
    const [row] = await db.sql`
      select pg_get_function_identity_arguments(p.oid) as args,
             pg_get_function_result(p.oid) as returns,
             p.prosecdef as security_definer,
             p.proconfig as config
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'queue_booking_confirmation'`;
    expect(row).toEqual({ args: 'booking_id uuid', returns: 'void', security_definer: true, config: ['search_path=""'] });
  });

  for (const actor of ACTORS) {
    test(`${actor} calling it directly for an existing Booking is refused and queues nothing`, async () => {
      const result = await as(db.sql, actor, async (tx) => {
        await withAddress(tx);
        await tx`savepoint before_call`;
        const err = await errorOf(tx`select public.queue_booking_confirmation(${ID.bookingLeaf})`);
        await tx`rollback to savepoint before_call`;
        return { message: err.message, count: await outboxFor(tx, ID.bookingLeaf) };
      });
      expect(result.message).toContain('only submit_booking() may queue a booking confirmation');
      expect(result.count).toBe(0);
    });
  }

  test('even with the submitting flag set by hand, a Booking made in another transaction is not queued', async () => {
    const count = await as(db.sql, 'anon', async (tx) => {
      await withAddress(tx);
      await tx`select set_config('app.submitting_booking', 'on', true)`;
      await tx`select public.queue_booking_confirmation(${ID.bookingLeaf})`;
      return outboxFor(tx, ID.bookingLeaf);
    });
    expect(count).toBe(0);
  });

  test('the public and signed-in users hold EXECUTE only because submit_booking() runs as its caller', async () => {
    const [row] = await db.sql`
      select has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('authenticated', p.oid, 'execute') as authenticated
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'queue_booking_confirmation'`;
    expect(row).toEqual({ anon: true, authenticated: true });
  });

  test('is_deliverable_address is not callable by the public', async () => {
    const [row] = await db.sql`
      select has_function_privilege('anon', 'public.is_deliverable_address(text)', 'execute') as anon,
             has_function_privilege('authenticated', 'public.is_deliverable_address(text)', 'execute') as authenticated`;
    expect(row).toEqual({ anon: false, authenticated: false });
  });
});

describe('who can see and change the outbox', () => {
  const others: Actor[] = ['nonstaff', 'writer', 'accounting', 'multi'];

  test('Admin reads queued emails', async () => {
    const rows = await as(db.sql, 'admin', (tx) => tx`select id, to_address, payload from email_outbox`);
    expect(rows.map((r) => r['id'])).toContain(ID.emailOutbox);
  });

  for (const actor of others) {
    test(`${actor} reads no queued emails`, async () => {
      const rows = await as(db.sql, actor, (tx) => tx`select id from email_outbox`);
      expect(rows).toEqual([]);
    });
  }

  for (const [label, statement] of [
    ['change a queued email', `update email_outbox set to_address = 'attacker@example.test'`],
    ['queue an email', `insert into email_outbox (template, idempotency_key, to_address, payload) values ('booking_confirmation', 'x', 'a@example.test', '{}')`],
    ['delete a queued email', 'delete from email_outbox'],
  ] as const) {
    for (const actor of ['admin', ...others] as Actor[]) {
      test(`${actor} cannot ${label}`, async () => {
        const err = await errorOf(as(db.sql, actor, (tx) => tx.unsafe(statement)));
        expect(err.message).toContain('permission denied for table email_outbox');
      });
    }
  }
});

// The sender's store, run as the database owner the way the Edge Function
// connects. Rows here are committed, so each test starts from an empty
// outbox.
describe('the sender claims, sends and retries', () => {
  beforeEach(async () => {
    await db.sql`delete from email_outbox`;
  });

  async function enqueue(n: number, payload: unknown = confirmationPayload()): Promise<string[]> {
    const rows = await db.sql`
      insert into email_outbox (template, idempotency_key, to_address, payload)
      select 'booking_confirmation', 'test:' || gen_random_uuid(), 'r' || g || '@example.test', ${JSON.stringify(payload)}::jsonb
      from generate_series(1, ${n}) g
      returning id`;
    return rows.map((r) => r['id'] as string);
  }

  async function row(id: string) {
    const [r] = await db.sql`
      select status::text as status, attempts, last_error, sent_at, next_attempt_at, next_attempt_at <= now() as due
      from email_outbox where id = ${id}`;
    return r;
  }

  class RecordingTransport implements MailTransport {
    readonly sent: OutgoingEmail[] = [];
    failWith: string | null = null;
    async send(message: OutgoingEmail): Promise<void> {
      if (this.failWith) throw new Error(this.failWith);
      this.sent.push(message);
    }
  }

  test('a claim takes each due row once, counts the attempt and leases it', async () => {
    const ids = await enqueue(3);
    const store = createOutboxStore(db.sql);
    const first = await store.claim(10, 300);
    expect(first.map((r) => r.id).sort()).toEqual([...ids].sort());
    expect(first.every((r) => r.attempts === 1)).toBe(true);
    expect(await store.claim(10, 300)).toEqual([]);
    expect((await row(ids[0]))['due']).toBe(false);
  });

  test('two senders claiming at the same time never get the same row', async () => {
    const ids = await enqueue(20);
    const a = createOutboxStore(db.sql);
    const b = createOutboxStore(db.sql);
    const [left, right] = await Promise.all([a.claim(15, 300), b.claim(15, 300)]);
    const leftIds = left.map((r) => r.id);
    const rightIds = right.map((r) => r.id);
    expect(leftIds.filter((id) => rightIds.includes(id))).toEqual([]);
    expect([...leftIds, ...rightIds].sort()).toEqual([...ids].sort());
  });

  test('a sender still inside its claim transaction keeps its rows from a second sender, before and after it commits', async () => {
    const ids = await enqueue(4);
    const first = await db.sql.reserve();
    try {
      await first`begin`;
      const mine = await createOutboxStore(first).claim(2, 300);
      const theirs = await createOutboxStore(db.sql).claim(10, 300);
      expect(mine.length).toBe(2);
      expect(theirs.length).toBe(2);
      expect([...mine, ...theirs].map((r) => r.id).sort()).toEqual([...ids].sort());
      await first`commit`;
    } finally {
      first.release();
    }
    expect(await createOutboxStore(db.sql).claim(10, 300)).toEqual([]);
  });

  test('a row another sender holds locked is skipped, not waited for', async () => {
    const [locked, free] = await enqueue(2);
    const holder = await db.sql.reserve();
    try {
      await holder`begin`;
      await holder`select id from email_outbox where id = ${locked} for update`;
      const claimed = await createOutboxStore(db.sql).claim(10, 300);
      expect(claimed.map((r) => r.id)).toEqual([free]);
    } finally {
      await holder`rollback`;
      holder.release();
    }
  });

  test('a sent email is marked sent and not claimed again', async () => {
    const [id] = await enqueue(1);
    const transport = new RecordingTransport();
    const result = await sendPending({ store: createOutboxStore(db.sql), transport, from: 'Bookings <bookings@example.test>' });
    expect(result).toEqual({ claimed: 1, sent: 1, retrying: 0, failed: 0 });
    expect(transport.sent.map((m) => m.to)).toEqual(['r1@example.test']);
    expect(transport.sent[0].from).toBe('Bookings <bookings@example.test>');
    const after = await row(id);
    expect(after['status']).toBe('sent');
    expect(after['sent_at']).not.toBeNull();
    expect(after['last_error']).toBeNull();
    expect(await createOutboxStore(db.sql).claim(10, 300)).toEqual([]);
  });

  test('a transport failure is recorded and retried later, then given up on after the last attempt', async () => {
    const [id] = await enqueue(1);
    const transport = new RecordingTransport();
    transport.failWith = '421 try again later';
    const store = createOutboxStore(db.sql);

    const first = await sendPending({ store, transport, from: 'bookings@example.test' });
    expect(first).toEqual({ claimed: 1, sent: 0, retrying: 1, failed: 0 });
    let after = await row(id);
    expect(after['status']).toBe('pending');
    expect(after['attempts']).toBe(1);
    expect(after['last_error']).toBe('421 try again later');
    expect(after['due']).toBe(false);

    for (let attempt = 2; attempt <= MAX_ATTEMPTS; attempt++) {
      await db.sql`update email_outbox set next_attempt_at = now() where id = ${id}`;
      await sendPending({ store, transport, from: 'bookings@example.test' });
    }
    after = await row(id);
    expect(after['status']).toBe('failed');
    expect(after['attempts']).toBe(MAX_ATTEMPTS);

    await db.sql`update email_outbox set next_attempt_at = now() where id = ${id}`;
    expect(await store.claim(10, 300)).toEqual([]);
  });

  test('a row its template cannot render fails at once and is never sent', async () => {
    const [id] = await enqueue(1, { customer_name: 'No items' });
    const transport = new RecordingTransport();
    const result = await sendPending({ store: createOutboxStore(db.sql), transport, from: 'bookings@example.test' });
    expect(result).toEqual({ claimed: 1, sent: 0, retrying: 0, failed: 1 });
    expect(transport.sent).toEqual([]);
    const after = await row(id);
    expect(after['status']).toBe('failed');
    expect(after['last_error']).toContain('booking_confirmation');
  });

  test('a deactivated row is never claimed', async () => {
    const [id] = await enqueue(1);
    await db.sql`update email_outbox set is_active = false where id = ${id}`;
    expect(await createOutboxStore(db.sql).claim(10, 300)).toEqual([]);
  });
});

function confirmationPayload() {
  return {
    customer_name: 'Sam',
    event_date: '2028-03-04',
    delivery_zone: 'Local',
    items: [{ name: 'Jumping Castle', quantity: 1 }],
  };
}

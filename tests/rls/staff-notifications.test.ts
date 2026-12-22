import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ACTORS, ID, as, asSuperuser, createTestDb, errorOf, switchActor, type TestDb, type Tx } from './harness';
import { renderEmail } from '../../supabase/functions/_shared/email/templates.ts';

// New Booking and Inquiry staff notifications (issue #38): every active
// Staff Account with an active Role and notifications on gets one
// email_outbox row per new Booking or Inquiry, queued by a trigger on the
// data, never by submit_booking() itself. The preference is on by default
// while the account holds Admin and off otherwise, and each account
// changes only its own, through set_my_notifications(). Queuing can fail
// without failing the submission, and the public can neither read the
// outbox nor reach the queue functions.

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db?.drop();
});

const STAFF_EMAIL: Record<string, string> = {
  [ID.admin]: 'admin@example.test',
  [ID.writer]: 'writer@example.test',
  [ID.accounting]: 'accounting@example.test',
  [ID.multi]: 'multi@example.test',
  [ID.staffLeaf]: 'leaf@example.test',
};

const submitBooking = (tx: Tx, name: string, options: { key?: string | null; zone?: string | null } = {}) =>
  tx`select public.submit_booking(
       customer_name => ${name},
       customer_contact => '+27555555555',
       customer_email => 'customer@example.test',
       event_date => '2028-03-04'::date,
       delivery_zone_id => ${options.zone === undefined ? ID.zone : options.zone},
       items => ${JSON.stringify([
         { catalog_item_id: ID.catalogItemLeaf, quantity: 2 },
         { catalog_item_id: ID.catalogItemPromo, quantity: 1 },
       ])}::jsonb,
       idempotency_key => ${options.key ?? null}
     )`;

// A Booking's staff notification is queued when the transaction commits,
// once its items are saved. The tests roll back, so they fire it early.
const fireDeferred = (tx: Tx) => tx`set constraints all immediate`;

const submitInquiry = (tx: Tx, name: string, note: string | null = 'Can we have the castle on the lawn?', id?: string) =>
  id
    ? tx`insert into inquiries (id, customer_name, customer_contact, event_date, guest_count, note)
         values (${id}, ${name}, '+27666666666', '2028-05-06', 40, ${note})`
    : tx`insert into inquiries (customer_name, customer_contact, event_date, guest_count, note)
         values (${name}, '+27666666666', '2028-05-06', 40, ${note})`;

// Staff rows queued for the named customer's Bookings and Inquiries, read
// as the superuser.
async function staffEmails(tx: Tx, name: string) {
  return asSuperuser(
    tx,
    () => tx`
      select o.template, o.idempotency_key, o.booking_id, o.to_address, o.payload, o.status::text as status,
             coalesce(b.id, i.id) as source_id
      from email_outbox o
      left join bookings b on o.template = 'staff_new_booking' and b.id = o.booking_id
      left join inquiries i on o.template = 'staff_new_inquiry'
        and o.idempotency_key like 'staff_new_inquiry:' || i.id || ':%'
      where o.template like 'staff_new_%' and (b.customer_name = ${name} or i.customer_name = ${name})
      order by o.to_address`,
  );
}

const recipients = async (tx: Tx, name: string) => (await staffEmails(tx, name)).map((r) => r['to_address']);

const setPreference = (tx: Tx, id: string, value: boolean | null) =>
  asSuperuser(tx, () => tx`update staff_accounts set notify_new_items = ${value} where id = ${id}`);

describe('who is notified', () => {
  for (const actor of ['anon', 'nonstaff'] as const) {
    test(`${actor}: a Booking through submit_booking() notifies only Admin by default`, async () => {
      const to = await as(db.sql, actor, async (tx) => {
        await submitBooking(tx, `Default Booking ${actor}`);
        await fireDeferred(tx);
        return recipients(tx, `Default Booking ${actor}`);
      });
      expect(to).toEqual([STAFF_EMAIL[ID.admin]]);
    });

    test(`${actor}: an Inquiry notifies only Admin by default`, async () => {
      const to = await as(db.sql, actor, async (tx) => {
        await submitInquiry(tx, `Default Inquiry ${actor}`);
        return recipients(tx, `Default Inquiry ${actor}`);
      });
      expect(to).toEqual([STAFF_EMAIL[ID.admin]]);
    });
  }

  test('a committed Booking queues its notifications at commit, with its items counted', async () => {
    const tx = await db.sql.reserve();
    try {
      await tx`begin`;
      await switchActor(tx, 'anon');
      await submitBooking(tx, 'Committed Booking');
      await tx`commit`;
    } finally {
      tx.release();
    }
    const rows = await db.sql`
      select o.to_address, o.payload from email_outbox o join bookings b on b.id = o.booking_id
      where o.template = 'staff_new_booking' and b.customer_name = 'Committed Booking'`;
    expect(rows.map((r) => r['to_address'])).toEqual([STAFF_EMAIL[ID.admin]]);
    expect(rows[0]['payload']['item_count']).toBe(3);
  });

  test('every opted-in account is notified and every opted-out one is not', async () => {
    const to = await as(db.sql, 'anon', async (tx) => {
      await setPreference(tx, ID.writer, true);
      await setPreference(tx, ID.multi, true);
      await setPreference(tx, ID.admin, false);
      await submitInquiry(tx, 'Opted Inquiry');
      return recipients(tx, 'Opted Inquiry');
    });
    expect(to).toEqual([STAFF_EMAIL[ID.multi], STAFF_EMAIL[ID.writer]]);
  });

  test('a deactivated Staff Account is not notified, even when opted in', async () => {
    const to = await as(db.sql, 'anon', async (tx) => {
      await setPreference(tx, ID.writer, true);
      // The last active Admin cannot be deactivated, so another one, opted
      // out, stays.
      await asSuperuser(tx, () => tx`insert into staff_roles (staff_account_id, role) values (${ID.staffLeaf}, 'admin')`);
      await setPreference(tx, ID.staffLeaf, false);
      await asSuperuser(tx, () => tx`update staff_accounts set is_active = false where id in (${ID.writer}, ${ID.admin})`);
      await submitInquiry(tx, 'Inactive Account Inquiry');
      return recipients(tx, 'Inactive Account Inquiry');
    });
    expect(to).toEqual([]);
  });

  test('an account with no active Role is not notified, even when opted in', async () => {
    const to = await as(db.sql, 'anon', async (tx) => {
      await setPreference(tx, ID.staffLeaf, true);
      await setPreference(tx, ID.writer, true);
      await asSuperuser(tx, () => tx`update staff_roles set is_active = false where staff_account_id = ${ID.writer}`);
      await submitInquiry(tx, 'No Role Inquiry');
      return recipients(tx, 'No Role Inquiry');
    });
    expect(to).toEqual([STAFF_EMAIL[ID.admin]]);
  });

  test('an account whose only Role is deactivated in the Roles list is not notified', async () => {
    const to = await as(db.sql, 'anon', async (tx) => {
      await setPreference(tx, ID.writer, true);
      await asSuperuser(tx, () => tx`update roles set is_active = false where key = 'content_writer'`);
      await submitInquiry(tx, 'Role Off Inquiry');
      return recipients(tx, 'Role Off Inquiry');
    });
    expect(to).toEqual([STAFF_EMAIL[ID.admin]]);
  });

  test('an account whose address is not deliverable is skipped, and the others are still notified', async () => {
    const to = await as(db.sql, 'anon', async (tx) => {
      await setPreference(tx, ID.writer, true);
      await asSuperuser(tx, () => tx`update staff_accounts set email = 'not-an-address' where id = ${ID.admin}`);
      await submitInquiry(tx, 'Odd Address Inquiry');
      return recipients(tx, 'Odd Address Inquiry');
    });
    expect(to).toEqual([STAFF_EMAIL[ID.writer]]);
  });
});

describe('the default follows the admin Role until the account chooses', () => {
  test('granting Admin turns notifications on, and revoking it turns them off', async () => {
    const result = await as(db.sql, 'anon', async (tx) => {
      await asSuperuser(tx, () => tx`insert into staff_roles (staff_account_id, role) values (${ID.writer}, 'admin')`);
      await submitInquiry(tx, 'Granted Inquiry');
      await asSuperuser(
        tx,
        () => tx`update staff_roles set is_active = false where staff_account_id = ${ID.writer} and role = 'admin'`,
      );
      await submitInquiry(tx, 'Revoked Inquiry');
      return { granted: await recipients(tx, 'Granted Inquiry'), revoked: await recipients(tx, 'Revoked Inquiry') };
    });
    expect(result.granted).toEqual([STAFF_EMAIL[ID.admin], STAFF_EMAIL[ID.writer]]);
    expect(result.revoked).toEqual([STAFF_EMAIL[ID.admin]]);
  });

  test('an account that switched notifications off stays off when it is granted Admin', async () => {
    const to = await as(db.sql, 'anon', async (tx) => {
      await setPreference(tx, ID.writer, false);
      await asSuperuser(tx, () => tx`insert into staff_roles (staff_account_id, role) values (${ID.writer}, 'admin')`);
      await submitInquiry(tx, 'Chosen Off Inquiry');
      return recipients(tx, 'Chosen Off Inquiry');
    });
    expect(to).toEqual([STAFF_EMAIL[ID.admin]]);
  });

  test('a new Staff Account starts on the default for its Roles', async () => {
    const [row] = await as(db.sql, 'admin', (tx) => tx`
      insert into staff_accounts (id, email) values (gen_random_uuid(), 'new@example.test') returning notify_new_items`);
    expect(row['notify_new_items']).toBeNull();
  });
});

describe('what the staff emails hold', () => {
  test('a Booking notification has the name, date, zone and item count, and no contact details', async () => {
    const [row] = await as(db.sql, 'anon', async (tx) => {
      await submitBooking(tx, 'Payload Booking');
      await fireDeferred(tx);
      return staffEmails(tx, 'Payload Booking');
    });
    expect(row['template']).toBe('staff_new_booking');
    expect(row['idempotency_key']).toBe(`staff_new_booking:${row['source_id']}:${ID.admin}`);
    expect(row['booking_id']).toBe(row['source_id']);
    expect(row['status']).toBe('pending');
    expect(row['payload']).toEqual({
      customer_name: 'Payload Booking',
      event_date: '2028-03-04',
      delivery_zone: 'Local',
      item_count: 3,
      admin_url: null,
    });
  });

  test('a Booking outside every Delivery Zone has no zone', async () => {
    const [row] = await as(db.sql, 'anon', async (tx) => {
      await submitBooking(tx, 'POA Booking', { zone: null });
      await fireDeferred(tx);
      return staffEmails(tx, 'POA Booking');
    });
    expect(row['payload']['delivery_zone']).toBeNull();
  });

  test('an Inquiry notification has the name, date, guest count and a short excerpt, and no contact details', async () => {
    const note = `  Hello   there,\nwe would like ${'a '.repeat(100)}castle.  `;
    const [row] = await as(db.sql, 'anon', async (tx) => {
      await submitInquiry(tx, 'Payload Inquiry', note);
      return staffEmails(tx, 'Payload Inquiry');
    });
    expect(row['template']).toBe('staff_new_inquiry');
    expect(row['idempotency_key']).toBe(`staff_new_inquiry:${row['source_id']}:${ID.admin}`);
    expect(row['booking_id']).toBeNull();
    const excerpt = row['payload']['excerpt'] as string;
    expect(excerpt.startsWith('Hello there, we would like a a ')).toBe(true);
    expect(excerpt.endsWith('…')).toBe(true);
    expect([...excerpt].length).toBe(140);
    expect(row['payload']).toEqual({
      customer_name: 'Payload Inquiry',
      event_date: '2028-05-06',
      guest_count: 40,
      excerpt,
      admin_url: null,
    });
  });

  test('a short note is kept whole, and no note means no excerpt', async () => {
    const rows = await as(db.sql, 'anon', async (tx) => {
      await submitInquiry(tx, 'Short Note Inquiry', 'Just a castle.');
      await submitInquiry(tx, 'No Note Inquiry', '   ');
      return [...(await staffEmails(tx, 'Short Note Inquiry')), ...(await staffEmails(tx, 'No Note Inquiry'))];
    });
    expect(rows.map((r) => r['payload']['excerpt'])).toEqual(['Just a castle.', null]);
  });

  test('with a site_url Setting, each email links to its admin section', async () => {
    const rows = await as(db.sql, 'anon', async (tx) => {
      await asSuperuser(tx, () => tx`insert into settings (key, value) values ('site_url', 'https://shop.example.test/')`);
      await submitBooking(tx, 'Linked Customer');
      await fireDeferred(tx);
      await submitInquiry(tx, 'Linked Customer');
      return staffEmails(tx, 'Linked Customer');
    });
    expect(Object.fromEntries(rows.map((r) => [r['template'], r['payload']['admin_url']]))).toEqual({
      staff_new_booking: 'https://shop.example.test/admin/bookings',
      staff_new_inquiry: 'https://shop.example.test/admin/inquiries',
    });
  });

  test('every payload the database queues renders with its template', async () => {
    const rows = await as(db.sql, 'anon', async (tx) => {
      await asSuperuser(tx, () => tx`insert into settings (key, value) values ('site_url', 'https://shop.example.test')`);
      await submitBooking(tx, 'Rendered Customer');
      await submitBooking(tx, 'Rendered Customer', { zone: null });
      await fireDeferred(tx);
      await submitInquiry(tx, 'Rendered Customer', 'x'.repeat(500));
      await submitInquiry(tx, 'Rendered Customer', null);
      await asSuperuser(
        tx,
        () => tx`insert into inquiries (customer_name, customer_contact, event_date, guest_count)
                 values ('Rendered Customer', '+27', '2028-05-06', -3)`,
      );
      return staffEmails(tx, 'Rendered Customer');
    });
    expect(rows.length).toBe(5);
    for (const row of rows) {
      expect(renderEmail(row['template'], row['payload']).subject).toContain('Rendered Customer');
    }
  });

  for (const value of [
    'http://shop.example.test',
    'javascript:alert(1)',
    'https://shop.example.test/a b',
    'https://shop.example.test/shop',
    'https://staff@shop.example.test',
  ]) {
    test(`a site_url that is not an https origin (${JSON.stringify(value)}) gives no link`, async () => {
      const [row] = await as(db.sql, 'anon', async (tx) => {
        await asSuperuser(tx, () => tx`insert into settings (key, value) values ('site_url', ${value})`);
        await submitInquiry(tx, 'Bad Link Inquiry');
        return staffEmails(tx, 'Bad Link Inquiry');
      });
      expect(row['payload']['admin_url']).toBeNull();
    });
  }
});

describe('queuing never double-sends and never breaks a submission', () => {
  test('a retried submission with the same idempotency key queues no second notification', async () => {
    const key = crypto.randomUUID();
    const rows = await as(db.sql, 'anon', async (tx) => {
      await submitBooking(tx, 'Retry Booking', { key });
      await submitBooking(tx, 'Retry Booking', { key });
      await fireDeferred(tx);
      return staffEmails(tx, 'Retry Booking');
    });
    expect(rows.length).toBe(1);
  });

  test('a notification already queued under the same key is left alone, and the Inquiry is saved', async () => {
    const inquiryId = crypto.randomUUID();
    const result = await as(db.sql, 'anon', async (tx) => {
      await asSuperuser(
        tx,
        () => tx`insert into email_outbox (template, idempotency_key, to_address, payload)
                 values ('staff_new_inquiry', ${`staff_new_inquiry:${inquiryId}:${ID.admin}`}, 'admin@example.test', '{"earlier": true}')`,
      );
      await submitInquiry(tx, 'Requeued Inquiry', null, inquiryId);
      return asSuperuser(
        tx,
        () => tx`select payload from email_outbox where idempotency_key like ${`staff_new_inquiry:${inquiryId}:%`}`,
      );
    });
    expect(result.map((r) => r['payload'])).toEqual([{ earlier: true }]);
  });

  test('with nobody to notify, the Booking and Inquiry are still saved', async () => {
    const result = await as(db.sql, 'anon', async (tx) => {
      await setPreference(tx, ID.admin, false);
      await submitBooking(tx, 'Nobody Customer');
      await fireDeferred(tx);
      await submitInquiry(tx, 'Nobody Customer');
      return asSuperuser(tx, async () => ({
        bookings: (await tx`select id from bookings where customer_name = 'Nobody Customer'`).length,
        inquiries: (await tx`select id from inquiries where customer_name = 'Nobody Customer'`).length,
        staff: (await staffEmails(tx, 'Nobody Customer')).length,
      }));
    });
    expect(result).toEqual({ bookings: 1, inquiries: 1, staff: 0 });
  });

  test('when queuing fails, the Booking, its confirmation and the Inquiry are still saved, with no staff email', async () => {
    const result = await as(db.sql, 'anon', async (tx) => {
      await asSuperuser(
        tx,
        () => tx`alter table email_outbox add constraint probe_refuse_staff check (template not like 'staff_%') not valid`,
      );
      await submitBooking(tx, 'Failing Queue Customer');
      await fireDeferred(tx);
      await submitInquiry(tx, 'Failing Queue Customer');
      return asSuperuser(tx, async () => ({
        bookings: (await tx`select id from bookings where customer_name = 'Failing Queue Customer'`).length,
        inquiries: (await tx`select id from inquiries where customer_name = 'Failing Queue Customer'`).length,
        confirmations: (
          await tx`select o.id from email_outbox o join bookings b on b.id = o.booking_id
                   where o.template = 'booking_confirmation' and b.customer_name = 'Failing Queue Customer'`
        ).length,
        staff: (await staffEmails(tx, 'Failing Queue Customer')).length,
      }));
    });
    expect(result).toEqual({ bookings: 1, inquiries: 1, confirmations: 1, staff: 0 });
  });

  test('a refused submission queues no notification', async () => {
    const count = await as(db.sql, 'anon', async (tx) => {
      await tx`savepoint before_submit`;
      await errorOf(tx`select public.submit_booking(
        customer_name => 'Refused Booking', customer_contact => '+27555555555', customer_email => null,
        event_date => '2028-03-04'::date, delivery_zone_id => null,
        items => ${JSON.stringify([{ catalog_item_id: ID.catalogItem, quantity: 99 }])}::jsonb)`);
      await tx`rollback to savepoint before_submit`;
      await fireDeferred(tx);
      return (await staffEmails(tx, 'Refused Booking')).length;
    });
    expect(count).toBe(0);
  });
});

describe('the public cannot use the queue', () => {
  const internal = ['queue_staff_new_booking', 'queue_staff_new_inquiry', 'staff_notified_of_new_items', 'staff_admin_url', 'site_origin'];

  test('the queue functions are SECURITY DEFINER triggers with a fixed search_path', async () => {
    const rows = await db.sql`
      select p.proname as name, pg_get_function_result(p.oid) as returns, p.prosecdef as security_definer, p.proconfig as config
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('queue_staff_new_booking', 'queue_staff_new_inquiry')
      order by p.proname`;
    expect(rows).toEqual([
      { name: 'queue_staff_new_booking', returns: 'trigger', security_definer: true, config: ['search_path=""'] },
      { name: 'queue_staff_new_inquiry', returns: 'trigger', security_definer: true, config: ['search_path=""'] },
    ]);
  });

  test('a Booking notification is queued at commit, after its items, and an Inquiry one at once', async () => {
    const rows = await db.sql`
      select t.tgname as name, c.relname as table, t.tgdeferrable as deferrable, t.tginitdeferred as deferred
      from pg_trigger t join pg_class c on c.oid = t.tgrelid
      where t.tgname in ('queue_staff_new_booking', 'queue_staff_new_inquiry') order by t.tgname`;
    expect(rows).toEqual([
      { name: 'queue_staff_new_booking', table: 'bookings', deferrable: true, deferred: true },
      { name: 'queue_staff_new_inquiry', table: 'inquiries', deferrable: false, deferred: false },
    ]);
  });

  test('neither the public nor signed-in users may execute the internal functions', async () => {
    const rows = await db.sql`
      select p.proname as name,
             has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('authenticated', p.oid, 'execute') as authenticated
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ${db.sql(internal)}
      order by p.proname`;
    expect(rows).toEqual(
      [...internal].sort().map((name) => ({ name, anon: false, authenticated: false })),
    );
  });

  for (const actor of ACTORS) {
    test(`${actor} cannot call staff_notified_of_new_items()`, async () => {
      const err = await errorOf(
        as(db.sql, actor, (tx) => tx`select public.staff_notified_of_new_items(${ID.admin})`),
      );
      expect(err.message).toContain('permission denied for function staff_notified_of_new_items');
    });
  }

  test('the public cannot read the queued notifications back', async () => {
    const err = await errorOf(
      as(db.sql, 'anon', async (tx) => {
        await submitInquiry(tx, 'Curious Inquiry');
        return tx`select * from email_outbox`;
      }),
    );
    expect(err.message).toContain('permission denied for table email_outbox');
  });
});

describe('each Staff Account changes only its own notifications', () => {
  const preferences = (tx: Tx) =>
    asSuperuser(
      tx,
      () => tx`select id, email, display_name, is_active, notify_new_items from staff_accounts order by id`,
    );

  test('my_notifications() answers the default for the caller\'s Roles', async () => {
    const answers: Record<string, unknown> = {};
    for (const actor of ['admin', 'writer', 'accounting', 'multi'] as const) {
      answers[actor] = await as(db.sql, actor, async (tx) => (await tx`select public.my_notifications() as on`)[0]['on']);
    }
    expect(answers).toEqual({ admin: true, writer: false, accounting: false, multi: false });
  });

  test('a Content Writer switches its own notifications on, and nothing else changes', async () => {
    const result = await as(db.sql, 'writer', async (tx) => {
      const before = await preferences(tx);
      const [set] = await tx`select public.set_my_notifications(true) as on`;
      const [mine] = await tx`select public.my_notifications() as on`;
      return { before, after: await preferences(tx), set: set['on'], mine: mine['on'] };
    });
    expect(result.set).toBe(true);
    expect(result.mine).toBe(true);
    expect(result.after).toEqual(
      result.before.map((row) => (row['id'] === ID.writer ? { ...row, notify_new_items: true } : row)),
    );
  });

  test('an Admin switches its own notifications off', async () => {
    const result = await as(db.sql, 'admin', async (tx) => {
      await tx`select public.set_my_notifications(false)`;
      const [mine] = await tx`select public.my_notifications() as on`;
      await submitInquiry(tx, 'Admin Off Inquiry');
      return { mine: mine['on'], to: await recipients(tx, 'Admin Off Inquiry') };
    });
    expect(result).toEqual({ mine: false, to: [] });
  });

  test('the change is logged as made by the account itself', async () => {
    const rows = await as(db.sql, 'writer', async (tx) => {
      await tx`select public.set_my_notifications(true)`;
      return asSuperuser(
        tx,
        () => tx`select actor_id, action, changes from events_log
                 where table_name = 'staff_accounts' and row_id->>'id' = ${ID.writer} order by id desc limit 1`,
      );
    });
    expect(rows[0]['actor_id']).toBe(ID.writer);
    expect(rows[0]['changes']).toEqual({ notify_new_items: { old: null, new: true } });
  });

  for (const [label, statement] of [
    ['another account\'s notifications', `update staff_accounts set notify_new_items = true where id = '${ID.accounting}'`],
    ['its own notifications directly', `update staff_accounts set notify_new_items = true where id = '${ID.writer}'`],
    ['its own email', `update staff_accounts set email = 'attacker@example.test' where id = '${ID.writer}'`],
    ['its own active flag', `update staff_accounts set is_active = false where id = '${ID.writer}'`],
  ] as const) {
    test(`a Content Writer cannot change ${label} through the table`, async () => {
      const result = await as(db.sql, 'writer', async (tx) => {
        const before = await preferences(tx);
        await tx.unsafe(statement);
        return { before, after: await preferences(tx) };
      });
      expect(result.after).toEqual(result.before);
    });
  }

  test('set_my_notifications() refuses a null choice', async () => {
    const err = await errorOf(as(db.sql, 'writer', (tx) => tx`select public.set_my_notifications(null)`));
    expect(err.message).toContain('notifications must be on or off');
  });

  test('a signed-in user with no Staff Account cannot set notifications', async () => {
    const err = await errorOf(as(db.sql, 'nonstaff', (tx) => tx`select public.set_my_notifications(true)`));
    expect(err.message).toContain('only an active Staff Account with a Role can change its notifications');
  });

  test('a deactivated Staff Account cannot set notifications', async () => {
    const err = await errorOf(
      as(db.sql, 'writer', async (tx) => {
        await asSuperuser(tx, () => tx`update staff_accounts set is_active = false where id = ${ID.writer}`);
        return tx`select public.set_my_notifications(true)`;
      }),
    );
    expect(err.message).toContain('only an active Staff Account with a Role can change its notifications');
  });

  for (const fn of ['set_my_notifications(true)', 'my_notifications()']) {
    test(`the public cannot call ${fn}`, async () => {
      const err = await errorOf(as(db.sql, 'anon', (tx) => tx.unsafe(`select public.${fn}`)));
      expect(err.message).toContain('permission denied for function');
    });
  }

  test('my_notifications() is false for a signed-in user with no Staff Account', async () => {
    const [row] = await as(db.sql, 'nonstaff', (tx) => tx`select public.my_notifications() as on`);
    expect(row['on']).toBe(false);
  });

  test('the preference functions take only the choice, and are SECURITY DEFINER with a fixed search_path', async () => {
    const rows = await db.sql`
      select p.proname as name, pg_get_function_identity_arguments(p.oid) as args, pg_get_function_result(p.oid) as returns,
             p.prosecdef as security_definer, p.proconfig as config
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('my_notifications', 'set_my_notifications') order by p.proname`;
    expect(rows).toEqual([
      { name: 'my_notifications', args: '', returns: 'boolean', security_definer: true, config: ['search_path=""'] },
      { name: 'set_my_notifications', args: 'enabled boolean', returns: 'boolean', security_definer: true, config: ['search_path=""'] },
    ]);
  });
});

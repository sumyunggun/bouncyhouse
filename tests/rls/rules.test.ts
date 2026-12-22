import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ACTORS, ID, as, asSuperuser, createTestDb, errorOf, type TestDb, type Tx } from './harness';

// Row- and column-level detail the matrix only counts: which rows each
// actor sees, the Content Writer's status-only review updates, staff
// identity, has_role() exposure, and the anon booking insert flow.

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db?.drop();
});

const ids = (rows: readonly Record<string, unknown>[]) => rows.map((r) => r['id']).sort();

describe('row-level security is on', () => {
  test('every table in public has RLS enabled', async () => {
    const rows = await db.sql`
      select c.relname, c.relrowsecurity
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'`;
    expect(rows.length).toBe(21);
    expect(rows.filter((r) => !r['relrowsecurity']).map((r) => r['relname'])).toEqual([]);
  });

});

describe('table grants', () => {
  const TABLES = [
    'booking_item_units', 'booking_items', 'bookings', 'catalog_items', 'content', 'delivery_zones', 'inquiries',
    'invoices', 'promotion_items', 'promotions', 'quotes', 'receipts', 'reviews', 'roles', 'settings', 'staff_accounts',
    'staff_roles', 'units',
  ];

  // Every privilege a role holds on each public table, from the table ACLs.
  async function privileges(grantee: string): Promise<Record<string, string[]>> {
    const rows = await db.sql`
      select c.relname as table, array_agg(a.privilege_type order by a.privilege_type) as privileges
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      cross join lateral aclexplode(c.relacl) a
      join pg_roles r on r.oid = a.grantee
      where n.nspname = 'public' and c.relkind = 'r' and r.rolname = ${grantee}
      group by c.relname`;
    return Object.fromEntries(rows.map((r) => [r['table'], r['privileges']]));
  }

  test('anon holds exactly SELECT on storefront tables and INSERT on submission tables', async () => {
    expect(await privileges('anon')).toEqual({
      catalog_items: ['SELECT'],
      units: ['SELECT'],
      promotions: ['SELECT'],
      promotion_items: ['SELECT'],
      content: ['SELECT'],
      delivery_zones: ['SELECT'],
      reviews: ['SELECT'],
      settings: ['SELECT'],
      bookings: ['INSERT'],
      booking_items: ['INSERT'],
      booking_item_units: ['INSERT'],
      inquiries: ['INSERT'],
    });
  });

  test('anon holds no privilege at all on quotes, invoices, receipts, staff_accounts, staff_roles, roles, email_outbox, review_requests', async () => {
    const [row] = await db.sql`
      select count(*)::int as n
      from unnest(${['quotes', 'invoices', 'receipts', 'staff_accounts', 'staff_roles', 'roles', 'email_outbox', 'review_requests']}::text[]) as t(name)
      cross join unnest(${['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']}::text[]) as p(priv)
      where has_table_privilege('anon', 'public.' || t.name, p.priv)`;
    expect(row['n']).toBe(0);
  });

  test('authenticated holds exactly SELECT, INSERT, UPDATE on every table and SELECT on events_log, email_outbox and review_requests', async () => {
    const expected = Object.fromEntries(TABLES.map((t) => [t, ['INSERT', 'SELECT', 'UPDATE']]));
    expect(await privileges('authenticated')).toEqual({
      ...expected,
      events_log: ['SELECT'],
      email_outbox: ['SELECT'],
      review_requests: ['SELECT'],
    });
  });

  test('service_role holds every privilege on every table and only SELECT on events_log', async () => {
    const all = ['DELETE', 'INSERT', 'MAINTAIN', 'REFERENCES', 'SELECT', 'TRIGGER', 'TRUNCATE', 'UPDATE'];
    const expected = Object.fromEntries(TABLES.map((t) => [t, all]));
    expect(await privileges('service_role')).toEqual({ ...expected, email_outbox: all, review_requests: all, events_log: ['SELECT'] });
  });

  test('no API role holds any privilege on the events_log id sequence', async () => {
    const [row] = await db.sql`
      select count(*)::int as n
      from unnest(${['anon', 'authenticated', 'service_role']}::text[]) as r(name)
      cross join unnest(${['USAGE', 'SELECT', 'UPDATE']}::text[]) as p(priv)
      where has_sequence_privilege(r.name, 'public.events_log_id_seq', p.priv)`;
    expect(row['n']).toBe(0);
  });
});

describe('public reviews', () => {
  test('anon sees only approved reviews', async () => {
    const rows = await as(db.sql, 'anon', (tx) => tx`select id from reviews`);
    expect(ids(rows)).toEqual([ID.reviewApproved]);
  });

  test('a signed-in non-staff user sees only approved reviews', async () => {
    const rows = await as(db.sql, 'nonstaff', (tx) => tx`select id from reviews`);
    expect(ids(rows)).toEqual([ID.reviewApproved]);
  });

  test('accounting sees only approved reviews', async () => {
    const rows = await as(db.sql, 'accounting', (tx) => tx`select id from reviews`);
    expect(ids(rows)).toEqual([ID.reviewApproved]);
  });

  test('anon cannot insert a review', async () => {
    const err = await errorOf(
      as(db.sql, 'anon', (tx) => tx`insert into reviews (booking_id, text) values (${ID.booking}, 'x')`),
    );
    expect(err.message).toContain('permission denied for table reviews');
  });

  test('anon cannot approve a review', async () => {
    const err = await errorOf(
      as(db.sql, 'anon', (tx) => tx`update reviews set status = 'approved' where id = ${ID.reviewPending}`),
    );
    expect(err.message).toContain('permission denied for table reviews');
  });
});

describe('content writer on reviews', () => {
  test('reads every review, including pending and rejected', async () => {
    const rows = await as(db.sql, 'writer', (tx) => tx`select id from reviews`);
    expect(ids(rows)).toEqual([ID.reviewApproved, ID.reviewPending, ID.reviewRejected].sort());
  });

  test('approves a pending review', async () => {
    const status = await as(db.sql, 'writer', async (tx) => {
      const result = await tx`update reviews set status = 'approved' where id = ${ID.reviewPending}`;
      expect(result.count).toBe(1);
      const [row] = await tx`select status from reviews where id = ${ID.reviewPending}`;
      return row['status'];
    });
    expect(status).toBe('approved');
  });

  test('rejects an approved review', async () => {
    const result = await as(db.sql, 'writer', (tx) => tx`update reviews set status = 'rejected' where id = ${ID.reviewApproved}`);
    expect(result.count).toBe(1);
  });

  for (const [column, assignment] of [
    ['text', `text = 'edited'`],
    ['rating', 'rating = 1'],
    ['booking_id', `booking_id = '${ID.bookingLeaf}'`],
    ['id', 'id = gen_random_uuid()'],
  ] as const) {
    test(`cannot change ${column}`, async () => {
      const err = await errorOf(
        as(db.sql, 'writer', (tx) => tx.unsafe(`update reviews set ${assignment} where id = '${ID.reviewPending}'`)),
      );
      expect(err.message).toContain('only reviews.status may be changed');
    });
  }

  test('cannot change text alongside an allowed status change', async () => {
    const err = await errorOf(
      as(db.sql, 'writer', (tx) => tx`update reviews set status = 'approved', text = 'edited' where id = ${ID.reviewPending}`),
    );
    expect(err.message).toContain('only reviews.status may be changed');
  });

  test('a writer who also holds accounting still cannot change review text', async () => {
    const err = await errorOf(
      as(db.sql, 'multi', (tx) => tx`update reviews set text = 'edited' where id = ${ID.reviewPending}`),
    );
    expect(err.message).toContain('only reviews.status may be changed');
  });

  test('cannot delete a review', async () => {
    const err = await errorOf(as(db.sql, 'writer', (tx) => tx`delete from reviews where id = ${ID.reviewPending}`));
    expect(err.message).toContain('permission denied for table reviews');
  });

  test('admin can change review text', async () => {
    const result = await as(db.sql, 'admin', (tx) => tx`update reviews set text = 'edited', rating = 3 where id = ${ID.reviewPending}`);
    expect(result.count).toBe(1);
  });
});

describe('settings', () => {
  test('anon reads only the whatsapp_number setting', async () => {
    const rows = await as(db.sql, 'anon', (tx) => tx`select key from settings`);
    expect(rows.map((r) => r['key'])).toEqual(['whatsapp_number']);
  });

  test('a content writer reads only the whatsapp_number setting and cannot change it', async () => {
    const keys = await as(db.sql, 'writer', async (tx) => {
      const result = await tx`update settings set value = 'x' where key = 'whatsapp_number'`;
      expect(result.count).toBe(0);
      return (await tx`select key from settings`).map((r) => r['key']);
    });
    expect(keys).toEqual(['whatsapp_number']);
  });

  test('admin reads every setting', async () => {
    const rows = await as(db.sql, 'admin', (tx) => tx`select key from settings order by key`);
    expect(rows.map((r) => r['key'])).toEqual(['internal_note', 'whatsapp_number']);
  });
});

describe('accounting', () => {
  test('reads booking customer details', async () => {
    const rows = await as(db.sql, 'accounting', (tx) => tx`select id, customer_contact from bookings`);
    expect(ids(rows)).toEqual([ID.booking, ID.bookingLeaf].sort());
  });

  test('cannot change a booking status', async () => {
    const result = await as(db.sql, 'accounting', (tx) => tx`update bookings set status = 'confirmed' where id = ${ID.booking}`);
    expect(result.count).toBe(0);
  });

  test('cannot read inquiries', async () => {
    const rows = await as(db.sql, 'accounting', (tx) => tx`select id from inquiries`);
    expect(rows.length).toBe(0);
  });

});

describe('two roles get the union', () => {
  test('content_writer + accounting manages content and quotes, reads bookings, not inquiries or settings', async () => {
    await as(db.sql, 'multi', async (tx) => {
      expect((await tx`update content set value = 'new' where id = ${ID.content}`).count).toBe(1);
      expect((await tx`update quotes set status = 'sent' where id = ${ID.quote}`).count).toBe(1);
      expect((await tx`select id from bookings`).length).toBe(2);
      expect((await tx`select id from inquiries`).length).toBe(0);
      expect((await tx`update settings set value = 'x' where key = 'whatsapp_number'`).count).toBe(0);
    });
  });
});

describe('staff identity', () => {
  test('a staff member reads only their own staff account', async () => {
    const rows = await as(db.sql, 'writer', (tx) => tx`select id from staff_accounts`);
    expect(ids(rows)).toEqual([ID.writer]);
  });

  test('a staff member reads only their own roles', async () => {
    const rows = await as(db.sql, 'multi', (tx) => tx`select staff_account_id, role from staff_roles order by role`);
    expect(rows.map((r) => [r['staff_account_id'], r['role']])).toEqual([
      [ID.multi, 'content_writer'],
      [ID.multi, 'accounting'],
    ]);
  });

  test('a signed-in non-staff user sees no staff rows', async () => {
    const counts = await as(db.sql, 'nonstaff', async (tx) => [
      (await tx`select 1 from staff_accounts`).length,
      (await tx`select 1 from staff_roles`).length,
    ]);
    expect(counts).toEqual([0, 0]);
  });

  test('a signed-in non-staff user cannot create their own staff account', async () => {
    const err = await errorOf(
      as(db.sql, 'nonstaff', (tx) => tx`insert into staff_accounts (id, email) values (${ID.nonstaff}, 'me@example.test')`),
    );
    expect(err.message).toContain('violates row-level security policy');
  });

  test('a signed-in non-staff user cannot grant themselves admin', async () => {
    const err = await errorOf(
      as(db.sql, 'nonstaff', (tx) => tx`insert into staff_roles (staff_account_id, role) values (${ID.staffLeaf}, 'admin')`),
    );
    expect(err.message).toContain('violates row-level security policy');
  });

  test('a content writer cannot grant themselves admin', async () => {
    const err = await errorOf(
      as(db.sql, 'writer', (tx) => tx`insert into staff_roles (staff_account_id, role) values (${ID.writer}, 'admin')`),
    );
    expect(err.message).toContain('violates row-level security policy');
  });

  test('a content writer cannot change their own role', async () => {
    const result = await as(db.sql, 'writer', (tx) => tx`update staff_roles set role = 'admin' where staff_account_id = ${ID.writer}`);
    expect(result.count).toBe(0);
  });

  test('admin grants and revokes a role', async () => {
    await as(db.sql, 'admin', async (tx) => {
      await tx`insert into staff_roles (staff_account_id, role) values (${ID.staffLeaf}, 'accounting')`;
      const result = await tx`update staff_roles set is_active = false
                              where staff_account_id = ${ID.staffLeaf} and role = 'accounting'`;
      expect(result.count).toBe(1);
    });
  });
});

describe('has_role()', () => {
  test('anon cannot execute it', async () => {
    const err = await errorOf(as(db.sql, 'anon', (tx) => tx`select public.has_role('admin')`));
    expect(err.message).toContain('permission denied for function has_role');
  });

  test('reports the caller’s own roles to an authenticated user', async () => {
    const [row] = await as(
      db.sql,
      'multi',
      (tx) => tx`select public.has_role('admin') as admin, public.has_role('content_writer') as writer, public.has_role('accounting') as accounting`,
    );
    expect(row).toEqual({ admin: false, writer: true, accounting: true });
  });

  test('is false for every role when the caller has none', async () => {
    const [row] = await as(db.sql, 'nonstaff', (tx) => tx`select public.has_role('admin') as admin`);
    expect(row['admin']).toBe(false);
  });
});

describe('held_roles()', () => {
  test('anon cannot execute it', async () => {
    const err = await errorOf(as(db.sql, 'anon', (tx) => tx`select public.held_roles()`));
    expect(err.message).toContain('permission denied for function held_roles');
  });

  test('lists only the caller’s own Roles', async () => {
    const rows = await as(db.sql, 'multi', (tx) => tx`select r from public.held_roles() as r order by r`);
    expect(rows.map((row) => row['r'])).toEqual(['content_writer', 'accounting']);
  });

  test('is empty when the caller has no Roles', async () => {
    const rows = await as(db.sql, 'nonstaff', (tx) => tx`select r from public.held_roles() as r`);
    expect(rows.length).toBe(0);
  });
});

describe('anon booking flow', () => {
  // Only submit_booking() may create a Booking or a Booking Item now
  // (drizzle/0015); a direct insert, pending status or not, is rejected
  // even though anon still holds the INSERT grant on both tables (the
  // grant lets submit_booking()'s own insert, run under anon's rights,
  // through — see 'submitting a Booking with its items' below).
  test('cannot insert a booking directly, even a pending one', async () => {
    const err = await errorOf(
      as(
        db.sql,
        'anon',
        (tx) => tx`insert into bookings (customer_name, customer_contact, event_date, delivery_zone_id)
                   values ('Web Customer', '+27444444444', '2027-06-06', ${ID.zone})`,
      ),
    );
    expect(err.message).toContain('violates row-level security policy for table "bookings"');
  });

  test('cannot insert a booking item directly either, even for an active Catalog Item', async () => {
    const err = await errorOf(
      as(
        db.sql,
        'anon',
        (tx) => tx`insert into booking_items (booking_id, catalog_item_id, quantity)
                   values (${ID.booking}, ${ID.catalogItem}, 2)`,
      ),
    );
    expect(err.message).toContain('violates row-level security policy for table "booking_items"');
  });

  test('inserts an inquiry', async () => {
    const count = await as(db.sql, 'anon', async (tx) => {
      await tx`insert into inquiries (customer_name, customer_contact, event_date) values ('P', '+27', '2027-07-07')`;
      await tx.unsafe('reset role');
      return (await tx`select id from inquiries where customer_name = 'P'`).length;
    });
    expect(count).toBe(1);
  });

  for (const [statement, table] of [
    ['select id from inquiries', 'inquiries'],
    ['select id from bookings', 'bookings'],
    ['select id from booking_items', 'booking_items'],
    [`update bookings set customer_contact = 'x'`, 'bookings'],
    ['delete from booking_items', 'booking_items'],
  ] as const) {
    test(`cannot run: ${statement}`, async () => {
      const err = await errorOf(as(db.sql, 'anon', (tx) => tx.unsafe(statement)));
      expect(err.message).toContain(`permission denied for table ${table}`);
    });
  }
});

describe('submitting a Booking with its items (submit_booking)', () => {
  const submit = (
    tx: Tx,
    name: string,
    items: unknown,
    email: string | null = null,
    eventDate = '2027-08-08',
    idempotencyKey: string | null = null,
  ) =>
    tx`select public.submit_booking(
         customer_name => ${name},
         customer_contact => '+27555555555',
         customer_email => ${email},
         event_date => ${eventDate}::date,
         delivery_zone_id => ${ID.zone},
         items => ${JSON.stringify(items)}::jsonb,
         idempotency_key => ${idempotencyKey}
       ) as result`;

  // What the database holds for the named customer's Bookings, read as the
  // superuser from inside the actor's transaction.
  async function saved(tx: Tx, name: string) {
    return asSuperuser(tx, async () => {
      const bookings = await tx`
        select id, status, customer_email, delivery_zone_id, event_date::text as event_date
        from bookings where customer_name = ${name}`;
      const items = await tx`
        select bi.catalog_item_id, bi.quantity
        from booking_items bi join bookings b on b.id = bi.booking_id
        where b.customer_name = ${name}
        order by bi.quantity`;
      return { bookings, items: items.map((r) => ({ catalog_item_id: r['catalog_item_id'], quantity: r['quantity'] })) };
    });
  }

  // Runs a submission that must fail, rolling back to before it so the
  // transaction can still be read, and returns the error it raised.
  async function rejected(tx: Tx, name: string, items: unknown): Promise<Error> {
    await tx`savepoint before_submit`;
    const err = await errorOf(submit(tx, name, items));
    await tx`rollback to savepoint before_submit`;
    return err;
  }

  for (const actor of ['anon', 'nonstaff'] as const) {
    test(`${actor} saves a pending Booking and all its items in one call`, async () => {
      const result = await as(db.sql, actor, async (tx) => {
        await submit(tx, 'Wizard Customer', [
          { catalog_item_id: ID.catalogItem, quantity: 2 },
          { catalog_item_id: ID.catalogItemLeaf, quantity: 1 },
        ], 'wizard@example.test');
        return saved(tx, 'Wizard Customer');
      });
      expect(result.bookings.length).toBe(1);
      expect(result.bookings[0]['status']).toBe('pending');
      expect(result.bookings[0]['customer_email']).toBe('wizard@example.test');
      expect(result.bookings[0]['delivery_zone_id']).toBe(ID.zone);
      expect(result.bookings[0]['event_date']).toBe('2027-08-08');
      expect(result.items).toEqual([
        { catalog_item_id: ID.catalogItemLeaf, quantity: 1 },
        { catalog_item_id: ID.catalogItem, quantity: 2 },
      ]);
    });
  }

  test('the email address is optional', async () => {
    const result = await as(db.sql, 'anon', async (tx) => {
      await submit(tx, 'No Email', [{ catalog_item_id: ID.catalogItem, quantity: 1 }]);
      return saved(tx, 'No Email');
    });
    expect(result.bookings.map((b) => b['customer_email'])).toEqual([null]);
  });

  test('gives the public nothing back to read', async () => {
    const [row] = await db.sql`
      select pg_get_function_result(p.oid) as returns
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'submit_booking'`;
    expect(row['returns']).toBe('void');
  });

  test('the public still cannot read the Booking or its items back after submitting', async () => {
    const visible = await as(db.sql, 'nonstaff', async (tx) => {
      await submit(tx, 'Wizard Customer', [{ catalog_item_id: ID.catalogItem, quantity: 1 }]);
      return {
        bookings: (await tx`select id from bookings`).length,
        items: (await tx`select id from booking_items`).length,
      };
    });
    expect(visible).toEqual({ bookings: 0, items: 0 });
  });

  const failures: [string, unknown][] = [
    ['an item that is not in the catalog', [
      { catalog_item_id: ID.catalogItem, quantity: 1 },
      { catalog_item_id: '10000000-0000-4000-8000-0000000000ff', quantity: 1 },
    ]],
    ['an item with a quantity below one', [
      { catalog_item_id: ID.catalogItem, quantity: 1 },
      { catalog_item_id: ID.catalogItemLeaf, quantity: 0 },
    ]],
    ['an item with no quantity', [{ catalog_item_id: ID.catalogItem }]],
    ['no items at all', []],
    ['items that are not a list', { catalog_item_id: ID.catalogItem, quantity: 1 }],
  ];

  for (const [failure, items] of failures) {
    test(`a submission with ${failure} is rejected and leaves no Booking behind`, async () => {
      const result = await as(db.sql, 'anon', async (tx) => {
        await rejected(tx, 'Partial Customer', items);
        return saved(tx, 'Partial Customer');
      });
      expect(result).toEqual({ bookings: [], items: [] } as never);
    });
  }

  test('an inactive Catalog Item cannot be booked, and the Booking is not saved', async () => {
    const result = await as(db.sql, 'anon', async (tx) => {
      await asSuperuser(tx, () => tx`update catalog_items set is_active = false where id = ${ID.catalogItemLeaf}`);
      const err = await rejected(tx, 'Partial Customer', [
        { catalog_item_id: ID.catalogItem, quantity: 1 },
        { catalog_item_id: ID.catalogItemLeaf, quantity: 1 },
      ]);
      return { message: err.message, ...(await saved(tx, 'Partial Customer')) };
    });
    expect(result.message).toContain('violates row-level security policy for table "booking_items"');
    expect(result.bookings).toEqual([] as never);
  });

  test('anon may not insert an item for an inactive Catalog Item directly either', async () => {
    const err = await errorOf(
      as(db.sql, 'anon', async (tx) => {
        await asSuperuser(tx, () => tx`update catalog_items set is_active = false where id = ${ID.catalogItemLeaf}`);
        return tx`insert into booking_items (booking_id, catalog_item_id, quantity)
                  values (${ID.booking}, ${ID.catalogItemLeaf}, 1)`;
      }),
    );
    expect(err.message).toContain('violates row-level security policy');
  });

  test('anon and signed-in users may call it; nobody gets more than their own insert rights', async () => {
    const [row] = await db.sql`
      select has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
             p.prosecdef as security_definer
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'submit_booking'`;
    expect(row).toEqual({ anon: true, authenticated: true, security_definer: false });
  });
});

describe('submit_booking: price snapshot, idempotency and per-Unit allocation (issue #36)', () => {
  const submit = (tx: Tx, name: string, items: unknown, eventDate: string, idempotencyKey: string | null = null) =>
    tx`select public.submit_booking(
         customer_name => ${name},
         customer_contact => '+27555555555',
         customer_email => null,
         event_date => ${eventDate}::date,
         delivery_zone_id => ${ID.zone},
         items => ${JSON.stringify(items)}::jsonb,
         idempotency_key => ${idempotencyKey}
       ) as result`;

  // Each item's Catalog Item price, quantity, and the Unit ids it was
  // assigned (null for a line whose Catalog Item has no Units at all).
  async function savedItems(tx: Tx, name: string) {
    return asSuperuser(
      tx,
      () => tx`
        select bi.catalog_item_id, bi.quantity, bi.unit_price::text as unit_price,
          (select array_agg(biu.unit_id order by biu.unit_id)
           from booking_item_units biu where biu.booking_item_id = bi.id) as unit_ids
        from booking_items bi join bookings b on b.id = bi.booking_id
        where b.customer_name = ${name}
        order by bi.catalog_item_id`,
    );
  }

  async function bookingCount(tx: Tx, name: string): Promise<number> {
    return asSuperuser(tx, async () => {
      const [row] = await tx`select count(*)::int as n from bookings where customer_name = ${name}`;
      return row['n'] as number;
    });
  }

  // Commits a Unit as already assigned for a date, bypassing submit_booking
  // entirely (as the superuser, outside any `as()` transaction, so it is
  // still there for a later, separate `as()` call to see) — ground truth
  // for a test to submit against, standing in for an earlier Booking.
  async function preClaim(unitId: string, eventDate: string): Promise<void> {
    await db.sql.begin(
      (tx) =>
        tx`insert into booking_item_units (booking_item_id, unit_id, event_date)
           values (${ID.bookingItem}, ${unitId}, ${eventDate})`,
    );
  }

  test('snapshots each item at the Catalog Item price current at submission', async () => {
    const items = await as(db.sql, 'anon', async (tx) => {
      await submit(
        tx,
        'Price Snapshot Customer',
        [
          { catalog_item_id: ID.catalogItem, quantity: 1 },
          { catalog_item_id: ID.catalogItemLeaf, quantity: 1 },
        ],
        '2029-01-01',
      );
      return savedItems(tx, 'Price Snapshot Customer');
    });
    expect(items.map((r) => [r['catalog_item_id'], r['unit_price']])).toEqual([
      [ID.catalogItem, '500.00'],
      [ID.catalogItemLeaf, '300.00'],
    ]);
  });

  test('claims one free Unit per quantity for a Catalog Item that has Units', async () => {
    const items = await as(db.sql, 'anon', async (tx) => {
      await submit(tx, 'Allocation Customer', [{ catalog_item_id: ID.catalogItem, quantity: 2 }], '2029-01-02');
      return savedItems(tx, 'Allocation Customer');
    });
    expect(items.length).toBe(1);
    expect(items[0]['unit_ids']).toEqual([ID.unit, ID.unitLeaf].sort());
  });

  test('a Catalog Item with no Units yet is still bookable, with no Unit assigned', async () => {
    const items = await as(db.sql, 'anon', async (tx) => {
      await submit(tx, 'No Units Customer', [{ catalog_item_id: ID.catalogItemLeaf, quantity: 3 }], '2029-01-03');
      return savedItems(tx, 'No Units Customer');
    });
    expect(items.length).toBe(1);
    expect(items[0]['quantity']).toBe(3);
    expect(items[0]['unit_ids']).toBeNull();
  });

  test('refuses a submission needing more Units than exist at all, leaving no Booking behind', async () => {
    const result = await as(db.sql, 'anon', async (tx) => {
      await tx`savepoint before_submit`;
      const err = await errorOf(submit(tx, 'Too Many Customer', [{ catalog_item_id: ID.catalogItem, quantity: 3 }], '2029-01-04'));
      await tx`rollback to savepoint before_submit`;
      return { message: err.message, count: await bookingCount(tx, 'Too Many Customer') };
    });
    expect(result.message).toContain('Not enough available for that date');
    expect(result.count).toBe(0);
  });

  test('refuses a submission that would double-book a Unit already assigned for that date', async () => {
    const eventDate = '2029-01-05';
    await preClaim(ID.unit, eventDate); // one of catalogItem's two Units is already taken for this date

    const result = await as(db.sql, 'anon', async (tx) => {
      await tx`savepoint before_submit`;
      const err = await errorOf(
        submit(tx, 'Double Book Customer', [{ catalog_item_id: ID.catalogItem, quantity: 2 }], eventDate),
      );
      await tx`rollback to savepoint before_submit`;
      return { message: err.message, count: await bookingCount(tx, 'Double Book Customer') };
    });
    expect(result.message).toContain('Not enough available for that date');
    expect(result.count).toBe(0);
  });

  test('a repeat submission with the same idempotency key is a no-op, not a second Booking', async () => {
    const key = crypto.randomUUID();
    const count = await as(db.sql, 'anon', async (tx) => {
      const line = [{ catalog_item_id: ID.catalogItem, quantity: 1 }];
      await submit(tx, 'Idempotent Customer', line, '2029-01-06', key);
      await submit(tx, 'Idempotent Customer', line, '2029-01-06', key);
      return bookingCount(tx, 'Idempotent Customer');
    });
    expect(count).toBe(1);
  });

  // A real concurrent race (two submissions fired together) is at the
  // mercy of how fast the round trips happen to interleave, which makes
  // for a flaky test. Instead, this holds the exact lock
  // claim_units_for_date() would hold on the last free Unit (FOR UPDATE,
  // same row, same uncommitted transaction a genuine concurrent
  // submission would still be inside), proving the SKIP LOCKED path
  // itself refuses a submission that arrives while it is held, and that
  // the Unit is free again the moment the lock goes away.
  test('a concurrent hold on the last free Unit refuses a submission; releasing it frees the Unit again', async () => {
    const eventDate = '2029-01-07';
    await preClaim(ID.unit, eventDate); // leaves exactly one Unit (unitLeaf) free for this date

    const holder = await db.sql.reserve();
    await holder`begin`;
    await holder`select id from units where id = ${ID.unitLeaf} for update`;

    try {
      const result = await as(db.sql, 'anon', async (tx) => {
        await tx`savepoint before_submit`;
        const err = await errorOf(submit(tx, 'Racer', [{ catalog_item_id: ID.catalogItem, quantity: 1 }], eventDate));
        await tx`rollback to savepoint before_submit`;
        return { message: err.message, count: await bookingCount(tx, 'Racer') };
      });
      expect(result.message).toContain('Not enough available for that date');
      expect(result.count).toBe(0);
    } finally {
      await holder`rollback`;
      holder.release();
    }

    const afterRelease = await as(db.sql, 'anon', async (tx) => {
      await submit(tx, 'Racer Two', [{ catalog_item_id: ID.catalogItem, quantity: 1 }], eventDate);
      return bookingCount(tx, 'Racer Two');
    });
    expect(afterRelease).toBe(1);
  });

  // EXECUTE must reach anon/authenticated directly, not just through
  // submit_booking: it is SECURITY INVOKER, so a nested call still runs
  // under the original caller's own privileges, which must include
  // EXECUTE on whatever it calls. The function itself refuses any call
  // made outside submit_booking() (below).
  test('claim_units_for_date is SECURITY DEFINER with a fixed search_path, granted the same way submit_booking is', async () => {
    const [row] = await db.sql`
      select has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
             p.prosecdef as security_definer,
             p.proconfig as config
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'claim_units_for_date'`;
    expect(row).toEqual({ anon: true, authenticated: true, security_definer: true, config: ['search_path=""'] });
  });
});

describe('claim_units_for_date cannot be used to learn which Units are free (issue #58)', () => {
  const claimDirectly = (tx: Tx) =>
    tx`select * from public.claim_units_for_date(${ID.catalogItem}, '2029-02-01'::date, 2)`;

  const claimCount = (tx: Tx) =>
    asSuperuser(tx, async () => {
      const [row] = await tx`select count(*)::int as n from booking_item_units`;
      return row['n'] as number;
    });

  for (const actor of ACTORS) {
    test(`${actor} calling it directly is refused, learns no Unit id and claims nothing`, async () => {
      const result = await as(db.sql, actor, async (tx) => {
        const before = await claimCount(tx);
        await tx`savepoint before_call`;
        const err = (await errorOf(claimDirectly(tx))) as Error & { code?: string };
        await tx`rollback to savepoint before_call`;
        return { message: err.message, code: err.code, claimsAdded: (await claimCount(tx)) - before };
      });
      expect(result).toEqual({
        message: 'only submit_booking() may claim Units',
        code: '42501',
        claimsAdded: 0,
      });
    });
  }

  test('a direct call does not lock any Unit', async () => {
    const holder = await db.sql.reserve();
    try {
      await as(db.sql, 'anon', async (tx) => {
        await tx`savepoint before_call`;
        await errorOf(claimDirectly(tx));
        await holder`begin`;
        const locked = await holder`select id from units where catalog_item_id = ${ID.catalogItem} for update nowait`;
        await holder`rollback`;
        await tx`rollback to savepoint before_call`;
        expect(locked.length).toBe(2);
      });
    } finally {
      holder.release();
    }
  });
});

describe('public bookings start as pending', () => {
  const insertWithStatus = (status: string) => (tx: Tx) =>
    tx`insert into bookings (customer_name, customer_contact, event_date, status)
       values ('Web Customer', '+27444444444', '2027-06-06', ${status})`;

  test('the bookings.status column defaults to pending', async () => {
    const [row] = await db.sql`
      select column_default from information_schema.columns
      where table_schema = 'public' and table_name = 'bookings' and column_name = 'status'`;
    expect(row['column_default']).toBe(`'pending'::text`);
  });

  // Direct inserts are rejected for every non-Admin actor now, pending
  // status or not — only submit_booking() may create a Booking
  // (drizzle/0015).
  for (const actor of ['anon', 'nonstaff', 'accounting', 'writer'] as const) {
    test(`${actor} cannot insert a booking directly, even with status pending`, async () => {
      const err = await errorOf(as(db.sql, actor, insertWithStatus('pending')));
      expect(err.message).toContain('violates row-level security policy');
    });

    test(`${actor} cannot insert a booking with status confirmed`, async () => {
      const err = await errorOf(as(db.sql, actor, insertWithStatus('confirmed')));
      expect(err.message).toContain('violates row-level security policy');
    });
  }

  test('admin may insert a booking with any status', async () => {
    await as(db.sql, 'admin', insertWithStatus('confirmed'));
  });
});

describe('public inquiries start as new', () => {
  const insertWithStatus = (status: string) => (tx: Tx) =>
    tx`insert into inquiries (customer_name, customer_contact, event_date, status)
       values ('Web Customer', '+27444444444', '2027-06-06', ${status})`;

  test('the inquiries.status column defaults to new', async () => {
    const [row] = await db.sql`
      select column_default from information_schema.columns
      where table_schema = 'public' and table_name = 'inquiries' and column_name = 'status'`;
    expect(row['column_default']).toBe(`'new'::inquiry_status`);
  });

  for (const actor of ['anon', 'nonstaff', 'accounting', 'writer'] as const) {
    test(`${actor} may insert an inquiry with status new`, async () => {
      await as(db.sql, actor, insertWithStatus('new'));
    });

    test(`${actor} cannot insert an inquiry with status replied`, async () => {
      const err = await errorOf(as(db.sql, actor, insertWithStatus('replied')));
      expect(err.message).toContain('violates row-level security policy');
    });
  }

  test('admin may insert an inquiry with any status', async () => {
    await as(db.sql, 'admin', insertWithStatus('closed'));
  });

  test('admin may change an inquiry status', async () => {
    const status = await as(db.sql, 'admin', async (tx) => {
      await tx`update inquiries set status = 'replied' where id = ${ID.inquiry}`;
      const [row] = await tx`select status from inquiries where id = ${ID.inquiry}`;
      return row['status'];
    });
    expect(status).toBe('replied');
  });
});

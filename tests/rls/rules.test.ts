import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ID, as, asSuperuser, createTestDb, errorOf, type TestDb, type Tx } from './harness';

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
    expect(rows.length).toBe(16);
    expect(rows.filter((r) => !r['relrowsecurity']).map((r) => r['relname'])).toEqual([]);
  });

});

describe('table grants', () => {
  const TABLES = [
    'booking_items', 'bookings', 'catalog_items', 'content', 'delivery_zones', 'inquiries', 'invoices',
    'quotes', 'receipts', 'reviews', 'roles', 'settings', 'staff_accounts', 'staff_roles', 'units',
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
      content: ['SELECT'],
      delivery_zones: ['SELECT'],
      reviews: ['SELECT'],
      settings: ['SELECT'],
      bookings: ['INSERT'],
      booking_items: ['INSERT'],
      inquiries: ['INSERT'],
    });
  });

  test('anon holds no privilege at all on quotes, invoices, receipts, staff_accounts, staff_roles, roles', async () => {
    const [row] = await db.sql`
      select count(*)::int as n
      from unnest(${['quotes', 'invoices', 'receipts', 'staff_accounts', 'staff_roles', 'roles']}::text[]) as t(name)
      cross join unnest(${['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']}::text[]) as p(priv)
      where has_table_privilege('anon', 'public.' || t.name, p.priv)`;
    expect(row['n']).toBe(0);
  });

  test('authenticated holds exactly SELECT, INSERT, UPDATE on every table and SELECT on events_log', async () => {
    const expected = Object.fromEntries(TABLES.map((t) => [t, ['INSERT', 'SELECT', 'UPDATE']]));
    expect(await privileges('authenticated')).toEqual({ ...expected, events_log: ['SELECT'] });
  });

  test('service_role holds every privilege on every table and only SELECT on events_log', async () => {
    const all = ['DELETE', 'INSERT', 'MAINTAIN', 'REFERENCES', 'SELECT', 'TRIGGER', 'TRUNCATE', 'UPDATE'];
    const expected = Object.fromEntries(TABLES.map((t) => [t, all]));
    expect(await privileges('service_role')).toEqual({ ...expected, events_log: ['SELECT'] });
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

  test('marks an invoice paid and records a receipt', async () => {
    await as(db.sql, 'accounting', async (tx) => {
      const result = await tx`update invoices set status = 'paid' where id = ${ID.invoiceLeaf}`;
      expect(result.count).toBe(1);
      await tx`insert into receipts (invoice_id, paid_at, amount) values (${ID.invoiceLeaf}, now(), 400)`;
      const rows = await tx`select id from receipts where invoice_id = ${ID.invoiceLeaf}`;
      expect(rows.length).toBe(1);
    });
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
  test('inserts a booking without reading it back, as BookingService does', async () => {
    const count = await as(db.sql, 'anon', async (tx) => {
      await tx`insert into bookings (customer_name, customer_contact, event_date, delivery_zone_id)
               values ('Web Customer', '+27444444444', '2027-06-06', ${ID.zone})`;
      await tx.unsafe('reset role');
      const [row] = await tx`select count(*)::int as n from bookings where customer_name = 'Web Customer'`;
      return row['n'];
    });
    expect(count).toBe(1);
  });

  test('cannot read back the row it inserted (insert ... returning)', async () => {
    const err = await errorOf(
      as(
        db.sql,
        'anon',
        (tx) => tx`insert into bookings (customer_name, customer_contact, event_date)
                   values ('Web Customer', '+27444444444', '2027-06-06') returning id`,
      ),
    );
    expect(err.message).toContain('permission denied for table bookings');
  });

  test('inserts a booking with a client-generated id, then its items', async () => {
    const bookingId = crypto.randomUUID();
    const items = await as(db.sql, 'anon', async (tx) => {
      await tx`insert into bookings (id, customer_name, customer_contact, event_date)
               values (${bookingId}, 'Web Customer', '+27444444444', '2027-06-06')`;
      await tx`insert into booking_items (booking_id, catalog_item_id, quantity) values (${bookingId}, ${ID.catalogItem}, 2)`;
      await tx.unsafe('reset role');
      return (await tx`select catalog_item_id, quantity from booking_items where booking_id = ${bookingId}`).map((r) => [
        r['catalog_item_id'],
        r['quantity'],
      ]);
    });
    expect(items).toEqual([[ID.catalogItem, 2]]);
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
  const submit = (tx: Tx, name: string, items: unknown, email: string | null = null) =>
    tx`select public.submit_booking(
         customer_name => ${name},
         customer_contact => '+27555555555',
         customer_email => ${email},
         event_date => '2027-08-08',
         delivery_zone_id => ${ID.zone},
         items => ${JSON.stringify(items)}::jsonb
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

  for (const actor of ['anon', 'nonstaff', 'accounting', 'writer'] as const) {
    test(`${actor} may insert a booking with status pending`, async () => {
      await as(db.sql, actor, insertWithStatus('pending'));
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

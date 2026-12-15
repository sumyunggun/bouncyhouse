import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ID, as, createTestDb, errorOf, type TestDb } from './harness';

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
    expect(rows.length).toBe(14);
    expect(rows.filter((r) => !r['relrowsecurity']).map((r) => r['relname'])).toEqual([]);
  });

  test('anon and authenticated hold Supabase default table grants, so RLS is the only gate', async () => {
    const [row] = await db.sql`
      select has_table_privilege('anon', 'public.bookings', 'select') as anon_select,
             has_table_privilege('authenticated', 'public.quotes', 'delete') as auth_delete`;
    expect(row).toEqual({ anon_select: true, auth_delete: true });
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
    expect(err.message).toContain('violates row-level security policy');
  });

  test('anon cannot approve a review', async () => {
    const result = await as(db.sql, 'anon', (tx) => tx`update reviews set status = 'approved' where id = ${ID.reviewPending}`);
    expect(result.count).toBe(0);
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
    const result = await as(db.sql, 'writer', (tx) => tx`delete from reviews where id = ${ID.reviewPending}`);
    expect(result.count).toBe(0);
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
      const result = await tx`delete from staff_roles where staff_account_id = ${ID.staffLeaf} and role = 'accounting'`;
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
    expect(err.message).toContain('violates row-level security policy');
  });

  test('inserts a booking with a client-generated id, then its items', async () => {
    const bookingId = crypto.randomUUID();
    const items = await as(db.sql, 'anon', async (tx) => {
      await tx`insert into bookings (id, customer_name, customer_contact, event_date)
               values (${bookingId}, 'Web Customer', '+27444444444', '2027-06-06')`;
      await tx`insert into booking_items (booking_id, unit_id) values (${bookingId}, ${ID.unitLeaf})`;
      await tx.unsafe('reset role');
      return (await tx`select unit_id from booking_items where booking_id = ${bookingId}`).map((r) => r['unit_id']);
    });
    expect(items).toEqual([ID.unitLeaf]);
  });

  test('inserts an inquiry but cannot read inquiries', async () => {
    const visible = await as(db.sql, 'anon', async (tx) => {
      await tx`insert into inquiries (customer_name, customer_contact, event_date) values ('P', '+27', '2027-07-07')`;
      return (await tx`select id from inquiries`).length;
    });
    expect(visible).toBe(0);
  });

  test('cannot read, change or delete existing bookings', async () => {
    await as(db.sql, 'anon', async (tx) => {
      expect((await tx`select id from bookings`).length).toBe(0);
      expect((await tx`select id from booking_items`).length).toBe(0);
      expect((await tx`update bookings set customer_contact = 'x'`).count).toBe(0);
      expect((await tx`delete from booking_items`).count).toBe(0);
    });
  });
});

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ACTORS, ID, as, createTestDb, errorOf, type Actor, type TestDb, type Tx } from './harness';

// Table x actor access matrix (docs/spec.md §2 RLS, owner-approved rules).
// Every cell is asserted, allowed and denied alike:
//   select  all = every row, filtered = some rows, none = 0 rows
//   insert  allowed = succeeds, denied = raises an RLS violation
//   update/delete  allowed = 1 row affected, denied = 0 rows affected
//   denied by grant = anon lacks the table privilege, so the statement
//   raises "permission denied" before RLS runs

type Visibility = 'all' | 'filtered' | 'none';

interface TableRules {
  select: Record<Actor, Visibility>;
  insert: Actor[];
  update: Actor[];
  delete: Actor[];
  doInsert: (tx: Tx) => Promise<unknown>;
  doUpdate: (tx: Tx) => Promise<{ count: number }>;
  doDelete: (tx: Tx) => Promise<{ count: number }>;
}

const everyone = (v: Visibility): Record<Actor, Visibility> => ({
  anon: v,
  nonstaff: v,
  admin: v,
  writer: v,
  accounting: v,
  multi: v,
});

const PUBLIC_INSERT: Actor[] = [...ACTORS];
const ADMIN: Actor[] = ['admin'];
const CONTENT_STAFF: Actor[] = ['admin', 'writer', 'multi'];
const MONEY_STAFF: Actor[] = ['admin', 'accounting', 'multi'];

const RULES: Record<string, TableRules> = {
  catalog_items: {
    select: everyone('all'),
    insert: ADMIN,
    update: ADMIN,
    delete: ADMIN,
    doInsert: (tx) => tx`insert into catalog_items (name, price, kind) values ('Tent', 1, 'equipment')`,
    doUpdate: (tx) => tx`update catalog_items set name = name where id = ${ID.catalogItemLeaf}`,
    doDelete: (tx) => tx`delete from catalog_items where id = ${ID.catalogItemLeaf}`,
  },
  units: {
    select: everyone('all'),
    insert: ADMIN,
    update: ADMIN,
    delete: ADMIN,
    doInsert: (tx) => tx`insert into units (catalog_item_id, label) values (${ID.catalogItem}, 'Castle 3')`,
    doUpdate: (tx) => tx`update units set label = label where id = ${ID.unitLeaf}`,
    doDelete: (tx) => tx`delete from units where id = ${ID.unitLeaf}`,
  },
  delivery_zones: {
    select: everyone('all'),
    insert: ADMIN,
    update: ADMIN,
    delete: ADMIN,
    doInsert: (tx) => tx`insert into delivery_zones (name) values ('Far')`,
    doUpdate: (tx) => tx`update delivery_zones set name = name where id = ${ID.zoneLeaf}`,
    doDelete: (tx) => tx`delete from delivery_zones where id = ${ID.zoneLeaf}`,
  },
  content: {
    select: everyone('all'),
    insert: CONTENT_STAFF,
    update: CONTENT_STAFF,
    delete: CONTENT_STAFF,
    doInsert: (tx) => tx`insert into content (section_key, value) values ('faq', 'text')`,
    doUpdate: (tx) => tx`update content set value = value where id = ${ID.content}`,
    doDelete: (tx) => tx`delete from content where id = ${ID.content}`,
  },
  settings: {
    select: { ...everyone('filtered'), admin: 'all' },
    insert: ADMIN,
    update: ADMIN,
    delete: ADMIN,
    doInsert: (tx) => tx`insert into settings (key, value) values ('new_key', 'v')`,
    doUpdate: (tx) => tx`update settings set value = value where id = ${ID.settingWhatsapp}`,
    doDelete: (tx) => tx`delete from settings where id = ${ID.settingWhatsapp}`,
  },
  reviews: {
    select: { ...everyone('filtered'), admin: 'all', writer: 'all', multi: 'all' },
    insert: ADMIN,
    update: CONTENT_STAFF,
    delete: ADMIN,
    doInsert: (tx) => tx`insert into reviews (booking_id, text) values (${ID.booking}, 'Nice')`,
    doUpdate: (tx) => tx`update reviews set status = 'approved' where id = ${ID.reviewPending}`,
    doDelete: (tx) => tx`delete from reviews where id = ${ID.reviewRejected}`,
  },
  bookings: {
    select: { ...everyone('none'), admin: 'all', accounting: 'all', multi: 'all' },
    insert: PUBLIC_INSERT,
    update: ADMIN,
    delete: ADMIN,
    doInsert: (tx) =>
      tx`insert into bookings (customer_name, customer_contact, event_date) values ('New', '+27000', '2027-05-05')`,
    doUpdate: (tx) => tx`update bookings set status = status where id = ${ID.bookingLeaf}`,
    doDelete: (tx) => tx`delete from bookings where id = ${ID.bookingLeaf}`,
  },
  booking_items: {
    select: { ...everyone('none'), admin: 'all', accounting: 'all', multi: 'all' },
    insert: PUBLIC_INSERT,
    update: ADMIN,
    delete: ADMIN,
    doInsert: (tx) => tx`insert into booking_items (booking_id, unit_id) values (${ID.booking}, ${ID.unitLeaf})`,
    doUpdate: (tx) => tx`update booking_items set unit_id = unit_id where id = ${ID.bookingItem}`,
    doDelete: (tx) => tx`delete from booking_items where id = ${ID.bookingItem}`,
  },
  inquiries: {
    select: { ...everyone('none'), admin: 'all' },
    insert: PUBLIC_INSERT,
    update: ADMIN,
    delete: ADMIN,
    doInsert: (tx) =>
      tx`insert into inquiries (customer_name, customer_contact, event_date) values ('New', '+27000', '2027-05-05')`,
    doUpdate: (tx) => tx`update inquiries set note = note where id = ${ID.inquiry}`,
    doDelete: (tx) => tx`delete from inquiries where id = ${ID.inquiry}`,
  },
  quotes: {
    select: { ...everyone('none'), admin: 'all', accounting: 'all', multi: 'all' },
    insert: MONEY_STAFF,
    update: MONEY_STAFF,
    delete: MONEY_STAFF,
    doInsert: (tx) => tx`insert into quotes (customer_name, amount) values ('New', 100)`,
    doUpdate: (tx) => tx`update quotes set status = status where id = ${ID.quote}`,
    doDelete: (tx) => tx`delete from quotes where id = ${ID.quote}`,
  },
  invoices: {
    select: { ...everyone('none'), admin: 'all', accounting: 'all', multi: 'all' },
    insert: MONEY_STAFF,
    update: MONEY_STAFF,
    delete: MONEY_STAFF,
    doInsert: (tx) => tx`insert into invoices (booking_id, amount, kind) values (${ID.booking}, 10, 'full')`,
    doUpdate: (tx) => tx`update invoices set status = 'paid' where id = ${ID.invoiceLeaf}`,
    doDelete: (tx) => tx`delete from invoices where id = ${ID.invoiceLeaf}`,
  },
  receipts: {
    select: { ...everyone('none'), admin: 'all', accounting: 'all', multi: 'all' },
    insert: MONEY_STAFF,
    update: MONEY_STAFF,
    delete: MONEY_STAFF,
    doInsert: (tx) => tx`insert into receipts (invoice_id, paid_at, amount) values (${ID.invoice}, now(), 1)`,
    doUpdate: (tx) => tx`update receipts set amount = amount where id = ${ID.receipt}`,
    doDelete: (tx) => tx`delete from receipts where id = ${ID.receipt}`,
  },
  staff_accounts: {
    select: { anon: 'none', nonstaff: 'none', admin: 'all', writer: 'filtered', accounting: 'filtered', multi: 'filtered' },
    insert: ADMIN,
    update: ADMIN,
    delete: ADMIN,
    doInsert: (tx) => tx`insert into staff_accounts (id, email) values (gen_random_uuid(), 'new@example.test')`,
    doUpdate: (tx) => tx`update staff_accounts set email = email where id = ${ID.staffLeaf}`,
    doDelete: (tx) => tx`delete from staff_accounts where id = ${ID.staffLeaf}`,
  },
  staff_roles: {
    select: { anon: 'none', nonstaff: 'none', admin: 'all', writer: 'filtered', accounting: 'filtered', multi: 'filtered' },
    insert: ADMIN,
    update: ADMIN,
    delete: ADMIN,
    doInsert: (tx) => tx`insert into staff_roles (staff_account_id, role) values (${ID.staffLeaf}, 'admin')`,
    doUpdate: (tx) =>
      tx`update staff_roles set role = role where staff_account_id = ${ID.multi} and role = 'accounting'`,
    doDelete: (tx) => tx`delete from staff_roles where staff_account_id = ${ID.multi} and role = 'accounting'`,
  },
};

let db: TestDb;
const totals: Record<string, number> = {};

beforeAll(async () => {
  db = await createTestDb();
  for (const table of Object.keys(RULES)) {
    const [row] = await db.sql`select count(*)::int as n from ${db.sql(table)}`;
    totals[table] = row['n'];
  }
});

afterAll(async () => {
  await db?.drop();
});

test('the matrix covers every table in public', async () => {
  const rows = await db.sql`select tablename from pg_tables where schemaname = 'public' order by tablename`;
  expect(rows.map((r) => r['tablename'])).toEqual(Object.keys(RULES).sort());
});

type Operation = 'select' | 'insert' | 'update' | 'delete';

// anon's table privileges (drizzle/0003_table_grants.sql). Without the
// privilege Postgres rejects the statement before RLS is consulted.
const ANON_GRANTS: Record<string, Operation[]> = {
  catalog_items: ['select'],
  units: ['select'],
  content: ['select'],
  delivery_zones: ['select'],
  reviews: ['select'],
  settings: ['select'],
  bookings: ['insert'],
  booking_items: ['insert'],
  inquiries: ['insert'],
};

const lacksGrant = (actor: Actor, table: string, op: Operation) =>
  actor === 'anon' && !(ANON_GRANTS[table] ?? []).includes(op);

const NO_GRANT = 'permission denied for table';
const NO_POLICY = 'violates row-level security policy';

test('anon grants cover only tables in the matrix', () => {
  for (const table of Object.keys(ANON_GRANTS)) expect(Object.keys(RULES)).toContain(table);
});

for (const [table, rules] of Object.entries(RULES)) {
  describe(table, () => {
    for (const actor of ACTORS) {
      const visibility = rules.select[actor];
      if (lacksGrant(actor, table, 'select')) {
        test(`${actor} select: denied by grant`, async () => {
          const err = await errorOf(as(db.sql, actor, (tx) => tx`select count(*) from ${tx(table)}`));
          expect(err.message).toContain(NO_GRANT);
        });
      } else {
        test(`${actor} select: ${visibility}`, async () => {
          const visible = await as(db.sql, actor, async (tx) => {
            const [row] = await tx`select count(*)::int as n from ${tx(table)}`;
            return row['n'] as number;
          });
          const total = totals[table];
          expect(total).toBeGreaterThan(0);
          if (visibility === 'all') expect(visible).toBe(total);
          if (visibility === 'none') expect(visible).toBe(0);
          if (visibility === 'filtered') {
            expect(visible).toBeGreaterThan(0);
            expect(visible).toBeLessThan(total);
          }
        });
      }

      const canInsert = rules.insert.includes(actor);
      if (lacksGrant(actor, table, 'insert')) {
        test(`${actor} insert: denied by grant`, async () => {
          const err = await errorOf(as(db.sql, actor, rules.doInsert));
          expect(err.message).toContain(NO_GRANT);
        });
      } else {
        test(`${actor} insert: ${canInsert ? 'allowed' : 'denied'}`, async () => {
          if (canInsert) {
            await as(db.sql, actor, rules.doInsert);
          } else {
            const err = await errorOf(as(db.sql, actor, rules.doInsert));
            expect(err.message).toContain(NO_POLICY);
          }
        });
      }

      for (const op of ['update', 'delete'] as const) {
        const run = op === 'update' ? rules.doUpdate : rules.doDelete;
        const allowed = rules[op].includes(actor);
        if (lacksGrant(actor, table, op)) {
          test(`${actor} ${op}: denied by grant`, async () => {
            const err = await errorOf(as(db.sql, actor, run));
            expect(err.message).toContain(NO_GRANT);
          });
        } else {
          test(`${actor} ${op}: ${allowed ? 'allowed' : 'denied'}`, async () => {
            const result = await as(db.sql, actor, run);
            expect(result.count).toBe(allowed ? 1 : 0);
          });
        }
      }
    }
  });
}

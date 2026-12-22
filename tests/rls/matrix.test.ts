import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ACTORS, ID, as, asSuperuser, createTestDb, errorOf, type Actor, type TestDb, type Tx } from './harness';

// Table x actor access matrix (docs/spec.md §2 RLS, owner-approved rules).
// Every cell is asserted, allowed and denied alike:
//   select  all = every row, filtered = some rows, none = 0 rows
//   insert  allowed = succeeds, denied = raises an RLS violation
//   update  allowed = 1 row affected, denied = 0 rows affected
//   manage  the actors who see inactive rows and may deactivate and
//     reactivate them: Admin everywhere, and the Role that manages the
//     table (Content Writer on content, Accounting on quotes, invoices,
//     receipts)
//   deactivate  allowed = 1 row set inactive; denied = 0 rows affected, or
//     an RLS violation for a Role that may update active rows but not
//     make them inactive
//   reactivate  the row is deactivated first; allowed = 1 row set active,
//     denied = 0 rows affected (the actor cannot see the inactive row)
//   inactive rows  every row deactivated first (but Admin's own staff
//     rows): managers still see all of them, everyone else sees none
//   delete  no API role holds DELETE: rows are deactivated instead
//   denied by grant = the role lacks the table privilege, so the
//   statement raises "permission denied" before RLS runs

type Visibility = 'all' | 'filtered' | 'none';

interface TableRules {
  select: Record<Actor, Visibility>;
  insert: Actor[];
  update: Actor[];
  doInsert: (tx: Tx) => Promise<unknown>;
  doUpdate: (tx: Tx) => Promise<{ count: number }>;
  doDelete: (tx: Tx) => Promise<{ count: number }>;
  // Defaults to Admin alone.
  manage?: Actor[];
  // Sets is_active on one row. Absent for events_log, the one table
  // without is_active.
  setActive?: (tx: Tx, isActive: boolean) => Promise<{ count: number }>;
  // Deactivates every row, run as the superuser. Defaults to the whole
  // table; the staff tables keep Admin's own rows, without which Admin
  // would hold no Role, and roles keeps the admin Role, which cannot be
  // deactivated.
  deactivateAll?: (tx: Tx) => Promise<unknown>;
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
    doInsert: (tx) => tx`insert into catalog_items (name, price, kind) values ('Tent', 1, 'equipment')`,
    doUpdate: (tx) => tx`update catalog_items set name = name where id = ${ID.catalogItemLeaf}`,
    doDelete: (tx) => tx`delete from catalog_items where id = ${ID.catalogItemLeaf}`,
    setActive: (tx, isActive) => tx`update catalog_items set is_active = ${isActive} where id = ${ID.catalogItemLeaf}`,
  },
  units: {
    select: everyone('all'),
    insert: ADMIN,
    update: ADMIN,
    doInsert: (tx) => tx`insert into units (catalog_item_id, label) values (${ID.catalogItem}, 'Castle 3')`,
    doUpdate: (tx) => tx`update units set label = label where id = ${ID.unitLeaf}`,
    doDelete: (tx) => tx`delete from units where id = ${ID.unitLeaf}`,
    setActive: (tx, isActive) => tx`update units set is_active = ${isActive} where id = ${ID.unitLeaf}`,
  },
  promotions: {
    // The public and non-Admin staff read only live Promotions: active
    // and inside their window (tests/rls/promotions.test.ts).
    select: { ...everyone('filtered'), admin: 'all' },
    insert: ADMIN,
    update: ADMIN,
    doInsert: (tx) =>
      tx`insert into promotions (name, percent_off, starts_at, ends_at) values ('New', 5, now(), now() + interval '1 day')`,
    doUpdate: (tx) => tx`update promotions set name = name where id = ${ID.promotionLive}`,
    doDelete: (tx) => tx`delete from promotions where id = ${ID.promotionLive}`,
    setActive: (tx, isActive) => tx`update promotions set is_active = ${isActive} where id = ${ID.promotionLive}`,
  },
  promotion_items: {
    // Links of live Promotions only, as promotions.
    select: { ...everyone('filtered'), admin: 'all' },
    insert: ADMIN,
    update: ADMIN,
    doInsert: (tx) =>
      tx`insert into promotion_items (promotion_id, catalog_item_id) values (${ID.promotionLive}, ${ID.catalogItem})`,
    doUpdate: (tx) => tx`update promotion_items set catalog_item_id = catalog_item_id where id = ${ID.promotionItemLive}`,
    doDelete: (tx) => tx`delete from promotion_items where id = ${ID.promotionItemLive}`,
    setActive: (tx, isActive) => tx`update promotion_items set is_active = ${isActive} where id = ${ID.promotionItemLive}`,
  },
  delivery_zones: {
    select: everyone('all'),
    insert: ADMIN,
    update: ADMIN,
    doInsert: (tx) => tx`insert into delivery_zones (name) values ('Far')`,
    doUpdate: (tx) => tx`update delivery_zones set name = name where id = ${ID.zoneLeaf}`,
    doDelete: (tx) => tx`delete from delivery_zones where id = ${ID.zoneLeaf}`,
    setActive: (tx, isActive) => tx`update delivery_zones set is_active = ${isActive} where id = ${ID.zoneLeaf}`,
  },
  content: {
    manage: CONTENT_STAFF,
    select: everyone('all'),
    insert: CONTENT_STAFF,
    update: CONTENT_STAFF,
    doInsert: (tx) => tx`insert into content (section_key, value) values ('faq', 'text')`,
    doUpdate: (tx) => tx`update content set value = value where id = ${ID.content}`,
    doDelete: (tx) => tx`delete from content where id = ${ID.content}`,
    setActive: (tx, isActive) => tx`update content set is_active = ${isActive} where id = ${ID.content}`,
  },
  settings: {
    select: { ...everyone('filtered'), admin: 'all' },
    insert: ADMIN,
    update: ADMIN,
    doInsert: (tx) => tx`insert into settings (key, value) values ('new_key', 'v')`,
    doUpdate: (tx) => tx`update settings set value = value where id = ${ID.settingWhatsapp}`,
    doDelete: (tx) => tx`delete from settings where id = ${ID.settingWhatsapp}`,
    setActive: (tx, isActive) => tx`update settings set is_active = ${isActive} where id = ${ID.settingWhatsapp}`,
  },
  reviews: {
    select: { ...everyone('filtered'), admin: 'all', writer: 'all', multi: 'all' },
    insert: ADMIN,
    update: CONTENT_STAFF,
    doInsert: (tx) => tx`insert into reviews (booking_id, text) values (${ID.booking}, 'Nice')`,
    doUpdate: (tx) => tx`update reviews set status = 'approved' where id = ${ID.reviewPending}`,
    doDelete: (tx) => tx`delete from reviews where id = ${ID.reviewRejected}`,
    setActive: (tx, isActive) => tx`update reviews set is_active = ${isActive} where id = ${ID.reviewRejected}`,
  },
  bookings: {
    // Only submit_booking() may create a Booking now (drizzle/0015): a
    // direct insert is denied for everyone but Admin, pending or not.
    select: { ...everyone('none'), admin: 'all', accounting: 'all', multi: 'all' },
    insert: ADMIN,
    update: ADMIN,
    doInsert: (tx) =>
      tx`insert into bookings (customer_name, customer_contact, event_date) values ('New', '+27000', '2027-05-05')`,
    doUpdate: (tx) => tx`update bookings set status = status where id = ${ID.bookingLeaf}`,
    doDelete: (tx) => tx`delete from bookings where id = ${ID.bookingLeaf}`,
    setActive: (tx, isActive) => tx`update bookings set is_active = ${isActive} where id = ${ID.bookingLeaf}`,
  },
  booking_items: {
    // Same as bookings: only submit_booking() may create one now.
    select: { ...everyone('none'), admin: 'all', accounting: 'all', multi: 'all' },
    insert: ADMIN,
    update: ADMIN,
    doInsert: (tx) => tx`insert into booking_items (booking_id, catalog_item_id, quantity) values (${ID.booking}, ${ID.catalogItem}, 1)`,
    doUpdate: (tx) => tx`update booking_items set unit_id = unit_id where id = ${ID.bookingItem}`,
    doDelete: (tx) => tx`delete from booking_items where id = ${ID.bookingItem}`,
    setActive: (tx, isActive) => tx`update booking_items set is_active = ${isActive} where id = ${ID.bookingItem}`,
  },
  booking_item_units: {
    // Same as bookings/booking_items: only submit_booking() may create
    // one (issue #36).
    select: { ...everyone('none'), admin: 'all', accounting: 'all', multi: 'all' },
    insert: ADMIN,
    update: ADMIN,
    doInsert: (tx) =>
      tx`insert into booking_item_units (booking_item_id, unit_id, event_date) values (${ID.bookingItem}, ${ID.unitLeaf}, '2029-06-01')`,
    doUpdate: (tx) => tx`update booking_item_units set unit_id = unit_id where id = ${ID.bookingItemUnit}`,
    doDelete: (tx) => tx`delete from booking_item_units where id = ${ID.bookingItemUnit}`,
    setActive: (tx, isActive) => tx`update booking_item_units set is_active = ${isActive} where id = ${ID.bookingItemUnit}`,
  },
  inquiries: {
    select: { ...everyone('none'), admin: 'all' },
    insert: PUBLIC_INSERT,
    update: ADMIN,
    doInsert: (tx) =>
      tx`insert into inquiries (customer_name, customer_contact, event_date) values ('New', '+27000', '2027-05-05')`,
    doUpdate: (tx) => tx`update inquiries set note = note where id = ${ID.inquiry}`,
    doDelete: (tx) => tx`delete from inquiries where id = ${ID.inquiry}`,
    setActive: (tx, isActive) => tx`update inquiries set is_active = ${isActive} where id = ${ID.inquiry}`,
  },
  quotes: {
    manage: MONEY_STAFF,
    select: { ...everyone('none'), admin: 'all', accounting: 'all', multi: 'all' },
    insert: MONEY_STAFF,
    update: MONEY_STAFF,
    doInsert: (tx) => tx`insert into quotes (customer_name, amount) values ('New', 100)`,
    doUpdate: (tx) => tx`update quotes set status = status where id = ${ID.quote}`,
    doDelete: (tx) => tx`delete from quotes where id = ${ID.quote}`,
    setActive: (tx, isActive) => tx`update quotes set is_active = ${isActive} where id = ${ID.quote}`,
  },
  invoices: {
    manage: MONEY_STAFF,
    select: { ...everyone('none'), admin: 'all', accounting: 'all', multi: 'all' },
    insert: MONEY_STAFF,
    update: MONEY_STAFF,
    doInsert: (tx) => tx`insert into invoices (booking_id, amount, kind) values (${ID.booking}, 10, 'full')`,
    doUpdate: (tx) => tx`update invoices set amount = amount where id = ${ID.invoiceLeaf}`,
    doDelete: (tx) => tx`delete from invoices where id = ${ID.invoiceLeaf}`,
    setActive: (tx, isActive) => tx`update invoices set is_active = ${isActive} where id = ${ID.invoiceLeaf}`,
    // Only an unpaid Invoice can be deactivated (invoices_only_unpaid_deactivated).
    deactivateAll: (tx) => tx`update invoices set is_active = false where status = 'unpaid'`,
  },
  receipts: {
    manage: MONEY_STAFF,
    select: { ...everyone('none'), admin: 'all', accounting: 'all', multi: 'all' },
    insert: MONEY_STAFF,
    update: MONEY_STAFF,
    // A Receipt goes with its Invoice being paid, in the same transaction.
    doInsert: async (tx) => {
      await tx`update invoices set status = 'paid' where id = ${ID.invoiceLeaf}`;
      return tx`insert into receipts (invoice_id, paid_at, amount) values (${ID.invoiceLeaf}, now(), 400)`;
    },
    doUpdate: (tx) => tx`update receipts set amount = amount where id = ${ID.receipt}`,
    doDelete: (tx) => tx`delete from receipts where id = ${ID.receipt}`,
    // No setActive: a Receipt is never deactivated (receipts_always_active);
    // tests/rls/money.test.ts asserts that.
  },
  staff_accounts: {
    select: { anon: 'none', nonstaff: 'none', admin: 'all', writer: 'filtered', accounting: 'filtered', multi: 'filtered' },
    insert: ADMIN,
    update: ADMIN,
    doInsert: (tx) => tx`insert into staff_accounts (id, email) values (gen_random_uuid(), 'new@example.test')`,
    doUpdate: (tx) => tx`update staff_accounts set email = email where id = ${ID.staffLeaf}`,
    doDelete: (tx) => tx`delete from staff_accounts where id = ${ID.staffLeaf}`,
    setActive: (tx, isActive) => tx`update staff_accounts set is_active = ${isActive} where id = ${ID.staffLeaf}`,
    deactivateAll: (tx) => tx`update staff_accounts set is_active = false where id <> ${ID.admin}`,
  },
  staff_roles: {
    select: { anon: 'none', nonstaff: 'none', admin: 'all', writer: 'filtered', accounting: 'filtered', multi: 'filtered' },
    insert: ADMIN,
    update: ADMIN,
    doInsert: (tx) => tx`insert into staff_roles (staff_account_id, role) values (${ID.staffLeaf}, 'admin')`,
    doUpdate: (tx) =>
      tx`update staff_roles set role = role where staff_account_id = ${ID.multi} and role = 'accounting'`,
    doDelete: (tx) => tx`delete from staff_roles where staff_account_id = ${ID.multi} and role = 'accounting'`,
    setActive: (tx, isActive) => tx`update staff_roles set is_active = ${isActive} where staff_account_id = ${ID.multi} and role = 'accounting'`,
    deactivateAll: (tx) => tx`update staff_roles set is_active = false where staff_account_id <> ${ID.admin}`,
  },
  roles: {
    select: { ...everyone('all'), anon: 'none', nonstaff: 'none' },
    insert: ADMIN,
    update: ADMIN,
    // Every Role is already listed, so the superuser first frees one.
    doInsert: async (tx) => {
      await asSuperuser(tx, async () => {
        await tx`delete from staff_roles where role = 'accounting'`;
        await tx`delete from roles where key = 'accounting'`;
      });
      return tx`insert into roles (key, name, description) values ('accounting', 'Accounting', 'Money')`;
    },
    doUpdate: (tx) => tx`update roles set description = description where key = 'accounting'`,
    doDelete: (tx) => tx`delete from roles where key = 'accounting'`,
    setActive: (tx, isActive) => tx`update roles set is_active = ${isActive} where key = 'accounting'`,
    deactivateAll: (tx) => tx`update roles set is_active = false where key <> 'admin'`,
  },
  email_outbox: {
    // Customer personal data: Admin reads it, nobody else sees it, and only
    // the sender (the database owner) and submit_booking(), through
    // queue_booking_confirmation(), write it (tests/rls/email-outbox.test.ts).
    // No setActive: no API role may update a row.
    select: { ...everyone('none'), admin: 'all' },
    insert: [],
    update: [],
    doInsert: (tx) =>
      tx`insert into email_outbox (template, idempotency_key, to_address, payload) values ('booking_confirmation', 'matrix', 'a@example.test', '{}')`,
    doUpdate: (tx) => tx`update email_outbox set to_address = to_address where id = ${ID.emailOutbox}`,
    doDelete: (tx) => tx`delete from email_outbox where id = ${ID.emailOutbox}`,
  },
  review_requests: {
    // Holds only token hashes, but nobody outside Admin needs to see which
    // Bookings were asked for a Review. Only the database owner writes it,
    // through queue_review_requests() and submit_review()
    // (tests/rls/review-link.test.ts). No setActive: no API role may
    // update a row.
    select: { ...everyone('none'), admin: 'all' },
    insert: [],
    update: [],
    doInsert: (tx) =>
      tx`insert into review_requests (booking_id, token_hash, expires_at) values (${ID.booking}, repeat('a', 64), now())`,
    doUpdate: (tx) => tx`update review_requests set used_at = now() where id = ${ID.reviewRequest}`,
    doDelete: (tx) => tx`delete from review_requests where id = ${ID.reviewRequest}`,
  },
  events_log: {
    select: { ...everyone('none'), admin: 'all' },
    insert: [],
    update: [],
    doInsert: (tx) =>
      tx`insert into events_log (table_name, row_id, action, changes) values ('content', '{}', 'insert', '{}')`,
    doUpdate: (tx) => tx`update events_log set changes = '{}' where id = (select min(id) from events_log)`,
    doDelete: (tx) => tx`delete from events_log where id = (select min(id) from events_log)`,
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

// anon's table privileges (drizzle/0003_table_grants.sql,
// drizzle/0006_audit_triggers.sql). Without the privilege Postgres rejects
// the statement before RLS is consulted.
const ANON_GRANTS: Record<string, Operation[]> = {
  catalog_items: ['select'],
  units: ['select'],
  promotions: ['select'],
  promotion_items: ['select'],
  content: ['select'],
  delivery_zones: ['select'],
  reviews: ['select'],
  settings: ['select'],
  bookings: ['insert'],
  booking_items: ['insert'],
  booking_item_units: ['insert'],
  inquiries: ['insert'],
};

// authenticated may select, insert and update every table but events_log,
// email_outbox and review_requests, which it may only read. Nobody may
// delete.
const READ_ONLY_TABLES = ['events_log', 'email_outbox', 'review_requests'];
const authenticatedGrants = (table: string): Operation[] =>
  READ_ONLY_TABLES.includes(table) ? ['select'] : ['select', 'insert', 'update'];

const lacksGrant = (actor: Actor, table: string, op: Operation) =>
  !(actor === 'anon' ? (ANON_GRANTS[table] ?? []) : authenticatedGrants(table)).includes(op);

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

      if (lacksGrant(actor, table, 'update')) {
        test(`${actor} update: denied by grant`, async () => {
          const err = await errorOf(as(db.sql, actor, rules.doUpdate));
          expect(err.message).toContain(NO_GRANT);
        });
      } else {
        const allowed = rules.update.includes(actor);
        test(`${actor} update: ${allowed ? 'allowed' : 'denied'}`, async () => {
          const result = await as(db.sql, actor, rules.doUpdate);
          expect(result.count).toBe(allowed ? 1 : 0);
        });
      }

      test(`${actor} delete: denied by grant`, async () => {
        const err = await errorOf(as(db.sql, actor, rules.doDelete));
        expect(err.message).toContain(NO_GRANT);
      });

      const setActive = rules.setActive;
      if (setActive) {
        const manages = (rules.manage ?? ADMIN).includes(actor);
        const deactivate = (tx: Tx) => setActive(tx, false);
        const reactivate = (tx: Tx) => setActive(tx, true);
        if (lacksGrant(actor, table, 'update')) {
          test(`${actor} deactivate: denied by grant`, async () => {
            const err = await errorOf(as(db.sql, actor, deactivate));
            expect(err.message).toContain(NO_GRANT);
          });
          test(`${actor} reactivate: denied by grant`, async () => {
            const err = await errorOf(as(db.sql, actor, reactivate));
            expect(err.message).toContain(NO_GRANT);
          });
        } else {
          if (manages) {
            test(`${actor} deactivate: allowed`, async () => {
              const result = await as(db.sql, actor, deactivate);
              expect(result.count).toBe(1);
            });
          } else if (rules.update.includes(actor)) {
            test(`${actor} deactivate: denied by policy`, async () => {
              const err = await errorOf(as(db.sql, actor, deactivate));
              expect(err.message).toContain(NO_POLICY);
            });
          } else {
            test(`${actor} deactivate: denied`, async () => {
              const result = await as(db.sql, actor, deactivate);
              expect(result.count).toBe(0);
            });
          }
          test(`${actor} reactivate: ${manages ? 'allowed' : 'denied'}`, async () => {
            const result = await as(db.sql, actor, async (tx) => {
              await asSuperuser(tx, () => deactivate(tx));
              return reactivate(tx);
            });
            expect(result.count).toBe(manages ? 1 : 0);
          });
        }

        if (!lacksGrant(actor, table, 'select')) {
          const deactivateAll = rules.deactivateAll ?? ((tx: Tx) => tx`update ${tx(table)} set is_active = false`);
          const expected = manages ? 'all' : 'none';
          test(`${actor} select with every row inactive: ${expected}`, async () => {
            const visible = await as(db.sql, actor, async (tx) => {
              await asSuperuser(tx, () => deactivateAll(tx));
              const [row] = await tx`select count(*)::int as n from ${tx(table)}`;
              return row['n'] as number;
            });
            expect(visible).toBe(expected === 'all' ? totals[table] : 0);
          });
        }
      }
    }
  });
}

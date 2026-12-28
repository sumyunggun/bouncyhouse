import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';

// Builds a throwaway database that looks like a fresh Supabase project
// (supabase-bootstrap.sql), applies every migration in drizzle/ in journal
// order with Drizzle's own migrator, seeds fixtures as the superuser, and
// runs each check inside a transaction that is always rolled back.

const repoRoot = join(import.meta.dir, '..', '..');

export type Sql = postgres.Sql;
export type Tx = postgres.ReservedSql;

export type Actor = 'anon' | 'nonstaff' | 'admin' | 'writer' | 'accounting' | 'multi';

export const ACTORS: Actor[] = ['anon', 'nonstaff', 'admin', 'writer', 'accounting', 'multi'];

export const ID = {
  admin: '00000000-0000-4000-8000-000000000001',
  writer: '00000000-0000-4000-8000-000000000002',
  accounting: '00000000-0000-4000-8000-000000000003',
  multi: '00000000-0000-4000-8000-000000000004',
  nonstaff: '00000000-0000-4000-8000-000000000005',
  staffLeaf: '00000000-0000-4000-8000-000000000006',
  catalogItem: '10000000-0000-4000-8000-000000000001',
  catalogItemLeaf: '10000000-0000-4000-8000-000000000002',
  catalogItemPromo: '10000000-0000-4000-8000-000000000003',
  unit: '11000000-0000-4000-8000-000000000001',
  unitLeaf: '11000000-0000-4000-8000-000000000002',
  zone: '12000000-0000-4000-8000-000000000001',
  zoneLeaf: '12000000-0000-4000-8000-000000000002',
  zoneNew: '12000000-0000-4000-8000-000000000003',
  content: '13000000-0000-4000-8000-000000000001',
  contentNew: '13000000-0000-4000-8000-000000000002',
  settingWhatsapp: '14000000-0000-4000-8000-000000000001',
  settingPrivate: '14000000-0000-4000-8000-000000000002',
  booking: '20000000-0000-4000-8000-000000000001',
  bookingLeaf: '20000000-0000-4000-8000-000000000002',
  bookingItem: '21000000-0000-4000-8000-000000000001',
  bookingItemUnit: '21100000-0000-4000-8000-000000000001',
  inquiry: '22000000-0000-4000-8000-000000000001',
  reviewApproved: '23000000-0000-4000-8000-000000000001',
  reviewPending: '23000000-0000-4000-8000-000000000002',
  reviewRejected: '23000000-0000-4000-8000-000000000003',
  quote: '30000000-0000-4000-8000-000000000001',
  invoice: '31000000-0000-4000-8000-000000000001',
  invoiceLeaf: '31000000-0000-4000-8000-000000000002',
  receipt: '32000000-0000-4000-8000-000000000001',
  emailOutbox: '40000000-0000-4000-8000-000000000001',
  reviewRequest: '41000000-0000-4000-8000-000000000001',
  promotionLive: '15000000-0000-4000-8000-000000000001',
  promotionFuture: '15000000-0000-4000-8000-000000000002',
  promotionItemLive: '15100000-0000-4000-8000-000000000001',
  promotionItemFuture: '15100000-0000-4000-8000-000000000002',
} as const;

const SUBJECT: Record<Exclude<Actor, 'anon'>, string> = {
  nonstaff: ID.nonstaff,
  admin: ID.admin,
  writer: ID.writer,
  accounting: ID.accounting,
  multi: ID.multi,
};

function adminUrl(): string {
  const url = process.env['RLS_DATABASE_URL'];
  if (!url) {
    throw new Error(
      'RLS_DATABASE_URL is not set: point it at a throwaway postgres:17 superuser connection',
    );
  }
  return url;
}

export interface TestDb {
  sql: Sql;
  drop: () => Promise<void>;
}

export const MIGRATIONS = join(repoRoot, 'drizzle');

// An empty database with only the Supabase stand-in applied.
export async function createEmptyDb(): Promise<TestDb> {
  const url = adminUrl();
  const admin = postgres(url, { max: 1, onnotice: () => undefined });
  const name = `rls_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  await admin.unsafe(`create database ${name}`);

  const dbUrl = new URL(url);
  dbUrl.pathname = `/${name}`;
  const sql = postgres(dbUrl.toString(), { max: 4, onnotice: () => undefined });

  await sql.unsafe(readFileSync(join(import.meta.dir, 'supabase-bootstrap.sql'), 'utf8'));

  return {
    sql,
    drop: async () => {
      await sql.end();
      await admin.unsafe(`drop database if exists ${name} with (force)`);
      await admin.end();
    },
  };
}

export async function applyMigrations(sql: Sql, migrationsFolder = MIGRATIONS): Promise<void> {
  await migrate(drizzle(sql), { migrationsFolder });
}

// An empty database as it stood after the migration `lastTag`, for checking
// what later migrations do to rows already there.
export async function createDbAsOf(lastTag: string): Promise<TestDb> {
  const folder = mkdtempSync(join(tmpdir(), 'migrations-'));
  try {
    cpSync(MIGRATIONS, folder, { recursive: true });
    const journalPath = join(folder, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { tag: string }[] };
    const last = journal.entries.findIndex((entry) => entry.tag === lastTag);
    if (last === -1) {
      throw new Error(`no migration ${lastTag}`);
    }
    writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, last + 1) }));
    const db = await createEmptyDb();
    await applyMigrations(db.sql, folder);
    return db;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export async function createTestDb(): Promise<TestDb> {
  const db = await createEmptyDb();
  await applyMigrations(db.sql);
  await seed(db.sql);
  return db;
}

export async function seed(sql: Sql): Promise<void> {
  await sql.begin(async (tx) => {
    await tx`insert into staff_accounts (id, email) values
      (${ID.admin}, 'admin@example.test'),
      (${ID.writer}, 'writer@example.test'),
      (${ID.accounting}, 'accounting@example.test'),
      (${ID.multi}, 'multi@example.test'),
      (${ID.staffLeaf}, 'leaf@example.test')`;
    await tx`insert into staff_roles (staff_account_id, role) values
      (${ID.admin}, 'admin'),
      (${ID.writer}, 'content_writer'),
      (${ID.accounting}, 'accounting'),
      (${ID.multi}, 'content_writer'),
      (${ID.multi}, 'accounting')`;
    await tx`insert into catalog_items (id, name, price, kind) values
      (${ID.catalogItem}, 'Jumping Castle', 500, 'equipment'),
      (${ID.catalogItemLeaf}, 'Generator', 300, 'equipment'),
      (${ID.catalogItemPromo}, 'Cabana Tent', 400, 'equipment')`;
    // One live Promotion and one that has not started, both on the
    // Cabana Tent only, so no other fixture's price changes.
    await tx`insert into promotions (id, name, percent_off, starts_at, ends_at) values
      (${ID.promotionLive}, 'Live promotion', 10, now() - interval '1 day', now() + interval '3650 days'),
      (${ID.promotionFuture}, 'Future promotion', 50, now() + interval '3650 days', now() + interval '3660 days')`;
    await tx`insert into promotion_items (id, promotion_id, catalog_item_id) values
      (${ID.promotionItemLive}, ${ID.promotionLive}, ${ID.catalogItemPromo}),
      (${ID.promotionItemFuture}, ${ID.promotionFuture}, ${ID.catalogItemPromo})`;
    await tx`insert into units (id, catalog_item_id, label) values
      (${ID.unit}, ${ID.catalogItem}, 'Castle 1'),
      (${ID.unitLeaf}, ${ID.catalogItem}, 'Castle 2')`;
    await tx`insert into delivery_zones (id, name, fee) values
      (${ID.zone}, 'Local', 0),
      (${ID.zoneLeaf}, 'Regional', null)`;
    await tx`insert into content (id, section_key, value) values
      (${ID.content}, 'hero_title', 'Bouncy fun')`;
    await tx`insert into settings (id, key, value) values
      (${ID.settingWhatsapp}, 'whatsapp_number', '+27000000000'),
      (${ID.settingPrivate}, 'internal_note', 'staff only')`;
    await tx`insert into bookings (id, customer_name, customer_contact, event_date, delivery_zone_id) values
      (${ID.booking}, 'Customer One', '+27111111111', '2027-01-10', ${ID.zone}),
      (${ID.bookingLeaf}, 'Customer Two', '+27222222222', '2027-02-10', null)`;
    await tx`insert into booking_items (id, booking_id, catalog_item_id, quantity, unit_id) values
      (${ID.bookingItem}, ${ID.booking}, ${ID.catalogItem}, 1, ${ID.unit})`;
    await tx`insert into booking_item_units (id, booking_item_id, unit_id, event_date) values
      (${ID.bookingItemUnit}, ${ID.bookingItem}, ${ID.unit}, '2027-01-10')`;
    await tx`insert into inquiries (id, customer_name, customer_contact, event_date) values
      (${ID.inquiry}, 'Prospect', '+27333333333', '2027-03-10')`;
    await tx`insert into reviews (id, booking_id, text, rating, status) values
      (${ID.reviewApproved}, ${ID.booking}, 'Great', 5, 'approved'),
      (${ID.reviewPending}, ${ID.booking}, 'Pending text', 4, 'pending'),
      (${ID.reviewRejected}, ${ID.booking}, 'Rejected text', 1, 'rejected')`;
    await tx`insert into quotes (id, booking_id, customer_name, amount) values
      (${ID.quote}, ${ID.booking}, 'Customer One', 800)`;
    await tx`insert into invoices (id, booking_id, amount, kind) values
      (${ID.invoice}, ${ID.booking}, 400, 'deposit'),
      (${ID.invoiceLeaf}, ${ID.booking}, 400, 'balance')`;
    await tx`update invoices set status = 'paid' where id = ${ID.invoice}`;
    await tx`insert into receipts (id, invoice_id, paid_at, amount) values
      (${ID.receipt}, ${ID.invoice}, now() - interval '1 day', 400)`;
    await tx`insert into review_requests (id, booking_id, token_hash, expires_at) values
      (${ID.reviewRequest}, ${ID.bookingLeaf}, encode(sha256('matrix-token'::bytea), 'hex'), now() + interval '60 days')`;
    await tx`insert into email_outbox (id, template, idempotency_key, booking_id, to_address, payload) values
      (${ID.emailOutbox}, 'booking_confirmation', ${`booking_confirmation:${ID.booking}`}, ${ID.booking},
       'customer.one@example.test', ${JSON.stringify({ customer_name: 'Customer One', event_date: '2027-01-10', delivery_zone: 'Local', items: [] })}::jsonb)`;
  });
}

// Runs fn as the given actor, the way PostgREST does for a request: switch
// to the anon or authenticated role and expose the JWT claims. The
// transaction is always rolled back, so checks never affect each other.
export async function as<T>(sql: Sql, actor: Actor, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await sql.reserve();
  try {
    await tx`begin`;
    await switchActor(tx, actor);
    return await fn(tx);
  } finally {
    await tx`rollback`.catch(() => undefined);
    tx.release();
  }
}

// Makes the rest of an `as` transaction run as another actor.
export async function switchActor(tx: Tx, actor: Actor): Promise<void> {
  if (actor === 'anon') {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ role: 'anon' })}, true)`;
    await tx.unsafe('set local role anon');
  } else {
    const claims = JSON.stringify({ sub: SUBJECT[actor], role: 'authenticated' });
    await tx`select set_config('request.jwt.claims', ${claims}, true)`;
    await tx.unsafe('set local role authenticated');
  }
}

// Runs fn as the superuser inside an `as` transaction (to set up or read
// back data the actor cannot), then returns to the actor's database role.
export async function asSuperuser<T>(tx: Tx, fn: () => Promise<T>): Promise<T> {
  const [role] = await tx`select current_user as name`;
  await tx.unsafe('reset role');
  const result = await fn();
  await tx.unsafe(`set local role ${role['name']}`);
  return result;
}

// Resolves to the error a statement raised, or fails when it succeeded.
export async function errorOf(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (err) {
    return err as Error;
  }
  throw new Error('expected the statement to be rejected, but it succeeded');
}

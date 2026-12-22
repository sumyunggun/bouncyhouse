import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ID,
  MIGRATIONS,
  applyMigrations,
  as,
  asSuperuser,
  createEmptyDb,
  createTestDb,
  errorOf,
  switchActor,
  type Actor,
  type Sql,
  type TestDb,
  type Tx,
} from './harness';

// Audit columns, soft deletes and the events log (issue #29).

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db?.drop();
});

const AUDIT_COLUMNS = [
  ['date_created', 'timestamp with time zone', 'NO'],
  ['created_by', 'uuid', 'YES'],
  ['date_modified', 'timestamp with time zone', 'YES'],
  ['modified_by', 'uuid', 'YES'],
  ['is_active', 'boolean', 'NO'],
];

// Everything an audited table must have that it lacks, for every table in
// public but events_log: the four audit columns and is_active with the
// right types, set_audit_columns firing before and log_event firing after
// each row insert and update. Any new table shows up here until it is
// audited.
async function auditGaps(q: Sql | Tx): Promise<string[]> {
  const tables = (
    await q`select tablename from pg_tables where schemaname = 'public' and tablename <> 'events_log' order by tablename`
  ).map((r) => r['tablename'] as string);
  const columns = await q`
    select table_name, column_name, data_type, is_nullable
    from information_schema.columns
    where table_schema = 'public' and column_name in ${q(AUDIT_COLUMNS.map((c) => c[0]))}`;
  const triggers = await q`
    select c.relname as table, p.proname as fn, t.tgtype
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_proc p on p.oid = t.tgfoid
    where n.nspname = 'public' and not t.tgisinternal`;
  // tgtype bits: 1 row, 2 before, 4 insert, 16 update.
  const fires = (table: string, fn: string, before: boolean) =>
    triggers.some(
      (r) =>
        r['table'] === table &&
        r['fn'] === fn &&
        (r['tgtype'] & 1) === 1 &&
        ((r['tgtype'] & 2) === 2) === before &&
        (r['tgtype'] & 4) === 4 &&
        (r['tgtype'] & 16) === 16,
    );
  const gaps: string[] = [];
  for (const table of tables) {
    for (const [column, type, nullable] of AUDIT_COLUMNS) {
      const found = columns.find((r) => r['table_name'] === table && r['column_name'] === column);
      if (!found || found['data_type'] !== type || found['is_nullable'] !== nullable) gaps.push(`${table}.${column}`);
    }
    if (!fires(table, 'set_audit_columns', true)) gaps.push(`${table}: set_audit_columns trigger`);
    if (!fires(table, 'log_event', false)) gaps.push(`${table}: log_event trigger`);
  }
  return gaps;
}

describe('every table is audited', () => {
  test('every table except events_log has the audit columns, is_active and both triggers', async () => {
    expect(await auditGaps(db.sql)).toEqual([]);
  });

  test('a new table without them is reported', async () => {
    const tx = await db.sql.reserve();
    try {
      await tx`begin`;
      await tx`create table public.probe (id int primary key, is_active boolean not null default true)`;
      expect(await auditGaps(tx)).toEqual([
        'probe.date_created',
        'probe.created_by',
        'probe.date_modified',
        'probe.modified_by',
        'probe: set_audit_columns trigger',
        'probe: log_event trigger',
      ]);
    } finally {
      await tx`rollback`;
      tx.release();
    }
  });

  test('no table keeps a created_at column', async () => {
    const rows = await db.sql`
      select table_name from information_schema.columns
      where table_schema = 'public' and column_name = 'created_at'`;
    expect(rows).toEqual([]);
  });
});

describe('created_at becomes date_created', () => {
  // Migrations up to and including this one ran on the live database
  // before date_created existed.
  const LAST_WITH_CREATED_AT = '0004_public_bookings_pending';

  test('rows created before the rename keep their creation time', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'migrations-'));
    const old = await createEmptyDb();
    try {
      cpSync(MIGRATIONS, folder, { recursive: true });
      const journalPath = join(folder, 'meta', '_journal.json');
      const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
      const last = journal.entries.findIndex((e: { tag: string }) => e.tag === LAST_WITH_CREATED_AT);
      expect(last).toBeGreaterThanOrEqual(0);
      journal.entries = journal.entries.slice(0, last + 1);
      writeFileSync(journalPath, JSON.stringify(journal));
      await applyMigrations(old.sql, folder);

      const created = '2026-01-02 03:04:05';
      await old.sql`insert into bookings (customer_name, customer_contact, event_date, created_at)
                    values ('Before', '+27', '2027-01-01', ${created})`;
      await old.sql`insert into inquiries (customer_name, customer_contact, event_date, created_at)
                    values ('Before', '+27', '2027-01-01', ${created})`;
      await old.sql`insert into quotes (customer_name, amount, created_at) values ('Before', 1, ${created})`;

      await applyMigrations(old.sql);

      for (const table of ['bookings', 'inquiries', 'quotes']) {
        const [row] = await old.sql`
          select date_created = timestamptz '2026-01-02 03:04:05+00' as kept, is_active
          from ${old.sql(table)} where customer_name = 'Before'`;
        expect({ table, ...row }).toEqual({ table, kept: true, is_active: true });
      }
    } finally {
      await old.drop();
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe('the database sets the audit columns', () => {
  const SPOOF = { at: '2000-01-01 00:00:00+00', by: ID.writer };

  test('an insert records the signed-in user and the time, ignoring values the client sent', async () => {
    const row = await as(db.sql, 'admin', async (tx) => {
      await tx`insert into content (id, section_key, value, date_created, created_by, date_modified, modified_by)
               values (${ID.contentNew}, 'faq', 'x', ${SPOOF.at}, ${SPOOF.by}, ${SPOOF.at}, ${SPOOF.by})`;
      const [r] = await tx`
        select created_by, date_created = now() as created_now, date_modified, modified_by
        from content where id = ${ID.contentNew}`;
      return r;
    });
    expect(row).toEqual({ created_by: ID.admin, created_now: true, date_modified: null, modified_by: null });
  });

  test('a public submission records created_by as null', async () => {
    const row = await as(db.sql, 'anon', async (tx) => {
      await tx`insert into inquiries (customer_name, customer_contact, event_date, created_by)
               values ('Spoof', '+27', '2027-01-01', ${SPOOF.by})`;
      const [r] = await asSuperuser(
        tx,
        () => tx`select created_by, date_created = now() as created_now from inquiries where customer_name = 'Spoof'`,
      );
      return r;
    });
    expect(row).toEqual({ created_by: null, created_now: true });
  });

  test('an update records who changed the row and when, and keeps who created it', async () => {
    const row = await as(db.sql, 'writer', async (tx) => {
      await tx`update content
               set value = 'changed', date_created = ${SPOOF.at}, created_by = ${SPOOF.by},
                   date_modified = ${SPOOF.at}, modified_by = ${ID.admin}
               where id = ${ID.content}`;
      const [r] = await tx`
        select date_created < now() as created_before, created_by, date_modified = now() as modified_now, modified_by
        from content where id = ${ID.content}`;
      return r;
    });
    expect(row).toEqual({ created_before: true, created_by: null, modified_now: true, modified_by: ID.writer });
  });
});

// Runs fn as the actor and returns the events it wrote, read as the
// superuser inside the same (rolled back) transaction.
async function logged(actor: Actor, fn: (tx: Tx) => Promise<unknown>): Promise<Record<string, unknown>[]> {
  return as(db.sql, actor, async (tx) => {
    const [last] = await asSuperuser(tx, () => tx`select coalesce(max(id), 0)::int as id from events_log`);
    await fn(tx);
    return asSuperuser(tx, async () => [
      ...(await tx`
        select actor_id, actor_roles, table_name, row_id, action, changes, occurred_at = now() as now
        from events_log where id > ${last['id']} order by id`),
    ]);
  });
}

describe('the events log records every change', () => {
  test('an insert by Admin records the actor, their Roles and the new row', async () => {
    const events = await logged('admin', (tx) => tx`insert into delivery_zones (id, name, fee) values (${ID.zoneNew}, 'Far', 150)`);
    expect(events).toEqual([
      {
        actor_id: ID.admin,
        actor_roles: ['admin'],
        table_name: 'delivery_zones',
        row_id: { id: ID.zoneNew },
        action: 'insert',
        changes: { id: ID.zoneNew, name: 'Far', fee: 150, is_active: true },
        now: true,
      },
    ]);
  });

  test('a public submission records a null actor with no Roles', async () => {
    const events = await logged(
      'anon',
      (tx) => tx`insert into inquiries (customer_name, customer_contact, event_date) values ('Logged', '+27', '2027-01-01')`,
    );
    // The Inquiry, then the staff notification it queues for Admin.
    expect(events.map((e) => [e['actor_id'], e['actor_roles'], e['table_name'], e['action']])).toEqual([
      [null, [], 'inquiries', 'insert'],
      [null, [], 'email_outbox', 'insert'],
    ]);
    expect((events[0]['changes'] as Record<string, unknown>)['customer_name']).toBe('Logged');
  });

  test('an update records only the changed fields with old and new values, and every Role the actor holds', async () => {
    const events = await logged('multi', (tx) => tx`update quotes set amount = 900, status = 'sent' where id = ${ID.quote}`);
    expect(events).toEqual([
      {
        actor_id: ID.multi,
        actor_roles: ['content_writer', 'accounting'],
        table_name: 'quotes',
        row_id: { id: ID.quote },
        action: 'update',
        changes: { amount: { old: 800, new: 900 }, status: { old: 'draft', new: 'sent' } },
        now: true,
      },
    ]);
  });

  test('an Inquiry status change is recorded', async () => {
    const events = await logged('admin', (tx) => tx`update inquiries set status = 'replied' where id = ${ID.inquiry}`);
    expect(events).toEqual([
      {
        actor_id: ID.admin,
        actor_roles: ['admin'],
        table_name: 'inquiries',
        row_id: { id: ID.inquiry },
        action: 'update',
        changes: { status: { old: 'new', new: 'replied' } },
        now: true,
      },
    ]);
  });

  test('Admin deactivating then reactivating a row records deactivate and reactivate', async () => {
    const events = await logged('admin', async (tx) => {
      await tx`update units set is_active = false where id = ${ID.unitLeaf}`;
      await tx`update units set is_active = true where id = ${ID.unitLeaf}`;
    });
    expect(events.map((e) => [e['action'], e['row_id'], e['changes']])).toEqual([
      ['deactivate', { id: ID.unitLeaf }, { is_active: { old: true, new: false } }],
      ['reactivate', { id: ID.unitLeaf }, { is_active: { old: false, new: true } }],
    ]);
  });

  test('an update that changes no field records nothing', async () => {
    const events = await logged('admin', (tx) => tx`update units set label = label where id = ${ID.unitLeaf}`);
    expect(events).toEqual([]);
  });

  test('a composite primary key is recorded as an object of its columns', async () => {
    const events = await logged(
      'admin',
      (tx) => tx`update staff_roles set is_active = false where staff_account_id = ${ID.multi} and role = 'accounting'`,
    );
    expect(events.map((e) => [e['table_name'], e['row_id'], e['action']])).toEqual([
      ['staff_roles', { staff_account_id: ID.multi, role: 'accounting' }, 'deactivate'],
    ]);
  });

  test('a change made with no signed-in user (migration, seed) records a null actor', async () => {
    const tx = await db.sql.reserve();
    try {
      await tx`begin`;
      const [last] = await tx`select coalesce(max(id), 0)::int as id from events_log`;
      await tx`update settings set value = 'x' where id = ${ID.settingPrivate}`;
      const rows = await tx`select actor_id, actor_roles, action from events_log where id > ${last['id']}`;
      expect([...rows]).toEqual([{ actor_id: null, actor_roles: [], action: 'update' }]);
    } finally {
      await tx`rollback`;
      tx.release();
    }
  });
});

// Runs fn as the superuser first (setup), then as the actor, in one
// rolled-back transaction.
async function after<T>(setup: (tx: Tx) => Promise<unknown>, actor: Actor, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return as(db.sql, actor, async (tx) => {
    await asSuperuser(tx, () => setup(tx));
    return fn(tx);
  });
}

describe('a deactivated Role assignment no longer grants access', () => {
  const deactivateWriterRole = (tx: Tx) =>
    tx`update staff_roles set is_active = false where staff_account_id = ${ID.writer} and role = 'content_writer'`;
  const deactivateWriterAccount = (tx: Tx) => tx`update staff_accounts set is_active = false where id = ${ID.writer}`;

  test('has_role() is false once the role row is inactive', async () => {
    const holds = await after(deactivateWriterRole, 'writer', async (tx) => {
      const [row] = await tx`select public.has_role('content_writer') as holds`;
      return row['holds'];
    });
    expect(holds).toBe(false);
  });

  test('a writer whose role is inactive can no longer read pending reviews or change content', async () => {
    const result = await after(deactivateWriterRole, 'writer', async (tx) => ({
      reviews: (await tx`select id from reviews`).map((r) => r['id']),
      updated: (await tx`update content set value = 'x' where id = ${ID.content}`).count,
    }));
    expect(result).toEqual({ reviews: [ID.reviewApproved], updated: 0 });
  });

  test('has_role() is false once the staff account is inactive, even with an active role row', async () => {
    const holds = await after(deactivateWriterAccount, 'writer', async (tx) => {
      const [row] = await tx`select public.has_role('content_writer') as holds`;
      return row['holds'];
    });
    expect(holds).toBe(false);
  });

  test('Admin reactivating the role restores access', async () => {
    const holds = await after(deactivateWriterRole, 'admin', async (tx) => {
      const result = await tx`update staff_roles set is_active = true
                              where staff_account_id = ${ID.writer} and role = 'content_writer'`;
      expect(result.count).toBe(1);
      await switchActor(tx, 'writer');
      const [row] = await tx`select public.has_role('content_writer') as holds`;
      return row['holds'];
    });
    expect(holds).toBe(true);
  });

  test('a staff member reads only their active roles', async () => {
    const deactivateMultiAccounting = (tx: Tx) =>
      tx`update staff_roles set is_active = false where staff_account_id = ${ID.multi} and role = 'accounting'`;
    const roles = await after(deactivateMultiAccounting, 'multi', async (tx) =>
      (await tx`select role from staff_roles`).map((r) => r['role']),
    );
    expect(roles).toEqual(['content_writer']);
  });

  test('a staff member whose account is inactive reads neither their account nor their roles', async () => {
    const counts = await after(deactivateWriterAccount, 'writer', async (tx) => [
      (await tx`select id from staff_accounts`).length,
      (await tx`select role from staff_roles`).length,
    ]);
    expect(counts).toEqual([0, 0]);
  });

  test('Admin still sees inactive staff accounts and roles', async () => {
    const counts = await after(
      async (tx) => {
        await deactivateWriterRole(tx);
        await deactivateWriterAccount(tx);
      },
      'admin',
      async (tx) => [
        (await tx`select id from staff_accounts where not is_active`).length,
        (await tx`select role from staff_roles where not is_active`).length,
      ],
    );
    expect(counts).toEqual([1, 1]);
  });
});

describe('the events log is append-only and only Admin reads it', () => {
  test('Admin reads events', async () => {
    const rows = await as(db.sql, 'admin', (tx) => tx`select id from events_log`);
    expect(rows.length).toBeGreaterThan(0);
  });

  for (const actor of ['writer', 'accounting', 'multi', 'nonstaff'] as const) {
    test(`${actor} reads no events`, async () => {
      const rows = await as(db.sql, actor, (tx) => tx`select id from events_log`);
      expect(rows.length).toBe(0);
    });
  }

  for (const [label, statement] of [
    ['insert', `insert into events_log (table_name, row_id, action, changes) values ('content', '{}', 'insert', '{}')`],
    ['update', `update events_log set changes = '{}'`],
    ['delete', 'delete from events_log'],
    ['truncate', 'truncate events_log'],
  ] as const) {
    test(`Admin cannot ${label} events`, async () => {
      const err = await errorOf(as(db.sql, 'admin', (tx) => tx.unsafe(statement)));
      expect(err.message).toContain('permission denied for table events_log');
    });

    test(`service_role cannot ${label} events`, async () => {
      const err = await errorOf(
        as(db.sql, 'admin', async (tx) => {
          await tx.unsafe('set local role service_role');
          return tx.unsafe(statement);
        }),
      );
      expect(err.message).toContain('permission denied for table events_log');
    });
  }

  test('service_role reads every event', async () => {
    const [visible, total] = await as(db.sql, 'admin', async (tx) => {
      await tx.unsafe('set local role service_role');
      const [v] = await tx`select count(*)::int as n from events_log`;
      await tx.unsafe('reset role');
      const [t] = await tx`select count(*)::int as n from events_log`;
      return [v['n'], t['n']];
    });
    expect(visible).toBe(total);
  });
});

describe('rows are deactivated, not deleted', () => {
  test('Admin deactivating an approved review hides it from the public and the content writer', async () => {
    const seen = await as(db.sql, 'admin', async (tx) => {
      expect((await tx`update reviews set is_active = false where id = ${ID.reviewApproved}`).count).toBe(1);
      const admin = (await tx`select id from reviews where id = ${ID.reviewApproved}`).length;
      await switchActor(tx, 'anon');
      const anon = (await tx`select id from reviews where id = ${ID.reviewApproved}`).length;
      await switchActor(tx, 'writer');
      const writer = (await tx`select id from reviews where id = ${ID.reviewApproved}`).length;
      return { admin, anon, writer };
    });
    expect(seen).toEqual({ admin: 1, anon: 0, writer: 0 });
  });

  test('a public visitor cannot submit an inactive booking or inquiry', async () => {
    for (const statement of [
      `insert into bookings (customer_name, customer_contact, event_date, is_active) values ('X', '+27', '2027-01-01', false)`,
      `insert into inquiries (customer_name, customer_contact, event_date, is_active) values ('X', '+27', '2027-01-01', false)`,
    ]) {
      const err = await errorOf(as(db.sql, 'anon', (tx) => tx.unsafe(statement)));
      expect(err.message).toContain('violates row-level security policy');
    }
  });

  test('a content writer cannot reactivate a review it cannot see', async () => {
    const result = await after(
      (tx) => tx`update reviews set is_active = false where id = ${ID.reviewPending}`,
      'writer',
      (tx) => tx`update reviews set is_active = true where id = ${ID.reviewPending}`,
    );
    expect(result.count).toBe(0);
  });

  test('Admin reactivates a row', async () => {
    const active = await after(
      (tx) => tx`update content set is_active = false where id = ${ID.content}`,
      'admin',
      async (tx) => {
        expect((await tx`update content set is_active = true where id = ${ID.content}`).count).toBe(1);
        const [row] = await tx`select is_active from content where id = ${ID.content}`;
        return row['is_active'];
      },
    );
    expect(active).toBe(true);
  });
});

// Each Role deactivates and reactivates rows only in the tables it manages
// (issues #39, #40, #41): Content Writer on content, Accounting on quotes
// and unpaid invoices (receipts are never deactivated, see
// tests/rls/money.test.ts). Everyone else still sees only active rows.
describe('the managing Role deactivates and reactivates its own records', () => {
  // Deactivates the row as actor, then reads it back as actor and as each
  // observer, then reactivates it as actor.
  async function cycle(actor: Actor, table: string, id: string, observers: Actor[]) {
    return as(db.sql, actor, async (tx) => {
      const deactivated = (await tx`update ${tx(table)} set is_active = false where id = ${id}`).count;
      const actorSees = (await tx`select id from ${tx(table)} where id = ${id}`).length;
      const seen: Record<string, number> = {};
      for (const observer of observers) {
        await switchActor(tx, observer);
        seen[observer] = (await tx`select id from ${tx(table)} where id = ${id}`).length;
      }
      await switchActor(tx, actor);
      const reactivated = (await tx`update ${tx(table)} set is_active = true where id = ${id}`).count;
      return { deactivated, actorSees, seen, reactivated };
    });
  }

  test('a content writer deactivates and reactivates content, hidden from the public meanwhile', async () => {
    expect(await cycle('writer', 'content', ID.content, ['anon', 'nonstaff', 'accounting'])).toEqual({
      deactivated: 1,
      actorSees: 1,
      seen: { anon: 0, nonstaff: 0, accounting: 0 },
      reactivated: 1,
    });
  });

  for (const [table, id] of [
    ['quotes', ID.quote],
    ['invoices', ID.invoiceLeaf],
  ] as const) {
    test(`accounting deactivates and reactivates a row in ${table}, hidden from the content writer meanwhile`, async () => {
      expect(await cycle('accounting', table, id, ['writer', 'nonstaff'])).toEqual({
        deactivated: 1,
        actorSees: 1,
        seen: { writer: 0, nonstaff: 0 },
        reactivated: 1,
      });
    });
  }

  test('a content writer still cannot deactivate a review', async () => {
    const err = await errorOf(
      as(db.sql, 'writer', (tx) => tx`update reviews set is_active = false where id = ${ID.reviewPending}`),
    );
    expect(err.message).toContain('violates row-level security policy');
  });

  test('a content writer cannot deactivate or reactivate a quote', async () => {
    const counts = await after(
      (tx) => tx`update invoices set is_active = false where id = ${ID.invoiceLeaf}`,
      'writer',
      async (tx) => [
        (await tx`update quotes set is_active = false where id = ${ID.quote}`).count,
        (await tx`update invoices set is_active = true where id = ${ID.invoiceLeaf}`).count,
      ],
    );
    expect(counts).toEqual([0, 0]);
  });

  test('accounting still cannot see or reactivate inactive bookings and booking items', async () => {
    const result = await after(
      async (tx) => {
        await tx`update bookings set is_active = false where id = ${ID.bookingLeaf}`;
        await tx`update booking_items set is_active = false where id = ${ID.bookingItem}`;
      },
      'accounting',
      async (tx) => ({
        bookings: (await tx`select id from bookings where not is_active`).length,
        bookingItems: (await tx`select id from booking_items where not is_active`).length,
        reactivated: (await tx`update bookings set is_active = true where id = ${ID.bookingLeaf}`).count,
      }),
    );
    expect(result).toEqual({ bookings: 0, bookingItems: 0, reactivated: 0 });
  });

  test('accounting cannot deactivate a booking', async () => {
    const result = await as(db.sql, 'accounting', (tx) => tx`update bookings set is_active = false where id = ${ID.booking}`);
    expect(result.count).toBe(0);
  });

  test('the events log records the content writer deactivating and reactivating content', async () => {
    const events = await logged('writer', async (tx) => {
      await tx`update content set is_active = false where id = ${ID.content}`;
      await tx`update content set is_active = true where id = ${ID.content}`;
    });
    expect(events.map((e) => [e['actor_id'], e['actor_roles'], e['table_name'], e['row_id'], e['action'], e['changes']])).toEqual([
      [ID.writer, ['content_writer'], 'content', { id: ID.content }, 'deactivate', { is_active: { old: true, new: false } }],
      [ID.writer, ['content_writer'], 'content', { id: ID.content }, 'reactivate', { is_active: { old: false, new: true } }],
    ]);
  });

  test('the events log records accounting deactivating and reactivating an invoice', async () => {
    const events = await logged('accounting', async (tx) => {
      await tx`update invoices set is_active = false where id = ${ID.invoiceLeaf}`;
      await tx`update invoices set is_active = true where id = ${ID.invoiceLeaf}`;
    });
    expect(events.map((e) => [e['actor_id'], e['actor_roles'], e['table_name'], e['row_id'], e['action']])).toEqual([
      [ID.accounting, ['accounting'], 'invoices', { id: ID.invoiceLeaf }, 'deactivate'],
      [ID.accounting, ['accounting'], 'invoices', { id: ID.invoiceLeaf }, 'reactivate'],
    ]);
  });
});

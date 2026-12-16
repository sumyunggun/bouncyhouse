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
  type Actor,
  type Sql,
  type TestDb,
  type Tx,
} from './harness';

// The Roles table (issue #49): the list of Roles with a name and a
// plain-language description. What each Role may access stays in the RLS
// policies; this table only names the Roles, and a Staff Account may only
// be given an active one. Who reads and changes the table is in
// matrix.test.ts.

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db?.drop();
});

// Runs fn in a transaction as the superuser, always rolled back.
async function rolledBack<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await db.sql.reserve();
  try {
    await tx`begin`;
    return await fn(tx);
  } finally {
    await tx`rollback`;
    tx.release();
  }
}

// Runs fn as the superuser first (setup), then as the actor, in one
// rolled-back transaction.
async function after<T>(setup: (tx: Tx) => Promise<unknown>, actor: Actor, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return as(db.sql, actor, async (tx) => {
    await asSuperuser(tx, () => setup(tx));
    return fn(tx);
  });
}

const deactivateAccountingRole = (tx: Tx) => tx`update roles set is_active = false where key = 'accounting'`;
const NOT_ACTIVE = 'is not an active Role';

describe('the Roles list', () => {
  test('holds Admin, Content Writer and Accounting, each active with a name and a description', async () => {
    const rows = await db.sql`select key, name, length(description) > 40 as described, is_active from roles order by key`;
    expect([...rows]).toEqual([
      { key: 'admin', name: 'Admin', described: true, is_active: true },
      { key: 'content_writer', name: 'Content Writer', described: true, is_active: true },
      { key: 'accounting', name: 'Accounting', described: true, is_active: true },
    ]);
  });

  test('staff_roles.role is a foreign key to roles.key', async () => {
    const rows = await db.sql`
      select pg_get_constraintdef(oid) as def from pg_constraint
      where conrelid = 'public.staff_roles'::regclass and contype = 'f'
      order by 1`;
    expect(rows.map((r) => r['def'])).toContain('FOREIGN KEY (role) REFERENCES roles(key)');
  });
});

describe('a Staff Account is only given an active Role', () => {
  test('Admin gives an active Role', async () => {
    const result = await as(
      db.sql,
      'admin',
      (tx) => tx`insert into staff_roles (staff_account_id, role) values (${ID.staffLeaf}, 'accounting') returning role`,
    );
    expect(result.map((r) => r['role'])).toEqual(['accounting']);
  });

  test('Admin cannot give an inactive Role', async () => {
    const err = await errorOf(
      after(deactivateAccountingRole, 'admin', (tx) => tx`insert into staff_roles (staff_account_id, role) values (${ID.staffLeaf}, 'accounting')`),
    );
    expect(err.message).toContain(NOT_ACTIVE);
  });

  test('Admin cannot change an assignment to an inactive Role', async () => {
    const err = await errorOf(
      after(
        deactivateAccountingRole,
        'admin',
        (tx) => tx`update staff_roles set role = 'accounting' where staff_account_id = ${ID.writer} and role = 'content_writer'`,
      ),
    );
    expect(err.message).toContain(NOT_ACTIVE);
  });

  test('Admin cannot reactivate an assignment of an inactive Role', async () => {
    const err = await errorOf(
      after(
        async (tx) => {
          await tx`update staff_roles set is_active = false where staff_account_id = ${ID.accounting} and role = 'accounting'`;
          await deactivateAccountingRole(tx);
        },
        'admin',
        (tx) => tx`update staff_roles set is_active = true where staff_account_id = ${ID.accounting} and role = 'accounting'`,
      ),
    );
    expect(err.message).toContain(NOT_ACTIVE);
  });

  test('Admin may still deactivate an assignment of an inactive Role', async () => {
    const result = await after(
      deactivateAccountingRole,
      'admin',
      (tx) => tx`update staff_roles set is_active = false where staff_account_id = ${ID.accounting} and role = 'accounting'`,
    );
    expect(result.count).toBe(1);
  });

  test('the rule holds with no signed-in user too (migrations, seeds, the service role)', async () => {
    const err = await errorOf(
      rolledBack(async (tx) => {
        await deactivateAccountingRole(tx);
        await tx`insert into staff_roles (staff_account_id, role) values (${ID.staffLeaf}, 'accounting')`;
      }),
    );
    expect(err.message).toContain(NOT_ACTIVE);
  });

  test('deactivating a Role does not change what existing assignments grant', async () => {
    const holds = await after(deactivateAccountingRole, 'accounting', async (tx) => {
      const [row] = await tx`select public.has_role('accounting') as holds`;
      return row['holds'];
    });
    expect(holds).toBe(true);
  });
});

describe('changes to Roles are written to the events log', () => {
  test('Admin changing a description, then deactivating and reactivating a Role', async () => {
    const events = await as(db.sql, 'admin', async (tx) => {
      const [last] = await asSuperuser(tx, () => tx`select coalesce(max(id), 0)::int as id from events_log`);
      await tx`update roles set description = 'Changed' where key = 'accounting'`;
      await tx`update roles set is_active = false where key = 'accounting'`;
      await tx`update roles set is_active = true where key = 'accounting'`;
      return asSuperuser(
        tx,
        () => tx`select actor_id, actor_roles, table_name, row_id, action from events_log where id > ${last['id']} order by id`,
      );
    });
    expect(events.map((e) => [e['actor_id'], e['actor_roles'], e['table_name'], e['row_id'], e['action']])).toEqual([
      [ID.admin, ['admin'], 'roles', { key: 'accounting' }, 'update'],
      [ID.admin, ['admin'], 'roles', { key: 'accounting' }, 'deactivate'],
      [ID.admin, ['admin'], 'roles', { key: 'accounting' }, 'reactivate'],
    ]);
  });

  test('the seeded Roles were logged as inserts', async () => {
    const rows = await db.sql`
      select row_id ->> 'key' as key from events_log
      where table_name = 'roles' and action = 'insert' order by id`;
    expect(rows.map((r) => r['key'])).toEqual(['admin', 'content_writer', 'accounting']);
  });
});

// Roles named by has_role('<role>') in any policy, against the keys in
// roles: every Role a policy uses must be listed, and every listed Role
// must be used by some policy.
async function roleDrift(q: Sql | Tx): Promise<{ unlisted: string[]; unused: string[] }> {
  const policies = await q`select qual, with_check from pg_policies where schemaname = 'public'`;
  const used = new Set<string>();
  for (const p of policies) {
    for (const expr of [p['qual'], p['with_check']]) {
      for (const match of String(expr ?? '').matchAll(/has_role\('([^']+)'::role\)/g)) used.add(match[1]);
    }
  }
  const listed = (await q`select key from roles`).map((r) => r['key'] as string);
  return {
    unlisted: [...used].filter((r) => !listed.includes(r)).sort(),
    unused: listed.filter((r) => !used.has(r)).sort(),
  };
}

describe('the Roles list matches the policies', () => {
  test('every Role a policy uses is listed, and every listed Role is used by a policy', async () => {
    const drift = await roleDrift(db.sql);
    expect(drift).toEqual({ unlisted: [], unused: [] });
  });

  test('a policy using a Role missing from the list is reported', async () => {
    const drift = await rolledBack(async (tx) => {
      await tx`delete from staff_roles where role = 'accounting'`;
      await tx`delete from roles where key = 'accounting'`;
      return roleDrift(tx);
    });
    expect(drift).toEqual({ unlisted: ['accounting'], unused: [] });
  });

  test('a listed Role no policy uses is reported', async () => {
    const drift = await rolledBack(async (tx) => {
      const policies = await tx`
        select tablename, policyname from pg_policies
        where schemaname = 'public' and (qual like '%''accounting''%' or with_check like '%''accounting''%')`;
      expect(policies.length).toBeGreaterThan(0);
      for (const p of policies) {
        await tx.unsafe(`drop policy "${p['policyname']}" on public."${p['tablename']}"`);
      }
      return roleDrift(tx);
    });
    expect(drift).toEqual({ unlisted: [], unused: ['accounting'] });
  });
});

describe('Role assignments made before the Roles table are kept', () => {
  // The last migration applied to the live database before roles existed.
  const LAST_WITHOUT_ROLES = '0007_managing_roles_deactivate';

  test('existing staff_roles rows survive and reference the Roles list', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'migrations-'));
    const old = await createEmptyDb();
    try {
      cpSync(MIGRATIONS, folder, { recursive: true });
      const journalPath = join(folder, 'meta', '_journal.json');
      const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
      const last = journal.entries.findIndex((e: { tag: string }) => e.tag === LAST_WITHOUT_ROLES);
      expect(last).toBeGreaterThanOrEqual(0);
      expect(journal.entries.length).toBeGreaterThan(last + 1);
      journal.entries = journal.entries.slice(0, last + 1);
      writeFileSync(journalPath, JSON.stringify(journal));
      await applyMigrations(old.sql, folder);

      await old.sql`insert into staff_accounts (id, email) values (${ID.admin}, 'admin@example.test'), (${ID.multi}, 'multi@example.test')`;
      await old.sql`insert into staff_roles (staff_account_id, role, is_active) values
        (${ID.admin}, 'admin', true), (${ID.multi}, 'content_writer', true), (${ID.multi}, 'accounting', false)`;

      await applyMigrations(old.sql);

      const rows = await old.sql`
        select sr.staff_account_id, sr.role, sr.is_active, r.name
        from staff_roles sr join roles r on r.key = sr.role
        order by sr.staff_account_id, sr.role`;
      expect(rows.map((r) => [r['staff_account_id'], r['role'], r['is_active'], r['name']])).toEqual([
        [ID.admin, 'admin', true, 'Admin'],
        [ID.multi, 'content_writer', true, 'Content Writer'],
        [ID.multi, 'accounting', false, 'Accounting'],
      ]);
    } finally {
      await old.drop();
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

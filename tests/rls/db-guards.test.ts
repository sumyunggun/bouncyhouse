import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ID, as, asSuperuser, createTestDb, errorOf, switchActor, type Sql, type TestDb, type Tx } from './harness';

// Database guards (issue #60). The last active Admin can never be removed:
// not by deactivating its Staff Account, deactivating, moving or deleting
// its admin Role assignment, nor by deactivating the admin Role in the
// Roles list, whoever asks and however the changes are combined or raced.
// And a Review's rating, when it has one, is a whole number from 1 to 5.

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db?.drop();
});

const LAST_ADMIN = 'the last active Admin cannot be removed';

// Runs fn in a transaction with no signed-in user (migrations, seeds, the
// service role), always rolled back.
async function rolledBack<T>(sql: Sql, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await sql.reserve();
  try {
    await tx`begin`;
    return await fn(tx);
  } finally {
    await tx`rollback`;
    tx.release();
  }
}

const superuser = (tx: Tx, fn: () => Promise<unknown>) => asSuperuser(tx, fn);
const grantLeafAdmin = (tx: Tx) =>
  superuser(tx, () => tx`insert into staff_roles (staff_account_id, role) values (${ID.staffLeaf}, 'admin')`);

async function activeAdmins(tx: Tx): Promise<string[]> {
  const rows = await tx`
    select sr.staff_account_id as id from staff_roles sr
    join staff_accounts sa on sa.id = sr.staff_account_id
    where sr.role = 'admin' and sr.is_active and sa.is_active
    order by 1`;
  return rows.map((r) => r['id'] as string);
}

describe('the last active Admin cannot be removed', () => {
  const refusals: [string, (tx: Tx) => Promise<unknown>][] = [
    ['deactivating its Staff Account', (tx) => tx`update staff_accounts set is_active = false where id = ${ID.admin}`],
    [
      'deactivating its admin Role assignment',
      (tx) => tx`update staff_roles set is_active = false where staff_account_id = ${ID.admin} and role = 'admin'`,
    ],
    [
      'changing its admin Role assignment to another Role',
      (tx) => tx`update staff_roles set role = 'accounting' where staff_account_id = ${ID.admin} and role = 'admin'`,
    ],
    [
      'deactivating every admin assignment in one statement',
      (tx) => tx`update staff_roles set is_active = false where role = 'admin'`,
    ],
  ];

  for (const [path, change] of refusals) {
    test(`Admin is refused ${path}`, async () => {
      const err = await errorOf(as(db.sql, 'admin', change));
      expect(err.message).toContain(LAST_ADMIN);
    });

    test(`a session with no signed-in user is refused ${path}`, async () => {
      const err = await errorOf(rolledBack(db.sql, change));
      expect(err.message).toContain(LAST_ADMIN);
    });
  }

  test('moving its admin Role assignment to an inactive Staff Account is refused', async () => {
    const err = await errorOf(
      as(db.sql, 'admin', async (tx) => {
        await tx`update staff_accounts set is_active = false where id = ${ID.staffLeaf}`;
        await tx`update staff_roles set staff_account_id = ${ID.staffLeaf} where staff_account_id = ${ID.admin} and role = 'admin'`;
      }),
    );
    expect(err.message).toContain(LAST_ADMIN);
  });

  test('deactivating the account and its assignment together in one statement is refused', async () => {
    const err = await errorOf(
      rolledBack(
        db.sql,
        (tx) => tx`
          with account as (update staff_accounts set is_active = false where id = ${ID.admin})
          update staff_roles set is_active = false where staff_account_id = ${ID.admin} and role = 'admin'`,
      ),
    );
    expect(err.message).toContain(LAST_ADMIN);
  });

  test('Admin cannot delete its assignment or account through the API at all', async () => {
    const assignment = await errorOf(
      as(db.sql, 'admin', (tx) => tx`delete from staff_roles where staff_account_id = ${ID.admin} and role = 'admin'`),
    );
    expect(assignment.message).toContain('permission denied for table staff_roles');
    const account = await errorOf(as(db.sql, 'admin', (tx) => tx`delete from staff_accounts where id = ${ID.admin}`));
    expect(account.message).toContain('permission denied for table staff_accounts');
  });

  test('deleting its admin Role assignment with no signed-in user is refused', async () => {
    const err = await errorOf(
      rolledBack(db.sql, (tx) => tx`delete from staff_roles where staff_account_id = ${ID.admin} and role = 'admin'`),
    );
    expect(err.message).toContain(LAST_ADMIN);
  });

  test('deactivating the admin Role in the Roles list is refused', async () => {
    const err = await errorOf(as(db.sql, 'admin', (tx) => tx`update roles set is_active = false where key = 'admin'`));
    expect(err.message).toContain('the admin Role cannot be deactivated');
  });

  test('another Admin whose Staff Account is inactive does not count', async () => {
    const err = await errorOf(
      as(db.sql, 'admin', async (tx) => {
        await grantLeafAdmin(tx);
        await tx`update staff_accounts set is_active = false where id = ${ID.staffLeaf}`;
        await tx`update staff_accounts set is_active = false where id = ${ID.admin}`;
      }),
    );
    expect(err.message).toContain(LAST_ADMIN);
  });

  test('another Admin whose assignment is inactive does not count', async () => {
    const err = await errorOf(
      as(db.sql, 'admin', async (tx) => {
        await grantLeafAdmin(tx);
        await tx`update staff_roles set is_active = false where staff_account_id = ${ID.staffLeaf} and role = 'admin'`;
        await tx`update staff_roles set is_active = false where staff_account_id = ${ID.admin} and role = 'admin'`;
      }),
    );
    expect(err.message).toContain(LAST_ADMIN);
  });

  test('the last Admin can still be edited, and its other Roles changed', async () => {
    const admins = await as(db.sql, 'admin', async (tx) => {
      expect((await tx`update staff_accounts set display_name = 'Only Admin', notify_new_items = false where id = ${ID.admin}`).count).toBe(1);
      expect((await tx`update staff_roles set role = role where staff_account_id = ${ID.admin} and role = 'admin'`).count).toBe(1);
      await tx`insert into staff_roles (staff_account_id, role) values (${ID.admin}, 'accounting')`;
      expect(
        (await tx`update staff_roles set is_active = false where staff_account_id = ${ID.admin} and role = 'accounting'`).count,
      ).toBe(1);
      return activeAdmins(tx);
    });
    expect(admins).toEqual([ID.admin]);
  });

  test('other Staff Accounts and Role assignments are deactivated as before', async () => {
    const admins = await as(db.sql, 'admin', async (tx) => {
      expect((await tx`update staff_accounts set is_active = false where id <> ${ID.admin}`).count).toBe(4);
      expect((await tx`update staff_roles set is_active = false where role <> 'admin'`).count).toBe(4);
      return activeAdmins(tx);
    });
    expect(admins).toEqual([ID.admin]);
  });
});

describe('with two active Admins either can be removed', () => {
  const removals: [string, (tx: Tx, id: string) => Promise<unknown>][] = [
    ['deactivating its Staff Account', (tx, id) => tx`update staff_accounts set is_active = false where id = ${id}`],
    [
      'deactivating its admin Role assignment',
      (tx, id) => tx`update staff_roles set is_active = false where staff_account_id = ${id} and role = 'admin'`,
    ],
  ];

  for (const [path, remove] of removals) {
    for (const [who, id, remaining] of [
      ['the other Admin', ID.staffLeaf, ID.admin],
      ['the signed-in Admin itself', ID.admin, ID.staffLeaf],
    ] as const) {
      test(`${path} of ${who}, but not then the one left`, async () => {
        const result = await as(db.sql, 'admin', async (tx) => {
          await grantLeafAdmin(tx);
          expect((await remove(tx, id)).count).toBe(1);
          const admins = await superuser(tx, () => activeAdmins(tx));
          const err = await errorOf(superuser(tx, () => remove(tx, remaining)));
          return { admins, err: err.message };
        });
        expect(result.admins).toEqual([remaining]);
        expect(result.err).toContain(LAST_ADMIN);
      });
    }
  }
});

describe('two Admins removing each other at the same time', () => {
  // A database of its own: these transactions commit.
  let race: TestDb;

  beforeAll(async () => {
    race = await createTestDb();
  });

  afterAll(async () => {
    await race?.drop();
  });

  async function restoreTwoAdmins(): Promise<void> {
    await race.sql`update staff_accounts set is_active = true where id in (${ID.admin}, ${ID.staffLeaf})`;
    await race.sql`
      insert into staff_roles (staff_account_id, role) values (${ID.admin}, 'admin'), (${ID.staffLeaf}, 'admin')
      on conflict (staff_account_id, role) do update set is_active = true`;
  }

  async function begin(isolation: 'read committed' | 'repeatable read'): Promise<Tx> {
    const tx = await race.sql.reserve();
    await tx.unsafe(`begin isolation level ${isolation}`);
    await switchActor(tx, 'admin');
    return tx;
  }

  async function end(tx: Tx): Promise<void> {
    await tx`rollback`.catch(() => undefined);
    tx.release();
  }

  const pending = Symbol('pending');
  const settledWithin = <T>(promise: Promise<T>, ms: number) =>
    Promise.race([promise.then(() => 'done' as const, () => 'done' as const), Bun.sleep(ms).then(() => pending)]);

  const first: [string, (tx: Tx) => Promise<unknown>][] = [
    ['deactivates the other Admin', (tx) => tx`update staff_roles set is_active = false where staff_account_id = ${ID.staffLeaf} and role = 'admin'`],
    ["deactivates the other Admin's Staff Account", (tx) => tx`update staff_accounts set is_active = false where id = ${ID.staffLeaf}`],
  ];

  for (const [what, removeOther] of first) {
    test(`while one ${what}, the other's own removal waits and is then refused`, async () => {
      await restoreTwoAdmins();
      const one = await begin('read committed');
      const two = await begin('read committed');
      try {
        await removeOther(one);
        const removeSelf = two`update staff_accounts set is_active = false where id = ${ID.admin}`.then(
          () => null,
          (err: Error) => err,
        );
        expect(await settledWithin(removeSelf, 300)).toBe(pending);
        await one`commit`;
        const err = await removeSelf;
        expect(err?.message).toContain(LAST_ADMIN);
      } finally {
        await end(one);
        await end(two);
      }
      const admins = await race.sql`
        select sr.staff_account_id as id from staff_roles sr join staff_accounts sa on sa.id = sr.staff_account_id
        where sr.role = 'admin' and sr.is_active and sa.is_active`;
      expect(admins.map((r) => r['id'])).toEqual([ID.admin]);
    });
  }

  test('when both removals are in flight at once, one succeeds and the other is refused, never deadlocked', async () => {
    await restoreTwoAdmins();
    // Holds each removed row for a moment before it is checked, so both
    // statements have changed their row before either is judged.
    await race.sql.unsafe(`
      create function public.pause_before_check() returns trigger language plpgsql as
        $$ begin perform pg_sleep(0.3); return null; end $$;
      create trigger "a_pause_before_check" after update on public.staff_roles
        for each row execute function public.pause_before_check();`);
    const one = await race.sql.reserve();
    const two = await race.sql.reserve();
    try {
      const removals = await Promise.allSettled([
        one`update staff_roles set is_active = false where staff_account_id = ${ID.staffLeaf} and role = 'admin'`,
        two`update staff_roles set is_active = false where staff_account_id = ${ID.admin} and role = 'admin'`,
      ]);
      expect(removals.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
      const refused = removals.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect((refused.reason as Error).message).toContain(LAST_ADMIN);
    } finally {
      one.release();
      two.release();
      await race.sql.unsafe(`
        drop trigger "a_pause_before_check" on public.staff_roles;
        drop function public.pause_before_check();`);
    }
    const [row] = await race.sql`
      select count(*)::int as n from staff_roles sr join staff_accounts sa on sa.id = sr.staff_account_id
      where sr.role = 'admin' and sr.is_active and sa.is_active`;
    expect(row['n']).toBe(1);
  });

  test('a repeatable-read transaction that saw the other Admin before it was removed is refused', async () => {
    await restoreTwoAdmins();
    const two = await begin('repeatable read');
    const one = await begin('read committed');
    try {
      expect((await two`select count(*)::int as n from staff_roles where role = 'admin' and is_active`)[0]['n']).toBe(2);
      await one`update staff_roles set is_active = false where staff_account_id = ${ID.staffLeaf} and role = 'admin'`;
      await one`commit`;
      const err = await errorOf(two`update staff_roles set is_active = false where staff_account_id = ${ID.admin} and role = 'admin'`);
      expect(err.message).toMatch(/could not serialize access|the last active Admin cannot be removed/);
    } finally {
      await end(one);
      await end(two);
    }
    const [row] = await race.sql`
      select count(*)::int as n from staff_roles sr join staff_accounts sa on sa.id = sr.staff_account_id
      where sr.role = 'admin' and sr.is_active and sa.is_active`;
    expect(row['n']).toBe(1);
  });
});

describe('a Review rating is a whole number from 1 to 5', () => {
  const insertReview = (tx: Tx, rating: number | null) =>
    tx`insert into reviews (booking_id, text, rating) values (${ID.booking}, 'Rated', ${rating}) returning rating`;

  for (const rating of [0, 6, -1, 100]) {
    test(`Admin cannot save a rating of ${rating}`, async () => {
      const inserted = await errorOf(as(db.sql, 'admin', (tx) => insertReview(tx, rating)));
      expect(inserted.message).toContain('reviews_rating_range');
      const updated = await errorOf(
        as(db.sql, 'admin', (tx) => tx`update reviews set rating = ${rating} where id = ${ID.reviewPending}`),
      );
      expect(updated.message).toContain('reviews_rating_range');
    });
  }

  test('nor can a session with no signed-in user', async () => {
    const err = await errorOf(rolledBack(db.sql, (tx) => insertReview(tx, 6)));
    expect(err.message).toContain('reviews_rating_range');
  });

  test('every rating from 1 to 5 is accepted, and so is no rating', async () => {
    const saved = await as(db.sql, 'admin', async (tx) => {
      const out: (number | null)[] = [];
      for (const rating of [1, 2, 3, 4, 5, null]) {
        out.push((await insertReview(tx, rating))[0]['rating'] as number | null);
      }
      return out;
    });
    expect(saved).toEqual([1, 2, 3, 4, 5, null]);
  });
});

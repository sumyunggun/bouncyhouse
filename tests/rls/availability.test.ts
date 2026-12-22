import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ACTORS, ID, as, asSuperuser, createTestDb, errorOf, type Actor, type TestDb, type Tx } from './harness';

// item_availability(event_date) (issue #36): how many free Units each
// active Catalog Item has on a date, for the products page to show before
// a Booking is submitted. It answers with counts only, never which Unit,
// Booking or Customer, and refuses dates outside the bookable window.

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db.drop();
});

// A date relative to the database's today, as an ISO string.
async function daysFromToday(tx: Tx, days: number): Promise<string> {
  const [row] = await tx`select (current_date + ${days}::int)::text as d`;
  return row['d'] as string;
}

async function availability(tx: Tx, eventDate: string | null) {
  return tx`select * from public.item_availability(${eventDate}::date) order by catalog_item_id`;
}

// Marks a Unit as taken on a date, as an earlier Booking would, inside the
// caller's rolled-back transaction.
async function taken(tx: Tx, unitId: string, eventDate: string, isActive = true): Promise<void> {
  await asSuperuser(
    tx,
    () => tx`insert into booking_item_units (booking_item_id, unit_id, event_date, is_active)
             values (${ID.bookingItem}, ${unitId}, ${eventDate}, ${isActive})`,
  );
}

describe('item_availability: what it returns', () => {
  for (const actor of ACTORS) {
    test(`${actor} gets one row per active Catalog Item with only its id, whether it tracks Units and its free count`, async () => {
      const rows = await as(db.sql, actor as Actor, async (tx) => availability(tx, await daysFromToday(tx, 30)));
      expect(rows.columns.map((column) => column.name)).toEqual(['catalog_item_id', 'tracks_units', 'free_units']);
      expect([...rows]).toEqual([
        { catalog_item_id: ID.catalogItem, tracks_units: true, free_units: 2 },
        { catalog_item_id: ID.catalogItemLeaf, tracks_units: false, free_units: null },
        { catalog_item_id: ID.catalogItemPromo, tracks_units: false, free_units: null },
      ]);
    });
  }

  test('a Unit taken on the date is not free; one taken on another date is', async () => {
    const rows = await as(db.sql, 'anon', async (tx) => {
      const day = await daysFromToday(tx, 40);
      await taken(tx, ID.unit, day);
      await taken(tx, ID.unitLeaf, await daysFromToday(tx, 41));
      return availability(tx, day);
    });
    expect(rows[0]).toEqual({ catalog_item_id: ID.catalogItem, tracks_units: true, free_units: 1 });
  });

  test('every Unit taken leaves the item tracked with nothing free', async () => {
    const rows = await as(db.sql, 'anon', async (tx) => {
      const day = await daysFromToday(tx, 42);
      await taken(tx, ID.unit, day);
      await taken(tx, ID.unitLeaf, day);
      return availability(tx, day);
    });
    expect(rows[0]).toEqual({ catalog_item_id: ID.catalogItem, tracks_units: true, free_units: 0 });
  });

  test('a deactivated claim still holds its Unit, as submit_booking() sees it', async () => {
    const rows = await as(db.sql, 'anon', async (tx) => {
      const day = await daysFromToday(tx, 43);
      await taken(tx, ID.unit, day, false);
      return availability(tx, day);
    });
    expect(rows[0]['free_units']).toBe(1);
  });

  test('a deactivated Unit is never free', async () => {
    const rows = await as(db.sql, 'anon', async (tx) => {
      await asSuperuser(tx, () => tx`update units set is_active = false where id = ${ID.unit}`);
      return availability(tx, await daysFromToday(tx, 44));
    });
    expect(rows[0]).toEqual({ catalog_item_id: ID.catalogItem, tracks_units: true, free_units: 1 });
  });

  test('an item whose Units are all deactivated is untracked, as submit_booking() treats it for the public', async () => {
    const rows = await as(db.sql, 'anon', async (tx) => {
      await asSuperuser(tx, () => tx`update units set is_active = false where catalog_item_id = ${ID.catalogItem}`);
      return availability(tx, await daysFromToday(tx, 45));
    });
    expect(rows[0]).toEqual({ catalog_item_id: ID.catalogItem, tracks_units: false, free_units: null });
  });

  test('a deactivated Catalog Item is left out', async () => {
    const rows = await as(db.sql, 'anon', async (tx) => {
      await asSuperuser(tx, () => tx`update catalog_items set is_active = false where id = ${ID.catalogItemLeaf}`);
      return availability(tx, await daysFromToday(tx, 46));
    });
    expect(rows.map((row) => row['catalog_item_id'])).toEqual([ID.catalogItem, ID.catalogItemPromo]);
  });

  test('reveals nothing about Bookings: no Unit, Booking, Booking Item or Customer in the answer', async () => {
    const text = await as(db.sql, 'anon', async (tx) => {
      const day = await daysFromToday(tx, 47);
      await taken(tx, ID.unit, day);
      return JSON.stringify([...(await availability(tx, day))]);
    });
    for (const secret of [ID.unit, ID.unitLeaf, ID.booking, ID.bookingItem, ID.bookingItemUnit, 'Customer One', 'Castle']) {
      expect(text).not.toContain(secret);
    }
  });
});

describe('item_availability: the bookable window', () => {
  const REFUSAL = 'Choose an event date from today up to two years ahead';

  for (const [label, days] of [
    ['today', 0],
    ['two years ahead', null],
  ] as const) {
    test(`answers for ${label}`, async () => {
      const rows = await as(db.sql, 'anon', async (tx) => {
        const day =
          days === null
            ? ((await tx`select (current_date + interval '2 years')::date::text as d`)[0]['d'] as string)
            : await daysFromToday(tx, days);
        return availability(tx, day);
      });
      expect(rows.length).toBe(3);
    });
  }

  for (const [label, dateSql] of [
    ['yesterday', `current_date - 1`],
    ['the day after two years ahead', `(current_date + interval '2 years')::date + 1`],
    ['a long-past date', `'1999-01-01'::date`],
  ] as const) {
    test(`refuses ${label} with a message that says nothing about Bookings`, async () => {
      const err = await as(db.sql, 'anon', async (tx) => {
        await taken(tx, ID.unit, await daysFromToday(tx, -1));
        return errorOf(tx.unsafe(`select * from public.item_availability(${dateSql})`));
      });
      expect(err.message).toBe(REFUSAL);
      expect((err as Error & { code?: string }).code).toBe('22023');
    });
  }

  test('refuses a missing date', async () => {
    const err = await as(db.sql, 'anon', async (tx) => errorOf(availability(tx, null)));
    expect(err.message).toBe(REFUSAL);
  });
});

describe('item_availability: how it runs', () => {
  test('is SECURITY DEFINER with an empty search_path, executable by the API roles and not by PUBLIC', async () => {
    const [row] = await db.sql`
      select has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
             has_function_privilege('service_role', p.oid, 'execute') as service_role,
             exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE') as public,
             p.prosecdef as security_definer,
             p.proconfig as config,
             p.provolatile as volatility
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'item_availability'`;
    expect(row).toEqual({
      anon: true,
      authenticated: true,
      service_role: true,
      public: false,
      security_definer: true,
      config: ['search_path=""'],
      volatility: 's',
    });
  });

  test('does not let the public read booking_item_units directly', async () => {
    const err = await as(db.sql, 'anon', async (tx) => errorOf(tx`select * from booking_item_units`));
    expect(err.message).toContain('permission denied');
  });
});

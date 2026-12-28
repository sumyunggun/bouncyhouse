import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  ACTORS,
  ID,
  applyMigrations,
  as,
  asSuperuser,
  createDbAsOf,
  createTestDb,
  errorOf,
  seed,
  switchActor,
  type Actor,
  type TestDb,
  type Tx,
} from './harness';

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

  test('a deactivated claim does not hold its Unit', async () => {
    const rows = await as(db.sql, 'anon', async (tx) => {
      const day = await daysFromToday(tx, 43);
      await taken(tx, ID.unit, day, false);
      return availability(tx, day);
    });
    expect(rows[0]['free_units']).toBe(2);
  });

  test('a deactivated Unit is never free', async () => {
    const rows = await as(db.sql, 'anon', async (tx) => {
      await asSuperuser(tx, () => tx`update units set is_active = false where id = ${ID.unit}`);
      return availability(tx, await daysFromToday(tx, 44));
    });
    expect(rows[0]).toEqual({ catalog_item_id: ID.catalogItem, tracks_units: true, free_units: 1 });
  });

  test('an item whose Units are all deactivated has nothing free', async () => {
    const rows = await as(db.sql, 'anon', async (tx) => {
      await asSuperuser(tx, () => tx`update units set is_active = false where catalog_item_id = ${ID.catalogItem}`);
      return availability(tx, await daysFromToday(tx, 45));
    });
    expect(rows[0]).toEqual({ catalog_item_id: ID.catalogItem, tracks_units: true, free_units: 0 });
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

// Submits a Booking for the public on a date, as the storefront does.
function submit(
  tx: Tx,
  name: string,
  eventDate: string,
  quantity: number,
  { itemId = ID.catalogItem as string, zoneId = ID.zone as string | null, key = null as string | null } = {},
) {
  return tx`select public.submit_booking(
    customer_name => ${name},
    customer_contact => '+27555555555',
    customer_email => null,
    event_date => ${eventDate}::date,
    delivery_zone_id => ${zoneId},
    items => ${JSON.stringify([{ catalog_item_id: itemId, quantity }])}::jsonb,
    idempotency_key => ${key}
  )`;
}

// Runs a statement that must fail, keeps the transaction usable, and
// returns the message it failed with.
async function refusal(tx: Tx, run: () => Promise<unknown>): Promise<string> {
  await tx`savepoint before_refusal`;
  const err = await errorOf(run());
  await tx`rollback to savepoint before_refusal`;
  return err.message;
}

async function castlesFree(tx: Tx, day: string): Promise<number> {
  const rows = await availability(tx, day);
  return rows.find((row) => row['catalog_item_id'] === ID.catalogItem)?.['free_units'] as number;
}

function bookingsOf(tx: Tx, name: string) {
  return asSuperuser(tx, () => tx`select id from bookings where customer_name = ${name}`);
}

const NOT_ENOUGH = 'Not enough available for that date';

describe('a Booking that no longer stands frees its Units (issue #36)', () => {
  // Runs fn as Admin after "First" has booked both Jumping Castles.
  async function withBothBooked<T>(fn: (tx: Tx, day: string) => Promise<T>): Promise<T> {
    return as(db.sql, 'anon', async (tx) => {
      const day = await daysFromToday(tx, 60);
      await submit(tx, 'First', day, 2);
      expect(await castlesFree(tx, day)).toBe(0);
      await switchActor(tx, 'admin');
      return fn(tx, day);
    });
  }

  for (const [label, end, restore] of [
    ['cancelled', `status = 'cancelled'`, `status = 'confirmed'`],
    ['rejected', `status = 'rejected'`, `status = 'pending'`],
    ['deactivated', `is_active = false`, `is_active = true`],
  ] as const) {
    test(`a ${label} Booking's Units are free and can be booked by someone else`, async () => {
      await withBothBooked(async (tx, day) => {
        await tx.unsafe(`update bookings set ${end} where customer_name = 'First'`);
        await switchActor(tx, 'anon');
        expect(await castlesFree(tx, day)).toBe(2);
        await submit(tx, 'Second', day, 2);
        expect(await castlesFree(tx, day)).toBe(0);
      });
    });

    test(`a ${label} Booking takes its Units again when it is restored`, async () => {
      await withBothBooked(async (tx, day) => {
        await tx.unsafe(`update bookings set ${end} where customer_name = 'First'`);
        await tx.unsafe(`update bookings set ${restore} where customer_name = 'First'`);
        expect(await castlesFree(tx, day)).toBe(0);
      });
    });

    test(`a ${label} Booking cannot be restored once one of its Units is booked by someone else`, async () => {
      await withBothBooked(async (tx, day) => {
        await tx.unsafe(`update bookings set ${end} where customer_name = 'First'`);
        await switchActor(tx, 'anon');
        await submit(tx, 'Second', day, 1);
        await switchActor(tx, 'admin');
        const message = await refusal(tx, () => tx.unsafe(`update bookings set ${restore} where customer_name = 'First'`));
        expect(message).toBe('A Unit of this Booking has since been booked by someone else for that date');
        expect(await castlesFree(tx, day)).toBe(1);
      });
    });
  }

  test('a Booking both cancelled and deactivated holds nothing until both are undone', async () => {
    await withBothBooked(async (tx, day) => {
      await tx`update bookings set status = 'cancelled' where customer_name = 'First'`;
      await tx`update bookings set is_active = false where customer_name = 'First'`;
      await tx`update bookings set status = 'confirmed' where customer_name = 'First'`;
      expect(await castlesFree(tx, day)).toBe(2);
      await tx`update bookings set is_active = true where customer_name = 'First'`;
      expect(await castlesFree(tx, day)).toBe(0);
    });
  });

  test('confirming and completing a Booking keep its Units', async () => {
    await withBothBooked(async (tx, day) => {
      for (const status of ['confirmed', 'completed']) {
        await tx`update bookings set status = ${status} where customer_name = 'First'`;
        expect(await castlesFree(tx, day)).toBe(0);
      }
    });
  });

  test('a deactivated Booking Item frees its Units, and stays freed when its Booking is restored', async () => {
    await withBothBooked(async (tx, day) => {
      const setItem = (isActive: boolean) =>
        tx`update booking_items set is_active = ${isActive}
           where booking_id = (select id from bookings where customer_name = 'First')`;
      await setItem(false);
      expect(await castlesFree(tx, day)).toBe(2);
      await tx`update bookings set status = 'cancelled' where customer_name = 'First'`;
      await tx`update bookings set status = 'confirmed' where customer_name = 'First'`;
      expect(await castlesFree(tx, day)).toBe(2);
      await setItem(true);
      expect(await castlesFree(tx, day)).toBe(0);
    });
  });
});

describe('inactive Units, Catalog Items and Delivery Zones cannot be booked (issue #36)', () => {
  test('a deactivated Unit is not given to a Booking', async () => {
    await as(db.sql, 'anon', async (tx) => {
      const day = await daysFromToday(tx, 61);
      await asSuperuser(tx, () => tx`update units set is_active = false where id = ${ID.unit}`);
      expect(await refusal(tx, () => submit(tx, 'Two', day, 2))).toBe(NOT_ENOUGH);
      await submit(tx, 'One', day, 1);
      const given = await asSuperuser(tx, () => tx`select unit_id from booking_item_units where event_date = ${day}`);
      expect(given.map((row) => row['unit_id'])).toEqual([ID.unitLeaf]);
    });
  });

  for (const actor of ['anon', 'nonstaff', 'admin'] as const) {
    test(`${actor} cannot book an item whose Units are all deactivated`, async () => {
      await as(db.sql, actor, async (tx) => {
        const day = await daysFromToday(tx, 62);
        await asSuperuser(tx, () => tx`update units set is_active = false where catalog_item_id = ${ID.catalogItem}`);
        expect(await refusal(tx, () => submit(tx, 'None left', day, 1))).toBe(NOT_ENOUGH);
        expect((await bookingsOf(tx, 'None left')).length).toBe(0);
      });
    });

    test(`${actor} cannot book a deactivated Catalog Item, and is told it is not available`, async () => {
      await as(db.sql, actor, async (tx) => {
        const day = await daysFromToday(tx, 63);
        await asSuperuser(tx, () => tx`update catalog_items set is_active = false where id = ${ID.catalogItemLeaf}`);
        const message = await refusal(tx, () => submit(tx, 'Retired item', day, 1, { itemId: ID.catalogItemLeaf }));
        expect(message).toBe(NOT_ENOUGH);
        expect((await bookingsOf(tx, 'Retired item')).length).toBe(0);
      });
    });

    test(`${actor} cannot book into a deactivated Delivery Zone`, async () => {
      await as(db.sql, actor, async (tx) => {
        const day = await daysFromToday(tx, 64);
        await asSuperuser(tx, () => tx`update delivery_zones set is_active = false where id = ${ID.zoneLeaf}`);
        const message = await refusal(tx, () => submit(tx, 'Retired zone', day, 1, { zoneId: ID.zoneLeaf }));
        expect(message).toBe('That Delivery Zone is no longer available');
        expect((await bookingsOf(tx, 'Retired zone')).length).toBe(0);
      });
    });
  }

  test('a Booking outside every Delivery Zone is still accepted', async () => {
    await as(db.sql, 'anon', async (tx) => {
      await submit(tx, 'No zone', await daysFromToday(tx, 65), 1, { zoneId: null });
      expect((await bookingsOf(tx, 'No zone')).length).toBe(1);
    });
  });

  test('retrying a saved Booking succeeds even when its Delivery Zone has been deactivated since', async () => {
    await as(db.sql, 'anon', async (tx) => {
      const day = await daysFromToday(tx, 66);
      const key = crypto.randomUUID();
      await submit(tx, 'Retry', day, 1, { key });
      await asSuperuser(tx, () => tx`update delivery_zones set is_active = false where id = ${ID.zone}`);
      await submit(tx, 'Retry', day, 1, { key });
      expect((await bookingsOf(tx, 'Retry')).length).toBe(1);
    });
  });
});

describe('two Bookings for the last Unit at the same moment (issue #36)', () => {
  // The other Booking's claim is written but not committed when this one
  // picks the same Unit, so this one waits on the unique index and loses
  // once the other commits. Triggers are off for the other session, so it
  // holds no lock on the Unit that would make this one skip it.
  test('the one that loses is refused with the same clear message', async () => {
    const other = await db.sql.reserve();
    try {
      await as(db.sql, 'anon', async (tx) => {
        const day = await daysFromToday(tx, 67);
        const [{ pid }] = await tx`select pg_backend_pid() as pid`;
        await other`begin`;
        await other`set local session_replication_role = replica`;
        await other`insert into booking_item_units (booking_item_id, unit_id, event_date) values
          (${ID.bookingItem}, ${ID.unit}, ${day}), (${ID.bookingItem}, ${ID.unitLeaf}, ${day})`;

        const losing = errorOf(submit(tx, 'Loser', day, 1));
        for (let waiting = false; !waiting; ) {
          const [row] = await db.sql`select wait_event_type = 'Lock' as waiting from pg_stat_activity where pid = ${pid}`;
          waiting = row['waiting'] === true;
        }
        await other`commit`;
        expect((await losing).message).toBe(NOT_ENOUGH);
      });
    } finally {
      other.release();
    }
  });
});

describe('Bookings made before Units were released (issue #36)', () => {
  // The last migration applied to the live database before this change.
  const LAST_APPLIED = '0036_last_admin_guard';

  test('those already cancelled or deactivated release their Units, and the rest keep theirs', async () => {
    const old = await createDbAsOf(LAST_APPLIED);
    try {
      await seed(old.sql);
      for (const [name, date, change] of [
        ['Standing', '2027-05-01', null],
        ['Cancelled', '2027-05-02', `status = 'cancelled'`],
        ['Deactivated', '2027-05-03', `is_active = false`],
      ] as const) {
        const [booking] = await old.sql`
          insert into bookings (customer_name, customer_contact, event_date) values (${name}, '+27', ${date}) returning id`;
        const [item] = await old.sql`
          insert into booking_items (booking_id, catalog_item_id, quantity)
          values (${booking['id']}, ${ID.catalogItem}, 1) returning id`;
        await old.sql`insert into booking_item_units (booking_item_id, unit_id, event_date) values (${item['id']}, ${ID.unit}, ${date})`;
        if (change) {
          await old.sql.unsafe(`update bookings set ${change} where id = '${booking['id']}'`);
        }
      }

      await applyMigrations(old.sql);

      const claims = await old.sql`
        select b.customer_name, biu.is_active
        from booking_item_units biu
        join booking_items bi on bi.id = biu.booking_item_id
        join bookings b on b.id = bi.booking_id
        order by biu.event_date`;
      expect(claims.map((row) => [row['customer_name'], row['is_active']])).toEqual([
        ['Customer One', true],
        ['Standing', true],
        ['Cancelled', false],
        ['Deactivated', false],
      ]);
    } finally {
      await old.drop();
    }
  });
});

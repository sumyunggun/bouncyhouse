import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ID, as, asSuperuser, createTestDb, errorOf, type Actor, type TestDb, type Tx } from './harness';

// Promotions (issue #55): a whole-number percentage off one or more
// Catalog Items, live from starts_at (inclusive) until ends_at
// (exclusive). The public reads only live Promotions; effective_price()
// and submit_booking() price an item at its best live discount.
//
// now() is fixed for a whole transaction, so each test builds its
// Promotions relative to it inside the same `as` transaction: a window
// a microsecond away from now() is the closest Postgres timestamps get.

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db?.drop();
});

interface PromotionSpec {
  percentOff: number;
  startsAt: string;
  endsAt: string;
  items: string[];
  isActive?: boolean;
  itemsActive?: boolean;
}

// Inserts a Promotion and its Catalog Item links as the superuser,
// with starts_at and ends_at given as SQL expressions over now().
async function promote(tx: Tx, spec: PromotionSpec): Promise<string> {
  return asSuperuser(tx, async () => {
    const [row] = await tx.unsafe(
      `insert into promotions (name, percent_off, starts_at, ends_at, is_active)
       values ('Test promotion', $1, ${spec.startsAt}, ${spec.endsAt}, $2) returning id`,
      [spec.percentOff, spec.isActive ?? true],
    );
    for (const item of spec.items) {
      await tx`insert into promotion_items (promotion_id, catalog_item_id, is_active)
               values (${row['id']}, ${item}, ${spec.itemsActive ?? true})`;
    }
    return row['id'] as string;
  });
}

const visiblePromotion = async (tx: Tx, id: string) =>
  (await tx`select count(*)::int as n from promotions where id = ${id}`)[0]['n'] === 1;

const visibleLinks = async (tx: Tx, id: string) =>
  (await tx`select count(*)::int as n from promotion_items where promotion_id = ${id}`)[0]['n'] as number;

const effectivePrice = async (tx: Tx, item: string) =>
  (await tx`select public.effective_price(ci)::text as price from catalog_items ci where ci.id = ${item}`)[0]['price'];

const WINDOWS: { label: string; startsAt: string; endsAt: string; live: boolean }[] = [
  { label: 'just before it starts', startsAt: `now() + interval '1 microsecond'`, endsAt: `now() + interval '1 day'`, live: false },
  { label: 'at the moment it starts', startsAt: 'now()', endsAt: `now() + interval '1 day'`, live: true },
  { label: 'just before it ends', startsAt: `now() - interval '1 day'`, endsAt: `now() + interval '1 microsecond'`, live: true },
  { label: 'at the moment it ends', startsAt: `now() - interval '1 day'`, endsAt: 'now()', live: false },
  { label: 'well in the future', startsAt: `now() + interval '7 days'`, endsAt: `now() + interval '14 days'`, live: false },
  { label: 'long expired', startsAt: `now() - interval '14 days'`, endsAt: `now() - interval '7 days'`, live: false },
];

const PUBLIC_AND_NON_ADMIN_STAFF: Actor[] = ['anon', 'nonstaff', 'writer', 'accounting', 'multi'];

describe('who reads a Promotion, by its window', () => {
  for (const window of WINDOWS) {
    for (const actor of PUBLIC_AND_NON_ADMIN_STAFF) {
      test(`${actor} ${window.live ? 'reads' : 'cannot read'} a Promotion ${window.label}, and its links`, async () => {
        const seen = await as(db.sql, actor, async (tx) => {
          const id = await promote(tx, { percentOff: 10, ...window, items: [ID.catalogItem] });
          return { promotion: await visiblePromotion(tx, id), links: await visibleLinks(tx, id) };
        });
        expect(seen).toEqual({ promotion: window.live, links: window.live ? 1 : 0 });
      });
    }

    test(`admin reads a Promotion ${window.label}, and its links`, async () => {
      const seen = await as(db.sql, 'admin', async (tx) => {
        const id = await promote(tx, { percentOff: 10, ...window, items: [ID.catalogItem] });
        return { promotion: await visiblePromotion(tx, id), links: await visibleLinks(tx, id) };
      });
      expect(seen).toEqual({ promotion: true, links: 1 });
    });
  }

  test('the public cannot read an inactive Promotion inside its window, or its links', async () => {
    const seen = await as(db.sql, 'anon', async (tx) => {
      const id = await promote(tx, {
        percentOff: 10,
        startsAt: `now() - interval '1 day'`,
        endsAt: `now() + interval '1 day'`,
        items: [ID.catalogItem],
        isActive: false,
      });
      return { promotion: await visiblePromotion(tx, id), links: await visibleLinks(tx, id) };
    });
    expect(seen).toEqual({ promotion: false, links: 0 });
  });

  test('the public cannot read an inactive link of a live Promotion', async () => {
    const links = await as(db.sql, 'anon', async (tx) => {
      const id = await promote(tx, {
        percentOff: 10,
        startsAt: `now() - interval '1 day'`,
        endsAt: `now() + interval '1 day'`,
        items: [ID.catalogItem],
        itemsActive: false,
      });
      return visibleLinks(tx, id);
    });
    expect(links).toBe(0);
  });
});

describe('only Admin writes Promotions', () => {
  for (const actor of PUBLIC_AND_NON_ADMIN_STAFF) {
    test(`${actor} cannot create a Promotion`, async () => {
      const err = await errorOf(
        as(db.sql, actor, (tx) => tx`insert into promotions (name, percent_off, starts_at, ends_at)
                                       values ('Sneaky', 90, now() - interval '1 day', now() + interval '1 day')`),
      );
      expect(err.message).toMatch(/permission denied for table|violates row-level security policy/);
    });

    test(`${actor} cannot change a live Promotion's discount`, async () => {
      const outcome = await as(db.sql, actor, (tx) => tx`update promotions set percent_off = 99 where id = ${ID.promotionLive}`).then(
        (result) => result.count,
        (err: Error) => err.message,
      );
      if (actor === 'anon') expect(outcome).toContain('permission denied for table');
      else expect(outcome).toBe(0);
    });
  }

  test('Admin creates, edits and deactivates a Promotion', async () => {
    const result = await as(db.sql, 'admin', async (tx) => {
      const [row] = await tx`insert into promotions (name, percent_off, starts_at, ends_at)
                             values ('Weekend rate', 20, now(), now() + interval '2 days') returning id`;
      await tx`insert into promotion_items (promotion_id, catalog_item_id) values (${row['id']}, ${ID.catalogItem})`;
      const edited = await tx`update promotions set percent_off = 25 where id = ${row['id']}`;
      const deactivated = await tx`update promotions set is_active = false where id = ${row['id']}`;
      return { edited: edited.count, deactivated: deactivated.count };
    });
    expect(result).toEqual({ edited: 1, deactivated: 1 });
  });
});

describe('a Promotion must make sense', () => {
  const insert = (tx: Tx, percentOff: number, startsAt: string, endsAt: string) =>
    tx.unsafe(
      `insert into promotions (name, percent_off, starts_at, ends_at) values ('Bad', $1, ${startsAt}, ${endsAt})`,
      [percentOff],
    );

  for (const [label, percentOff] of [['0%', 0], ['101%', 101], ['a negative percentage', -5]] as const) {
    test(`refuses ${label} off`, async () => {
      const err = await errorOf(as(db.sql, 'admin', (tx) => insert(tx, percentOff, 'now()', `now() + interval '1 day'`)));
      expect(err.message).toContain('promotions_percent_off_range');
    });
  }

  test('accepts 1% and 100% off', async () => {
    await as(db.sql, 'admin', async (tx) => {
      await insert(tx, 1, 'now()', `now() + interval '1 day'`);
      await insert(tx, 100, 'now()', `now() + interval '1 day'`);
    });
  });

  for (const [label, endsAt] of [['at its start', 'now()'], ['before its start', `now() - interval '1 second'`]] as const) {
    test(`refuses an end ${label}`, async () => {
      const err = await errorOf(as(db.sql, 'admin', (tx) => insert(tx, 10, 'now()', endsAt)));
      expect(err.message).toContain('promotions_ends_after_starts');
    });
  }

  test('links a Catalog Item to a Promotion at most once', async () => {
    const err = await errorOf(
      as(db.sql, 'admin', (tx) => tx`insert into promotion_items (promotion_id, catalog_item_id)
                                      values (${ID.promotionLive}, ${ID.catalogItemPromo})`),
    );
    expect(err.message).toContain('promotion_items_promotion_catalog_item');
  });
});

describe('effective_price(): a Catalog Item price after its best live Promotion', () => {
  const live = { startsAt: `now() - interval '1 day'`, endsAt: `now() + interval '1 day'` };

  test('is the regular price with no Promotion', async () => {
    expect(await as(db.sql, 'anon', (tx) => effectivePrice(tx, ID.catalogItem))).toBe('500.00');
  });

  // Admin reads every Promotion, so for Admin only the function's own
  // window check keeps a Promotion out.
  for (const actor of ['anon', 'admin'] as const) {
    for (const window of WINDOWS) {
      test(`for ${actor}, ${window.live ? 'takes' : 'ignores'} a Promotion ${window.label}`, async () => {
        const price = await as(db.sql, actor, async (tx) => {
          await promote(tx, { percentOff: 10, ...window, items: [ID.catalogItem] });
          return effectivePrice(tx, ID.catalogItem);
        });
        expect(price).toBe(window.live ? '450.00' : '500.00');
      });
    }
  }

  test('ignores an inactive Promotion and an inactive link', async () => {
    const price = await as(db.sql, 'anon', async (tx) => {
      await promote(tx, { percentOff: 10, ...live, items: [ID.catalogItem], isActive: false });
      await promote(tx, { percentOff: 20, ...live, items: [ID.catalogItem], itemsActive: false });
      return effectivePrice(tx, ID.catalogItem);
    });
    expect(price).toBe('500.00');
  });

  test('takes the largest discount when live Promotions overlap', async () => {
    const price = await as(db.sql, 'anon', async (tx) => {
      await promote(tx, { percentOff: 10, ...live, items: [ID.catalogItem] });
      await promote(tx, { percentOff: 25, ...live, items: [ID.catalogItem, ID.catalogItemLeaf] });
      await promote(tx, { percentOff: 15, ...live, items: [ID.catalogItem] });
      return [await effectivePrice(tx, ID.catalogItem), await effectivePrice(tx, ID.catalogItemLeaf)];
    });
    expect(price).toEqual(['375.00', '225.00']);
  });

  test('discounts only the Catalog Items the Promotion names', async () => {
    const price = await as(db.sql, 'anon', async (tx) => {
      await promote(tx, { percentOff: 50, ...live, items: [ID.catalogItemLeaf] });
      return effectivePrice(tx, ID.catalogItem);
    });
    expect(price).toBe('500.00');
  });

  test('rounds to the cent, half up', async () => {
    const prices = await as(db.sql, 'anon', async (tx) => {
      await asSuperuser(tx, () => tx`update catalog_items set price = 100.05 where id = ${ID.catalogItemLeaf}`);
      await promote(tx, { percentOff: 50, ...live, items: [ID.catalogItemLeaf] });
      await asSuperuser(tx, () => tx`update catalog_items set price = 333.33 where id = ${ID.catalogItem}`);
      await promote(tx, { percentOff: 15, ...live, items: [ID.catalogItem] });
      return [await effectivePrice(tx, ID.catalogItemLeaf), await effectivePrice(tx, ID.catalogItem)];
    });
    expect(prices).toEqual(['50.03', '283.33']);
  });

  test('is 0.00 at 100% off', async () => {
    const price = await as(db.sql, 'anon', async (tx) => {
      await promote(tx, { percentOff: 100, ...live, items: [ID.catalogItem] });
      return effectivePrice(tx, ID.catalogItem);
    });
    expect(price).toBe('0.00');
  });

  test('Admin, who reads every Promotion, still gets only the live discount', async () => {
    const price = await as(db.sql, 'admin', async (tx) => {
      await promote(tx, { percentOff: 90, startsAt: `now() + interval '1 day'`, endsAt: `now() + interval '2 days'`, items: [ID.catalogItem] });
      await promote(tx, { percentOff: 80, ...live, items: [ID.catalogItem], isActive: false });
      await promote(tx, { percentOff: 10, ...live, items: [ID.catalogItem] });
      return effectivePrice(tx, ID.catalogItem);
    });
    expect(price).toBe('450.00');
  });

  test('the seeded live Promotion discounts its Catalog Item for the public', async () => {
    expect(await as(db.sql, 'anon', (tx) => effectivePrice(tx, ID.catalogItemPromo))).toBe('360.00');
  });

  test('anon and signed-in users may call it, and it runs with the caller’s rights', async () => {
    const [row] = await db.sql`
      select has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
             p.prosecdef as security_definer, p.provolatile as volatility
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'effective_price'`;
    expect(row).toEqual({ anon: true, authenticated: true, security_definer: false, volatility: 's' });
  });
});

describe('submit_booking() snapshots the effective price', () => {
  const live = { startsAt: `now() - interval '1 day'`, endsAt: `now() + interval '1 day'` };

  const submit = (tx: Tx, name: string, items: unknown) =>
    tx`select public.submit_booking(
         customer_name => ${name},
         customer_contact => '+27555555555',
         customer_email => null,
         event_date => '2030-03-03'::date,
         delivery_zone_id => ${ID.zone},
         items => ${JSON.stringify(items)}::jsonb,
         idempotency_key => null
       )`;

  const unitPrices = (tx: Tx, name: string) =>
    asSuperuser(tx, async () =>
      (
        await tx`select bi.catalog_item_id, bi.unit_price::text as unit_price
                 from booking_items bi join bookings b on b.id = bi.booking_id
                 where b.customer_name = ${name} order by bi.catalog_item_id`
      ).map((r) => [r['catalog_item_id'], r['unit_price']]),
    );

  test('records the best live discount, item by item', async () => {
    const prices = await as(db.sql, 'anon', async (tx) => {
      await promote(tx, { percentOff: 10, ...live, items: [ID.catalogItem] });
      await promote(tx, { percentOff: 30, ...live, items: [ID.catalogItem] });
      await submit(tx, 'Promo Customer', [
        { catalog_item_id: ID.catalogItem, quantity: 1 },
        { catalog_item_id: ID.catalogItemLeaf, quantity: 2 },
      ]);
      return unitPrices(tx, 'Promo Customer');
    });
    expect(prices).toEqual([
      [ID.catalogItem, '350.00'],
      [ID.catalogItemLeaf, '300.00'],
    ]);
  });

  for (const window of WINDOWS) {
    test(`records the ${window.live ? 'discounted' : 'regular'} price for a Promotion ${window.label}`, async () => {
      const prices = await as(db.sql, 'anon', async (tx) => {
        await promote(tx, { percentOff: 20, ...window, items: [ID.catalogItemLeaf] });
        await submit(tx, 'Window Customer', [{ catalog_item_id: ID.catalogItemLeaf, quantity: 1 }]);
        return unitPrices(tx, 'Window Customer');
      });
      expect(prices).toEqual([[ID.catalogItemLeaf, window.live ? '240.00' : '300.00']]);
    });
  }

  test('ignores any price the caller sends with an item', async () => {
    const prices = await as(db.sql, 'anon', async (tx) => {
      await submit(tx, 'Haggler', [{ catalog_item_id: ID.catalogItemLeaf, quantity: 1, unit_price: 1, price: 1 }]);
      return unitPrices(tx, 'Haggler');
    });
    expect(prices).toEqual([[ID.catalogItemLeaf, '300.00']]);
  });

  test('a signed-in Admin, who reads future Promotions, is still charged the live price', async () => {
    const prices = await as(db.sql, 'admin', async (tx) => {
      await promote(tx, { percentOff: 50, startsAt: `now() + interval '1 hour'`, endsAt: `now() + interval '2 hours'`, items: [ID.catalogItemLeaf] });
      await submit(tx, 'Admin Customer', [{ catalog_item_id: ID.catalogItemLeaf, quantity: 1 }]);
      return unitPrices(tx, 'Admin Customer');
    });
    expect(prices).toEqual([[ID.catalogItemLeaf, '300.00']]);
  });
});

describe('the events log records every Promotion change', () => {
  test('Admin creating, editing, relinking and deactivating a Promotion is logged', async () => {
    const events = await as(db.sql, 'admin', async (tx) => {
      const [last] = await asSuperuser(tx, () => tx`select coalesce(max(id), 0)::int as id from events_log`);
      const [row] = await tx`insert into promotions (name, percent_off, starts_at, ends_at)
                             values ('Weekend rate', 20, '2030-01-04T00:00:00Z', '2030-01-06T00:00:00Z') returning id`;
      await tx`insert into promotion_items (promotion_id, catalog_item_id) values (${row['id']}, ${ID.catalogItem})`;
      await tx`update promotions set percent_off = 25 where id = ${row['id']}`;
      await tx`update promotion_items set is_active = false where promotion_id = ${row['id']}`;
      await tx`update promotions set is_active = false where id = ${row['id']}`;
      return asSuperuser(
        tx,
        () => tx`select actor_id, table_name, action, changes from events_log where id > ${last['id']} order by id`,
      );
    });
    expect(events.map((e) => [e['actor_id'], e['table_name'], e['action']])).toEqual([
      [ID.admin, 'promotions', 'insert'],
      [ID.admin, 'promotion_items', 'insert'],
      [ID.admin, 'promotions', 'update'],
      [ID.admin, 'promotion_items', 'deactivate'],
      [ID.admin, 'promotions', 'deactivate'],
    ]);
    expect(events[2]['changes']).toEqual({ percent_off: { old: 20, new: 25 } });
  });
});

describe('save_promotion(): a Promotion and its Catalog Items in one transaction', () => {
  const MISSING_ITEM = '10000000-0000-4000-8000-0000000000ff';

  interface Save {
    id?: string | null;
    name?: string;
    percentOff?: number;
    items: string[];
  }

  const save = (tx: Tx, { id = null, name = 'Weekend rate', percentOff = 20, items }: Save) =>
    tx`select public.save_promotion(
         name => ${name},
         percent_off => ${percentOff},
         starts_at => '2030-01-04T00:00:00Z'::timestamptz,
         ends_at => '2030-01-06T00:00:00Z'::timestamptz,
         catalog_item_ids => ${items}::uuid[],
         promotion_id => ${id}::uuid
       ) as id`.then(([row]) => row['id'] as string);

  // The Promotion's links, as [catalog item, active], by catalog item id.
  const links = (tx: Tx, id: string) =>
    asSuperuser(tx, async () =>
      (
        await tx`select catalog_item_id, is_active from promotion_items
                 where promotion_id = ${id} order by catalog_item_id`
      ).map((r) => [r['catalog_item_id'], r['is_active']]),
    );

  const promotion = (tx: Tx, id: string) =>
    asSuperuser(tx, async () =>
      (
        await tx`select name, percent_off, is_active,
                        to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"') as starts_at,
                        to_char(ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"') as ends_at
                 from promotions where id = ${id}`
      )[0],
    );

  const promotionsNamed = (tx: Tx, name: string) =>
    asSuperuser(tx, async () => (await tx`select count(*)::int as n from promotions where name = ${name}`)[0]['n']);

  // Runs fn inside a savepoint, rolled back, and returns its error, as
  // a failed API request leaves the database.
  async function failed(tx: Tx, fn: () => Promise<unknown>): Promise<Error> {
    await tx`savepoint attempt`;
    const err = await errorOf(fn());
    await tx`rollback to savepoint attempt`;
    return err;
  }

  test('Admin creates a Promotion with its Catalog Items and gets its id back', async () => {
    const saved = await as(db.sql, 'admin', async (tx) => {
      const id = await save(tx, { items: [ID.catalogItem, ID.catalogItemLeaf] });
      return { promotion: await promotion(tx, id), links: await links(tx, id) };
    });
    expect(saved.promotion).toEqual({
      name: 'Weekend rate',
      percent_off: 20,
      is_active: true,
      starts_at: '2030-01-04T00:00Z',
      ends_at: '2030-01-06T00:00Z',
    });
    expect(saved.links).toEqual([
      [ID.catalogItem, true],
      [ID.catalogItemLeaf, true],
    ]);
  });

  test('links a Catalog Item named twice only once', async () => {
    const saved = await as(db.sql, 'admin', async (tx) =>
      links(tx, await save(tx, { items: [ID.catalogItem, ID.catalogItem] })),
    );
    expect(saved).toEqual([[ID.catalogItem, true]]);
  });

  test('editing replaces the links: a removed item is deactivated, a re-added one reactivated, a new one added', async () => {
    const steps = await as(db.sql, 'admin', async (tx) => {
      const id = await save(tx, { items: [ID.catalogItem, ID.catalogItemLeaf] });
      expect(await save(tx, { id, percentOff: 25, items: [ID.catalogItemLeaf, ID.catalogItemPromo] })).toBe(id);
      const afterRemove = await links(tx, id);
      await save(tx, { id, percentOff: 25, items: [ID.catalogItem] });
      return { afterRemove, afterReadd: await links(tx, id), promotion: await promotion(tx, id) };
    });
    expect(steps.afterRemove).toEqual([
      [ID.catalogItem, false],
      [ID.catalogItemLeaf, true],
      [ID.catalogItemPromo, true],
    ]);
    expect(steps.afterReadd).toEqual([
      [ID.catalogItem, true],
      [ID.catalogItemLeaf, false],
      [ID.catalogItemPromo, false],
    ]);
    expect(steps.promotion).toMatchObject({ percent_off: 25 });
  });

  test('editing leaves whether the Promotion is active as it was', async () => {
    const saved = await as(db.sql, 'admin', async (tx) => {
      const id = await save(tx, { items: [ID.catalogItem] });
      await tx`update promotions set is_active = false where id = ${id}`;
      await save(tx, { id, name: 'Renamed', items: [ID.catalogItem] });
      return promotion(tx, id);
    });
    expect(saved).toMatchObject({ name: 'Renamed', is_active: false });
  });

  test('refuses a Promotion with no Catalog Items', async () => {
    const err = await errorOf(as(db.sql, 'admin', (tx) => save(tx, { items: [] })));
    expect(err.message).toBe('a Promotion needs at least one Catalog Item');
  });

  test('refuses to edit a Promotion that does not exist', async () => {
    const err = await errorOf(as(db.sql, 'admin', (tx) => save(tx, { id: MISSING_ITEM, items: [ID.catalogItem] })));
    expect(err.message).toBe('Promotion not found');
  });

  test('a failing item on create saves no Promotion at all', async () => {
    const outcome = await as(db.sql, 'admin', async (tx) => {
      const err = await failed(tx, () => save(tx, { name: 'Doomed', items: [ID.catalogItem, MISSING_ITEM] }));
      return { err: err.message, saved: await promotionsNamed(tx, 'Doomed') };
    });
    expect(outcome.err).toContain('promotion_items_catalog_item_id_catalog_items_id_fk');
    expect(outcome.saved).toBe(0);
  });

  test('a failing item on edit leaves the Promotion and its links as they were', async () => {
    const outcome = await as(db.sql, 'admin', async (tx) => {
      const id = await save(tx, { items: [ID.catalogItem, ID.catalogItemLeaf] });
      await failed(tx, () => save(tx, { id, name: 'Changed', percentOff: 90, items: [ID.catalogItemPromo, MISSING_ITEM] }));
      return { promotion: await promotion(tx, id), links: await links(tx, id) };
    });
    expect(outcome.promotion).toMatchObject({ name: 'Weekend rate', percent_off: 20 });
    expect(outcome.links).toEqual([
      [ID.catalogItem, true],
      [ID.catalogItemLeaf, true],
    ]);
  });

  test('a Promotion that breaks its own rules saves none of its links', async () => {
    const outcome = await as(db.sql, 'admin', async (tx) => {
      const err = await failed(tx, () => save(tx, { name: 'Too much', percentOff: 101, items: [ID.catalogItem] }));
      return { err: err.message, saved: await promotionsNamed(tx, 'Too much') };
    });
    expect(outcome.err).toContain('promotions_percent_off_range');
    expect(outcome.saved).toBe(0);
  });

  for (const actor of PUBLIC_AND_NON_ADMIN_STAFF) {
    test(`${actor} can neither create nor edit a Promotion with it`, async () => {
      const outcome = await as(db.sql, actor, async (tx) => {
        const create = await failed(tx, () => save(tx, { name: 'Sneaky', items: [ID.catalogItem] }));
        const edit = await failed(tx, () =>
          save(tx, { id: ID.promotionLive, name: 'Sneaky', percentOff: 99, items: [ID.catalogItem] }),
        );
        return {
          create: create.message,
          edit: edit.message,
          created: await promotionsNamed(tx, 'Sneaky'),
          live: await promotion(tx, ID.promotionLive),
          liveLinks: await links(tx, ID.promotionLive),
        };
      });
      const refusal = actor === 'anon' ? /permission denied for function save_promotion/ : /violates row-level security policy/;
      expect(outcome.create).toMatch(refusal);
      expect(outcome.edit).toMatch(actor === 'anon' ? refusal : /Promotion not found/);
      expect(outcome.created).toBe(0);
      expect(outcome.live).toMatchObject({ name: 'Live promotion', percent_off: 10 });
      expect(outcome.liveLinks).toEqual([[ID.catalogItemPromo, true]]);
    });
  }

  test('only signed-in users and the service role may call it, and it runs with the caller’s rights', async () => {
    const rows = await db.sql`
      select has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
             has_function_privilege('service_role', p.oid, 'execute') as service_role,
             p.prosecdef as security_definer, p.proconfig as config
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'save_promotion'`;
    expect(rows).toEqual([
      { anon: false, authenticated: true, service_role: true, security_definer: false, config: ['search_path=""'] },
    ]);
  });

  test('the events log records the save, row by row, as Admin', async () => {
    const events = await as(db.sql, 'admin', async (tx) => {
      const [last] = await asSuperuser(tx, () => tx`select coalesce(max(id), 0)::int as id from events_log`);
      const id = await save(tx, { items: [ID.catalogItem] });
      await save(tx, { id, percentOff: 25, items: [ID.catalogItemLeaf] });
      await save(tx, { id, percentOff: 25, items: [ID.catalogItem, ID.catalogItemLeaf] });
      await save(tx, { id, percentOff: 25, items: [ID.catalogItem, ID.catalogItemLeaf] });
      return asSuperuser(
        tx,
        () => tx`select actor_id, table_name, action, changes from events_log where id > ${last['id']} order by id`,
      );
    });
    expect(events.map((e) => [e['actor_id'], e['table_name'], e['action']])).toEqual([
      [ID.admin, 'promotions', 'insert'],
      [ID.admin, 'promotion_items', 'insert'],
      [ID.admin, 'promotions', 'update'],
      [ID.admin, 'promotion_items', 'deactivate'],
      [ID.admin, 'promotion_items', 'insert'],
      [ID.admin, 'promotion_items', 'reactivate'],
    ]);
    expect(events[2]['changes']).toEqual({ percent_off: { old: 20, new: 25 } });
    expect(events[4]['changes']).toMatchObject({ catalog_item_id: ID.catalogItemLeaf, is_active: true });
  });
});

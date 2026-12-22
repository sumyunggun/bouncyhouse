import { TestBed } from '@angular/core/testing';
import { CatalogService } from './catalog.service';
import { FakeSupabase } from './testing/fake-supabase';

describe('CatalogService', () => {
  function setup(fake: FakeSupabase): CatalogService {
    TestBed.configureTestingModule({ providers: [fake.provider()] });
    return TestBed.inject(CatalogService);
  }

  it('returns Catalog Items sorted by name, mapped from catalog_items rows', async () => {
    const service = setup(
      new FakeSupabase().withRows('catalog_items', [
        { id: '2', name: 'Mobile Fridge', description: 'Keeps drinks cold', price: '450.00', kind: 'equipment' },
        { id: '1', name: 'Bar Service', description: 'A bartender for the night', price: '1200.00', kind: 'bar_service' },
      ]),
    );

    const items = await service.getAll();

    expect(items).toEqual([
      { id: '1', name: 'Bar Service', description: 'A bartender for the night', price: 1200, effectivePrice: 1200, kind: 'bar_service' },
      { id: '2', name: 'Mobile Fridge', description: 'Keeps drinks cold', price: 450, effectivePrice: 450, kind: 'equipment' },
    ]);
  });

  it('rejects with a readable error when Supabase returns an error', async () => {
    const fake = new FakeSupabase();
    fake.failingTables.add('catalog_items');
    const service = setup(fake);

    await expectAsync(service.getAll()).toBeRejectedWithError(
      'Failed to load Catalog Items: connection lost',
    );
  });

  it('leaves out inactive Catalog Items even for a signed-in Admin who can read them', async () => {
    const service = setup(
      FakeSupabase.signedInWith(['admin']).withRows('catalog_items', [
        { id: '1', name: 'Jumping Castle', description: null, price: '850.00', kind: 'equipment' },
        { id: '2', name: 'Bar Service', description: null, price: '1500.00', kind: 'bar_service', is_active: false },
      ]),
    );

    const items = await service.getAll();

    expect(items.map((item) => item.name)).toEqual(['Jumping Castle']);
  });

  describe('effective price, from the database\'s effective_price()', () => {
    const HOUR = 3_600_000;
    // Times relative to when the test starts; requests run a few
    // milliseconds later, so at(0) has already started, and ended.
    let start = 0;
    const at = (offset: number) => new Date(start + offset).toISOString();

    function withPromotion(fake: FakeSupabase, percentOff: number, startsAt: string, endsAt: string, isActive = true) {
      const promotion = fake.seed('promotions', {
        name: 'Promo',
        percent_off: percentOff,
        starts_at: startsAt,
        ends_at: endsAt,
        is_active: isActive,
      });
      fake.seed('promotion_items', { promotion_id: promotion['id'], catalog_item_id: 'castle' });
      return fake;
    }

    function castleFake(): FakeSupabase {
      return new FakeSupabase().withRows('catalog_items', [
        { id: 'castle', name: 'Jumping Castle', description: null, price: '850.00', kind: 'equipment' },
      ]);
    }

    beforeEach(() => {
      start = Date.now();
    });

    async function castle(fake: FakeSupabase) {
      const [item] = await setup(fake).getAll();
      return { price: item.price, effectivePrice: item.effectivePrice };
    }

    it('is the price discounted by a live Promotion, rounded to the cent', async () => {
      expect(await castle(withPromotion(castleFake(), 15, at(-HOUR), at(HOUR)))).toEqual({ price: 850, effectivePrice: 722.5 });
    });

    it('takes a Promotion that starts now', async () => {
      expect(await castle(withPromotion(castleFake(), 10, at(0), at(HOUR)))).toEqual({ price: 850, effectivePrice: 765 });
    });

    it('ignores a Promotion that ends now', async () => {
      expect(await castle(withPromotion(castleFake(), 10, at(-HOUR), at(0)))).toEqual({ price: 850, effectivePrice: 850 });
    });

    it('ignores future, expired and inactive Promotions', async () => {
      const fake = castleFake();
      withPromotion(fake, 10, at(HOUR), at(2 * HOUR));
      withPromotion(fake, 20, at(-2 * HOUR), at(-HOUR));
      withPromotion(fake, 30, at(-HOUR), at(HOUR), false);
      expect(await castle(fake)).toEqual({ price: 850, effectivePrice: 850 });
    });

    it('takes the largest discount when live Promotions overlap', async () => {
      const fake = castleFake();
      withPromotion(fake, 10, at(-HOUR), at(HOUR));
      withPromotion(fake, 40, at(-HOUR), at(HOUR));
      withPromotion(fake, 20, at(-HOUR), at(HOUR));
      expect(await castle(fake)).toEqual({ price: 850, effectivePrice: 510 });
    });
  });
});

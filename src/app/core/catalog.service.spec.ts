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
      { id: '1', name: 'Bar Service', description: 'A bartender for the night', price: 1200, kind: 'bar_service' },
      { id: '2', name: 'Mobile Fridge', description: 'Keeps drinks cold', price: 450, kind: 'equipment' },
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
});

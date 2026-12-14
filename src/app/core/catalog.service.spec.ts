import { TestBed } from '@angular/core/testing';
import { CatalogService } from './catalog.service';
import { SupabaseService } from './supabase.service';

describe('CatalogService', () => {
  function setup(fakeClient: unknown) {
    TestBed.configureTestingModule({
      providers: [
        CatalogService,
        { provide: SupabaseService, useValue: { client: fakeClient } },
      ],
    });
    return TestBed.inject(CatalogService);
  }

  it('returns Catalog Items sorted by name, mapped from catalog_items rows', async () => {
    const rows = [
      { id: '2', name: 'Mobile Fridge', description: 'Keeps drinks cold', price: '450.00', kind: 'equipment' },
      { id: '1', name: 'Bar Service', description: 'A bartender for the night', price: '1200.00', kind: 'bar_service' },
    ];
    const fakeClient = {
      from: () => ({
        select: () => Promise.resolve({ data: rows, error: null }),
      }),
    };
    const service = setup(fakeClient);

    const items = await service.getAll();

    expect(items).toEqual([
      { id: '1', name: 'Bar Service', description: 'A bartender for the night', price: 1200, kind: 'bar_service' },
      { id: '2', name: 'Mobile Fridge', description: 'Keeps drinks cold', price: 450, kind: 'equipment' },
    ]);
  });

  it('rejects with a readable error when Supabase returns an error', async () => {
    const fakeClient = {
      from: () => ({
        select: () => Promise.resolve({ data: null, error: { message: 'network down' } }),
      }),
    };
    const service = setup(fakeClient);

    await expectAsync(service.getAll()).toBeRejectedWithError(
      'Failed to load Catalog Items: network down',
    );
  });
});

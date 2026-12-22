import { TestBed } from '@angular/core/testing';
import { BookingDraftService } from './booking-draft.service';
import { PricedCatalogItem } from './catalog-item.model';

const CASTLE: PricedCatalogItem = {
  id: 'c-1',
  name: 'Jumping Castle',
  description: null,
  price: 500,
  effectivePrice: 500,
  kind: 'equipment',
};
const BAR: PricedCatalogItem = {
  id: 'c-2',
  name: 'Bar Service',
  description: null,
  price: 1200,
  effectivePrice: 1200,
  kind: 'bar_service',
};
const PROMOTED_TENT: PricedCatalogItem = {
  id: 'c-3',
  name: 'Cabana Tent',
  description: null,
  price: 800,
  effectivePrice: 600,
  kind: 'equipment',
};

describe('BookingDraftService', () => {
  let draft: BookingDraftService;

  beforeEach(() => {
    draft = TestBed.inject(BookingDraftService);
  });

  it('starts empty, with nothing to pay', () => {
    expect(draft.lines()).toEqual([]);
    expect(draft.total()).toBe(0);
    expect(draft.isEmpty()).toBeTrue();
  });

  it('adds a Catalog Item once, then counts further adds', () => {
    draft.add(CASTLE);
    draft.add(BAR);
    draft.add(CASTLE);
    expect(draft.lines()).toEqual([
      { item: CASTLE, quantity: 2 },
      { item: BAR, quantity: 1 },
    ]);
    expect(draft.isEmpty()).toBeFalse();
  });

  it('removes one at a time and drops the item at none', () => {
    draft.add(CASTLE);
    draft.add(CASTLE);
    draft.add(BAR);
    draft.removeOne(CASTLE.id);
    expect(draft.lines()).toEqual([
      { item: CASTLE, quantity: 1 },
      { item: BAR, quantity: 1 },
    ]);
    draft.removeOne(CASTLE.id);
    expect(draft.lines()).toEqual([{ item: BAR, quantity: 1 }]);
  });

  it('totals the items, then adds the Delivery Zone fee', () => {
    draft.add(CASTLE);
    draft.add(CASTLE);
    draft.add(BAR);
    expect(draft.total()).toBe(2200);

    draft.deliveryZone.set({ id: 'z-2', name: 'Regional', fee: 350 });
    expect(draft.total()).toBe(2550);
  });

  it('totals a promoted item at its effective price, not its regular price', () => {
    draft.add(PROMOTED_TENT);
    draft.add(PROMOTED_TENT);
    draft.add(CASTLE);
    expect(draft.itemsTotal()).toBe(1700);
    draft.deliveryZone.set({ id: 'z-2', name: 'Regional', fee: 350 });
    expect(draft.total()).toBe(2050);
  });

  it('leaves delivery out of the total for a Price On Application zone', () => {
    draft.add(CASTLE);
    draft.deliveryZone.set({ id: 'z-3', name: 'Far away', fee: null });
    expect(draft.total()).toBe(500);
    expect(draft.deliveryPoa()).toBeTrue();
  });

  it('clears everything after a submission', () => {
    draft.add(CASTLE);
    draft.eventDate.set('2027-01-17');
    draft.deliveryZone.set({ id: 'z-1', name: 'Local', fee: 0 });
    draft.clear();
    expect(draft.lines()).toEqual([]);
    expect(draft.eventDate()).toBe('');
    expect(draft.deliveryZone()).toBeNull();
  });
});

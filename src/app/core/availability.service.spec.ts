import { TestBed } from '@angular/core/testing';
import { AvailabilityService, availabilityNote, availabilityProblemText } from './availability.service';
import { BookingDraftService } from './booking-draft.service';
import { PricedCatalogItem } from './catalog-item.model';
import { FakeSupabase } from './testing/fake-supabase';
import { daysAhead } from './testing/dates';

const CASTLE: PricedCatalogItem = { id: 'castle', name: 'Jumping Castle', description: null, price: 500, effectivePrice: 500, kind: 'equipment' };
const BAR: PricedCatalogItem = { id: 'bar', name: 'Bar Service', description: null, price: 1200, effectivePrice: 1200, kind: 'bar_service' };
const TENT: PricedCatalogItem = { id: 'tent', name: 'Cabana Tent', description: null, price: 400, effectivePrice: 400, kind: 'equipment' };

describe('AvailabilityService', () => {
  let supabase: FakeSupabase;
  let availability: AvailabilityService;
  let draft: BookingDraftService;
  const day = daysAhead(30);

  beforeEach(() => {
    supabase = new FakeSupabase([
      { id: 'u-admin', email: 'admin@example.com', password: 'right-pass', roles: ['admin'] },
    ]).withRows('catalog_items', [
      { id: 'castle', name: 'Jumping Castle', price: '500.00', kind: 'equipment' },
      { id: 'bar', name: 'Bar Service', price: '1200.00', kind: 'bar_service' },
      { id: 'tent', name: 'Cabana Tent', price: '400.00', kind: 'equipment' },
    ]);
    supabase.withRows('units', [
      { id: 'castle-1', catalog_item_id: 'castle', label: 'Castle 1' },
      { id: 'castle-2', catalog_item_id: 'castle', label: 'Castle 2' },
      { id: 'tent-1', catalog_item_id: 'tent', label: 'Tent 1' },
    ]);
    supabase.seed('booking_item_units', { booking_item_id: 'earlier', unit_id: 'tent-1', event_date: day });
    TestBed.configureTestingModule({ providers: [supabase.provider()] });
    availability = TestBed.inject(AvailabilityService);
    draft = TestBed.inject(BookingDraftService);
  });

  it('knows nothing until a date is chosen', async () => {
    await availability.refresh();
    expect(availability.status()).toBe('idle');
    expect(availability.of(CASTLE.id)).toEqual({ state: 'unknown' });
  });

  it('reads free counts for the chosen date', async () => {
    draft.eventDate.set(day);
    await availability.refresh();
    expect(availability.status()).toBe('ready');
    expect(availability.of(CASTLE.id)).toEqual({ state: 'available', free: 2 });
    expect(availability.of(TENT.id)).toEqual({ state: 'unavailable' });
    expect(availability.of(BAR.id)).toEqual({ state: 'unlimited' });
  });

  it('words a card note for each state', () => {
    expect(availabilityNote({ state: 'unknown' })).toBeNull();
    expect(availabilityNote({ state: 'unlimited' })).toBeNull();
    expect(availabilityNote({ state: 'unavailable' })).toBe('Unavailable on this date');
    expect(availabilityNote({ state: 'available', free: 3 })).toBe('3 free on this date');
    expect(availabilityNote({ state: 'capped', free: 2 })).toBe('All 2 free are in your booking');
  });

  it('caps an item once the draft holds every free Unit', async () => {
    draft.eventDate.set(day);
    await availability.refresh();
    draft.add(CASTLE);
    expect(availability.of(CASTLE.id)).toEqual({ state: 'available', free: 2 });
    draft.add(CASTLE);
    expect(availability.of(CASTLE.id)).toEqual({ state: 'capped', free: 2 });
  });

  it('flags draft lines that the chosen date cannot cover', async () => {
    draft.add(CASTLE);
    draft.add(CASTLE);
    draft.add(CASTLE);
    draft.add(TENT);
    draft.add(BAR);
    draft.eventDate.set(day);
    await availability.refresh();
    expect(availability.problems()).toEqual([
      { item: CASTLE, quantity: 3, free: 2 },
      { item: TENT, quantity: 1, free: 0 },
    ]);
    expect(availability.problems().map(availabilityProblemText)).toEqual([
      'Jumping Castle: only 2 free on this date, you have 3',
      'Cabana Tent: not available on this date',
    ]);
  });

  it('re-evaluates when the date changes', async () => {
    draft.add(TENT);
    draft.eventDate.set(day);
    await availability.refresh();
    expect(availability.problems().length).toBe(1);

    draft.eventDate.set(daysAhead(31));
    expect(availability.of(TENT.id)).toEqual({ state: 'unknown' });
    await availability.refresh();
    expect(availability.problems()).toEqual([]);
    expect(availability.of(TENT.id)).toEqual({ state: 'capped', free: 1 });
  });

  it('keeps only the answer for the latest date when two requests overlap', async () => {
    draft.eventDate.set(day);
    const first = availability.refresh();
    draft.eventDate.set(daysAhead(31));
    const second = availability.refresh();
    await Promise.all([first, second]);
    expect(availability.of(TENT.id)).toEqual({ state: 'available', free: 1 });
  });

  it('shows an item whose Units are all deactivated as unavailable', async () => {
    supabase.tables.units.filter((unit) => unit['catalog_item_id'] === 'castle').forEach((unit) => (unit['is_active'] = false));
    draft.eventDate.set(day);
    await availability.refresh();
    expect(availability.of(CASTLE.id)).toEqual({ state: 'unavailable' });
  });

  it('shows an item as free again once the Booking holding it is cancelled', async () => {
    const booking = supabase.seed('bookings', { customer_name: 'Earlier', customer_contact: '+27', event_date: day });
    const item = supabase.seed('booking_items', { booking_id: booking['id'], catalog_item_id: 'castle', quantity: 2 });
    for (const unitId of ['castle-1', 'castle-2']) {
      supabase.seed('booking_item_units', { booking_item_id: item['id'], unit_id: unitId, event_date: day });
    }
    draft.eventDate.set(day);
    await availability.refresh();
    expect(availability.of(CASTLE.id)).toEqual({ state: 'unavailable' });

    supabase.signInAs('admin@example.com');
    await supabase.client.from('bookings').update({ status: 'cancelled' }).eq('id', booking['id']);
    await availability.refresh();
    expect(availability.of(CASTLE.id)).toEqual({ state: 'available', free: 2 });
  });

  it('says when the date is outside the bookable window', async () => {
    draft.eventDate.set(daysAhead(-1));
    await availability.refresh();
    expect(availability.status()).toBe('out-of-range');
    expect(availability.of(CASTLE.id)).toEqual({ state: 'unknown' });
  });

  it('flags nothing when availability cannot be read', async () => {
    supabase.failingFunctions.add('item_availability');
    draft.add(TENT);
    draft.eventDate.set(day);
    await availability.refresh();
    expect(availability.status()).toBe('error');
    expect(availability.problems()).toEqual([]);
  });

  it('checks before continuing: the date must be chosen, in the window and cover the draft', async () => {
    draft.add(TENT);
    expect(await availability.confirm()).toBeFalse();

    draft.eventDate.set(day);
    expect(await availability.confirm()).toBeFalse();

    draft.eventDate.set(daysAhead(31));
    expect(await availability.confirm()).toBeTrue();

    supabase.seed('booking_item_units', { booking_item_id: 'later', unit_id: 'tent-1', event_date: daysAhead(31) });
    expect(await availability.confirm()).toBeFalse();
    expect(availability.problems()).toEqual([{ item: TENT, quantity: 1, free: 0 }]);
  });

  it('lets the Customer continue when availability cannot be read: submit_booking() has the final say', async () => {
    supabase.failingFunctions.add('item_availability');
    draft.add(TENT);
    draft.eventDate.set(day);
    expect(await availability.confirm()).toBeTrue();
  });
});

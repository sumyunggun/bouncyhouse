import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { BookingDraftService } from '../../core/booking-draft.service';
import { PricedCatalogItem } from '../../core/catalog-item.model';
import { FakeSupabase } from '../../core/testing/fake-supabase';
import { daysAhead } from '../../core/testing/dates';
import { BookComponent } from './book.component';

const DAY = daysAhead(30);

describe('BookComponent (booking wizard)', () => {
  let supabase: FakeSupabase;
  let fixture: ComponentFixture<BookComponent>;
  let el: HTMLElement;
  let castle: PricedCatalogItem;
  let bar: PricedCatalogItem;

  beforeEach(() => {
    supabase = new FakeSupabase();
    const castleRow = supabase.seed('catalog_items', { name: 'Jumping Castle', price: '500.00', kind: 'equipment' });
    const barRow = supabase.seed('catalog_items', { name: 'Bar Service', price: '1200.00', kind: 'bar_service' });
    castle = { id: castleRow['id'] as string, name: 'Jumping Castle', description: null, price: 500, effectivePrice: 500, kind: 'equipment' };
    bar = { id: barRow['id'] as string, name: 'Bar Service', description: null, price: 1200, effectivePrice: 1200, kind: 'bar_service' };
    supabase.withRows('delivery_zones', [
      { id: 'z-local', name: 'Local', fee: '0.00' },
      { id: 'z-regional', name: 'Regional', fee: '350.00' },
    ]);
    TestBed.configureTestingModule({
      imports: [BookComponent],
      providers: [provideRouter([]), supabase.provider()],
    });
  });

  function draft(): BookingDraftService {
    return TestBed.inject(BookingDraftService);
  }

  async function render(): Promise<void> {
    fixture = TestBed.createComponent(BookComponent);
    el = fixture.nativeElement;
    await settle();
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function step(): string {
    return el.querySelector('.form-card h2')?.textContent?.trim() ?? '';
  }

  async function press(label: string): Promise<void> {
    const button = [...el.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === label);
    if (!button) {
      throw new Error(`no ${label} button on step ${step()}`);
    }
    button.click();
    await settle();
  }

  async function type(name: string, value: string): Promise<void> {
    const input = el.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLSelectElement;
    input.value = value;
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input'));
    await settle();
  }

  function errors(): string[] {
    return [...el.querySelectorAll('.field-error')].map((error) => error.textContent?.trim() ?? '');
  }

  // Picks items as the products page does, then opens the wizard.
  async function startWith(items: PricedCatalogItem[]): Promise<void> {
    for (const item of items) {
      draft().add(item);
    }
    await render();
  }

  async function fillEveryStep(email = ''): Promise<void> {
    await type('eventDate', DAY);
    await type('deliveryZoneId', 'z-regional');
    await press('Next');
    await type('customerName', 'Naledi Mokoena');
    await type('customerContact', '+27 82 000 0001');
    await type('customerEmail', email);
    await press('Next');
  }

  it('sends a Customer with nothing picked to the catalog first', async () => {
    await render();
    expect(el.textContent).toContain('Pick what you need first');
    expect(el.querySelector('a[href="/products"]')).not.toBeNull();
    expect(el.querySelector('form')).toBeNull();
  });

  it('walks through date and zone, contact details and submit in order', async () => {
    await startWith([castle]);
    expect(step()).toContain('Date and delivery');
    await type('eventDate', DAY);
    await type('deliveryZoneId', 'z-local');
    await press('Next');
    expect(step()).toContain('Contact details');
    await type('customerName', 'Naledi Mokoena');
    await type('customerContact', '+27 82 000 0001');
    await press('Next');
    expect(step()).toContain('Check and submit');
  });

  it('shows the date already chosen in the sidebar instead of asking again, with the zone', async () => {
    draft().eventDate.set(DAY);
    draft().deliveryZone.set({ id: 'z-regional', name: 'Regional', fee: 350 });
    await startWith([castle]);
    expect(el.querySelector('[name="eventDate"]')).toBeNull();
    expect(el.querySelector('.chosen-date')?.textContent).toContain(DAY);
    expect((el.querySelector('[name="deliveryZoneId"]') as HTMLSelectElement).value).toBe('z-regional');
    await press('Next');
    expect(step()).toContain('Contact details');
  });

  it('lets the Customer change the date already chosen', async () => {
    draft().eventDate.set(DAY);
    await startWith([castle]);
    await press('Change date');
    expect((el.querySelector('[name="eventDate"]') as HTMLInputElement).value).toBe(DAY);
    await type('eventDate', daysAhead(40));
    expect(draft().eventDate()).toBe(daysAhead(40));
  });

  it('does not move on until the step is complete', async () => {
    await startWith([castle]);
    await press('Next');
    expect(step()).toContain('Date and delivery');
    expect(errors()).toEqual(['Event date must be today or later.', 'Please choose a delivery zone.']);

    await type('eventDate', DAY);
    await press('Next');
    expect(step()).toContain('Date and delivery');
    expect(errors()).toEqual(['Please choose a delivery zone.']);

    await type('deliveryZoneId', 'z-local');
    await press('Next');
    await press('Next');
    expect(step()).toContain('Contact details');
    expect(errors()).toEqual([
      'Please enter your name.',
      'Please enter a phone number or email so we can reach you.',
    ]);
  });

  it('takes an optional email address, but not a mistyped one', async () => {
    await startWith([castle]);
    await fillEveryStep('naledi@');
    expect(step()).toContain('Contact details');
    expect(errors()).toEqual(['Please enter a valid email address, or leave it blank.']);

    await type('customerEmail', '');
    await press('Next');
    expect(step()).toContain('Check and submit');
  });

  it('goes back a step keeping what was entered', async () => {
    await startWith([castle]);
    await type('eventDate', DAY);
    await type('deliveryZoneId', 'z-local');
    await press('Next');
    await press('Back');
    expect(step()).toContain('Date and delivery');
    expect((el.querySelector('[name="eventDate"]') as HTMLInputElement).value).toBe(DAY);
    expect((el.querySelector('[name="deliveryZoneId"]') as HTMLSelectElement).value).toBe('z-local');
  });

  describe('availability', () => {
    // Two Jumping Castles; one is already booked on DAY.
    beforeEach(() => {
      supabase.withRows('units', [
        { id: 'castle-1', catalog_item_id: castle.id, label: 'Castle 1' },
        { id: 'castle-2', catalog_item_id: castle.id, label: 'Castle 2' },
      ]);
      supabase.seed('booking_item_units', { booking_item_id: 'earlier', unit_id: 'castle-1', event_date: DAY });
    });

    function problems(): string[] {
      return [...el.querySelectorAll('.availability-problems li')].map((li) => li.textContent?.trim() ?? '');
    }

    it('will not move on to a date that cannot cover the items, and says which', async () => {
      draft().eventDate.set(daysAhead(31));
      await startWith([castle, castle, bar]);
      await press('Change date');
      await type('eventDate', DAY);
      await type('deliveryZoneId', 'z-local');
      await press('Next');
      expect(step()).toContain('Date and delivery');
      expect(problems()).toEqual(['Jumping Castle: only 1 free on this date, you have 2']);
      expect(el.querySelector('.availability-problems a[href="/products"]')).not.toBeNull();

      await type('eventDate', daysAhead(31));
      await press('Next');
      expect(step()).toContain('Contact details');
    });

    it('refuses a date more than two years ahead', async () => {
      await startWith([castle]);
      await type('eventDate', daysAhead(800));
      await type('deliveryZoneId', 'z-local');
      await press('Next');
      expect(step()).toContain('Date and delivery');
      expect(errors()).toEqual(['Choose an event date from today up to two years ahead.']);
    });

    it('explains a refusal when the last free Unit is booked before submitting, keeping the draft', async () => {
      await startWith([castle]);
      await fillEveryStep();
      supabase.seed('booking_item_units', { booking_item_id: 'meanwhile', unit_id: 'castle-2', event_date: DAY });
      await press('Submit Booking');

      expect(errors()).toEqual([
        'Something in your booking is no longer available for this date. Change the date or your items, then try again.',
      ]);
      expect(problems()).toEqual(['Jumping Castle: not available on this date']);
      expect(draft().lines()).toEqual([{ item: castle, quantity: 1 }]);
      expect(supabase.tables.bookings).toEqual([]);
    });

    it('explains a refusal when an item is taken out of the catalog before submitting', async () => {
      await startWith([castle, bar]);
      await fillEveryStep();
      supabase.tables.catalog_items.find((item) => item['id'] === bar.id)!['is_active'] = false;
      await press('Submit Booking');

      expect(errors()).toEqual([
        'Something in your booking is no longer available for this date. Change the date or your items, then try again.',
      ]);
      expect(problems()).toEqual(['Bar Service: not available on this date']);
      expect(supabase.tables.bookings).toEqual([]);
    });
  });

  it('asks for another zone when the chosen one is withdrawn before submitting, keeping the rest', async () => {
    await startWith([castle]);
    await fillEveryStep();
    supabase.tables.delivery_zones.find((zone) => zone['id'] === 'z-regional')!['is_active'] = false;
    await press('Submit Booking');

    expect(step()).toContain('Date and delivery');
    expect(errors()).toEqual(['The delivery zone you chose is no longer available. Please choose another.']);
    const zone = el.querySelector('[name="deliveryZoneId"]') as HTMLSelectElement;
    expect([...zone.options].map((option) => option.value)).toEqual(['', 'z-local']);
    expect(supabase.tables.bookings).toEqual([]);

    await type('deliveryZoneId', 'z-local');
    await press('Next');
    await press('Next');
    await press('Submit Booking');
    expect(el.textContent).toContain("We've received your booking request");
    expect(supabase.tables.bookings.map((booking) => booking['delivery_zone_id'])).toEqual(['z-local']);
  });

  it('shows the items, date, zone and total before submitting', async () => {
    await startWith([castle, castle, bar]);
    await fillEveryStep();
    const summary = el.querySelector('.form-card')?.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(summary).toContain('Jumping Castle × 2');
    expect(summary).toContain('Bar Service × 1');
    expect(summary).toContain(DAY);
    expect(summary).toContain('Regional');
    expect(summary).toContain('2,550');
    expect(summary).toContain('Naledi Mokoena');
  });

  it('saves the Booking with its items, thanks the Customer and empties the draft', async () => {
    await startWith([castle, castle, bar]);
    await fillEveryStep('naledi@example.com');
    await press('Submit Booking');

    expect(el.textContent).toContain("We've received your booking request");
    expect(draft().isEmpty()).toBeTrue();
    const [booking, ...others] = supabase.tables.bookings;
    expect(others).toEqual([]);
    expect(booking).toEqual(
      jasmine.objectContaining({
        customer_name: 'Naledi Mokoena',
        customer_contact: '+27 82 000 0001',
        customer_email: 'naledi@example.com',
        event_date: DAY,
        delivery_zone_id: 'z-regional',
        status: 'pending',
      }),
    );
    expect(
      supabase.tables.booking_items.map((item) => [item['booking_id'], item['catalog_item_id'], item['quantity']]),
    ).toEqual([
      [booking['id'], castle.id, 2],
      [booking['id'], bar.id, 1],
    ]);
  });

  it('records each item at the price the database works out, not the price the draft holds', async () => {
    const promotion = supabase.seed('promotions', {
      name: 'Castle weekend',
      percent_off: 10,
      starts_at: new Date(Date.now() - 3_600_000).toISOString(),
      ends_at: new Date(Date.now() + 3_600_000).toISOString(),
    });
    supabase.seed('promotion_items', { promotion_id: promotion['id'], catalog_item_id: castle.id });
    await startWith([{ ...castle, effectivePrice: 1 }, { ...bar, effectivePrice: 1 }]);
    await fillEveryStep();
    await press('Submit Booking');

    expect(supabase.tables.booking_items.map((item) => [item['catalog_item_id'], item['unit_price']])).toEqual([
      [castle.id, '450.00'],
      [bar.id, '1200.00'],
    ]);
  });

  it('keeps everything and saves nothing when the submission fails', async () => {
    await startWith([castle]);
    await fillEveryStep();
    supabase.failingTables.add('booking_items');
    await press('Submit Booking');

    expect(errors()).toEqual(['Something went wrong submitting your booking. Please try again.']);
    expect(step()).toContain('Check and submit');
    expect(draft().lines()).toEqual([{ item: castle, quantity: 1 }]);
    expect(supabase.tables.bookings).toEqual([]);
    expect(supabase.tables.booking_items).toEqual([]);

    supabase.failingTables.delete('booking_items');
    await press('Submit Booking');
    expect(el.textContent).toContain("We've received your booking request");
    expect(supabase.tables.bookings.length).toBe(1);
  });
});

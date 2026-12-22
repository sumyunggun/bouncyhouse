import { ComponentFixture, TestBed } from '@angular/core/testing';

import { BookingsComponent } from './bookings.component';
import { AuthService, Role } from '../../core/auth.service';
import { FakeRow, FakeSupabase } from '../../core/testing/fake-supabase';

function bookingRow(overrides: FakeRow): FakeRow {
  return {
    id: 'b-1',
    customer_name: 'Naledi Mokoena',
    customer_contact: '+27 82 000 0001',
    event_date: '2027-01-17',
    delivery_zone_id: 'z-local',
    status: 'pending',
    is_active: true,
    ...overrides,
  };
}

describe('BookingsComponent', () => {
  let supabase: FakeSupabase;

  function seed(roles: Role[], bookings: FakeRow[]): void {
    supabase = FakeSupabase.signedInWith(roles);
    supabase.tables.delivery_zones.push({ id: 'z-local', name: 'Local', is_active: true });
    supabase.withRows('bookings', bookings);
  }

  async function render(): Promise<ComponentFixture<BookingsComponent>> {
    TestBed.configureTestingModule({
      imports: [BookingsComponent],
      providers: [supabase.provider()],
    });
    await TestBed.inject(AuthService).whenReady();
    const fixture = TestBed.createComponent(BookingsComponent);
    fixture.detectChanges();
    await settle(fixture);
    return fixture;
  }

  async function settle(fixture: ComponentFixture<BookingsComponent>): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function text(fixture: ComponentFixture<BookingsComponent>): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  it('shows Admin the active Bookings submitted on the storefront, soonest event first', async () => {
    seed(
      ['admin'],
      [
        bookingRow({ id: 'b-2', customer_name: 'Johan Pretorius', event_date: '2027-01-24', delivery_zone_id: null }),
        bookingRow({ id: 'b-1' }),
      ],
    );
    const fixture = await render();

    const rows = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr'));
    expect(rows.map((row) => row.querySelector('td')?.textContent?.trim())).toEqual([
      'Naledi Mokoena',
      'Johan Pretorius',
    ]);
    expect(rows[0].textContent).toContain('+27 82 000 0001');
    expect(rows[0].textContent).toContain('2027-01-17');
    expect(rows[0].textContent).toContain('Local');
    expect(rows[1].textContent).toContain('POA');
  });

  it("shows each Booking's items with how many, and its email address", async () => {
    seed(['admin'], [bookingRow({ id: 'b-1', customer_email: 'naledi@example.com' }), bookingRow({ id: 'b-2', customer_name: 'Johan Pretorius' })]);
    supabase.withRows('catalog_items', [
      { id: 'c-castle', name: 'Jumping Castle', price: '500.00', kind: 'equipment' },
      { id: 'c-bar', name: 'Bar Service', price: '1200.00', kind: 'bar_service' },
    ]);
    supabase.withRows('booking_items', [
      { booking_id: 'b-1', catalog_item_id: 'c-castle', quantity: 2 },
      { booking_id: 'b-1', catalog_item_id: 'c-bar', quantity: 1 },
      { booking_id: 'b-1', catalog_item_id: 'c-bar', quantity: 5, is_active: false },
    ]);
    const fixture = await render();

    const rows = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr'));
    const items = (row: Element) => Array.from(row.querySelectorAll('.booking-items li')).map((li) => li.textContent?.trim());
    expect(items(rows[0])).toEqual(['Bar Service × 1', 'Jumping Castle × 2']);
    expect(rows[0].textContent).toContain('naledi@example.com');
    expect(items(rows[1])).toEqual([]);
    expect(rows[1].textContent).toContain('No items');
  });

  it('shows Accounting the items too', async () => {
    seed(['accounting'], [bookingRow({ id: 'b-1' })]);
    supabase.withRows('catalog_items', [{ id: 'c-castle', name: 'Jumping Castle', price: '500.00', kind: 'equipment' }]);
    supabase.withRows('booking_items', [{ booking_id: 'b-1', catalog_item_id: 'c-castle', quantity: 3 }]);
    const fixture = await render();
    expect(text(fixture)).toContain('Jumping Castle × 3');
  });

  it('hides Inactive Bookings from the normal view', async () => {
    seed(['admin'], [bookingRow({ id: 'b-1' }), bookingRow({ id: 'b-2', customer_name: 'Retired Row', is_active: false })]);
    const fixture = await render();
    expect(text(fixture)).toContain('Naledi Mokoena');
    expect(text(fixture)).not.toContain('Retired Row');
  });

  it('says the Bookings are loading until they arrive', async () => {
    seed(['admin'], [bookingRow({})]);
    TestBed.configureTestingModule({ imports: [BookingsComponent], providers: [supabase.provider()] });
    await TestBed.inject(AuthService).whenReady();
    const fixture = TestBed.createComponent(BookingsComponent);
    fixture.detectChanges();
    expect(text(fixture)).toContain('Loading bookings');

    await settle(fixture);
    expect(text(fixture)).not.toContain('Loading bookings');
    expect(text(fixture)).toContain('Naledi Mokoena');
  });

  it('says so when there are no Bookings yet', async () => {
    seed(['admin'], []);
    const fixture = await render();
    expect(text(fixture)).toContain('No bookings yet.');
    expect((fixture.nativeElement as HTMLElement).querySelector('table')).toBeNull();
  });

  it('reports a failed load and loads again on Try again', async () => {
    seed(['admin'], [bookingRow({})]);
    supabase.failingTables.add('bookings');
    const fixture = await render();
    const alert = (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Could not load bookings');

    supabase.failingTables.delete('bookings');
    button(fixture, 'Try again')?.click();
    await settle(fixture);
    expect(text(fixture)).toContain('Naledi Mokoena');
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')).toBeNull();
  });

  describe('as Admin', () => {
    function statusSelect(fixture: ComponentFixture<BookingsComponent>, customer: string): HTMLSelectElement | null {
      return (fixture.nativeElement as HTMLElement).querySelector(`select[aria-label="Status for ${customer}"]`);
    }

    it("changes a Booking's status, and the change is saved", async () => {
      seed(['admin'], [bookingRow({})]);
      const fixture = await render();
      const select = statusSelect(fixture, 'Naledi Mokoena');
      expect(select?.value).toBe('pending');

      select!.value = 'confirmed';
      select!.dispatchEvent(new Event('change'));
      await settle(fixture);
      expect(statusSelect(fixture, 'Naledi Mokoena')?.value).toBe('confirmed');

      TestBed.resetTestingModule();
      const reopened = await render();
      expect(statusSelect(reopened, 'Naledi Mokoena')?.value).toBe('confirmed');
    });

    it('offers every Booking status', async () => {
      seed(['admin'], [bookingRow({})]);
      const fixture = await render();
      const options = Array.from(statusSelect(fixture, 'Naledi Mokoena')?.options ?? []).map((option) => option.value);
      expect(options).toEqual(['pending', 'confirmed', 'completed', 'cancelled']);
    });

    it('reports a status change that did not save and keeps the saved status', async () => {
      seed(['admin'], [bookingRow({})]);
      const fixture = await render();
      supabase.failingTables.add('bookings');
      const select = statusSelect(fixture, 'Naledi Mokoena')!;
      select.value = 'cancelled';
      select.dispatchEvent(new Event('change'));
      await settle(fixture);

      const alert = (fixture.nativeElement as HTMLElement).querySelector('tbody [role="alert"]');
      expect(alert?.textContent).toContain('Could not change the status');
      expect(statusSelect(fixture, 'Naledi Mokoena')?.value).toBe('pending');
    });

    function showInactive(fixture: ComponentFixture<BookingsComponent>): HTMLInputElement | null {
      return (fixture.nativeElement as HTMLElement).querySelector('input[type="checkbox"]');
    }

    it('deactivates a Booking, which then leaves the normal view', async () => {
      seed(['admin'], [bookingRow({})]);
      const fixture = await render();
      button(fixture, 'Deactivate')?.click();
      await settle(fixture);
      expect(text(fixture)).toContain('No bookings yet.');

      TestBed.resetTestingModule();
      const reopened = await render();
      expect(text(reopened)).not.toContain('Naledi Mokoena');
    });

    it('shows Inactive Bookings on request and reactivates one', async () => {
      seed(['admin'], [bookingRow({ customer_name: 'Retired Row', is_active: false })]);
      const fixture = await render();
      const toggle = showInactive(fixture)!;
      toggle.checked = true;
      toggle.dispatchEvent(new Event('change'));
      await settle(fixture);
      expect(text(fixture)).toContain('Retired Row');
      expect(text(fixture)).toContain('Inactive');

      button(fixture, 'Reactivate')?.click();
      await settle(fixture);
      toggle.checked = false;
      toggle.dispatchEvent(new Event('change'));
      await settle(fixture);
      expect(text(fixture)).toContain('Retired Row');
      expect(button(fixture, 'Deactivate')).toBeDefined();
    });
  });

  describe('as Accounting', () => {
    it('shows active Bookings read-only, with no way to change them', async () => {
      seed(
        ['accounting'],
        [bookingRow({ status: 'confirmed' }), bookingRow({ id: 'b-2', customer_name: 'Retired Row', is_active: false })],
      );
      const fixture = await render();
      const root = fixture.nativeElement as HTMLElement;
      expect(text(fixture)).toContain('Naledi Mokoena');
      expect(text(fixture)).toContain('confirmed');
      expect(text(fixture)).not.toContain('Retired Row');
      expect(root.querySelector('select')).toBeNull();
      expect(root.querySelector('button')).toBeNull();
      expect(root.querySelector('input')).toBeNull();
    });
  });
});

function button(fixture: ComponentFixture<unknown>, label: string): HTMLButtonElement | undefined {
  return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
}

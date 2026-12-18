import { TestBed } from '@angular/core/testing';
import { AdminBookingsService, Booking } from '../data/admin-bookings.service';
import { BookingService, BookingSubmission } from '../../core/booking.service';
import { FakeSupabase } from '../../core/testing/fake-supabase';

// A Booking submitted on the storefront (BookingService) as Admin then sees
// it (AdminBookingsService).
describe('a submitted Booking', () => {
  let supabase: FakeSupabase;
  let castle: string;
  let generator: string;
  let zone: string;

  beforeEach(() => {
    supabase = new FakeSupabase([
      { id: 'u-admin', email: 'admin@example.com', password: 'right-pass', roles: ['admin'] },
    ]);
    castle = supabase.seed('catalog_items', { name: 'Jumping Castle', price: '500.00', kind: 'equipment' })['id'] as string;
    generator = supabase.seed('catalog_items', { name: 'Generator', price: '300.00', kind: 'equipment' })['id'] as string;
    zone = supabase.seed('delivery_zones', { name: 'Local', fee: '0.00' })['id'] as string;
    TestBed.configureTestingModule({ providers: [supabase.provider()] });
  });

  function submission(overrides: Partial<BookingSubmission> = {}): BookingSubmission {
    return {
      customerName: 'Naledi Mokoena',
      customerContact: '+27 82 000 0001',
      customerEmail: '',
      eventDate: '2027-01-17',
      deliveryZoneId: zone,
      items: [
        { catalogItemId: castle, quantity: 2 },
        { catalogItemId: generator, quantity: 1 },
      ],
      idempotencyKey: crypto.randomUUID(),
      ...overrides,
    };
  }

  // The Bookings Admin sees once signed in.
  async function bookingsAdminSees(): Promise<Booking[]> {
    supabase.signInAs('admin@example.com');
    return TestBed.inject(AdminBookingsService).list();
  }

  it('saves a pending Booking that Admin then sees with its items', async () => {
    await TestBed.inject(BookingService).submit(submission({ customerEmail: 'naledi@example.com' }));

    const [booking, ...others] = await bookingsAdminSees();
    expect(others).toEqual([]);
    expect(booking).toEqual(
      jasmine.objectContaining({
        customerName: 'Naledi Mokoena',
        customerContact: '+27 82 000 0001',
        customerEmail: 'naledi@example.com',
        eventDate: '2027-01-17',
        deliveryZone: 'Local',
        status: 'pending',
      }),
    );
    expect(booking.items).toEqual([
      { name: 'Generator', quantity: 1, unitPrice: 300 },
      { name: 'Jumping Castle', quantity: 2, unitPrice: 500 },
    ]);
  });

  it('submitting the same idempotency key twice stores only one Booking', async () => {
    const bookingService = TestBed.inject(BookingService);
    const key = crypto.randomUUID();
    await bookingService.submit(submission({ idempotencyKey: key }));
    await bookingService.submit(submission({ idempotencyKey: key, customerName: 'Different Name' }));

    const [booking, ...others] = await bookingsAdminSees();
    expect(others).toEqual([]);
    expect(booking.customerName).toBe('Naledi Mokoena');
  });

  it('saves no email address when the Customer leaves it blank', async () => {
    await TestBed.inject(BookingService).submit(submission({ customerEmail: '   ' }));
    const [booking] = await bookingsAdminSees();
    expect(booking.customerEmail).toBeNull();
  });

  it('cannot read the submitted Booking or its items back as the public', async () => {
    await TestBed.inject(BookingService).submit(submission());
    const bookings = await supabase.client.from('bookings').select('id');
    const items = await supabase.client.from('booking_items').select('id');
    expect([bookings.data, items.data]).toEqual([[], []]);
  });

  describe('when part of the submission fails', () => {
    it('saves nothing when one item is no longer offered', async () => {
      supabase.tables.catalog_items.find((row) => row['id'] === generator)!['is_active'] = false;

      await expectAsync(TestBed.inject(BookingService).submit(submission())).toBeRejectedWithError(
        /Failed to submit Booking/,
      );
      expect(await bookingsAdminSees()).toEqual([]);
    });

    it('saves nothing when the items cannot be saved', async () => {
      supabase.failingTables.add('booking_items');

      await expectAsync(TestBed.inject(BookingService).submit(submission())).toBeRejectedWithError(
        /Failed to submit Booking/,
      );
      supabase.failingTables.delete('booking_items');
      expect(await bookingsAdminSees()).toEqual([]);
    });

    it('saves nothing when an item has a quantity below one', async () => {
      await expectAsync(
        TestBed.inject(BookingService).submit(submission({ items: [{ catalogItemId: castle, quantity: 0 }] })),
      ).toBeRejectedWithError(/Failed to submit Booking/);
      expect(await bookingsAdminSees()).toEqual([]);
    });

    it('refuses a Booking with no items', async () => {
      await expectAsync(TestBed.inject(BookingService).submit(submission({ items: [] }))).toBeRejectedWithError(
        /Failed to submit Booking/,
      );
      expect(await bookingsAdminSees()).toEqual([]);
    });
  });
});

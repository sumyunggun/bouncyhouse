import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';

// A Catalog Item the Customer picked, and how many.
export interface BookingLine {
  catalogItemId: string;
  quantity: number;
}

// What the booking wizard submits. customerEmail is optional: blank means
// none. idempotencyKey is made once by the wizard when the Customer
// reaches its last step (BookComponent), so a retry of the same attempt
// (a lost response, a double-click) never makes a second Booking.
export interface BookingSubmission {
  customerName: string;
  customerContact: string;
  customerEmail: string;
  eventDate: string;
  deliveryZoneId: string;
  items: BookingLine[];
  idempotencyKey: string;
}

// submit_booking() refused the Booking because too few Units are free on
// its date: something was booked since availability was last read.
export class NotEnoughAvailableError extends Error {}

const NOT_ENOUGH_AVAILABLE = 'Not enough available for that date';

// Submits a Booking and its items through the database's submit_booking()
// (drizzle/0019), which saves them together or not at all, snapshots each
// item's effective price after any live Promotion (migration
// effective_price_submit_booking), whatever the client shows, claims a free Unit per item where the Catalog Item has
// any (issue #36), and is idempotent on idempotencyKey. The public cannot
// read the Booking back (docs/spec.md §2). No payment is collected here.
@Injectable({
  providedIn: 'root',
})
export class BookingService {
  private readonly supabaseService = inject(SupabaseService);

  async submit(booking: BookingSubmission): Promise<void> {
    const email = booking.customerEmail.trim();
    const { error } = await this.supabaseService.client.rpc('submit_booking', {
      customer_name: booking.customerName.trim(),
      customer_contact: booking.customerContact.trim(),
      customer_email: email === '' ? null : email,
      event_date: booking.eventDate,
      delivery_zone_id: booking.deliveryZoneId,
      items: booking.items.map((item) => ({ catalog_item_id: item.catalogItemId, quantity: item.quantity })),
      idempotency_key: booking.idempotencyKey,
    });

    if (error?.message.includes(NOT_ENOUGH_AVAILABLE)) {
      throw new NotEnoughAvailableError(error.message);
    }
    if (error) {
      throw new Error(`Failed to submit Booking: ${error.message}`);
    }
  }
}

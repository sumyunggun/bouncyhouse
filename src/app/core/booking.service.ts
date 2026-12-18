import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';

// A Catalog Item the Customer picked, and how many.
export interface BookingLine {
  catalogItemId: string;
  quantity: number;
}

// What the booking wizard submits. customerEmail is optional: blank means
// none.
export interface BookingSubmission {
  customerName: string;
  customerContact: string;
  customerEmail: string;
  eventDate: string;
  deliveryZoneId: string;
  items: BookingLine[];
}

// Submits a Booking and its items through the database's submit_booking()
// (drizzle/0014), which saves them together or not at all. The public
// cannot read the Booking back (docs/spec.md §2). No payment is collected
// here.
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
    });

    if (error) {
      throw new Error(`Failed to submit Booking: ${error.message}`);
    }
  }
}

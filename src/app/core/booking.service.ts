import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { BookingFormInput } from './booking-form-validation';

// Inserts a Booking (public/anon insert-only per docs/spec.md §2 RLS).
// No payment collection here — deposit amount is "to be confirmed" until
// wayfinder #4 (payment provider) resolves.
@Injectable({
  providedIn: 'root',
})
export class BookingService {
  private readonly supabaseService = inject(SupabaseService);

  async create(input: BookingFormInput): Promise<void> {
    const { error } = await this.supabaseService.client.from('bookings').insert({
      customer_name: input.customerName,
      customer_contact: input.customerContact,
      event_date: input.eventDate,
      delivery_zone_id: input.deliveryZoneId,
    });

    if (error) {
      throw new Error(`Failed to submit Booking: ${error.message}`);
    }
  }
}

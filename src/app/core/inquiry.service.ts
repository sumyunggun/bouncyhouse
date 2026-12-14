import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { InquiryFormInput } from './booking-form-validation';

// Inserts an Inquiry (public/anon insert-only per docs/spec.md §2 RLS).
@Injectable({
  providedIn: 'root',
})
export class InquiryService {
  private readonly supabaseService = inject(SupabaseService);

  async create(input: InquiryFormInput): Promise<void> {
    const { error } = await this.supabaseService.client.from('inquiries').insert({
      customer_name: input.customerName,
      customer_contact: input.customerContact,
      event_date: input.eventDate,
      guest_count: input.guestCount,
      note: input.note ?? null,
    });

    if (error) {
      throw new Error(`Failed to submit Inquiry: ${error.message}`);
    }
  }
}

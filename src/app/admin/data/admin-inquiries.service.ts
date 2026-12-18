import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../core/supabase.service';

// An Inquiry as Admin sees it (GLOSSARY.md "Inquiry"). guestCount and note
// are optional on the storefront form, so either may be null.
export interface Inquiry {
  id: string;
  customerName: string;
  customerContact: string;
  eventDate: string;
  guestCount: number | null;
  note: string | null;
  // The calendar day the Inquiry arrived, yyyy-mm-dd.
  receivedDate: string;
  isActive: boolean;
}

interface InquiryRecord {
  id: string;
  customer_name: string;
  customer_contact: string;
  event_date: string;
  guest_count: number | null;
  note: string | null;
  date_created: string;
  is_active: boolean;
}

const INQUIRY_COLUMNS =
  'id, customer_name, customer_contact, event_date, guest_count, note, date_created, is_active';

// Reads and deactivates Inquiries for the admin Inquiries section and the
// admin home. Only Admin may read or change them; for any other Role RLS
// returns no rows.
@Injectable({
  providedIn: 'root',
})
export class AdminInquiriesService {
  private readonly supabaseService = inject(SupabaseService);

  // Active Inquiries, newest first; with includeInactive, Inactive ones too.
  async list({ includeInactive = false } = {}): Promise<Inquiry[]> {
    let query = this.supabaseService.client.from('inquiries').select(INQUIRY_COLUMNS);
    if (!includeInactive) {
      query = query.eq('is_active', true);
    }
    const { data, error } = await query.order('date_created', { ascending: false });
    if (error) {
      throw new Error(`Could not load Inquiries: ${error.message}`);
    }
    return ((data ?? []) as unknown as InquiryRecord[]).map(toInquiry);
  }

  // Deactivates (false) or reactivates (true) an Inquiry (GLOSSARY.md
  // "Deactivate"). Throws when no row changed: RLS denies an update by
  // affecting no rows rather than raising an error.
  async setActive(id: string, isActive: boolean): Promise<void> {
    const { data, error } = await this.supabaseService.client
      .from('inquiries')
      .update({ is_active: isActive })
      .eq('id', id)
      .select('id');
    if (error) {
      throw new Error(`Could not change the Inquiry: ${error.message}`);
    }
    if (!data || data.length === 0) {
      throw new Error('Could not change the Inquiry: no Inquiry was updated');
    }
  }
}

function toInquiry(record: InquiryRecord): Inquiry {
  return {
    id: record.id,
    customerName: record.customer_name,
    customerContact: record.customer_contact,
    eventDate: record.event_date,
    guestCount: record.guest_count,
    note: record.note,
    receivedDate: record.date_created.slice(0, 10),
    isActive: record.is_active,
  };
}

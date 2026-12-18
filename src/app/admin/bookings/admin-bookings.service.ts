import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../core/supabase.service';

// A Catalog Item on a Booking, how many the Customer asked for, and its
// price at submission time (drizzle/0019) — not the Catalog Item's current
// price, which may have changed since. Null for a Booking Item Admin
// created directly, from before this column existed.
export interface BookingItem {
  name: string;
  quantity: number;
  unitPrice: number | null;
}

// A Booking as staff see it (GLOSSARY.md "Booking"). deliveryZone is null
// for a Price On Application Booking, which has no Delivery Zone. items
// are its active items, by Catalog Item name.
export interface Booking {
  id: string;
  customerName: string;
  customerContact: string;
  customerEmail: string | null;
  eventDate: string;
  deliveryZone: string | null;
  status: string;
  isActive: boolean;
  items: BookingItem[];
}

// The statuses Admin moves a Booking through. Every public Booking starts
// as pending (docs/spec.md §2); the database stores status as plain text
// and fixes no other value, so this list is the app's.
export const BOOKING_STATUSES = ['pending', 'confirmed', 'completed', 'cancelled'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

interface BookingRecord {
  id: string;
  customer_name: string;
  customer_contact: string;
  customer_email: string | null;
  event_date: string;
  status: string;
  is_active: boolean;
  delivery_zones: { name: string } | null;
  booking_items: {
    quantity: number;
    unit_price: string | null;
    is_active: boolean;
    catalog_items: { name: string } | null;
  }[];
}

const BOOKING_COLUMNS =
  'id, customer_name, customer_contact, customer_email, event_date, status, is_active, delivery_zones(name), ' +
  'booking_items(quantity, unit_price, is_active, catalog_items(name))';

// Reads and changes Bookings for the admin Bookings section and the admin
// home. RLS decides what each Role gets: Admin reads every Booking and
// changes them; Accounting reads active Bookings only, and its updates
// affect no rows.
@Injectable({
  providedIn: 'root',
})
export class AdminBookingsService {
  private readonly supabaseService = inject(SupabaseService);

  // Active Bookings, soonest event first; with includeInactive, Inactive
  // ones too (only Admin, which manages the table, gets those back).
  async list({ includeInactive = false } = {}): Promise<Booking[]> {
    let query = this.supabaseService.client.from('bookings').select(BOOKING_COLUMNS);
    if (!includeInactive) {
      query = query.eq('is_active', true);
    }
    const { data, error } = await query.order('event_date', { ascending: true });
    if (error) {
      throw new Error(`Could not load Bookings: ${error.message}`);
    }
    return ((data ?? []) as unknown as BookingRecord[]).map(toBooking);
  }

  async setStatus(id: string, status: BookingStatus): Promise<void> {
    await this.update(id, { status });
  }

  // Deactivates (false) or reactivates (true) a Booking (GLOSSARY.md
  // "Deactivate").
  async setActive(id: string, isActive: boolean): Promise<void> {
    await this.update(id, { is_active: isActive });
  }

  // Throws when no row changed: RLS denies an update by affecting no rows
  // rather than raising an error.
  private async update(id: string, patch: Partial<BookingRecord>): Promise<void> {
    const { data, error } = await this.supabaseService.client
      .from('bookings')
      .update(patch)
      .eq('id', id)
      .select('id');
    if (error) {
      throw new Error(`Could not change the Booking: ${error.message}`);
    }
    if (!data || data.length === 0) {
      throw new Error('Could not change the Booking: no Booking was updated');
    }
  }
}

function toBooking(record: BookingRecord): Booking {
  return {
    id: record.id,
    customerName: record.customer_name,
    customerContact: record.customer_contact,
    customerEmail: record.customer_email,
    eventDate: record.event_date,
    deliveryZone: record.delivery_zones?.name ?? null,
    status: record.status,
    isActive: record.is_active,
    items: record.booking_items
      .filter((item) => item.is_active)
      .map((item) => ({
        name: item.catalog_items?.name ?? 'Unknown item',
        quantity: item.quantity,
        unitPrice: item.unit_price === null ? null : Number(item.unit_price),
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../core/supabase.service';
import { LinkableBooking, Quote, QuoteInput } from './quote';

interface QuoteRecord {
  id: string;
  booking_id: string | null;
  customer_name: string;
  amount: number | string;
  status: string;
  is_active: boolean;
}

interface BookingRecord {
  id: string;
  customer_name: string;
  event_date: string;
}

const QUOTE_COLUMNS = 'id, booking_id, customer_name, amount, status, is_active';

// Reads and writes the `quotes` table for the Quotes section and the
// Accounting home KPIs. Row-level security decides who may do what
// (Admin and Accounting manage Quotes, inactive ones included); the app
// hides inactive Quotes unless asked for them. Quotes are never deleted,
// only deactivated (docs/spec.md §2).
@Injectable({
  providedIn: 'root',
})
export class QuotesService {
  private readonly supabase = inject(SupabaseService);

  async list({ includeInactive }: { includeInactive: boolean }): Promise<Quote[]> {
    let query = this.supabase.client.from('quotes').select(QUOTE_COLUMNS);
    if (!includeInactive) {
      query = query.eq('is_active', true);
    }
    const { data, error } = await query.order('date_created', { ascending: false });
    if (error) {
      throw new Error(`Could not load Quotes: ${error.message}`);
    }
    return (data as QuoteRecord[]).map(toQuote);
  }

  async create(input: QuoteInput): Promise<Quote> {
    const { data, error } = await this.supabase.client
      .from('quotes')
      .insert(toRecord(input))
      .select(QUOTE_COLUMNS)
      .single();
    if (error) {
      throw new Error(`Could not create Quote: ${error.message}`);
    }
    return toQuote(data as QuoteRecord);
  }

  async update(id: string, input: QuoteInput): Promise<Quote> {
    return this.updateRow(id, toRecord(input), 'save');
  }

  // Active Bookings, soonest event first: the ones a Quote can be linked to.
  // Accounting reads only active Bookings; Admin reads all, so the filter
  // keeps both Roles to the same choice.
  async bookingsToLink(): Promise<LinkableBooking[]> {
    const { data, error } = await this.supabase.client
      .from('bookings')
      .select('id, customer_name, event_date')
      .eq('is_active', true)
      .order('event_date', { ascending: true });
    if (error) {
      throw new Error(`Could not load Bookings: ${error.message}`);
    }
    return (data as BookingRecord[]).map((record) => ({
      id: record.id,
      customerName: record.customer_name,
      eventDate: record.event_date,
    }));
  }

  // Deactivates (isActive false) or reactivates a Quote.
  async setActive(id: string, isActive: boolean): Promise<Quote> {
    return this.updateRow(id, { is_active: isActive }, isActive ? 'reactivate' : 'deactivate');
  }

  // Asks for the changed row back: an update RLS hides from this Staff
  // Account changes no row and returns none, which single() reports as an
  // error instead of a silent success.
  private async updateRow(id: string, values: Partial<QuoteRecord>, action: string): Promise<Quote> {
    const { data, error } = await this.supabase.client
      .from('quotes')
      .update(values)
      .eq('id', id)
      .select(QUOTE_COLUMNS)
      .single();
    if (error) {
      throw new Error(`Could not ${action} Quote: ${error.message}`);
    }
    return toQuote(data as QuoteRecord);
  }
}

function toQuote(record: QuoteRecord): Quote {
  return {
    id: record.id,
    bookingId: record.booking_id,
    customerName: record.customer_name,
    amount: Number(record.amount),
    status: record.status,
    isActive: record.is_active,
  };
}

function toRecord(input: QuoteInput): Omit<QuoteRecord, 'id' | 'is_active'> {
  return {
    booking_id: input.bookingId,
    customer_name: input.customerName,
    amount: input.amount,
    status: input.status,
  };
}

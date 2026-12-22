import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../core/supabase.service';
import { Invoice, InvoiceInput, InvoiceKind, InvoiceStatus, RefundInput } from './invoice';
import { loadLinkableBookings } from './linkable-bookings';
import { centsToAmount, toCents } from './money';
import { LinkableBooking } from './quote';

interface ReceiptRecord {
  id: string;
  paid_at: string;
  amount: number | string;
  refunded_at: string | null;
  refund_amount: number | string | null;
  refund_note: string | null;
}

interface InvoiceRecord {
  id: string;
  booking_id: string;
  kind: InvoiceKind;
  status: InvoiceStatus;
  amount: number | string;
  is_active: boolean;
  bookings: { customer_name: string; event_date: string } | null;
  receipts: ReceiptRecord | null;
}

const INVOICE_COLUMNS =
  'id, booking_id, kind, status, amount, is_active, bookings(customer_name, event_date), ' +
  'receipts(id, paid_at, amount, refunded_at, refund_amount, refund_note)';

// Reads and writes Invoices and their Receipts for the Invoices section
// and the admin home. Row-level security decides who may (Admin and
// Accounting); the database's money rules (drizzle/0022) decide what may
// change: only an unpaid Invoice is edited or deactivated, and paying or
// refunding goes through mark_invoice_paid() and record_manual_refund(),
// each one transaction. Nothing is deleted.
@Injectable({
  providedIn: 'root',
})
export class InvoicesService {
  private readonly supabase = inject(SupabaseService);

  // Newest first; inactive (deactivated unpaid) Invoices only when asked.
  async list({ includeInactive }: { includeInactive: boolean }): Promise<Invoice[]> {
    let query = this.supabase.client.from('invoices').select(INVOICE_COLUMNS);
    if (!includeInactive) {
      query = query.eq('is_active', true);
    }
    const { data, error } = await query.order('date_created', { ascending: false });
    if (error) {
      throw new Error(`Could not load Invoices: ${error.message}`);
    }
    return (data as unknown as InvoiceRecord[]).map(toInvoice);
  }

  async create(input: InvoiceInput): Promise<void> {
    const { error } = await this.supabase.client.from('invoices').insert(toRecord(input));
    if (error) {
      throw new Error(`Could not raise the Invoice: ${error.message}`);
    }
  }

  async update(id: string, input: InvoiceInput): Promise<void> {
    await this.updateRow(id, toRecord(input), 'save');
  }

  // Deactivates (isActive false) or reactivates an unpaid Invoice.
  async setActive(id: string, isActive: boolean): Promise<void> {
    await this.updateRow(id, { is_active: isActive }, isActive ? 'reactivate' : 'deactivate');
  }

  // Records that the Invoice was paid in full at paidAt (now when null),
  // which writes its Receipt in the same transaction.
  async markPaid(id: string, paidAt: string | null): Promise<void> {
    const { error } = await this.supabase.client.rpc('mark_invoice_paid', { invoice_id: id, paid_at: paidAt });
    if (error) {
      throw new Error(`Could not mark the Invoice paid: ${error.message}`);
    }
  }

  // Records a refund made outside the system against the paid Invoice's
  // Receipt; the Invoice becomes manual_refund_recorded.
  async recordRefund(id: string, refund: RefundInput): Promise<void> {
    const { error } = await this.supabase.client.rpc('record_manual_refund', {
      invoice_id: id,
      refund_amount: centsToAmount(refund.amountCents),
      refunded_at: refund.refundedAt,
      note: refund.note,
    });
    if (error) {
      throw new Error(`Could not record the refund: ${error.message}`);
    }
  }

  async bookingsToInvoice(): Promise<LinkableBooking[]> {
    return loadLinkableBookings(this.supabase);
  }

  // Asks for the changed row back: an update RLS hides from this Staff
  // Account changes no row and returns none, which is reported as an
  // error instead of a silent success.
  private async updateRow(id: string, values: Record<string, unknown>, action: string): Promise<void> {
    const { data, error } = await this.supabase.client.from('invoices').update(values).eq('id', id).select('id');
    if (error) {
      throw new Error(`Could not ${action} the Invoice: ${error.message}`);
    }
    if (!data || data.length === 0) {
      throw new Error(`Could not ${action} the Invoice: no Invoice was updated`);
    }
  }
}

function toInvoice(record: InvoiceRecord): Invoice {
  const receipt = record.receipts;
  return {
    id: record.id,
    bookingId: record.booking_id,
    booking: record.bookings
      ? { customerName: record.bookings.customer_name, eventDate: record.bookings.event_date }
      : null,
    kind: record.kind,
    status: record.status,
    amountCents: toCents(record.amount),
    isActive: record.is_active,
    receipt: receipt
      ? {
          id: receipt.id,
          paidAt: receipt.paid_at,
          amountCents: toCents(receipt.amount),
          refund:
            receipt.refunded_at !== null && receipt.refund_amount !== null
              ? { refundedAt: receipt.refunded_at, amountCents: toCents(receipt.refund_amount), note: receipt.refund_note }
              : null,
        }
      : null,
  };
}

function toRecord(input: InvoiceInput): Record<string, unknown> {
  return { booking_id: input.bookingId, kind: input.kind, amount: centsToAmount(input.amountCents) };
}

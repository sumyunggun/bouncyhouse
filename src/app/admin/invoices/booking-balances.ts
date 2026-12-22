import { Invoice, InvoiceBooking } from '../data/invoice';

// Where a Booking stands on its active Invoices, in cents: what has been
// invoiced, what Receipts record as paid and as refunded outside the
// system, and what is outstanding (the amounts of its unpaid Invoices).
// Deactivated Invoices count for nothing; the database only lets an
// unpaid Invoice be deactivated.
export interface BookingBalance {
  bookingId: string;
  booking: InvoiceBooking | null;
  invoicedCents: number;
  paidCents: number;
  refundedCents: number;
  outstandingCents: number;
}

export function bookingBalances(invoices: readonly Invoice[]): BookingBalance[] {
  const byBooking = new Map<string, BookingBalance>();
  for (const invoice of invoices) {
    if (!invoice.isActive) {
      continue;
    }
    const balance = byBooking.get(invoice.bookingId) ?? {
      bookingId: invoice.bookingId,
      booking: invoice.booking,
      invoicedCents: 0,
      paidCents: 0,
      refundedCents: 0,
      outstandingCents: 0,
    };
    balance.invoicedCents += invoice.amountCents;
    balance.paidCents += invoice.receipt?.amountCents ?? 0;
    balance.refundedCents += invoice.receipt?.refund?.amountCents ?? 0;
    if (invoice.status === 'unpaid') {
      balance.outstandingCents += invoice.amountCents;
    }
    byBooking.set(invoice.bookingId, balance);
  }
  return [...byBooking.values()].sort((a, b) => eventDate(a).localeCompare(eventDate(b)));
}

function eventDate(balance: BookingBalance): string {
  return balance.booking?.eventDate ?? '\uffff';
}

// Invoice and Receipt (GLOSSARY.md), stored in `invoices` and `receipts`
// (db/schema/money.ts). Amounts are whole cents (./money.ts). Shared by
// the Invoices section and the admin home KPIs.

export const INVOICE_KINDS = ['deposit', 'balance', 'full'] as const;
export type InvoiceKind = (typeof INVOICE_KINDS)[number];

export type InvoiceStatus = 'unpaid' | 'paid' | 'manual_refund_recorded';

// The payment recorded against an Invoice, and the refund made outside
// the system if one was recorded on it.
export interface Receipt {
  id: string;
  paidAt: string;
  amountCents: number;
  refund: { refundedAt: string; amountCents: number; note: string | null } | null;
}

// The Booking an Invoice is raised against, as far as the signed-in Role
// may read it: Accounting reads only active Bookings, so this is null for
// an Invoice whose Booking was deactivated.
export interface InvoiceBooking {
  customerName: string;
  eventDate: string;
}

export interface Invoice {
  id: string;
  bookingId: string;
  booking: InvoiceBooking | null;
  kind: InvoiceKind;
  status: InvoiceStatus;
  amountCents: number;
  isActive: boolean;
  receipt: Receipt | null;
}

export interface InvoiceInput {
  bookingId: string;
  kind: InvoiceKind;
  amountCents: number;
}

export interface RefundInput {
  amountCents: number;
  refundedAt: string | null;
  note: string | null;
}

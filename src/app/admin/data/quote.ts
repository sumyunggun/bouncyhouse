// Quote (GLOSSARY.md): a non-binding price estimate for a prospective
// Booking, stored in `quotes` (db/schema/money.ts). bookingId is null for
// a Quote that stands alone. status is plain text because Quote states are
// not decided; QUOTE_STATUSES are the ones staff pick from, and a stored
// value outside them is shown and kept as it is.
export interface Quote {
  id: string;
  bookingId: string | null;
  customerName: string;
  amount: number;
  status: string;
  isActive: boolean;
}

export type QuoteInput = Pick<Quote, 'bookingId' | 'customerName' | 'amount' | 'status'>;

export const QUOTE_STATUSES: readonly string[] = ['draft', 'sent', 'accepted'];

// A Booking a Quote can be linked to: an active one, as Accounting may read.
export interface LinkableBooking {
  id: string;
  customerName: string;
  eventDate: string;
}

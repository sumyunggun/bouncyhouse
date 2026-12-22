import { Invoice } from '../data/invoice';
import { Quote } from '../data/quote';
import { ReviewRow } from '../data/reviews.data';

export interface RowsAndTotal<T> {
  rows: T[];
  total: number;
}

// What the home needs of a Booking: when it is and whether it still stands.
interface DatedBooking {
  eventDate: string;
  status: string;
}

const OPEN_QUOTE_STATUSES: readonly string[] = ['draft', 'sent'];

function withTotal<T extends { amount: number }>(rows: T[]): RowsAndTotal<T> {
  return { rows, total: rows.reduce((sum, row) => sum + row.amount, 0) };
}

// Active unpaid Invoices and what they add up to, in cents. A deactivated
// Invoice no longer asks for payment, so it is left out.
export function unpaidInvoices<T extends Pick<Invoice, 'status' | 'isActive' | 'amountCents'>>(
  invoices: readonly T[],
): { rows: T[]; totalCents: number } {
  const rows = invoices.filter((invoice) => invoice.isActive && invoice.status === 'unpaid');
  return { rows, totalCents: rows.reduce((sum, invoice) => sum + invoice.amountCents, 0) };
}

export function openQuotes<T extends Pick<Quote, 'amount' | 'status'>>(quotes: readonly T[]): RowsAndTotal<T> {
  return withTotal(quotes.filter((quote) => OPEN_QUOTE_STATUSES.includes(quote.status)));
}

export function pendingReviews<T extends ReviewRow>(reviews: readonly T[]): T[] {
  return reviews.filter((review) => review.status === 'pending');
}

// What the home needs of an Inquiry: only its status.
interface StatusedInquiry {
  status: string;
}

// Active Inquiries not yet Closed (issue #51): New or Replied.
export function openInquiries<T extends StatusedInquiry>(inquiries: readonly T[]): T[] {
  return inquiries.filter((inquiry) => inquiry.status !== 'closed');
}

function toIsoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

// Bookings that still stand (not cancelled) whose event date falls on
// `today` (local calendar day) or any of the following `days - 1` days.
export function bookingsWithinDays(
  bookings: readonly DatedBooking[],
  today: Date,
  days: number,
): number {
  const start = toIsoDate(today);
  const end = toIsoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + days));
  return bookings.filter(
    (booking) => booking.status !== 'cancelled' && booking.eventDate >= start && booking.eventDate < end,
  ).length;
}

export function upcomingBookings<T extends DatedBooking>(
  bookings: readonly T[],
  today: Date,
  limit: number,
): T[] {
  const start = toIsoDate(today);
  return bookings
    .filter((booking) => booking.status !== 'cancelled' && booking.eventDate >= start)
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate))
    .slice(0, limit);
}

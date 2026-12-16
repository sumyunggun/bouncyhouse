import { pgEnum, pgTable, text, numeric, timestamp, uuid } from 'drizzle-orm/pg-core';
import { audited } from './audit';
import { roleAll } from './rls';
import { bookings } from './bookings';

// Quote — a non-binding price estimate for a prospective Booking, issued
// before the Customer commits to a deposit. Can precede a firm Booking,
// so bookingId is nullable.
export const quotes = pgTable(
  'quotes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id').references(() => bookings.id),
    customerName: text('customer_name').notNull(),
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    // Plain text, not an enum: spec §2 doesn't enumerate Quote states —
    // see the same note on bookings.status in db/schema/bookings.ts.
    status: text('status').notNull().default('draft'),
    ...audited(),
  },
  () => [
    roleAll('quotes', 'admin'),
    roleAll('quotes', 'accounting'),
  ],
).enableRLS();

export const invoiceKind = pgEnum('invoice_kind', ['deposit', 'balance', 'full']);

// Invoice.status — only the values the spec is sure of so far are
// implemented. Full enum (payment-provider-driven states, refund flow) is
// blocked on wayfinder issue #4 (payment provider decision, sandbox access
// per #15): https://github.com/sumyunggun/bouncyhouse/issues/4
//
// 'manual_refund_recorded' is a placeholder for the tentative phase-2
// refund handling (manual, outside the system) — not a PayFast/Yoco
// integration, which is explicitly out of scope this phase.
export const invoiceStatus = pgEnum('invoice_status', [
  'unpaid',
  'paid',
  'manual_refund_recorded',
]);

// Invoice — a request for payment tied to a Booking, covering its deposit
// and/or balance, managed by Accounting.
export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id),
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    kind: invoiceKind('kind').notNull(),
    status: invoiceStatus('status').notNull().default('unpaid'),
    providerRef: text('provider_ref'),
    ...audited(),
  },
  () => [
    roleAll('invoices', 'admin'),
    roleAll('invoices', 'accounting'),
  ],
).enableRLS();

// Receipt — proof of payment issued once money is received against an Invoice.
export const receipts = pgTable(
  'receipts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id),
    paidAt: timestamp('paid_at').notNull(),
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    ...audited(),
  },
  () => [
    roleAll('receipts', 'admin'),
    roleAll('receipts', 'accounting'),
  ],
).enableRLS();

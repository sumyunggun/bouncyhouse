import { sql } from 'drizzle-orm';
import { check, pgEnum, pgTable, text, numeric, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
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
    // Plain text, not an enum: Quote states are not decided. See the same
    // note on bookings.status in db/schema/bookings.ts.
    status: text('status').notNull().default('draft'),
    ...audited(),
  },
  () => [
    roleAll('quotes', 'admin'),
    roleAll('quotes', 'accounting'),
  ],
).enableRLS();

export const invoiceKind = pgEnum('invoice_kind', ['deposit', 'balance', 'full']);

// Invoice.status, recorded by hand (issue #41): an Invoice is raised
// unpaid, becomes paid when Accounting records the payment (which writes
// its Receipt), and becomes manual_refund_recorded when Accounting records
// that money was paid back outside the system. Payment-provider states are
// for wayfinder issue #4: https://github.com/sumyunggun/bouncyhouse/issues/4
export const invoiceStatus = pgEnum('invoice_status', [
  'unpaid',
  'paid',
  'manual_refund_recorded',
]);

// Invoice — a request for payment tied to a Booking, covering its deposit,
// its balance, or the full amount, managed by Accounting.
//
// Money rules the database enforces (drizzle/0025): an Invoice is raised
// unpaid; only an unpaid Invoice may be edited or deactivated; it moves
// unpaid -> paid -> manual_refund_recorded and never back; and at the end
// of every transaction an Invoice is paid or refunded exactly when it has
// its Receipt. mark_invoice_paid() and record_manual_refund() make each
// move in one transaction.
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
  (table) => [
    check('invoices_amount_positive', sql`${table.amount} > 0`),
    check('invoices_only_unpaid_deactivated', sql`${table.isActive} or ${table.status} = 'unpaid'`),
    roleAll('invoices', 'admin'),
    roleAll('invoices', 'accounting'),
  ],
).enableRLS();

// Receipt — proof of payment issued once money is received against an
// Invoice: one per Invoice, for the Invoice's whole amount, written by
// mark_invoice_paid(). A Receipt is never changed or deactivated, except
// that a refund made outside the system is recorded on it once
// (record_manual_refund()): when, how much (up to what was paid) and an
// optional note.
export const receipts = pgTable(
  'receipts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id),
    paidAt: timestamp('paid_at', { withTimezone: true }).notNull(),
    amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
    refundedAt: timestamp('refunded_at', { withTimezone: true }),
    refundAmount: numeric('refund_amount', { precision: 10, scale: 2 }),
    refundNote: text('refund_note'),
    ...audited(),
  },
  (table) => [
    unique('receipts_one_per_invoice').on(table.invoiceId),
    check('receipts_amount_positive', sql`${table.amount} > 0`),
    check('receipts_always_active', sql`${table.isActive}`),
    check(
      'receipts_refund_complete',
      sql`(${table.refundedAt} is null and ${table.refundAmount} is null and ${table.refundNote} is null) or (${table.refundedAt} is not null and ${table.refundAmount} is not null)`,
    ),
    check(
      'receipts_refund_within_payment',
      sql`${table.refundAmount} is null or (${table.refundAmount} > 0 and ${table.refundAmount} <= ${table.amount})`,
    ),
    check('receipts_refund_after_payment', sql`${table.refundedAt} is null or ${table.refundedAt} >= ${table.paidAt}`),
    roleAll('receipts', 'admin'),
    roleAll('receipts', 'accounting'),
  ],
).enableRLS();

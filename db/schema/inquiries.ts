import { sql } from 'drizzle-orm';
import { pgEnum, pgTable, text, date, integer, uuid } from 'drizzle-orm/pg-core';
import { audited } from './audit';
import { publicInsert, roleAll } from './rls';

// New: awaiting a reply. Replied: Admin has responded. Closed: no further
// action needed. "Open" (admin home KPI, issue #51) means New or Replied.
export const inquiryStatus = pgEnum('inquiry_status', ['new', 'replied', 'closed']);

// Inquiry — a prospective Customer's request for a consultation about their
// event, submitted before any Catalog Item is selected. No items.
export const inquiries = pgTable(
  'inquiries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    customerName: text('customer_name').notNull(),
    customerContact: text('customer_contact').notNull(),
    eventDate: date('event_date').notNull(),
    guestCount: integer('guest_count'),
    note: text('note'),
    status: inquiryStatus('status').notNull().default('new'),
    ...audited(),
  },
  // Public submissions always start as new; only Admin sets other states.
  (table) => [
    publicInsert('inquiries', sql`${table.status} = 'new'`),
    roleAll('inquiries', 'admin'),
  ],
).enableRLS();

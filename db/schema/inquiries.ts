import { pgTable, text, date, integer, timestamp, uuid } from 'drizzle-orm/pg-core';

// Inquiry — a prospective Customer's request for a consultation about their
// event, submitted before any Catalog Item is selected. No items.
export const inquiries = pgTable('inquiries', {
  id: uuid('id').defaultRandom().primaryKey(),
  customerName: text('customer_name').notNull(),
  customerContact: text('customer_contact').notNull(),
  eventDate: date('event_date').notNull(),
  guestCount: integer('guest_count'),
  note: text('note'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

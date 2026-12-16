import { sql } from 'drizzle-orm';
import { pgTable, text, date, uuid } from 'drizzle-orm/pg-core';
import { audited } from './audit';
import { publicInsert, roleAll, roleSelect } from './rls';
import { deliveryZones } from './delivery-zones';
import { units } from './catalog';

// Booking — a Customer's request to reserve one or more Units and/or Bar
// Service sessions for a specific event date. Customer is not a stored
// account; contact details are captured inline per GLOSSARY.md.
export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    customerName: text('customer_name').notNull(),
    customerContact: text('customer_contact').notNull(),
    eventDate: date('event_date').notNull(),
    // Nullable: POA bookings (outside any Delivery Zone) have no zone row.
    deliveryZoneId: uuid('delivery_zone_id').references(() => deliveryZones.id),
    // Plain text, not an enum: the only decided state is 'pending', which
    // every public Booking starts in (docs/spec.md §2). No others are fixed.
    status: text('status').notNull().default('pending'),
    ...audited(),
  },
  // Public submissions always start as pending; only Admin sets other states.
  (table) => [
    publicInsert('bookings', sql`${table.status} = 'pending'`),
    roleAll('bookings', 'admin'),
    roleSelect('bookings', 'accounting'),
  ],
).enableRLS();

// booking_items — join table linking a Booking to the Units and/or Bar
// Service sessions it reserves (GLOSSARY.md "Booking").
//
// bar_service_session_id has no FK target: no bar_service_sessions table
// exists, so it is a plain nullable uuid.
export const bookingItems = pgTable(
  'booking_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id),
    unitId: uuid('unit_id').references(() => units.id),
    barServiceSessionId: uuid('bar_service_session_id'),
    ...audited(),
  },
  () => [
    publicInsert('booking_items'),
    roleAll('booking_items', 'admin'),
    roleSelect('booking_items', 'accounting'),
  ],
).enableRLS();

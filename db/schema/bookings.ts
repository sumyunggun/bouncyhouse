import { sql } from 'drizzle-orm';
import { check, integer, pgTable, text, date, uuid } from 'drizzle-orm/pg-core';
import { audited } from './audit';
import { publicInsert, roleAll, roleSelect } from './rls';
import { deliveryZones } from './delivery-zones';
import { catalogItems, units } from './catalog';

// Booking — a Customer's request to reserve one or more Units and/or Bar
// Service sessions for a specific event date. Customer is not a stored
// account; contact details are captured inline per GLOSSARY.md.
export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    customerName: text('customer_name').notNull(),
    customerContact: text('customer_contact').notNull(),
    // Optional; used only for the confirmation email and the review link.
    customerEmail: text('customer_email'),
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

// booking_items — the Catalog Items a Booking asks for, each with how many
// (GLOSSARY.md "Booking"). The Customer picks Catalog Items; unit_id and
// bar_service_session_id record the Unit or Bar Service session staff
// assign to the line later.
//
// bar_service_session_id has no FK target: no bar_service_sessions table
// exists, so it is a plain nullable uuid.
//
// The public submits a Booking and its items together through
// submit_booking() (drizzle/0014), so a failed item never leaves a Booking
// without its items. The public may only add items for active Catalog
// Items.
export const bookingItems = pgTable(
  'booking_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id),
    catalogItemId: uuid('catalog_item_id')
      .notNull()
      .references(() => catalogItems.id),
    quantity: integer('quantity').notNull(),
    unitId: uuid('unit_id').references(() => units.id),
    barServiceSessionId: uuid('bar_service_session_id'),
    ...audited(),
  },
  (table) => [
    check('booking_items_quantity_positive', sql`${table.quantity} > 0`),
    publicInsert(
      'booking_items',
      sql`exists (select 1 from "catalog_items" where "catalog_items"."id" = ${table.catalogItemId} and "catalog_items"."is_active")`,
    ),
    roleAll('booking_items', 'admin'),
    roleSelect('booking_items', 'accounting'),
  ],
).enableRLS();

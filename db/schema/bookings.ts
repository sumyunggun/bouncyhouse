import { sql } from 'drizzle-orm';
import { check, integer, numeric, pgTable, text, date, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { audited } from './audit';
import { publicInsert, roleAll, roleSelect, submittingBooking } from './rls';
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
    // The booking wizard's own key (drizzle/0019), made once per attempt
    // to submit; a retry sent with the same key is a no-op, not a second
    // Booking. Null for a Booking Admin creates directly. Plain
    // .unique() is enough: Postgres lets a unique column hold any number
    // of nulls.
    idempotencyKey: uuid('idempotency_key').unique(),
    ...audited(),
  },
  // Public submissions always start as pending, and can only be made
  // through submit_booking() (drizzle/0015): direct inserts, even a
  // pending one, are no longer accepted from the public. Only Admin can
  // insert directly, and may set any status.
  (table) => [
    publicInsert('bookings', sql`${submittingBooking()} and ${table.status} = 'pending'`),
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
// Items, and, like bookings, only through submit_booking() — direct
// inserts are no longer accepted from the public (drizzle/0015).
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
    // The Catalog Item's price at submission time (drizzle/0019), so a
    // later price change in the Catalog (admin Inventory) never changes
    // what an existing Booking is shown or was charged for. Null for a
    // Booking Item Admin creates directly.
    unitPrice: numeric('unit_price', { precision: 10, scale: 2 }),
    barServiceSessionId: uuid('bar_service_session_id'),
    ...audited(),
  },
  (table) => [
    check('booking_items_quantity_positive', sql`${table.quantity} > 0`),
    publicInsert(
      'booking_items',
      sql`${submittingBooking()} and exists (select 1 from "catalog_items" where "catalog_items"."id" = ${table.catalogItemId} and "catalog_items"."is_active")`,
    ),
    roleAll('booking_items', 'admin'),
    roleSelect('booking_items', 'accounting'),
  ],
).enableRLS();

// booking_item_units — which specific Units a Booking Item's Catalog Item
// was actually assigned, one row per Unit claimed (GLOSSARY.md "Unit").
// submit_booking() (drizzle/0019) claims free Units for the Booking's
// event_date itself, inside its own transaction, so a Unit is never
// double-booked for the same date (issue #36): event_date is copied from
// the Booking onto each row so the uniqueness below can be enforced here,
// per Unit per date, rather than by a cross-table check. Only an active row
// holds its Unit: the database deactivates a Booking's rows when it is
// cancelled, rejected or deactivated, and reactivates them when it is
// restored (migration release_booking_units).
export const bookingItemUnits = pgTable(
  'booking_item_units',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingItemId: uuid('booking_item_id')
      .notNull()
      .references(() => bookingItems.id),
    unitId: uuid('unit_id')
      .notNull()
      .references(() => units.id),
    eventDate: date('event_date').notNull(),
    ...audited(),
  },
  (table) => [
    uniqueIndex('booking_item_units_unit_event_date').on(table.unitId, table.eventDate).where(sql`${table.isActive}`),
    publicInsert(
      'booking_item_units',
      sql`${submittingBooking()} and exists (select 1 from "units" where "units"."id" = ${table.unitId} and "units"."is_active")`,
    ),
    roleAll('booking_item_units', 'admin'),
    roleSelect('booking_item_units', 'accounting'),
  ],
).enableRLS();

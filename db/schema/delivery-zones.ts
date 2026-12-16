import { pgTable, text, numeric, uuid } from 'drizzle-orm/pg-core';
import { audited } from './audit';
import { publicSelect, roleAll } from './rls';

// Delivery Zone — a named, flat-rate area used to price delivery for a Booking.
// fee IS NULL means Price On Application (POA): the location falls outside
// any defined Delivery Zone and is quoted individually.
//
// Row-level values are still TBD — see wayfinder issue #6
// (https://github.com/sumyunggun/bouncyhouse/issues/6). Only "Local" is
// resolved (free, per docs/spec.md §6/§7); "Regional" boundaries and flat fee,
// and the exact POA cutoff rule, are pending the owner's pricing decision.
// The seed below reflects that: one real "Local" row, one explicit TBD
// placeholder row so the gap is visible in the data rather than invented.
export const deliveryZones = pgTable(
  'delivery_zones',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    fee: numeric('fee', { precision: 10, scale: 2 }), // nullable = POA
    ...audited(),
  },
  () => [
    publicSelect('delivery_zones'),
    roleAll('delivery_zones', 'admin'),
  ],
).enableRLS();

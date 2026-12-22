import { sql, type SQL } from 'drizzle-orm';
import { check, integer, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { audited } from './audit';
import { catalogItems } from './catalog';
import { publicSelect, roleAll } from './rls';

// True while the promotions row named by `table` is live: inside its
// window, which includes starts_at and excludes ends_at. Activeness is
// checked separately.
function inWindow(table: string): SQL {
  return sql.raw(`"${table}"."starts_at" <= now() and now() < "${table}"."ends_at"`);
}

// Promotion — a whole-number percentage off the price of one or more
// Catalog Items while it is live (GLOSSARY.md "Promotion"). The public
// reads only live Promotions; Admin manages every one.
// public.effective_price() (migration effective_price_submit_booking) prices
// a Catalog Item at its best live Promotion, and submit_booking()
// snapshots that price.
export const promotions = pgTable(
  'promotions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    percentOff: integer('percent_off').notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    ...audited(),
  },
  (table) => [
    check('promotions_percent_off_range', sql`${table.percentOff} between 1 and 100`),
    check('promotions_ends_after_starts', sql`${table.endsAt} > ${table.startsAt}`),
    publicSelect('promotions', inWindow('promotions')),
    roleAll('promotions', 'admin'),
  ],
).enableRLS();

// promotion_items — the Catalog Items a Promotion discounts, one row per
// item. Removing an item from a Promotion deactivates its row; adding it
// back reactivates the same row. The public reads only the active rows
// of live Promotions.
export const promotionItems = pgTable(
  'promotion_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    promotionId: uuid('promotion_id')
      .notNull()
      .references(() => promotions.id),
    catalogItemId: uuid('catalog_item_id')
      .notNull()
      .references(() => catalogItems.id),
    ...audited(),
  },
  (table) => [
    unique('promotion_items_promotion_catalog_item').on(table.promotionId, table.catalogItemId),
    publicSelect(
      'promotion_items',
      sql`exists (select 1 from "promotions" where "promotions"."id" = ${table.promotionId} and "promotions"."is_active" and ${inWindow('promotions')})`,
    ),
    roleAll('promotion_items', 'admin'),
  ],
).enableRLS();

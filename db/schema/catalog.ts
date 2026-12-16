import { pgEnum, pgTable, text, numeric, uuid } from 'drizzle-orm/pg-core';
import { audited } from './audit';
import { publicSelect, roleAll } from './rls';

// Catalog Item kinds — see GLOSSARY.md "Catalog Item" / "Bar Service".
export const catalogItemKind = pgEnum('catalog_item_kind', ['equipment', 'bar_service']);

// Catalog Item — a type of thing bouncyhouse offers for booking
// (Jumping Castle, Mobile Fridge, Cabana Tent, Generator, Stretch Tent,
// Tables & Chairs, Themed Decorations, or Bar Service).
// Hardcoded English per spec §5 (i18n) — no locale column here.
export const catalogItems = pgTable(
  'catalog_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    description: text('description'),
    price: numeric('price', { precision: 10, scale: 2 }).notNull(),
    kind: catalogItemKind('kind').notNull(),
    ...audited(),
  },
  () => [publicSelect('catalog_items'), roleAll('catalog_items', 'admin')],
).enableRLS();

// Unit — a specific physical instance of a Catalog Item, tracked individually
// so availability reflects actual stock.
export const units = pgTable(
  'units',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    catalogItemId: uuid('catalog_item_id')
      .notNull()
      .references(() => catalogItems.id),
    label: text('label').notNull(),
    ...audited(),
  },
  () => [publicSelect('units'), roleAll('units', 'admin')],
).enableRLS();

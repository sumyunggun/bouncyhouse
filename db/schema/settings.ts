import { pgTable, text, uuid } from 'drizzle-orm/pg-core';

// Setting — a business-wide configuration value (e.g. the WhatsApp number),
// editable only by Admin. Distinct from Content.
export const settings = pgTable('settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  key: text('key').notNull().unique(),
  value: text('value').notNull(),
});

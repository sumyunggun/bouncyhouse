import { sql } from 'drizzle-orm';
import { pgPolicy, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { audited } from './audit';
import { active, publicRoles, roleAll } from './rls';

// Setting — a business-wide configuration value (e.g. the WhatsApp number),
// editable only by Admin. Distinct from Content. The public may read only
// the whatsapp_number row.
export const settings = pgTable(
  'settings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    key: text('key').notNull().unique(),
    value: text('value').notNull(),
    ...audited(),
  },
  (table) => [
    pgPolicy('settings_public_select_whatsapp_number', {
      for: 'select',
      to: publicRoles,
      using: sql`${table.key} = 'whatsapp_number' and ${active('settings')}`,
    }),
    roleAll('settings', 'admin'),
  ],
).enableRLS();

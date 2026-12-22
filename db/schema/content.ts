import { sql } from 'drizzle-orm';
import { check, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { audited } from './audit';
import { publicSelect, roleAll } from './rls';

// Content — landing-page text and images managed by a Content Writer,
// stored separately from booking data. locale defaults to 'en' per
// docs/spec.md §5 (i18n stays hardcoded English for now; this column is
// cheap future-proofing, not active i18n infrastructure).
//
// One row per section_key and locale; the keys the landing reads are listed
// in src/app/core/landing-content/. value is plain text, never markup. A
// key ending in `.image` holds the name of an object in the landing-images
// Storage bucket (drizzle/0022), `<section_key>/<uuid>.<png|jpg|webp>`.
export const IMAGE_OBJECT_NAME =
  '^[a-z0-9_.]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(png|jpg|webp)$';

export const content = pgTable(
  'content',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sectionKey: text('section_key').notNull(),
    value: text('value').notNull(),
    locale: text('locale').notNull().default('en'),
    ...audited(),
  },
  (table) => [
    unique('content_section_key_locale_unique').on(table.sectionKey, table.locale),
    check('content_value_not_blank', sql`btrim(${table.value}) <> ''`),
    check('content_value_length', sql`char_length(${table.value}) <= 2000`),
    check(
      'content_image_object_name',
      sql`${table.sectionKey} not like '%.image' or (${table.value} ~ ${sql.raw(`'${IMAGE_OBJECT_NAME}'`)} and split_part(${table.value}, '/', 1) = ${table.sectionKey})`,
    ),
    publicSelect('content'),
    roleAll('content', 'admin'),
    roleAll('content', 'content_writer'),
  ],
).enableRLS();

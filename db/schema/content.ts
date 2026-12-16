import { pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { audited } from './audit';
import { publicSelect, roleAll } from './rls';

// Content — landing-page text and images managed by a Content Writer,
// stored separately from booking data. locale defaults to 'en' per
// docs/spec.md §5 (i18n stays hardcoded English for now; this column is
// cheap future-proofing, not active i18n infrastructure).
export const content = pgTable(
  'content',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sectionKey: text('section_key').notNull(),
    value: text('value').notNull(),
    locale: text('locale').notNull().default('en'),
    ...audited(),
  },
  () => [
    publicSelect('content'),
    roleAll('content', 'admin'),
    roleAll('content', 'content_writer'),
  ],
).enableRLS();

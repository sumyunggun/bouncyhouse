import { boolean, timestamp, uuid } from 'drizzle-orm/pg-core';

// Columns every table except events_log carries (issue #29). The database
// fills the four audit columns itself (set_audit_columns trigger,
// drizzle/0006_audit_triggers.sql) from auth.uid() and now(), ignoring any
// value a client sends; created_by and modified_by are null for public
// visitors. Setting is_active = false deactivates a row; hard deletes are
// not granted to the API roles.
export function audited() {
  return {
    dateCreated: timestamp('date_created', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
    dateModified: timestamp('date_modified', { withTimezone: true }),
    modifiedBy: uuid('modified_by'),
    isActive: boolean('is_active').notNull().default(true),
  };
}

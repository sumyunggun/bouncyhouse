import { sql } from 'drizzle-orm';
import { bigint, jsonb, pgEnum, pgPolicy, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { authenticatedRole } from 'drizzle-orm/supabase';
import { hasRole } from './rls';
import { role } from './staff';

// An update that sets is_active false is a deactivate; one that sets it
// back to true is a reactivate.
export const eventAction = pgEnum('event_action', ['insert', 'update', 'deactivate', 'reactivate']);

// Events Log — the append-only record of every change to every other
// table, written by the database (log_event trigger,
// drizzle/0006_audit_triggers.sql), so direct API calls are recorded too.
// actor_id is null and actor_roles empty for a public visitor. row_id holds
// the changed row's primary key as an object, since some keys are
// composite. changes holds the new row for an insert, otherwise only the
// changed columns as { column: { old, new } }; the audit columns are left
// out. Only Admin may read it; no API role may write, change or delete it.
export const eventsLog = pgTable(
  'events_log',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    actorId: uuid('actor_id'),
    actorRoles: role('actor_roles').array().notNull().default(sql`'{}'`),
    tableName: text('table_name').notNull(),
    rowId: jsonb('row_id').notNull(),
    action: eventAction('action').notNull(),
    changes: jsonb('changes').notNull(),
  },
  () => [
    pgPolicy('events_log_admin_select', {
      for: 'select',
      to: authenticatedRole,
      using: hasRole('admin'),
    }),
  ],
).enableRLS();

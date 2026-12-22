import { sql } from 'drizzle-orm';
import { check, integer, jsonb, pgEnum, pgPolicy, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { authenticatedRole } from 'drizzle-orm/supabase';
import { audited } from './audit';
import { hasRole } from './rls';
import { bookings } from './bookings';

export const emailStatus = pgEnum('email_status', ['pending', 'sent', 'failed']);

// email_outbox — emails waiting to be sent, and the record of those sent
// or given up on (docs/email.md). A row is queued in the same transaction
// as the change it reports, so a Booking and its confirmation are saved
// together or not at all; the send-email Edge Function delivers it later,
// so a mail failure never undoes a Booking.
//
// Each row holds the template key and the data that template renders,
// snapshotted when queued; the sender renders the subject and body from
// them (supabase/functions/_shared/email/templates.ts). idempotency_key
// is unique, '<template>:<booking id>' for per-Booking emails, so a
// retried submission can never queue the same email twice.
//
// It holds customer personal data, so the public and every Role but Admin
// have no access at all, and Admin may only read it. Only the sender,
// connecting as the database owner, writes rows after they are queued.
export const emailOutbox = pgTable(
  'email_outbox',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    template: text('template').notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    bookingId: uuid('booking_id').references(() => bookings.id),
    toAddress: text('to_address').notNull(),
    payload: jsonb('payload').notNull(),
    status: emailStatus('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    // When the row may next be claimed: now for a new row, a backoff after
    // a failed attempt, and a short lease while a sender holds it.
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    lastError: text('last_error'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    ...audited(),
  },
  (table) => [
    // is_deliverable_address() (drizzle/0026): one @, a dotted domain, and
    // no whitespace, control characters (so no CR/LF to start a new mail
    // header) or characters that separate or quote addresses in a header.
    check('email_outbox_to_address_deliverable', sql`public.is_deliverable_address(${table.toAddress})`),
    check('email_outbox_template_key', sql`${table.template} ~ '^[a-z][a-z0-9_]*$'`),
    check('email_outbox_attempts_not_negative', sql`${table.attempts} >= 0`),
    check('email_outbox_sent_at_when_sent', sql`(${table.status} = 'sent') = (${table.sentAt} is not null)`),
    pgPolicy('email_outbox_admin_select', {
      for: 'select',
      to: authenticatedRole,
      using: hasRole('admin'),
    }),
  ],
).enableRLS();

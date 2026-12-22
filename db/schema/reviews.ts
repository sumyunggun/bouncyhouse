import { sql } from 'drizzle-orm';
import { check, pgEnum, pgPolicy, pgTable, text, integer, timestamp, uuid } from 'drizzle-orm/pg-core';
import { authenticatedRole } from 'drizzle-orm/supabase';
import { audited } from './audit';
import { bookings } from './bookings';
import { active, hasRole, hasRoleOnActive, publicRoles, roleAll } from './rls';

export const reviewStatus = pgEnum('review_status', ['pending', 'approved', 'rejected']);

// review_requests — the single-use link a Customer gets after their event
// to leave a Review for their Booking (issue #42, docs/email.md). One per
// Booking. Only the SHA-256 of the link's token is stored, so this table
// never holds a usable link; submit_review() looks a link up by that hash,
// and used_at marks it spent. Queued by queue_review_requests(), the daily
// sweep, which also queues the email carrying the link.
//
// The public and every Role but Admin have no access, and Admin may only
// read it. Only the database owner writes rows, through the sweep and
// submit_review().
export const reviewRequests = pgTable(
  'review_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .notNull()
      .unique()
      .references(() => bookings.id),
    // Lower-case hex SHA-256 of the token (public.review_token_hash()).
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    ...audited(),
  },
  (table) => [
    check('review_requests_token_hash_sha256', sql`${table.tokenHash} ~ '^[0-9a-f]{64}$'`),
    pgPolicy('review_requests_admin_select', {
      for: 'select',
      to: authenticatedRole,
      using: hasRole('admin'),
    }),
  ],
).enableRLS();

// Review — a Customer's feedback on a completed Booking, submitted without
// login and tied to that Booking (which is what makes it verified), held
// for Content Writer approval before it appears publicly.
//
// Content Writer may read every Review and update rows, but the
// reviews_guard_status_only trigger (drizzle/0001_rls_functions.sql,
// widened with review_requests) limits a non-Admin update to the status
// column.
//
// A Review a Customer sent through their review link records which link
// (review_request_id, unique, so one link gives at most one Review) and
// the name they chose to show, if any. Reviews Admin enters by hand have
// neither.
//
// rating is optional; when given it is a whole number from 1 to 5, the
// range the review form offers and submit_review() accepts.
export const reviews = pgTable(
  'reviews',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id),
    text: text('text').notNull(),
    rating: integer('rating'),
    status: reviewStatus('status').notNull().default('pending'),
    reviewRequestId: uuid('review_request_id')
      .unique()
      .references(() => reviewRequests.id),
    displayName: text('display_name'),
    ...audited(),
  },
  (table) => [
    check('reviews_display_name_length', sql`char_length(${table.displayName}) between 1 and 60`),
    check('reviews_rating_range', sql`${table.rating} between 1 and 5`),
    pgPolicy('reviews_public_select_approved', {
      for: 'select',
      to: publicRoles,
      using: sql`${table.status} = 'approved' and ${active('reviews')}`,
    }),
    roleAll('reviews', 'admin'),
    pgPolicy('reviews_content_writer_select', {
      for: 'select',
      to: authenticatedRole,
      using: hasRoleOnActive('reviews', 'content_writer'),
    }),
    pgPolicy('reviews_content_writer_update', {
      for: 'update',
      to: authenticatedRole,
      using: hasRoleOnActive('reviews', 'content_writer'),
      withCheck: hasRoleOnActive('reviews', 'content_writer'),
    }),
  ],
).enableRLS();

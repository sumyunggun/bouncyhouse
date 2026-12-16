import { sql } from 'drizzle-orm';
import { pgEnum, pgPolicy, pgTable, text, integer, uuid } from 'drizzle-orm/pg-core';
import { authenticatedRole } from 'drizzle-orm/supabase';
import { audited } from './audit';
import { bookings } from './bookings';
import { active, hasRole, publicRoles, roleAll } from './rls';

export const reviewStatus = pgEnum('review_status', ['pending', 'approved', 'rejected']);

// Review — a Customer's feedback on a completed Booking, submitted without
// login and tied to that Booking (which is what makes it verified), held
// for Content Writer approval before it appears publicly.
//
// Content Writer may read every Review and update rows, but the
// reviews_guard_status_only trigger (drizzle/0001_rls_functions.sql) limits
// a non-Admin update to the status column.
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
    ...audited(),
  },
  (table) => [
    pgPolicy('reviews_public_select_approved', {
      for: 'select',
      to: publicRoles,
      using: sql`${table.status} = 'approved' and ${active('reviews')}`,
    }),
    roleAll('reviews', 'admin'),
    pgPolicy('reviews_content_writer_select', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${hasRole('content_writer')} and ${active('reviews')}`,
    }),
    pgPolicy('reviews_content_writer_update', {
      for: 'update',
      to: authenticatedRole,
      using: sql`${hasRole('content_writer')} and ${active('reviews')}`,
      withCheck: sql`${hasRole('content_writer')} and ${active('reviews')}`,
    }),
  ],
).enableRLS();

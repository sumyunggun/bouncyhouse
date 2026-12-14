import { pgEnum, pgTable, text, integer, uuid } from 'drizzle-orm/pg-core';
import { bookings } from './bookings';

export const reviewStatus = pgEnum('review_status', ['pending', 'approved', 'rejected']);

// Review — a Customer's feedback on a completed Booking, submitted without
// login and tied to that Booking (which is what makes it verified), held
// for Content Writer approval before it appears publicly.
export const reviews = pgTable('reviews', {
  id: uuid('id').defaultRandom().primaryKey(),
  bookingId: uuid('booking_id')
    .notNull()
    .references(() => bookings.id),
  text: text('text').notNull(),
  rating: integer('rating'),
  status: reviewStatus('status').notNull().default('pending'),
});

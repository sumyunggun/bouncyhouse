import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { SAMPLE_BOOKINGS } from '../bookings/bookings.data';
import { SAMPLE_INQUIRIES } from '../inquiries/inquiries.data';
import { SAMPLE_INVOICES } from '../invoices/invoices.data';
import { SAMPLE_QUOTES } from '../quotes/quotes.data';
import { SAMPLE_REVIEWS } from '../reviews/reviews.data';
import {
  bookingsWithinDays,
  openInquiries,
  openQuotes,
  pendingReviews,
  unpaidInvoices,
  upcomingBookings,
} from './home-kpis';
import { panelsForRoles } from './home-panels';

// Admin home (docs/spec.md §4, prototype variant B): one panel per Role the
// current Staff Account holds, in the order set by panelsForRoles. KPIs are
// derived from the same sample rows the sections render.
@Component({
  selector: 'app-admin-home',
  imports: [RouterLink],
  templateUrl: './admin-home.component.html',
  styleUrl: './admin-home.component.css',
})
export class AdminHomeComponent {
  private readonly today = new Date();
  private readonly authService = inject(AuthService);

  readonly panels = computed(() => panelsForRoles(this.authService.roles()));

  readonly bookingsThisWeek = bookingsWithinDays(SAMPLE_BOOKINGS, this.today, 7);
  readonly upcomingBookings = upcomingBookings(SAMPLE_BOOKINGS, this.today, 3);
  readonly openInquiries = openInquiries(SAMPLE_INQUIRIES);
  readonly unpaidInvoices = unpaidInvoices(SAMPLE_INVOICES);
  readonly openQuotes = openQuotes(SAMPLE_QUOTES);
  readonly pendingReviews = pendingReviews(SAMPLE_REVIEWS);
}

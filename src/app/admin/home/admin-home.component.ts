import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { AdminBookingsService, Booking } from '../bookings/admin-bookings.service';
import { AdminInquiriesService } from '../inquiries/admin-inquiries.service';
import { SAMPLE_INVOICES } from '../invoices/invoices.data';
import { Quote } from '../quotes/quote';
import { QuotesService } from '../quotes/quotes.service';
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

type AdminSummaryState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; bookingsThisWeek: number; upcomingBookings: Booking[]; openInquiries: number };


type QuotesState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; quotes: Quote[] };

// Admin home (docs/spec.md §4, prototype variant B): one panel per Role the
// current Staff Account holds, in the order set by panelsForRoles. The Admin
// panel's Booking and Inquiry figures are read from the database, and so
// are the Quote KPIs, read only for a Staff Account holding Accounting; the
// other panels still show sample rows.
@Component({
  selector: 'app-admin-home',
  imports: [RouterLink],
  templateUrl: './admin-home.component.html',
  styleUrl: './admin-home.component.css',
})
export class AdminHomeComponent {
  private readonly today = new Date();
  private readonly authService = inject(AuthService);
  private readonly bookingsService = inject(AdminBookingsService);
  private readonly inquiriesService = inject(AdminInquiriesService);
  private readonly quotesService = inject(QuotesService);
  private quotesLoaded = false;

  readonly panels = computed(() => panelsForRoles(this.authService.roles()));

  // The Admin panel's figures: loading until read, error if either read
  // failed. Only Admin may read Inquiries, so nothing is read for others.
  readonly adminSummary = signal<AdminSummaryState>({ status: 'loading' });
  private readonly isAdmin = computed(() => this.authService.roles().includes('admin'));
  readonly unpaidInvoices = unpaidInvoices(SAMPLE_INVOICES);
  readonly quotes = signal<QuotesState>({ status: 'loading' });
  readonly openQuotes = computed(() => {
    const state = this.quotes();
    return state.status === 'ready' ? openQuotes(state.quotes) : null;
  });
  readonly pendingReviews = pendingReviews(SAMPLE_REVIEWS);

  constructor() {
    effect(() => {
      if (this.isAdmin()) {
        void this.loadAdminSummary();
      }
    });
    effect(() => {
      if (this.panels().includes('accounting') && !this.quotesLoaded) {
        this.quotesLoaded = true;
        void this.loadQuotes();
      }
    });
  }

  async loadAdminSummary(): Promise<void> {
    this.adminSummary.set({ status: 'loading' });
    try {
      const [bookings, inquiries] = await Promise.all([
        this.bookingsService.list(),
        this.inquiriesService.list(),
      ]);
      this.adminSummary.set({
        status: 'ready',
        bookingsThisWeek: bookingsWithinDays(bookings, this.today, 7),
        upcomingBookings: upcomingBookings(bookings, this.today, 3),
        openInquiries: openInquiries(inquiries).length,
      });
    } catch {
      this.adminSummary.set({ status: 'error' });
    }
  }

  async loadQuotes(): Promise<void> {
    this.quotes.set({ status: 'loading' });
    try {
      this.quotes.set({ status: 'ready', quotes: await this.quotesService.list({ includeInactive: false }) });
    } catch {
      this.quotes.set({ status: 'error' });
    }
  }
}

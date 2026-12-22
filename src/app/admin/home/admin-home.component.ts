import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { AdminBookingsService, Booking } from '../data/admin-bookings.service';
import { AdminInquiriesService } from '../data/admin-inquiries.service';
import { AdminReview, AdminReviewsService } from '../data/admin-reviews.service';
import { Invoice } from '../data/invoice';
import { InvoicesService } from '../data/invoices.service';
import { formatRand } from '../data/money';
import { Quote } from '../data/quote';
import { QuotesService } from '../data/quotes.service';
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

type ReviewsState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; reviews: AdminReview[] };

type QuotesState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; quotes: Quote[] };

type InvoicesState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; invoices: Invoice[] };

// Admin home (docs/spec.md §4, prototype variant B): one panel per Role the
// current Staff Account holds, in the order set by panelsForRoles. The Admin
// panel's Booking and Inquiry figures are read from the database, and so
// are the Quote KPIs, read only for a Staff Account holding Accounting, and
// the unpaid-Invoice KPIs, read for Admin and Accounting; and the
// Content Writer panel lists the pending Reviews, read only for a Staff
// Account holding Content Writer.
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
  private readonly invoicesService = inject(InvoicesService);
  private readonly reviewsService = inject(AdminReviewsService);
  private reviewsLoaded = false;
  private quotesLoaded = false;
  private invoicesLoaded = false;
  readonly rand = formatRand;

  readonly panels = computed(() => panelsForRoles(this.authService.roles()));

  // The Admin panel's figures: loading until read, error if either read
  // failed. Only Admin may read Inquiries, so nothing is read for others.
  readonly adminSummary = signal<AdminSummaryState>({ status: 'loading' });
  private readonly isAdmin = computed(() => this.authService.roles().includes('admin'));
  readonly invoices = signal<InvoicesState>({ status: 'loading' });
  readonly unpaidInvoices = computed(() => {
    const state = this.invoices();
    return state.status === 'ready' ? unpaidInvoices(state.invoices) : null;
  });
  readonly quotes = signal<QuotesState>({ status: 'loading' });
  readonly openQuotes = computed(() => {
    const state = this.quotes();
    return state.status === 'ready' ? openQuotes(state.quotes) : null;
  });
  readonly reviews = signal<ReviewsState>({ status: 'loading' });
  readonly pendingReviews = computed(() => {
    const state = this.reviews();
    return state.status === 'ready' ? pendingReviews(state.reviews) : null;
  });

  constructor() {
    effect(() => {
      if (this.isAdmin()) {
        void this.loadAdminSummary();
      }
    });
    effect(() => {
      const panels = this.panels();
      if ((panels.includes('admin') || panels.includes('accounting')) && !this.invoicesLoaded) {
        this.invoicesLoaded = true;
        void this.loadInvoices();
      }
    });
    effect(() => {
      if (this.panels().includes('content_writer') && !this.reviewsLoaded) {
        this.reviewsLoaded = true;
        void this.loadReviews();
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

  async loadInvoices(): Promise<void> {
    this.invoices.set({ status: 'loading' });
    try {
      this.invoices.set({ status: 'ready', invoices: await this.invoicesService.list({ includeInactive: false }) });
    } catch {
      this.invoices.set({ status: 'error' });
    }
  }

  async loadReviews(): Promise<void> {
    this.reviews.set({ status: 'loading' });
    try {
      this.reviews.set({ status: 'ready', reviews: await this.reviewsService.list({ status: 'pending' }) });
    } catch {
      this.reviews.set({ status: 'error' });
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

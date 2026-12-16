import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { SAMPLE_BOOKINGS } from '../bookings/bookings.data';
import { SAMPLE_INQUIRIES } from '../inquiries/inquiries.data';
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

type QuotesState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; quotes: Quote[] };

// Admin home (docs/spec.md §4, prototype variant B): one panel per Role the
// current Staff Account holds, in the order set by panelsForRoles. The Quote KPIs
// come from the `quotes` table, read only for a Staff Account
// holding Accounting; the other KPIs still use sample rows.
@Component({
  selector: 'app-admin-home',
  imports: [RouterLink],
  templateUrl: './admin-home.component.html',
  styleUrl: './admin-home.component.css',
})
export class AdminHomeComponent {
  private readonly today = new Date();
  private readonly authService = inject(AuthService);
  private readonly quotesService = inject(QuotesService);
  private quotesLoaded = false;

  readonly panels = computed(() => panelsForRoles(this.authService.roles()));

  readonly bookingsThisWeek = bookingsWithinDays(SAMPLE_BOOKINGS, this.today, 7);
  readonly upcomingBookings = upcomingBookings(SAMPLE_BOOKINGS, this.today, 3);
  readonly openInquiries = openInquiries(SAMPLE_INQUIRIES);
  readonly unpaidInvoices = unpaidInvoices(SAMPLE_INVOICES);
  readonly quotes = signal<QuotesState>({ status: 'loading' });
  readonly openQuotes = computed(() => {
    const state = this.quotes();
    return state.status === 'ready' ? openQuotes(state.quotes) : null;
  });
  readonly pendingReviews = pendingReviews(SAMPLE_REVIEWS);

  constructor() {
    effect(() => {
      if (this.panels().includes('accounting') && !this.quotesLoaded) {
        this.quotesLoaded = true;
        void this.loadQuotes();
      }
    });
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

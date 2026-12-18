import { DecimalPipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { LinkableBooking, QUOTE_STATUSES, Quote } from '../data/quote';
import { QuoteFormErrors, QuoteFormValues, parseQuoteForm } from './quote-form';
import { QuotesService } from '../data/quotes.service';

type ListState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; quotes: Quote[] };

interface FormState {
  editing: Quote | null;
  // The customer name as last filled in from a Booking; null once typed.
  filledName: string | null;
  values: QuoteFormValues;
  errors: QuoteFormErrors;
  saveError: string | null;
  saving: boolean;
}

const BLANK_VALUES: QuoteFormValues = { bookingId: '', customerName: '', amount: '', status: 'draft' };

// The Quotes section: Admin and Accounting list, create, edit, deactivate
// and reactivate Quotes. Inactive Quotes stay hidden unless "Show inactive
// quotes" is ticked (docs/spec.md §2: the app hides inactive rows in
// normal views).
@Component({
  selector: 'app-admin-quotes',
  imports: [DecimalPipe],
  templateUrl: './quotes.component.html',
  styleUrl: './quotes.component.css',
})
export class QuotesComponent implements OnInit {
  private readonly quotesService = inject(QuotesService);

  readonly list = signal<ListState>({ status: 'loading' });
  readonly bookings = signal<LinkableBooking[]>([]);
  readonly showInactive = signal(false);
  readonly actionError = signal<string | null>(null);
  readonly busyId = signal<string | null>(null);
  readonly form = signal<FormState | null>(null);

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.list.set({ status: 'loading' });
    try {
      const [quotes, bookings] = await Promise.all([
        this.quotesService.list({ includeInactive: this.showInactive() }),
        this.quotesService.bookingsToLink().catch(() => [] as LinkableBooking[]),
      ]);
      this.bookings.set(bookings);
      this.list.set({ status: 'ready', quotes });
    } catch {
      this.list.set({ status: 'error' });
    }
  }

  toggleInactive(show: boolean): void {
    this.showInactive.set(show);
    void this.load();
  }

  statusChoices(current: string): readonly string[] {
    return QUOTE_STATUSES.includes(current) || current === '' ? QUOTE_STATUSES : [...QUOTE_STATUSES, current];
  }

  bookingLabel(booking: LinkableBooking): string {
    return `${booking.customerName}, ${booking.eventDate}`;
  }

  bookingKnown(id: string): boolean {
    return this.bookings().some((booking) => booking.id === id);
  }

  linkedBooking(quote: Quote): string {
    if (quote.bookingId === null) {
      return 'Stands alone';
    }
    const booking = this.bookings().find((candidate) => candidate.id === quote.bookingId);
    return booking ? this.bookingLabel(booking) : 'Linked booking';
  }

  openNew(): void {
    this.form.set({ editing: null, filledName: null, values: { ...BLANK_VALUES }, errors: {}, saveError: null, saving: false });
  }

  openEdit(quote: Quote): void {
    this.form.set({
      editing: quote,
      filledName: null,
      values: {
        bookingId: quote.bookingId ?? '',
        customerName: quote.customerName,
        amount: String(quote.amount),
        status: quote.status,
      },
      errors: {},
      saveError: null,
      saving: false,
    });
  }

  closeForm(): void {
    this.form.set(null);
  }

  setField(field: keyof QuoteFormValues, value: string): void {
    const state = this.form();
    if (!state) {
      return;
    }
    const values = { ...state.values, [field]: value };
    let filledName = field === 'customerName' ? null : state.filledName;
    if (field === 'bookingId') {
      const booking = this.bookings().find((candidate) => candidate.id === value);
      const name = values.customerName;
      if (booking && (name.trim() === '' || name === filledName)) {
        values.customerName = filledName = booking.customerName;
      }
    }
    this.form.set({ ...state, values, filledName });
  }

  async save(): Promise<void> {
    const state = this.form();
    if (!state || state.saving) {
      return;
    }
    const result = parseQuoteForm(state.values);
    if (!result.ok) {
      this.form.set({ ...state, errors: result.errors, saveError: null });
      return;
    }
    this.form.set({ ...state, errors: {}, saveError: null, saving: true });
    try {
      if (state.editing) {
        await this.quotesService.update(state.editing.id, result.input);
      } else {
        await this.quotesService.create(result.input);
      }
    } catch {
      this.form.set({
        ...state,
        errors: {},
        saving: false,
        saveError: 'Could not save the quote. Please try again.',
      });
      return;
    }
    this.form.set(null);
    await this.load();
  }

  async setActive(quote: Quote, isActive: boolean): Promise<void> {
    this.actionError.set(null);
    this.busyId.set(quote.id);
    try {
      await this.quotesService.setActive(quote.id, isActive);
      await this.load();
    } catch {
      this.actionError.set(
        `Could not ${isActive ? 'reactivate' : 'deactivate'} the quote for ${quote.customerName}. Please try again.`,
      );
    } finally {
      this.busyId.set(null);
    }
  }
}

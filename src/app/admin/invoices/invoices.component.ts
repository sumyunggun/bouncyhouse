import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { INVOICE_KINDS, Invoice, InvoiceStatus } from '../data/invoice';
import { InvoicesService } from '../data/invoices.service';
import { centsToAmount, formatRand } from '../data/money';
import { LinkableBooking } from '../data/quote';
import { bookingBalances } from './booking-balances';
import {
  InvoiceFormValues,
  PaymentFormValues,
  RefundFormValues,
  parseInvoiceForm,
  parsePaymentForm,
  parseRefundForm,
} from './invoice-forms';

type ListState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; invoices: Invoice[] };

interface FormState<V> {
  values: V;
  errors: Partial<Record<keyof V, string>>;
  saveError: string | null;
  saving: boolean;
}

interface InvoiceForm extends FormState<InvoiceFormValues> {
  editing: Invoice | null;
}

type MoneyAction =
  | ({ kind: 'pay'; invoice: Invoice } & FormState<PaymentFormValues>)
  | ({ kind: 'refund'; invoice: Invoice } & FormState<RefundFormValues>);

const STATUS_LABELS: Record<InvoiceStatus, string> = {
  unpaid: 'Unpaid',
  paid: 'Paid',
  manual_refund_recorded: 'Refund recorded',
};

function blank<V>(values: V): FormState<V> {
  return { values, errors: {}, saveError: null, saving: false };
}

// The Invoices section (issue #41): Admin and Accounting raise deposit,
// balance or full Invoices against an active Booking, edit or deactivate
// them while unpaid, mark them paid (which records the Receipt), and
// record a refund made outside the system. Paid and refunded Invoices are
// fixed. Below the list, each Booking's balance: invoiced, paid, refunded
// and outstanding. Inactive Invoices stay hidden unless "Show inactive
// invoices" is ticked (docs/spec.md §2).
@Component({
  selector: 'app-admin-invoices',
  imports: [DatePipe],
  templateUrl: './invoices.component.html',
  styleUrl: './invoices.component.css',
})
export class InvoicesComponent implements OnInit {
  private readonly invoicesService = inject(InvoicesService);

  readonly kinds = INVOICE_KINDS;
  readonly rand = formatRand;
  readonly list = signal<ListState>({ status: 'loading' });
  readonly bookings = signal<LinkableBooking[]>([]);
  readonly showInactive = signal(false);
  readonly form = signal<InvoiceForm | null>(null);
  readonly action = signal<MoneyAction | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly busyId = signal<string | null>(null);
  readonly balances = computed(() => {
    const state = this.list();
    return state.status === 'ready' ? bookingBalances(state.invoices) : [];
  });

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.list.set({ status: 'loading' });
    try {
      const [invoices, bookings] = await Promise.all([
        this.invoicesService.list({ includeInactive: this.showInactive() }),
        this.invoicesService.bookingsToInvoice().catch(() => [] as LinkableBooking[]),
      ]);
      this.bookings.set(bookings);
      this.list.set({ status: 'ready', invoices });
    } catch {
      this.list.set({ status: 'error' });
    }
  }

  toggleInactive(show: boolean): void {
    this.showInactive.set(show);
    void this.load();
  }

  statusLabel(status: InvoiceStatus): string {
    return STATUS_LABELS[status];
  }

  bookingLabel(booking: { customerName: string; eventDate: string } | null): string {
    return booking ? `${booking.customerName}, ${booking.eventDate}` : 'Booking not available';
  }

  bookingKnown(id: string): boolean {
    return this.bookings().some((booking) => booking.id === id);
  }

  openNew(): void {
    this.action.set(null);
    this.form.set({ editing: null, ...blank({ bookingId: '', kind: 'deposit', amount: '' }) });
  }

  openEdit(invoice: Invoice): void {
    this.action.set(null);
    this.form.set({
      editing: invoice,
      ...blank({ bookingId: invoice.bookingId, kind: invoice.kind, amount: centsToAmount(invoice.amountCents) }),
    });
  }

  closeForm(): void {
    this.form.set(null);
  }

  setField(field: keyof InvoiceFormValues, value: string): void {
    const state = this.form();
    if (state) {
      this.form.set({ ...state, values: { ...state.values, [field]: value } });
    }
  }

  async save(): Promise<void> {
    const state = this.form();
    if (!state || state.saving) {
      return;
    }
    const result = parseInvoiceForm(state.values);
    if (!result.ok) {
      this.form.set({ ...state, errors: result.errors, saveError: null });
      return;
    }
    this.form.set({ ...state, errors: {}, saveError: null, saving: true });
    try {
      if (state.editing) {
        await this.invoicesService.update(state.editing.id, result.input);
      } else {
        await this.invoicesService.create(result.input);
      }
    } catch {
      this.form.set({ ...state, errors: {}, saving: false, saveError: 'Could not save the invoice. Please try again.' });
      return;
    }
    this.form.set(null);
    await this.load();
  }

  openPay(invoice: Invoice): void {
    this.form.set(null);
    this.action.set({ kind: 'pay', invoice, ...blank({ paidAt: '' }) });
  }

  openRefund(invoice: Invoice): void {
    this.form.set(null);
    const paid = invoice.receipt?.amountCents ?? invoice.amountCents;
    this.action.set({ kind: 'refund', invoice, ...blank({ amount: centsToAmount(paid), refundedAt: '', note: '' }) });
  }

  closeAction(): void {
    this.action.set(null);
  }

  setActionField(field: string, value: string): void {
    const state = this.action();
    if (state) {
      this.action.set({ ...state, values: { ...state.values, [field]: value } } as MoneyAction);
    }
  }

  async confirmAction(): Promise<void> {
    const state = this.action();
    if (!state || state.saving) {
      return;
    }
    const now = new Date();
    let run: () => Promise<void>;
    if (state.kind === 'pay') {
      const result = parsePaymentForm(state.values, now);
      if (!result.ok) {
        this.action.set({ ...state, errors: result.errors, saveError: null });
        return;
      }
      run = () => this.invoicesService.markPaid(state.invoice.id, result.input);
    } else {
      const receipt = state.invoice.receipt;
      const result = receipt
        ? parseRefundForm(state.values, receipt, now)
        : ({ ok: false, errors: {} } as const);
      if (!result.ok) {
        this.action.set({ ...state, errors: result.errors, saveError: null });
        return;
      }
      run = () => this.invoicesService.recordRefund(state.invoice.id, result.input);
    }
    this.action.set({ ...state, errors: {}, saveError: null, saving: true } as MoneyAction);
    try {
      await run();
    } catch {
      const what = state.kind === 'pay' ? 'mark the invoice paid' : 'record the refund';
      this.action.set({
        ...state,
        errors: {},
        saving: false,
        saveError: `Could not ${what}. Nothing was recorded; please check the invoice and try again.`,
      } as MoneyAction);
      return;
    }
    this.action.set(null);
    await this.load();
  }

  async setActive(invoice: Invoice, isActive: boolean): Promise<void> {
    this.actionError.set(null);
    this.busyId.set(invoice.id);
    try {
      await this.invoicesService.setActive(invoice.id, isActive);
      await this.load();
    } catch {
      this.actionError.set(
        `Could not ${isActive ? 'reactivate' : 'deactivate'} the invoice for ${this.bookingLabel(invoice.booking)}. Please try again.`,
      );
    } finally {
      this.busyId.set(null);
    }
  }
}

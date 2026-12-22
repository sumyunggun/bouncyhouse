import { INVOICE_KINDS, InvoiceInput, InvoiceKind, RefundInput } from '../data/invoice';
import { formatRand, parseRandAmount } from '../data/money';

// The Invoices section's forms, as their inputs hold them, and the pure
// rules that turn them into what is stored. Times are datetime-local
// values in the browser's time zone; '' means now.

export interface InvoiceFormValues {
  bookingId: string;
  kind: string;
  amount: string;
}

export interface PaymentFormValues {
  paidAt: string;
}

export interface RefundFormValues {
  amount: string;
  refundedAt: string;
  note: string;
}

type Errors<T> = Partial<Record<keyof T, string>>;
export type FormResult<T, V> = { ok: true; input: T } | { ok: false; errors: Errors<V> };

const AMOUNT_ERROR = 'Enter an amount in rand above zero, like 1850 or 1850.50, below R100,000,000.';

export function parseInvoiceForm(values: InvoiceFormValues): FormResult<InvoiceInput, InvoiceFormValues> {
  const errors: Errors<InvoiceFormValues> = {};
  const amountCents = parseRandAmount(values.amount);
  if (values.bookingId === '') {
    errors.bookingId = 'Choose the Booking this Invoice is for.';
  }
  if (!INVOICE_KINDS.includes(values.kind as InvoiceKind)) {
    errors.kind = 'Choose deposit, balance or full.';
  }
  if (amountCents === null) {
    errors.amount = AMOUNT_ERROR;
  }
  if (Object.keys(errors).length > 0 || amountCents === null) {
    return { ok: false, errors };
  }
  return { ok: true, input: { bookingId: values.bookingId, kind: values.kind as InvoiceKind, amountCents } };
}

export function parsePaymentForm(values: PaymentFormValues, now: Date): FormResult<string | null, PaymentFormValues> {
  const paidAt = parseMoment(values.paidAt);
  if (paidAt === undefined) {
    return { ok: false, errors: { paidAt: 'Enter when the payment was received.' } };
  }
  if (paidAt !== null && paidAt > now) {
    return { ok: false, errors: { paidAt: 'A payment cannot be recorded in the future.' } };
  }
  return { ok: true, input: paidAt?.toISOString() ?? null };
}

// paid is what the Receipt records: its amount and when it was paid.
export function parseRefundForm(
  values: RefundFormValues,
  paid: { amountCents: number; paidAt: string },
  now: Date,
): FormResult<RefundInput, RefundFormValues> {
  const errors: Errors<RefundFormValues> = {};
  const amountCents = parseRandAmount(values.amount);
  const refundedAt = parseMoment(values.refundedAt);
  if (amountCents === null) {
    errors.amount = AMOUNT_ERROR;
  } else if (amountCents > paid.amountCents) {
    errors.amount = `A refund cannot be more than the ${formatRand(paid.amountCents)} paid.`;
  }
  if (refundedAt === undefined) {
    errors.refundedAt = 'Enter when the refund was made.';
  } else if (refundedAt !== null && refundedAt > now) {
    errors.refundedAt = 'A refund cannot be recorded in the future.';
  } else if (refundedAt !== null && refundedAt < new Date(paid.paidAt)) {
    errors.refundedAt = 'A refund cannot be from before the payment.';
  }
  if (Object.keys(errors).length > 0 || amountCents === null || refundedAt === undefined) {
    return { ok: false, errors };
  }
  const note = values.note.trim();
  return {
    ok: true,
    input: { amountCents, refundedAt: refundedAt?.toISOString() ?? null, note: note === '' ? null : note },
  };
}

// A datetime-local value as a moment: null for '' (now), undefined when
// it is not a time.
function parseMoment(value: string): Date | null | undefined {
  if (value.trim() === '') {
    return null;
  }
  const moment = new Date(value);
  return Number.isNaN(moment.getTime()) ? undefined : moment;
}

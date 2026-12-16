import { QuoteInput } from '../../core/quote';

// The Quote form's raw values, as the inputs hold them. bookingId is ''
// for a Quote that stands alone.
export interface QuoteFormValues {
  bookingId: string;
  customerName: string;
  amount: string;
  status: string;
}

export type QuoteFormErrors = Partial<Record<keyof QuoteFormValues, string>>;

export type QuoteFormResult = { ok: true; input: QuoteInput } | { ok: false; errors: QuoteFormErrors };

// quotes.amount is numeric(10, 2) (db/schema/money.ts): at most eight
// digits before the decimal point and two after it.
const RAND_AMOUNT = /^\d+(\.\d{1,2})?$/;
const AMOUNT_LIMIT = 100_000_000;

// Validates the form and converts it to the values stored for a Quote.
// Pure, so the rules are testable without rendering the form.
export function parseQuoteForm(values: QuoteFormValues): QuoteFormResult {
  const errors: QuoteFormErrors = {};
  const customerName = values.customerName.trim();
  const amountText = values.amount.trim();
  const amount = Number(amountText);

  if (customerName === '') {
    errors.customerName = 'Enter the customer’s name.';
  }
  if (!RAND_AMOUNT.test(amountText) || amount <= 0) {
    errors.amount = 'Enter an amount in rand above zero, like 1850 or 1850.50.';
  } else if (amount >= AMOUNT_LIMIT) {
    errors.amount = 'Amounts must be below R100,000,000.';
  }
  if (values.status.trim() === '') {
    errors.status = 'Choose a status.';
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    input: { bookingId: values.bookingId || null, customerName, amount, status: values.status },
  };
}

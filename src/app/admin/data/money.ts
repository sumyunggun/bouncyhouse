// Money in the app is whole cents (integers), so sums are exact. The
// database stores rand as numeric(10, 2) (db/schema/money.ts): at most
// eight digits before the decimal point and two after it.

const RAND_AMOUNT = /^\d+(\.\d{1,2})?$/;
const CENTS_LIMIT = 10_000_000_000;

// A numeric(10, 2) value as PostgREST returns it (a JSON number, or text),
// in cents.
export function toCents(value: number | string): number {
  return Math.round(Number(value) * 100);
}

// Cents as the exact text a numeric(10, 2) column takes, e.g. '1850.50'.
export function centsToAmount(cents: number): string {
  const whole = Math.floor(cents / 100);
  const part = String(cents % 100).padStart(2, '0');
  return `${whole}.${part}`;
}

export function formatRand(cents: number): string {
  const rand = Math.floor(cents / 100).toLocaleString('en-US');
  return `R${rand}.${String(cents % 100).padStart(2, '0')}`;
}

// A typed rand amount above zero, in cents; null when it is not one
// numeric(10, 2) can hold.
export function parseRandAmount(text: string): number | null {
  const trimmed = text.trim();
  if (!RAND_AMOUNT.test(trimmed)) {
    return null;
  }
  const [whole, part = ''] = trimmed.split('.');
  const cents = Number(whole) * 100 + Number(part.padEnd(2, '0'));
  return cents > 0 && cents < CENTS_LIMIT ? cents : null;
}

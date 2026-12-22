import { parseInvoiceForm, parsePaymentForm, parseRefundForm } from './invoice-forms';

const NOW = new Date('2026-12-22T12:00:00Z');

describe('invoice forms', () => {
  describe('parseInvoiceForm', () => {
    it('turns a filled-in form into the Invoice to store, in cents', () => {
      expect(parseInvoiceForm({ bookingId: 'b-1', kind: 'deposit', amount: ' 1850.50 ' })).toEqual({
        ok: true,
        input: { bookingId: 'b-1', kind: 'deposit', amountCents: 185050 },
      });
    });

    it('requires a Booking, a kind and an amount above zero', () => {
      const result = parseInvoiceForm({ bookingId: '', kind: '', amount: '-10' });
      expect(result.ok).toBeFalse();
      if (!result.ok) {
        expect(Object.keys(result.errors).sort()).toEqual(['amount', 'bookingId', 'kind']);
      }
    });

    it('refuses an amount with more than two decimals', () => {
      expect(parseInvoiceForm({ bookingId: 'b-1', kind: 'full', amount: '10.005' }).ok).toBeFalse();
    });
  });

  describe('parsePaymentForm', () => {
    it('leaves the payment time to the database when none is given', () => {
      expect(parsePaymentForm({ paidAt: '' }, NOW)).toEqual({ ok: true, input: null });
    });

    it('sends a given time as an instant', () => {
      const result = parsePaymentForm({ paidAt: '2026-12-01T10:00' }, NOW);
      expect(result).toEqual({ ok: true, input: new Date('2026-12-01T10:00').toISOString() });
    });

    it('refuses a payment in the future', () => {
      expect(parsePaymentForm({ paidAt: '2027-01-01T10:00' }, NOW).ok).toBeFalse();
    });
  });

  describe('parseRefundForm', () => {
    const paid = { amountCents: 40_000, paidAt: '2026-12-01T08:00:00Z' };

    it('accepts a full or a part refund with an optional note', () => {
      expect(parseRefundForm({ amount: '400', refundedAt: '', note: '' }, paid, NOW)).toEqual({
        ok: true,
        input: { amountCents: 40_000, refundedAt: null, note: null },
      });
      expect(parseRefundForm({ amount: '150.25', refundedAt: '', note: ' EFT ' }, paid, NOW)).toEqual({
        ok: true,
        input: { amountCents: 15_025, refundedAt: null, note: 'EFT' },
      });
    });

    it('refuses a refund of more than was paid', () => {
      const result = parseRefundForm({ amount: '400.01', refundedAt: '', note: '' }, paid, NOW);
      expect(result).toEqual({ ok: false, errors: { amount: 'A refund cannot be more than the R400.00 paid.' } });
    });

    it('refuses a refund from before the payment or in the future', () => {
      expect(parseRefundForm({ amount: '10', refundedAt: '2026-11-30T10:00', note: '' }, paid, NOW).ok).toBeFalse();
      expect(parseRefundForm({ amount: '10', refundedAt: '2027-01-01T10:00', note: '' }, paid, NOW).ok).toBeFalse();
    });
  });
});

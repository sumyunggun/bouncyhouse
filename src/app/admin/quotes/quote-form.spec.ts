import { parseQuoteForm } from './quote-form';

describe('parseQuoteForm', () => {
  const valid = { bookingId: '', customerName: 'Thandi Nkosi', amount: '1850.50', status: 'draft' };

  it('turns a filled-in form into a stand-alone Quote', () => {
    expect(parseQuoteForm(valid)).toEqual({
      ok: true,
      input: { bookingId: null, customerName: 'Thandi Nkosi', amount: 1850.5, status: 'draft' },
    });
  });

  it('keeps the chosen Booking and trims the customer name', () => {
    expect(parseQuoteForm({ ...valid, bookingId: 'booking-1', customerName: '  Thandi Nkosi ' })).toEqual({
      ok: true,
      input: { bookingId: 'booking-1', customerName: 'Thandi Nkosi', amount: 1850.5, status: 'draft' },
    });
  });

  it('requires a customer name', () => {
    expect(parseQuoteForm({ ...valid, customerName: '   ' })).toEqual({
      ok: false,
      errors: { customerName: 'Enter the customer’s name.' },
    });
  });

  it('requires an amount above zero', () => {
    for (const amount of ['', '0', '-5', 'abc', '12e3']) {
      expect(parseQuoteForm({ ...valid, amount }))
        .withContext(amount)
        .toEqual({ ok: false, errors: { amount: 'Enter an amount in rand above zero, like 1850 or 1850.50.' } });
    }
  });

  it('rejects amounts with more than two decimal places or over the column limit', () => {
    expect(parseQuoteForm({ ...valid, amount: '10.005' })).toEqual({
      ok: false,
      errors: { amount: 'Enter an amount in rand above zero, like 1850 or 1850.50.' },
    });
    expect(parseQuoteForm({ ...valid, amount: '100000000' })).toEqual({
      ok: false,
      errors: { amount: 'Amounts must be below R100,000,000.' },
    });
    expect(parseQuoteForm({ ...valid, amount: '99999999.99' }).ok).toBeTrue();
  });

  it('requires a status', () => {
    expect(parseQuoteForm({ ...valid, status: '' })).toEqual({
      ok: false,
      errors: { status: 'Choose a status.' },
    });
  });
});

import { Invoice } from '../data/invoice';
import { bookingBalances } from './booking-balances';

let next = 1;

function invoice(overrides: Partial<Invoice>): Invoice {
  return {
    id: `invoice-${next++}`,
    bookingId: 'booking-a',
    booking: { customerName: 'Thandi Nkosi', eventDate: '2027-01-10' },
    kind: 'full',
    status: 'unpaid',
    amountCents: 10_000,
    isActive: true,
    receipt: null,
    ...overrides,
  };
}

function paid(amountCents: number, refundCents: number | null = null): Partial<Invoice> {
  return {
    status: refundCents === null ? 'paid' : 'manual_refund_recorded',
    amountCents,
    receipt: {
      id: `receipt-${next++}`,
      paidAt: '2026-12-01T10:00:00Z',
      amountCents,
      refund: refundCents === null ? null : { refundedAt: '2026-12-02T10:00:00Z', amountCents: refundCents, note: null },
    },
  };
}

describe('bookingBalances', () => {
  it('is empty for no Invoices', () => {
    expect(bookingBalances([])).toEqual([]);
  });

  it('totals each Booking: invoiced, paid, refunded and outstanding on its unpaid Invoices', () => {
    const balances = bookingBalances([
      invoice({ kind: 'deposit', ...paid(50_050) }),
      invoice({ kind: 'balance', amountCents: 120_025 }),
      invoice({ bookingId: 'booking-b', booking: { customerName: 'Sipho Dube', eventDate: '2027-02-01' }, ...paid(30_000, 10_000) }),
    ]);

    expect(balances).toEqual([
      {
        bookingId: 'booking-a',
        booking: { customerName: 'Thandi Nkosi', eventDate: '2027-01-10' },
        invoicedCents: 170_075,
        paidCents: 50_050,
        refundedCents: 0,
        outstandingCents: 120_025,
      },
      {
        bookingId: 'booking-b',
        booking: { customerName: 'Sipho Dube', eventDate: '2027-02-01' },
        invoicedCents: 30_000,
        paidCents: 30_000,
        refundedCents: 10_000,
        outstandingCents: 0,
      },
    ]);
  });

  it('leaves out deactivated Invoices', () => {
    const [balance] = bookingBalances([invoice({ amountCents: 5_000 }), invoice({ amountCents: 7_000, isActive: false })]);
    expect(balance.invoicedCents).toBe(5_000);
    expect(balance.outstandingCents).toBe(5_000);
  });

  it('lists Bookings soonest event first, ones it cannot read last', () => {
    const balances = bookingBalances([
      invoice({ bookingId: 'later', booking: { customerName: 'Later', eventDate: '2027-05-01' } }),
      invoice({ bookingId: 'hidden', booking: null }),
      invoice({ bookingId: 'sooner', booking: { customerName: 'Sooner', eventDate: '2027-01-01' } }),
    ]);
    expect(balances.map((balance) => balance.bookingId)).toEqual(['sooner', 'later', 'hidden']);
  });
});

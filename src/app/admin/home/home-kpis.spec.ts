import {
  bookingsWithinDays,
  openInquiries,
  openQuotes,
  pendingReviews,
  unpaidInvoices,
  upcomingBookings,
} from './home-kpis';

describe('home KPIs', () => {
  describe('unpaidInvoices', () => {
    it('counts and totals only active unpaid Invoices, exactly in cents', () => {
      const result = unpaidInvoices([
        { id: 'A', amountCents: 120_000, status: 'paid', isActive: true },
        { id: 'B', amountCents: 10, status: 'unpaid', isActive: true },
        { id: 'C', amountCents: 20, status: 'unpaid', isActive: true },
        { id: 'D', amountCents: 90_000, status: 'manual_refund_recorded', isActive: true },
        { id: 'E', amountCents: 50_000, status: 'unpaid', isActive: false },
      ]);
      expect(result.rows.map((invoice) => invoice.id)).toEqual(['B', 'C']);
      expect(result.totalCents).toBe(30);
    });

    it('is zero for no Invoices', () => {
      expect(unpaidInvoices([])).toEqual({ rows: [], totalCents: 0 });
    });
  });

  describe('openQuotes', () => {
    it('counts and totals draft and sent Quotes, not accepted ones', () => {
      const result = openQuotes([
        { customerName: 'A', amount: 2400, status: 'sent' },
        { customerName: 'B', amount: 3150, status: 'draft' },
        { customerName: 'C', amount: 5600, status: 'accepted' },
      ]);
      expect(result.rows.map((quote) => quote.customerName)).toEqual(['A', 'B']);
      expect(result.total).toBe(5550);
    });
  });

  describe('pendingReviews', () => {
    it('returns only Reviews awaiting approval', () => {
      const result = pendingReviews([
        { reviewerName: 'A', rating: 5, snippet: '', status: 'pending' },
        { reviewerName: 'B', rating: 4, snippet: '', status: 'approved' },
        { reviewerName: 'C', rating: 2, snippet: '', status: 'rejected' },
        { reviewerName: 'D', rating: 3, snippet: '', status: 'pending' },
      ]);
      expect(result.map((review) => review.reviewerName)).toEqual(['A', 'D']);
    });
  });

  describe('openInquiries', () => {
    it('counts New and Replied Inquiries, not Closed ones', () => {
      const result = openInquiries([
        { customerName: 'A', status: 'new' },
        { customerName: 'B', status: 'replied' },
        { customerName: 'C', status: 'closed' },
      ]);
      expect(result.map((inquiry) => inquiry.customerName)).toEqual(['A', 'B']);
    });

    it('is empty for no Inquiries', () => {
      expect(openInquiries([])).toEqual([]);
    });
  });

  describe('bookingsWithinDays', () => {
    const booking = (eventDate: string) => ({
      customerName: eventDate,
      eventDate,
      status: 'confirmed',
    });
    const today = new Date(2026, 11, 16, 21, 30);

    it('counts Bookings from today up to, not including, today plus the window', () => {
      const result = bookingsWithinDays(
        [
          booking('2026-12-15'),
          booking('2026-12-16'),
          booking('2026-12-22'),
          booking('2026-12-23'),
          booking('2027-01-17'),
        ],
        today,
        7,
      );
      expect(result).toBe(2);
    });

    it('leaves out cancelled Bookings', () => {
      const cancelled = { customerName: 'x', eventDate: '2026-12-17', status: 'cancelled' };
      expect(bookingsWithinDays([cancelled, booking('2026-12-17')], today, 7)).toBe(1);
    });

    it('rolls the window across a month and year boundary', () => {
      const result = bookingsWithinDays(
        [booking('2026-12-31'), booking('2027-01-02'), booking('2027-01-03')],
        new Date(2026, 11, 27),
        7,
      );
      expect(result).toBe(2);
    });
  });
});

describe('upcomingBookings', () => {
  const booking = (eventDate: string) => ({
    customerName: eventDate,
    eventDate,
    status: 'confirmed',
  });

  it('returns Bookings from today onwards, soonest first, up to the limit', () => {
    const result = upcomingBookings(
      [
        booking('2027-02-02'),
        booking('2026-12-01'),
        booking('2026-12-16'),
        booking('2027-01-17'),
        booking('2027-01-24'),
      ],
      new Date(2026, 11, 16),
      3,
    );
    expect(result.map((row) => row.eventDate)).toEqual(['2026-12-16', '2027-01-17', '2027-01-24']);
  });

  it('leaves out cancelled Bookings', () => {
    const cancelled = { customerName: 'x', eventDate: '2026-12-17', status: 'cancelled' };
    expect(upcomingBookings([cancelled, booking('2026-12-18')], new Date(2026, 11, 16), 3)).toEqual([
      booking('2026-12-18'),
    ]);
  });
});

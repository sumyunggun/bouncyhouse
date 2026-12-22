import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AdminHomeComponent } from './admin-home.component';
import { AuthService, Role } from '../../core/auth.service';
import { FakeRow, FakeSupabase } from '../../core/testing/fake-supabase';

describe('AdminHomeComponent', () => {
  function futureDate(daysAhead: number): string {
    const date = new Date();
    date.setDate(date.getDate() + daysAhead);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function bookingRow(id: string, name: string, daysAhead: number, overrides: FakeRow = {}): FakeRow {
    return {
      id,
      customer_name: name,
      customer_contact: `${id}@example.com`,
      event_date: futureDate(daysAhead),
      status: 'confirmed',
      is_active: true,
      delivery_zone_id: null,
      ...overrides,
    };
  }

  function inquiryRow(id: string, overrides: FakeRow = {}): FakeRow {
    return {
      id,
      customer_name: id,
      customer_contact: 'x@example.com',
      event_date: futureDate(30),
      guest_count: null,
      note: null,
      date_created: '2026-12-10T08:15:00+00:00',
      status: 'new',
      is_active: true,
      ...overrides,
    };
  }

  let supabase: FakeSupabase;

  async function create(roles: Role[]): Promise<ComponentFixture<AdminHomeComponent>> {
    supabase ??= FakeSupabase.signedInWith(roles);
    TestBed.configureTestingModule({
      imports: [AdminHomeComponent],
      providers: [provideRouter([]), supabase.provider()],
    });
    await TestBed.inject(AuthService).whenReady();
    const fixture = TestBed.createComponent(AdminHomeComponent);
    fixture.detectChanges();
    return fixture;
  }

  async function render(roles: Role[]): Promise<HTMLElement> {
    const fixture = await create(roles);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  beforeEach(() => {
    supabase = undefined as unknown as FakeSupabase;
  });

  function renderedPanels(root: HTMLElement): (string | null)[] {
    return Array.from(root.querySelectorAll('[data-panel]')).map((panel) =>
      panel.getAttribute('data-panel'),
    );
  }

  it('renders only the Admin summary for Admin', async () => {
    const root = await render(['admin']);
    expect(renderedPanels(root)).toEqual(['admin']);
    const text = root.textContent ?? '';
    expect(text).toContain('Unpaid invoices');
    expect(text).toContain('Open inquiries');
  });

  it('renders only the Accounting panel for Accounting', async () => {
    const root = await render(['accounting']);
    expect(renderedPanels(root)).toEqual(['accounting']);
    expect(root.textContent).toContain('Open quotes');
  });

  function kpiTexts(root: HTMLElement): string[] {
    return Array.from(root.querySelectorAll('a.kpi')).map((kpi) =>
      (kpi.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );
  }

  it('computes the Accounting Quote KPIs from the Quotes in the database', async () => {
    supabase = FakeSupabase.signedInWith(['accounting']);
    supabase.seed('quotes', { customer_name: 'A', amount: 2400, status: 'sent' });
    supabase.seed('quotes', { customer_name: 'B', amount: 3150.5, status: 'draft' });
    supabase.seed('quotes', { customer_name: 'C', amount: 5600, status: 'accepted' });
    supabase.seed('quotes', { customer_name: 'D', amount: 999, status: 'draft', is_active: false });
    const root = await render(['accounting']);
    expect(kpiTexts(root)).toContain('2Open quotes (draft or sent)');
    expect(kpiTexts(root)).toContain('R5550.5Value of open quotes');
  });

  it('shows zero Quote KPIs when there are no Quotes', async () => {
    const root = await render(['accounting']);
    expect(kpiTexts(root)).toContain('0Open quotes (draft or sent)');
  });

  it('says so when the Quote figures cannot be loaded, and reloads on retry', async () => {
    supabase = FakeSupabase.signedInWith(['accounting']);
    supabase.seed('quotes', { customer_name: 'A', amount: 100, status: 'draft' });
    supabase.failingTables.add('quotes');
    const fixture = await create(['accounting']);
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).toContain('Could not load quote figures');

    supabase.failingTables.delete('quotes');
    (Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes('Try again')) as HTMLElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(kpiTexts(root)).toContain('1Open quotes (draft or sent)');
  });

  it('does not read Quotes for a Content Writer', async () => {
    supabase = FakeSupabase.signedInWith(['content_writer']);
    supabase.seed('quotes', { customer_name: 'A', amount: 100, status: 'draft' });
    supabase.failingTables.add('quotes');
    const root = await render(['content_writer']);
    expect(root.textContent).not.toContain('quote');
    expect(root.textContent).not.toContain('Quote');
  });

  function seedInvoices(): void {
    const booking = supabase.seed('bookings', bookingRow('b-inv', 'Thandi Nkosi', 20));
    for (const [amount, status, isActive] of [
      [0.1, 'unpaid', true],
      [0.2, 'unpaid', true],
      [1200.25, 'unpaid', true],
      [500, 'paid', true],
      [700, 'manual_refund_recorded', true],
      [999, 'unpaid', false],
    ] as const) {
      supabase.seed('invoices', { booking_id: booking['id'], kind: 'deposit', amount, status, is_active: isActive });
    }
  }

  it('counts and totals the active unpaid Invoices in the database for Admin', async () => {
    supabase = FakeSupabase.signedInWith(['admin']);
    seedInvoices();
    const root = await render(['admin']);
    expect(kpiTexts(root)).toContain('3Unpaid invoices (R1,200.55)');
  });

  it('shows Accounting the unpaid Invoice count, what is outstanding on them, and each one', async () => {
    supabase = FakeSupabase.signedInWith(['accounting']);
    seedInvoices();
    const root = await render(['accounting']);
    expect(kpiTexts(root)).toContain('3Unpaid invoices');
    expect(kpiTexts(root)).toContain('R1,200.55Outstanding on unpaid invoices');
    const rows = Array.from(root.querySelectorAll('[data-panel="accounting"] tbody tr')).map((row) =>
      (row.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );
    expect(rows.length).toBe(3);
    expect(rows).toContain(`Thandi Nkosi, ${futureDate(20)}depositR1,200.25`);
  });

  it('shows zero unpaid Invoices when there are none', async () => {
    const root = await render(['accounting']);
    expect(kpiTexts(root)).toContain('0Unpaid invoices');
    expect(root.textContent).toContain('No unpaid invoices.');
  });

  it('says so when the Invoice figures cannot be loaded, and reloads on retry', async () => {
    supabase = FakeSupabase.signedInWith(['admin']);
    seedInvoices();
    supabase.failingTables.add('invoices');
    const fixture = await create(['admin']);
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).toContain('Could not load invoice figures');

    supabase.failingTables.delete('invoices');
    (Array.from(root.querySelectorAll('[data-panel="admin"] button')).find((b) => b.textContent?.includes('Try again')) as HTMLElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(kpiTexts(root)).toContain('3Unpaid invoices (R1,200.55)');
  });

  it('does not read Invoices for a Content Writer', async () => {
    supabase = FakeSupabase.signedInWith(['content_writer']);
    await render(['content_writer']);
    expect(supabase.readCount('invoices')).toBe(0);
  });

  function reviewRow(id: string, overrides: FakeRow = {}): FakeRow {
    return {
      id,
      display_name: id,
      rating: 5,
      text: `Text of ${id}`,
      status: 'pending',
      is_active: true,
      date_created: '2026-12-10T08:15:00+00:00',
      ...overrides,
    };
  }

  describe('pending Reviews panel', () => {
    function reviewRows(root: HTMLElement): string[] {
      return Array.from(root.querySelectorAll('[data-panel="content_writer"] tbody tr')).map((row) =>
        (row.textContent ?? '').replace(/\s+/g, ' ').trim(),
      );
    }

    it('renders only the pending Reviews panel for Content Writer', async () => {
      const root = await render(['content_writer']);
      expect(renderedPanels(root)).toEqual(['content_writer']);
      expect(root.textContent).not.toContain('Karabo Molefe');
    });

    it('lists the stored pending Reviews newest first with a count', async () => {
      supabase = FakeSupabase.signedInWith(['content_writer']);
      supabase.withRows('reviews', [
        reviewRow('Older', { date_created: '2026-12-01T08:00:00+00:00' }),
        reviewRow('Newer', { date_created: '2026-12-09T08:00:00+00:00', rating: 4 }),
        reviewRow('Done', { status: 'approved' }),
        reviewRow('Retired', { is_active: false }),
      ]);
      const root = await render(['content_writer']);
      expect(kpiTexts(root)).toEqual(['2Pending reviews']);
      expect(reviewRows(root)).toEqual(['Newer4/5Text of Newer', 'Older5/5Text of Older']);
    });

    it('shows a Review with no name or rating plainly', async () => {
      supabase = FakeSupabase.signedInWith(['content_writer']);
      supabase.withRows('reviews', [reviewRow('x', { display_name: null, rating: null })]);
      const root = await render(['content_writer']);
      expect(reviewRows(root)).toEqual(['No name givenNo ratingText of x']);
    });

    it('says so when no Reviews are waiting', async () => {
      const root = await render(['content_writer']);
      expect(kpiTexts(root)).toEqual(['0Pending reviews']);
      expect(root.textContent).toContain('No reviews are waiting for approval.');
    });

    it('says the Reviews are loading until they arrive', async () => {
      const fixture = await create(['content_writer']);
      expect(fixture.nativeElement.textContent).toContain('Loading the pending reviews');
      await fixture.whenStable();
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).not.toContain('Loading the pending reviews');
    });

    it('reports a failed read and reads again on Try again', async () => {
      supabase = FakeSupabase.signedInWith(['content_writer']);
      supabase.withRows('reviews', [reviewRow('x')]);
      supabase.failingTables.add('reviews');
      const fixture = await create(['content_writer']);
      await fixture.whenStable();
      fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      expect(root.textContent).toContain('Could not load the pending reviews');

      supabase.failingTables.delete('reviews');
      root.querySelector<HTMLButtonElement>('[data-panel="content_writer"] [role="alert"] button')?.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(kpiTexts(root)).toEqual(['1Pending reviews']);
    });

    it('does not read Reviews for Roles without the panel', async () => {
      supabase = FakeSupabase.signedInWith(['accounting']);
      await render(['accounting']);
      expect(supabase.readCount('reviews')).toBe(0);
    });

    it('reflects a Review moderated in the Reviews section after reload', async () => {
      supabase = FakeSupabase.signedInWith(['content_writer']);
      supabase.withRows('reviews', [reviewRow('x')]);
      const first = await render(['content_writer']);
      expect(kpiTexts(first)).toEqual(['1Pending reviews']);
      TestBed.resetTestingModule();
      supabase.tables.reviews[0]['status'] = 'approved';
      const second = await render(['content_writer']);
      expect(kpiTexts(second)).toEqual(['0Pending reviews']);
    });
  });

  it('renders Accounting then Content Writer panels for a Staff Account holding both Roles', async () => {
    const root = await render(['content_writer', 'accounting']);
    expect(renderedPanels(root)).toEqual(['accounting', 'content_writer']);
  });

  it('renders no panels for a Staff Account with no Role', async () => {
    const root = await render([]);
    expect(renderedPanels(root)).toEqual([]);
  });

  it('links each panel through to its sections', async () => {
    const root = await render(['admin', 'accounting', 'content_writer']);
    const hrefs = Array.from(root.querySelectorAll('a')).map((link) => link.getAttribute('href'));
    expect(hrefs).toContain('/admin/bookings');
    expect(hrefs).toContain('/admin/inquiries');
    expect(hrefs).toContain('/admin/invoices');
    expect(hrefs).toContain('/admin/quotes');
    expect(hrefs).toContain('/admin/reviews');
  });

  it('shows the panels of Roles loaded by signing in after the page opened', async () => {
    const supabase = new FakeSupabase([
      { id: 'u-acc', email: 'acc@example.com', password: 'right-pass', roles: ['accounting'] },
    ]);
    TestBed.configureTestingModule({
      imports: [AdminHomeComponent],
      providers: [provideRouter([]), supabase.provider()],
    });
    const fixture = TestBed.createComponent(AdminHomeComponent);
    fixture.detectChanges();
    expect(renderedPanels(fixture.nativeElement)).toEqual([]);

    await TestBed.inject(AuthService).signIn('acc@example.com', 'right-pass');
    fixture.detectChanges();
    expect(renderedPanels(fixture.nativeElement)).toEqual(['accounting']);
  });

  describe('Admin summary from the database', () => {
    function kpi(root: HTMLElement, label: string): string | undefined {
      return Array.from(root.querySelectorAll('.kpi'))
        .find((card) => card.textContent?.includes(label))
        ?.querySelector('.kpi-value')?.textContent?.trim();
    }

    it('counts real Bookings in the next 7 days and active Inquiries', async () => {
      supabase = FakeSupabase.signedInWith(['admin']);
      supabase.withRows('bookings', [
        bookingRow('b1', 'Thabo Nkosi', 2),
        bookingRow('b2', 'Lerato Mahlangu', 5),
        bookingRow('b3', 'Far Away', 40),
        bookingRow('b4', 'Cancelled One', 3, { status: 'cancelled' }),
        bookingRow('b5', 'Retired One', 3, { is_active: false }),
      ]);
      supabase.tables.inquiries.push(
        inquiryRow('i1'),
        inquiryRow('i2', { status: 'replied' }),
        inquiryRow('i3', { is_active: false }),
        inquiryRow('i4', { status: 'closed' }),
      );
      const root = await render(['admin']);

      expect(kpi(root, 'Bookings in the next 7 days')).toBe('2');
      expect(kpi(root, 'Open inquiries')).toBe('2');
      const upcoming = root.textContent ?? '';
      expect(upcoming).toContain('Thabo Nkosi');
      expect(upcoming).toContain('Far Away');
      expect(upcoming).not.toContain('Cancelled One');
      expect(upcoming).not.toContain('Retired One');
      expect(upcoming).not.toContain('Naledi Mokoena');
    });

    it('says there are no upcoming bookings when there are none', async () => {
      const root = await render(['admin']);
      expect(kpi(root, 'Bookings in the next 7 days')).toBe('0');
      expect(root.textContent).toContain('No upcoming bookings.');
    });

    it('says the summary is loading until it arrives', async () => {
      const fixture = await create(['admin']);
      expect(fixture.nativeElement.textContent).toContain('Loading the business summary');
      await fixture.whenStable();
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).not.toContain('Loading the business summary');
    });

    it('reports a failed read and reads again on Try again', async () => {
      supabase = FakeSupabase.signedInWith(['admin']);
      supabase.tables.inquiries.push(inquiryRow('i1'));
      supabase.failingTables.add('inquiries');
      const fixture = await create(['admin']);
      await fixture.whenStable();
      fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('[role="alert"]')?.textContent).toContain('Could not load the business summary');

      supabase.failingTables.delete('inquiries');
      root.querySelector<HTMLButtonElement>('[role="alert"] button')?.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(kpi(root, 'Open inquiries')).toBe('1');
    });

    it('reads no Bookings or Inquiries for a Staff Account that is not Admin', async () => {
      supabase = FakeSupabase.signedInWith(['accounting']);
      supabase.failingTables.add('bookings');
      supabase.failingTables.add('inquiries');
      const root = await render(['accounting']);
      expect(root.querySelector('[role="alert"]')).toBeNull();
    });
  });
});

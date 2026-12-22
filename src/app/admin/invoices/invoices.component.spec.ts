import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AuthService, Role } from '../../core/auth.service';
import { FakeRow, FakeSupabase } from '../../core/testing/fake-supabase';
import { InvoicesComponent } from './invoices.component';

describe('InvoicesComponent', () => {
  let supabase: FakeSupabase;
  let fixture: ComponentFixture<InvoicesComponent>;
  let booking: FakeRow;

  function signInAs(roles: Role[]): void {
    supabase = FakeSupabase.signedInWith(roles);
    booking = supabase.seed('bookings', {
      customer_name: 'Thandi Nkosi',
      customer_contact: '+27111111111',
      event_date: '2027-01-10',
    });
  }

  function seedInvoice(values: FakeRow): FakeRow {
    return supabase.seed('invoices', { booking_id: booking['id'], kind: 'deposit', amount: 400, ...values });
  }

  // A paid Invoice and its Receipt, as mark_invoice_paid() leaves them.
  function seedPaid(amount: number, values: FakeRow = {}): FakeRow {
    const invoice = seedInvoice({ amount, status: 'paid', ...values });
    supabase.seed('receipts', { invoice_id: invoice['id'], paid_at: '2026-12-01T08:00:00Z', amount });
    return invoice;
  }

  async function render(): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      imports: [InvoicesComponent],
      providers: [supabase.provider()],
    });
    await TestBed.inject(AuthService).whenReady();
    fixture = TestBed.createComponent(InvoicesComponent);
    fixture.detectChanges();
    await settle();
    return root();
  }

  async function settle(): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function root(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function rowTexts(table: 'invoices' | 'balances' = 'invoices'): string[] {
    return Array.from(root().querySelectorAll(`[data-table="${table}"] tbody tr`)).map((row) =>
      Array.from(row.querySelectorAll('td'))
        .map((cell) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim())
        .filter((text) => text !== '')
        .join(' '),
    );
  }

  function button(label: string, scope: ParentNode = root()): HTMLButtonElement {
    const found = Array.from(scope.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === label);
    if (!found) {
      throw new Error(`No button labelled ${label}`);
    }
    return found;
  }

  function buttonLabels(row: number): string[] {
    const rows = root().querySelectorAll('[data-table="invoices"] tbody tr');
    return Array.from(rows[row].querySelectorAll('button')).map((b) => b.textContent?.trim() ?? '');
  }

  function field(label: string): HTMLInputElement | HTMLSelectElement {
    const found = Array.from(root().querySelectorAll('form label')).find((candidate) =>
      candidate.textContent?.trim().startsWith(label),
    );
    const control = found?.querySelector('input, select');
    if (!control) {
      throw new Error(`No field labelled ${label}`);
    }
    return control as HTMLInputElement | HTMLSelectElement;
  }

  function fill(label: string, value: string): void {
    const control = field(label);
    control.value = value;
    control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? 'change' : 'input'));
    fixture.detectChanges();
  }

  async function submit(label: string): Promise<void> {
    button(label).click();
    await settle();
  }

  function alerts(): string[] {
    return Array.from(root().querySelectorAll('[role="alert"]')).map((alert) => alert.textContent?.trim() ?? '');
  }

  it('lists Invoices with their Booking, kind, amount, status and Receipt', async () => {
    signInAs(['accounting']);
    seedInvoice({ kind: 'balance', amount: 1850.5 });
    seedPaid(400);
    await render();

    const rows = rowTexts();
    expect(rows.length).toBe(2);
    expect(rows.find((row) => row.includes('balance'))).toContain('Thandi Nkosi, 2027-01-10');
    expect(rows.find((row) => row.includes('balance'))).toContain('R1,850.50');
    expect(rows.find((row) => row.includes('balance'))).toContain('Unpaid');
    expect(rows.find((row) => row.includes('Paid R400.00 on'))).toContain('Paid');
  });

  it('says so while loading, when empty, and when the load fails, and loads again on retry', async () => {
    signInAs(['accounting']);
    TestBed.configureTestingModule({ imports: [InvoicesComponent], providers: [supabase.provider()] });
    fixture = TestBed.createComponent(InvoicesComponent);
    fixture.detectChanges();
    expect(root().querySelector('[role="status"]')?.textContent).toContain('Loading invoices');
    await settle();
    expect(root().textContent).toContain('No invoices yet');

    seedInvoice({});
    supabase.failingTables.add('invoices');
    await fixture.componentInstance.load();
    await settle();
    expect(alerts().join()).toContain('Could not load invoices');

    supabase.failingTables.delete('invoices');
    await submit('Try again');
    expect(rowTexts().length).toBe(1);
  });

  it('raises a deposit, balance or full Invoice against an active Booking, stored to the cent', async () => {
    signInAs(['accounting']);
    await render();

    await submit('New invoice');
    fill('Booking', booking['id'] as string);
    fill('Kind', 'balance');
    fill('Amount', '1850.5');
    await submit('Save invoice');

    expect(supabase.tables.invoices.length).toBe(1);
    expect(supabase.tables.invoices[0]).toEqual(
      jasmine.objectContaining({ booking_id: booking['id'], kind: 'balance', amount: '1850.50', status: 'unpaid' }),
    );
    expect(rowTexts()[0]).toContain('R1,850.50');
  });

  it('says what is wrong with an Invoice and saves nothing', async () => {
    signInAs(['accounting']);
    await render();

    await submit('New invoice');
    fill('Amount', '-5');
    await submit('Save invoice');

    expect(supabase.tables.invoices).toEqual([]);
    expect(alerts()).toContain('Choose the Booking this Invoice is for.');
    expect(alerts().join()).toContain('Enter an amount in rand above zero');
  });

  it('edits an unpaid Invoice', async () => {
    signInAs(['accounting']);
    const invoice = seedInvoice({ amount: 400 });
    await render();

    await submit('Edit');
    fill('Amount', '450');
    await submit('Save invoice');

    expect(invoice['amount']).toBe('450.00');
  });

  it('marks an Invoice paid, which records one Receipt for its whole amount, and then offers only a refund', async () => {
    signInAs(['accounting']);
    const invoice = seedInvoice({ amount: 1850.5 });
    await render();

    await submit('Mark paid');
    fill('Received at', '2026-12-01T10:00');
    await submit('Confirm payment');

    expect(invoice['status']).toBe('paid');
    expect(supabase.tables.receipts.length).toBe(1);
    expect(supabase.tables.receipts[0]).toEqual(
      jasmine.objectContaining({
        invoice_id: invoice['id'],
        amount: 1850.5,
        paid_at: new Date('2026-12-01T10:00').toISOString(),
      }),
    );
    expect(rowTexts()[0]).toContain('Paid R1,850.50 on 2026-12-01 10:00');
    expect(buttonLabels(0)).toEqual(['Record refund']);
  });

  it('reports a payment the database refused, here one already recorded by someone else, and records no second Receipt', async () => {
    signInAs(['accounting']);
    const invoice = seedInvoice({ amount: 400 });
    await render();
    await submit('Mark paid');

    invoice['status'] = 'paid';
    supabase.seed('receipts', { invoice_id: invoice['id'], paid_at: '2026-12-01T08:00:00Z', amount: 400 });
    await submit('Confirm payment');

    expect(supabase.tables.receipts.length).toBe(1);
    expect(alerts().join()).toContain('Could not mark the invoice paid');
  });

  it('refuses a payment time in the future', async () => {
    signInAs(['accounting']);
    seedInvoice({});
    await render();

    await submit('Mark paid');
    fill('Received at', '2999-01-01T10:00');
    await submit('Confirm payment');

    expect(supabase.tables.receipts).toEqual([]);
    expect(alerts()).toContain('A payment cannot be recorded in the future.');
  });

  it('records part of a payment refunded outside the system against the Receipt', async () => {
    signInAs(['accounting']);
    const invoice = seedPaid(400);
    await render();

    await submit('Record refund');
    expect((field('Amount refunded') as HTMLInputElement).value).toBe('400.00');
    fill('Amount refunded', '150.25');
    fill('Note', 'EFT back to customer');
    await submit('Confirm refund');

    expect(invoice['status']).toBe('manual_refund_recorded');
    expect(supabase.tables.receipts[0]).toEqual(
      jasmine.objectContaining({ refund_amount: 150.25, refund_note: 'EFT back to customer', amount: 400 }),
    );
    expect(rowTexts()[0]).toContain('Refund recorded');
    expect(rowTexts()[0]).toContain('Refunded R150.25 on');
    expect(buttonLabels(0)).toEqual([]);
  });

  it('refuses a refund of more than was paid', async () => {
    signInAs(['accounting']);
    const invoice = seedPaid(400);
    await render();

    await submit('Record refund');
    fill('Amount refunded', '400.01');
    await submit('Confirm refund');

    expect(invoice['status']).toBe('paid');
    expect(alerts()).toContain('A refund cannot be more than the R400.00 paid.');
  });

  it('deactivates an unpaid Invoice, hiding it, and reactivates it from the inactive list', async () => {
    signInAs(['accounting']);
    const invoice = seedInvoice({});
    await render();

    await submit('Deactivate');
    expect(invoice['is_active']).toBeFalse();
    expect(rowTexts()).toEqual([]);

    const toggle = Array.from(root().querySelectorAll('label')).find((label) => label.textContent?.includes('Show inactive invoices'));
    toggle?.querySelector('input')?.click();
    await settle();
    expect(rowTexts()[0]).toContain('Inactive');

    await submit('Reactivate');
    expect(invoice['is_active']).toBeTrue();
  });

  it('shows each Booking\'s balance: invoiced, paid, refunded and outstanding', async () => {
    signInAs(['accounting']);
    seedPaid(500.5);
    seedInvoice({ kind: 'balance', amount: 1200.25 });
    await render();

    expect(rowTexts('balances')).toEqual(['Thandi Nkosi, 2027-01-10 R1,700.75 R500.50 R0.00 R1,200.25']);
  });

  it('shows an Invoice whose Booking Accounting can no longer read', async () => {
    signInAs(['accounting']);
    booking['is_active'] = false;
    seedInvoice({});
    await render();

    expect(rowTexts()[0]).toContain('Booking not available');
  });

  it('lets Admin manage Invoices too', async () => {
    signInAs(['admin']);
    seedInvoice({});
    await render();

    await submit('Mark paid');
    await submit('Confirm payment');

    expect(supabase.tables.receipts.length).toBe(1);
  });
});

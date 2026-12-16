import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AuthService, Role } from '../../core/auth.service';
import { FakeSupabase } from '../../core/testing/fake-supabase';
import { QuotesComponent } from './quotes.component';

describe('QuotesComponent', () => {
  let supabase: FakeSupabase;
  let fixture: ComponentFixture<QuotesComponent>;

  function signInAs(roles: Role[]): void {
    supabase = FakeSupabase.signedInWith(roles);
  }

  async function render(): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      imports: [QuotesComponent],
      providers: [supabase.provider()],
    });
    await TestBed.inject(AuthService).whenReady();
    fixture = TestBed.createComponent(QuotesComponent);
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

  function rowTexts(): string[] {
    return Array.from(root().querySelectorAll('tbody tr')).map((row) =>
      (row.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );
  }

  it('lists the Quotes stored in the database', async () => {
    signInAs(['accounting']);
    supabase.seed('quotes', { customer_name: 'Thandi Nkosi', amount: 1850.5, status: 'sent' });
    await render();

    expect(rowTexts().length).toBe(1);
    expect(rowTexts()[0]).toContain('Thandi Nkosi');
    expect(rowTexts()[0]).toContain('R1,850.50');
    expect(rowTexts()[0]).toContain('sent');
  });

  it('says so while the Quotes are loading', () => {
    signInAs(['accounting']);
    TestBed.configureTestingModule({ imports: [QuotesComponent], providers: [supabase.provider()] });
    fixture = TestBed.createComponent(QuotesComponent);
    fixture.detectChanges();

    expect(root().querySelector('[role="status"]')?.textContent).toContain('Loading quotes');
  });

  it('says there are no Quotes yet when the table is empty', async () => {
    signInAs(['accounting']);
    await render();

    expect(rowTexts()).toEqual([]);
    expect(root().textContent).toContain('No quotes yet');
  });

  it('reports a failed load and loads again on retry', async () => {
    signInAs(['accounting']);
    supabase.seed('quotes', { customer_name: 'Thandi Nkosi', amount: 900 });
    supabase.failingTables.add('quotes');
    await render();

    expect(root().querySelector('[role="alert"]')?.textContent).toContain('Could not load quotes');

    supabase.failingTables.delete('quotes');
    button('Try again').click();
    await settle();

    expect(rowTexts()[0]).toContain('Thandi Nkosi');
  });

  it('hides inactive Quotes until asked to show them', async () => {
    signInAs(['accounting']);
    supabase.seed('quotes', { customer_name: 'Active Customer', amount: 100 });
    supabase.seed('quotes', { customer_name: 'Retired Customer', amount: 200, is_active: false });
    await render();

    expect(rowTexts().join()).not.toContain('Retired Customer');

    checkbox('Show inactive quotes').click();
    await settle();

    expect(rowTexts().length).toBe(2);
    const retired = rowTexts().find((text) => text.includes('Retired Customer'));
    expect(retired).toContain('Inactive');
  });

  it('reactivates an inactive Quote', async () => {
    signInAs(['accounting']);
    const quote = supabase.seed('quotes', { customer_name: 'Retired Customer', amount: 200, is_active: false });
    await render();
    checkbox('Show inactive quotes').click();
    await settle();

    button('Reactivate').click();
    await settle();

    expect(quote['is_active']).toBeTrue();
    checkbox('Show inactive quotes').click();
    await settle();
    expect(rowTexts()[0]).toContain('Retired Customer');
  });

  it('creates a Quote that stands alone', async () => {
    signInAs(['accounting']);
    await render();

    button('New quote').click();
    await settle();
    fill('Customer name', 'Lerato Dlamini');
    fill('Amount (ZAR)', '2750');
    fill('Status', 'sent');
    button('Save quote').click();
    await settle();

    expect(supabase.tables.quotes.length).toBe(1);
    expect(supabase.tables.quotes[0]).toEqual(
      jasmine.objectContaining({ booking_id: null, customer_name: 'Lerato Dlamini', amount: 2750, status: 'sent' }),
    );
    expect(root().querySelector('form')).toBeNull();
    expect(rowTexts()[0]).toContain('Lerato Dlamini');
    expect(rowTexts()[0]).toContain('Stands alone');
  });

  it('links a new Quote to an active Booking, offering only active Bookings', async () => {
    signInAs(['accounting']);
    const booking = supabase.seed('bookings', { customer_name: 'Sipho Zulu', event_date: '2027-01-09' });
    supabase.seed('bookings', { customer_name: 'Old Booking', event_date: '2026-03-01', is_active: false });
    await render();

    button('New quote').click();
    await settle();
    const options = Array.from(field<HTMLSelectElement>('Booking').options).map((option) => option.text.trim());
    expect(options).toEqual(['None (stands alone)', 'Sipho Zulu, 2027-01-09']);

    fill('Booking', booking['id'] as string);
    expect(field<HTMLInputElement>('Customer name').value).toBe('Sipho Zulu');
    fill('Amount (ZAR)', '4100.25');
    button('Save quote').click();
    await settle();

    expect(supabase.tables.quotes[0]).toEqual(
      jasmine.objectContaining({ booking_id: booking['id'] as string, customer_name: 'Sipho Zulu', amount: 4100.25, status: 'draft' }),
    );
    expect(rowTexts()[0]).toContain('Sipho Zulu, 2027-01-09');
  });

  describe('choosing a Booking', () => {
    let first: string;
    let second: string;

    function seedBookings(): void {
      signInAs(['accounting']);
      first = supabase.seed('bookings', { customer_name: 'Sipho Zulu', event_date: '2027-01-09' })['id'] as string;
      second = supabase.seed('bookings', { customer_name: 'Anna Botha', event_date: '2027-02-13' })['id'] as string;
    }

    async function openNewQuote(): Promise<void> {
      await render();
      button('New quote').click();
      await settle();
    }

    const name = () => field<HTMLInputElement>('Customer name').value;

    it('keeps a customer name the user typed', async () => {
      seedBookings();
      await openNewQuote();

      fill('Customer name', 'Lerato Dlamini');
      fill('Booking', first);

      expect(name()).toBe('Lerato Dlamini');
    });

    it('follows the Booking while the name was only filled in from one', async () => {
      seedBookings();
      await openNewQuote();

      fill('Booking', first);
      fill('Booking', second);

      expect(name()).toBe('Anna Botha');
    });

    it('keeps a filled-in name once the user has edited it', async () => {
      seedBookings();
      await openNewQuote();

      fill('Booking', first);
      fill('Customer name', 'Sipho Zulu Jnr');
      fill('Booking', second);

      expect(name()).toBe('Sipho Zulu Jnr');
    });

    it('keeps the stored name of a Quote being edited', async () => {
      seedBookings();
      supabase.seed('quotes', { customer_name: 'Lerato Dlamini', amount: 100, status: 'draft' });
      await render();
      button('Edit').click();
      await settle();

      fill('Booking', first);

      expect(name()).toBe('Lerato Dlamini');
    });
  });

  it('shows what is wrong with the form and saves nothing', async () => {
    signInAs(['accounting']);
    await render();

    button('New quote').click();
    await settle();
    fill('Amount (ZAR)', '12.345');
    button('Save quote').click();
    await settle();

    expect(supabase.tables.quotes).toEqual([]);
    const text = root().querySelector('form')?.textContent ?? '';
    expect(text).toContain('Enter the customer’s name.');
    expect(text).toContain('Enter an amount in rand above zero');
  });

  it('keeps the form open and reports a failed save', async () => {
    signInAs(['accounting']);
    await render();
    button('New quote').click();
    await settle();
    fill('Customer name', 'Lerato Dlamini');
    fill('Amount (ZAR)', '2750');

    supabase.failingTables.add('quotes');
    button('Save quote').click();
    await settle();

    expect(root().querySelector('form')?.textContent).toContain('Could not save the quote');
    expect(field<HTMLInputElement>('Customer name').value).toBe('Lerato Dlamini');
  });

  function field<T extends HTMLInputElement | HTMLSelectElement>(label: string): T {
    const match = Array.from(root().querySelectorAll('form label')).find(
      (candidate) => candidate.firstChild?.textContent?.trim() === label,
    );
    const control = match?.querySelector('input, select');
    if (!control) {
      throw new Error(`No form field labelled ${label}`);
    }
    return control as T;
  }

  function fill(label: string, value: string): void {
    const control = field(label);
    control.value = value;
    control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? 'change' : 'input'));
    fixture.detectChanges();
  }

  function button(label: string): HTMLButtonElement {
    const match = Array.from(root().querySelectorAll('button')).find(
      (candidate) => (candidate.textContent ?? '').trim() === label,
    );
    if (!match) {
      throw new Error(`No button labelled ${label}`);
    }
    return match;
  }

  function checkbox(label: string): HTMLInputElement {
    const match = Array.from(root().querySelectorAll('label')).find((candidate) =>
      (candidate.textContent ?? '').includes(label),
    );
    const input = match?.querySelector('input[type="checkbox"]');
    if (!(input instanceof HTMLInputElement)) {
      throw new Error(`No checkbox labelled ${label}`);
    }
    return input;
  }
});

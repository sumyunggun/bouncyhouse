import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AdminHomeComponent } from './admin-home.component';
import { AuthService, Role } from '../../core/auth.service';
import { FakeSupabase } from '../../core/testing/fake-supabase';
import { FakeQuotesTables } from '../quotes/testing/fake-quotes-tables';

describe('AdminHomeComponent', () => {
  let fixture: ComponentFixture<AdminHomeComponent>;
  let tables: FakeQuotesTables;

  async function render(roles: Role[]): Promise<HTMLElement> {
    tables ??= new FakeQuotesTables(FakeSupabase.signedInWith(roles));
    TestBed.configureTestingModule({
      imports: [AdminHomeComponent],
      providers: [provideRouter([]), tables.provider()],
    });
    await TestBed.inject(AuthService).whenReady();
    fixture = TestBed.createComponent(AdminHomeComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function kpiTexts(root: HTMLElement): string[] {
    return Array.from(root.querySelectorAll('a.kpi')).map((kpi) =>
      (kpi.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );
  }

  beforeEach(() => {
    tables = undefined as unknown as FakeQuotesTables;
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

  it('computes the Accounting Quote KPIs from the Quotes in the database', async () => {
    tables = new FakeQuotesTables(FakeSupabase.signedInWith(['accounting']));
    tables.addQuote({ customer_name: 'A', amount: 2400, status: 'sent' });
    tables.addQuote({ customer_name: 'B', amount: 3150.5, status: 'draft' });
    tables.addQuote({ customer_name: 'C', amount: 5600, status: 'accepted' });
    tables.addQuote({ customer_name: 'D', amount: 999, status: 'draft', is_active: false });
    const root = await render(['accounting']);
    expect(kpiTexts(root)).toContain('2Open quotes (draft or sent)');
    expect(kpiTexts(root)).toContain('R5550.5Value of open quotes');
  });

  it('shows zero Quote KPIs when there are no Quotes', async () => {
    const root = await render(['accounting']);
    expect(kpiTexts(root)).toContain('0Open quotes (draft or sent)');
  });

  it('says so when the Quote figures cannot be loaded, and reloads on retry', async () => {
    tables = new FakeQuotesTables(FakeSupabase.signedInWith(['accounting']));
    tables.addQuote({ customer_name: 'A', amount: 100, status: 'draft' });
    tables.failing.add('quotes');
    const root = await render(['accounting']);
    expect(root.textContent).toContain('Could not load quote figures');

    tables.failing.delete('quotes');
    (Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes('Try again')) as HTMLElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(kpiTexts(root)).toContain('1Open quotes (draft or sent)');
  });

  it('does not read Quotes for a Content Writer', async () => {
    tables = new FakeQuotesTables(FakeSupabase.signedInWith(['content_writer']));
    tables.addQuote({ customer_name: 'A', amount: 100, status: 'draft' });
    tables.failing.add('quotes');
    const root = await render(['content_writer']);
    expect(root.textContent).not.toContain('quote');
    expect(root.textContent).not.toContain('Quote');
  });

  it('renders only the pending Reviews panel for Content Writer', async () => {
    const root = await render(['content_writer']);
    expect(renderedPanels(root)).toEqual(['content_writer']);
    expect(root.textContent).toContain('Karabo Molefe');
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
});

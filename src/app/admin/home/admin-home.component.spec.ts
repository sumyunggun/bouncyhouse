import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AdminHomeComponent } from './admin-home.component';
import { AuthService, Role } from '../../core/auth.service';
import { FakeSupabase } from '../../core/testing/fake-supabase';

describe('AdminHomeComponent', () => {
  async function render(roles: Role[]): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      imports: [AdminHomeComponent],
      providers: [provideRouter([]), FakeSupabase.signedInWith(roles).provider()],
    });
    await TestBed.inject(AuthService).whenReady();
    const fixture = TestBed.createComponent(AdminHomeComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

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

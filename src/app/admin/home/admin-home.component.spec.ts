import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AdminHomeComponent } from './admin-home.component';
import { AuthService, Role } from '../../core/auth.service';

describe('AdminHomeComponent', () => {
  function render(roles: Role[]): HTMLElement {
    TestBed.configureTestingModule({
      imports: [AdminHomeComponent],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            getCurrentRoles: () => roles,
            hasRole: (role: Role) => roles.includes(role),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(AdminHomeComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function renderedPanels(root: HTMLElement): (string | null)[] {
    return Array.from(root.querySelectorAll('[data-panel]')).map((panel) =>
      panel.getAttribute('data-panel'),
    );
  }

  it('renders only the Admin summary for Admin', () => {
    const root = render(['admin']);
    expect(renderedPanels(root)).toEqual(['admin']);
    const text = root.textContent ?? '';
    expect(text).toContain('Unpaid invoices');
    expect(text).toContain('Open inquiries');
  });

  it('renders only the Accounting panel for Accounting', () => {
    const root = render(['accounting']);
    expect(renderedPanels(root)).toEqual(['accounting']);
    expect(root.textContent).toContain('Open quotes');
  });

  it('renders only the pending Reviews panel for Content Writer', () => {
    const root = render(['content_writer']);
    expect(renderedPanels(root)).toEqual(['content_writer']);
    expect(root.textContent).toContain('Karabo Molefe');
  });

  it('renders Accounting then Content Writer panels for a Staff Account holding both Roles', () => {
    const root = render(['content_writer', 'accounting']);
    expect(renderedPanels(root)).toEqual(['accounting', 'content_writer']);
  });

  it('renders no panels for a Staff Account with no Role', () => {
    const root = render([]);
    expect(renderedPanels(root)).toEqual([]);
  });

  it('links each panel through to its sections', () => {
    const root = render(['admin', 'accounting', 'content_writer']);
    const hrefs = Array.from(root.querySelectorAll('a')).map((link) => link.getAttribute('href'));
    expect(hrefs).toContain('/admin/bookings');
    expect(hrefs).toContain('/admin/inquiries');
    expect(hrefs).toContain('/admin/invoices');
    expect(hrefs).toContain('/admin/quotes');
    expect(hrefs).toContain('/admin/reviews');
  });
});

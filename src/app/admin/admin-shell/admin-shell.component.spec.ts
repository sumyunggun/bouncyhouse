import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AdminShellComponent } from './admin-shell.component';
import { AuthService } from '../../core/auth.service';

describe('AdminShellComponent', () => {
  let component: AdminShellComponent;
  let fixture: ComponentFixture<AdminShellComponent>;

  function configure(roles: string[]) {
    TestBed.configureTestingModule({
      imports: [AdminShellComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { hasRole: (role: string) => roles.includes(role) } },
      ],
    });

    fixture = TestBed.createComponent(AdminShellComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  it('should create', () => {
    configure(['admin']);
    expect(component).toBeTruthy();
  });

  it('shows every admin-only section for an Admin Role', () => {
    configure(['admin']);
    const labels = component.visibleSections.map((section) => section.label);
    expect(labels).toContain('Staff');
    expect(labels).toContain('Quotes');
    expect(labels).toContain('Content');
  });

  it('hides Admin-only sections for a Content Writer Role', () => {
    configure(['content_writer']);
    const labels = component.visibleSections.map((section) => section.label);
    expect(labels).not.toContain('Staff');
    expect(labels).not.toContain('Quotes');
    expect(labels).toContain('Content');
    expect(labels).toContain('Reviews');
  });

  it('hides Admin-only and Content Writer sections for an Accounting Role', () => {
    configure(['accounting']);
    const labels = component.visibleSections.map((section) => section.label);
    expect(labels).not.toContain('Staff');
    expect(labels).not.toContain('Content');
    expect(labels).toContain('Quotes');
    expect(labels).toContain('Invoices');
  });

  for (const role of ['admin', 'content_writer', 'accounting']) {
    it(`shows a Home link to /admin for the ${role} Role`, () => {
      configure([role]);
      const links = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('nav a'));
      const home = links.find((link) => link.textContent?.trim() === 'Home');
      expect(home?.getAttribute('href')).toBe('/admin');
    });
  }
});

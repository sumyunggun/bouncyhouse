import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { AdminShellComponent } from './admin-shell.component';
import { ALL_ROLES, AuthService, ROLE_REFRESH_MIN_INTERVAL_MS, Role } from '../../core/auth.service';
import { FakeStaffAccount, FakeSupabase } from '../../core/testing/fake-supabase';

describe('AdminShellComponent', () => {
  let component: AdminShellComponent;
  let fixture: ComponentFixture<AdminShellComponent>;

  let supabase: FakeSupabase;

  async function configure(roles: Role[]) {
    supabase = FakeSupabase.signedInWith(roles);
    TestBed.configureTestingModule({
      imports: [AdminShellComponent],
      providers: [provideRouter([]), supabase.provider()],
    });
    await TestBed.inject(AuthService).whenReady();

    fixture = TestBed.createComponent(AdminShellComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  it('should create', async () => {
    await configure(['admin']);
    expect(component).toBeTruthy();
  });

  it('shows every admin-only section for an Admin Role', async () => {
    await configure(['admin']);
    const labels = component.visibleSections().map((section) => section.label);
    expect(labels).toContain('Staff');
    expect(labels).toContain('Quotes');
    expect(labels).toContain('Content');
  });

  it('hides Admin-only sections for a Content Writer Role', async () => {
    await configure(['content_writer']);
    const labels = component.visibleSections().map((section) => section.label);
    expect(labels).not.toContain('Staff');
    expect(labels).not.toContain('Quotes');
    expect(labels).toContain('Content');
    expect(labels).toContain('Reviews');
  });

  it('hides Admin-only and Content Writer sections for an Accounting Role', async () => {
    await configure(['accounting']);
    const labels = component.visibleSections().map((section) => section.label);
    expect(labels).not.toContain('Staff');
    expect(labels).not.toContain('Content');
    expect(labels).toContain('Quotes');
    expect(labels).toContain('Invoices');
    expect(labels).toContain('Bookings');
    expect(labels).not.toContain('Inquiries');
  });

  for (const roles of [['admin'], ['content_writer'], ['accounting'], ['content_writer', 'accounting']] as Role[][]) {
    it(`shows My notifications in the nav for ${roles.join(' + ')}`, async () => {
      await configure(roles);
      const links = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('nav a'));
      expect(links.map((link) => link.textContent?.trim())).toContain('My notifications');
    });
  }

  it('shows the Events Log only to an Admin', async () => {
    await configure(['admin']);
    expect(component.visibleSections().map((section) => section.label)).toContain('Events Log');
  });

  for (const roles of [['content_writer'], ['accounting'], ['content_writer', 'accounting']] as Role[][]) {
    it(`leaves the Events Log out of the nav for ${roles.join(' + ')}`, async () => {
      await configure(roles);
      const links = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('nav a'));
      expect(links.map((link) => link.textContent?.trim())).not.toContain('Events Log');
    });
  }

  it('shows Promotions only to an Admin', async () => {
    await configure(['admin']);
    expect(component.visibleSections().map((section) => section.label)).toContain('Promotions');
  });

  for (const roles of [['content_writer'], ['accounting'], ['content_writer', 'accounting']] as Role[][]) {
    it(`leaves Promotions out of the nav for ${roles.join(' + ')}`, async () => {
      await configure(roles);
      const links = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('nav a'));
      expect(links.map((link) => link.textContent?.trim())).not.toContain('Promotions');
    });
  }

  for (const role of ALL_ROLES) {
    it(`shows a Home link to /admin for the ${role} Role`, async () => {
      await configure([role]);
      const links = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('nav a'));
      const home = links.find((link) => link.textContent?.trim() === 'Home');
      expect(home?.getAttribute('href')).toBe('/admin');
    });
  }

  it('signs out, clearing the Roles, and returns to the sign-in page', async () => {
    await configure(['admin']);
    const router = TestBed.inject(Router);
    const navigate = spyOn(router, 'navigateByUrl').and.resolveTo(true);
    const button = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    ).find((candidate) => candidate.textContent?.trim() === 'Sign out');
    expect(button).toBeDefined();

    button?.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(supabase.session).toBeNull();
    expect(TestBed.inject(AuthService).roles()).toEqual([]);
    expect(navigate).toHaveBeenCalledWith('/admin/sign-in');
  });

  it('returns to the sign-in page when the session ends while the shell is open', async () => {
    await configure(['admin']);
    const navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);

    supabase.expireSession();
    fixture.detectChanges();

    expect(navigate).toHaveBeenCalledWith('/admin/sign-in');
  });

  describe('when Roles change while the shell is open', () => {
    async function openWith(acct: FakeStaffAccount) {
      supabase = new FakeSupabase([acct]).signInAs(acct.email);
      TestBed.configureTestingModule({
        imports: [AdminShellComponent],
        providers: [
          provideRouter([{ path: '**', component: AdminShellComponent }]),
          supabase.provider(),
          { provide: ROLE_REFRESH_MIN_INTERVAL_MS, useValue: 0 },
        ],
      });
      const auth = TestBed.inject(AuthService);
      await auth.whenReady();
      fixture = TestBed.createComponent(AdminShellComponent);
      fixture.detectChanges();
      return auth;
    }

    const navLabels = () =>
      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('nav li a')).map((a) =>
        a.textContent?.trim(),
      );

    it('removes a revoked Role’s sections from the nav', async () => {
      const acct: FakeStaffAccount = { id: 'u1', email: 'a@example.com', password: 'x', roles: ['admin', 'accounting'] };
      const auth = await openWith(acct);
      expect(navLabels()).toContain('Staff');
      acct.roles = ['accounting'];
      await auth.refreshRoles();
      fixture.detectChanges();
      expect(navLabels()).not.toContain('Staff');
      expect(navLabels()).toContain('Quotes');
    });

    it('adds a granted Role’s sections to the nav', async () => {
      const acct: FakeStaffAccount = { id: 'u1', email: 'a@example.com', password: 'x', roles: ['accounting'] };
      const auth = await openWith(acct);
      acct.roles = ['accounting', 'content_writer'];
      await auth.refreshRoles();
      fixture.detectChanges();
      expect(navLabels()).toContain('Content');
    });

    it('sends the person to no-access when every Role is revoked', async () => {
      const acct: FakeStaffAccount = { id: 'u1', email: 'a@example.com', password: 'x', roles: ['admin'] };
      const auth = await openWith(acct);
      acct.roles = [];
      await auth.refreshRoles();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(TestBed.inject(Router).url).toBe('/admin/no-access');
    });

    it('moves the person off a section whose Role was revoked', async () => {
      const acct: FakeStaffAccount = { id: 'u1', email: 'a@example.com', password: 'x', roles: ['admin', 'accounting'] };
      const auth = await openWith(acct);
      await TestBed.inject(Router).navigateByUrl('/admin/staff');
      acct.roles = ['accounting'];
      await auth.refreshRoles();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(TestBed.inject(Router).url).toBe('/admin');
    });
  });
});

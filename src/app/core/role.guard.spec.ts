import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, CanActivateFn, Router, RouterStateSnapshot, UrlTree } from '@angular/router';

import { noStaffAccessGuard, refreshRolesGuard, roleGuard } from './role.guard';
import { AuthService, ROLE_REFRESH_MIN_INTERVAL_MS, Role } from './auth.service';
import { FakeStaffAccount, FakeSupabase } from './testing/fake-supabase';

describe('roleGuard', () => {
  async function decide(
    supabase: FakeSupabase,
    url: string,
    guard: CanActivateFn = roleGuard,
  ): Promise<string | true> {
    TestBed.configureTestingModule({ providers: [supabase.provider()] });
    const result = await TestBed.runInInjectionContext(() =>
      guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
    );
    return result instanceof UrlTree ? TestBed.inject(Router).serializeUrl(result) : (result as true);
  }

  it('sends a signed-out visitor to sign-in, carrying the URL they asked for', async () => {
    expect(await decide(new FakeSupabase(), '/admin/quotes?status=open')).toBe(
      '/admin/sign-in?returnUrl=%2Fadmin%2Fquotes%3Fstatus%3Dopen',
    );
  });

  it('sends a signed-in user with no staff Role to the no-access page', async () => {
    expect(await decide(FakeSupabase.signedInWith([]), '/admin')).toBe('/admin/no-access');
  });

  it('lets a Staff Account with a Role in, once its session has loaded', async () => {
    expect(await decide(FakeSupabase.signedInWith(['accounting']), '/admin')).toBe(true);
  });

  describe('on the no-access page', () => {
    it('shows it to a signed-in user with no staff Role', async () => {
      expect(await decide(FakeSupabase.signedInWith([]), '/admin/no-access', noStaffAccessGuard)).toBe(
        true,
      );
    });

    it('sends a signed-out visitor to sign-in instead', async () => {
      expect(await decide(new FakeSupabase(), '/admin/no-access', noStaffAccessGuard)).toBe(
        '/admin/sign-in',
      );
    });

    it('sends a Staff Account with a Role to the admin Home instead', async () => {
      expect(
        await decide(FakeSupabase.signedInWith(['admin']), '/admin/no-access', noStaffAccessGuard),
      ).toBe('/admin');
    });
  });

  describe('refreshRolesGuard', () => {
    const account = (roles: Role[]): FakeStaffAccount => ({
      id: 'u-staff',
      email: 'staff@example.com',
      password: 'right-pass',
      roles,
    });

    function setup(acct: FakeStaffAccount) {
      const supabase = new FakeSupabase([acct]).signInAs(acct.email);
      TestBed.configureTestingModule({
        providers: [supabase.provider(), { provide: ROLE_REFRESH_MIN_INTERVAL_MS, useValue: 0 }],
      });
      return supabase;
    }

    async function navigate(): Promise<string | true> {
      const result = await TestBed.runInInjectionContext(() =>
        refreshRolesGuard({} as ActivatedRouteSnapshot, { url: '/admin/staff' } as RouterStateSnapshot),
      );
      return result instanceof UrlTree ? TestBed.inject(Router).serializeUrl(result) : (result as true);
    }

    it('lets a navigation through and reads the Roles once', async () => {
      const supabase = setup(account(['admin']));
      await TestBed.inject(AuthService).whenReady();
      const before = supabase.rolesQueryCount;
      expect(await navigate()).toBe(true);
      expect(supabase.rolesQueryCount - before).toBe(1);
    });

    it('sends the account to no-access when its last Role was revoked', async () => {
      const acct = account(['admin']);
      setup(acct);
      await TestBed.inject(AuthService).whenReady();
      acct.roles = [];
      expect(await navigate()).toBe('/admin/no-access');
    });

    it('lets the navigation through when the read fails', async () => {
      const supabase = setup(account(['admin']));
      await TestBed.inject(AuthService).whenReady();
      supabase.rolesQueryFails = true;
      expect(await navigate()).toBe(true);
    });
  });
});

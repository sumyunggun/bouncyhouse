import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, CanActivateFn, Router, RouterStateSnapshot, UrlTree } from '@angular/router';

import { noStaffAccessGuard, roleGuard } from './role.guard';
import { FakeSupabase } from './testing/fake-supabase';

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
});

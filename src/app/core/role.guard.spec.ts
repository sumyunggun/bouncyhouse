import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';

import { roleGuard } from './role.guard';
import { FakeSupabase } from './testing/fake-supabase';

describe('roleGuard', () => {
  async function decide(supabase: FakeSupabase, url: string): Promise<string | true> {
    TestBed.configureTestingModule({ providers: [supabase.provider()] });
    const result = await TestBed.runInInjectionContext(() =>
      roleGuard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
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
});

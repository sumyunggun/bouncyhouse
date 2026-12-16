import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';

import { sectionRoleGuard } from './section-role.guard';
import { Role } from '../core/auth.service';
import { FakeSupabase } from '../core/testing/fake-supabase';

describe('sectionRoleGuard', () => {
  async function runGuard(allowedRoles: Role[], staffRoles: Role[]): Promise<string | true> {
    TestBed.configureTestingModule({ providers: [FakeSupabase.signedInWith(staffRoles).provider()] });
    const guard = sectionRoleGuard(allowedRoles);
    const result = await TestBed.runInInjectionContext(() =>
      guard({} as ActivatedRouteSnapshot, { url: '/admin/staff' } as RouterStateSnapshot),
    );
    return result instanceof UrlTree ? TestBed.inject(Router).serializeUrl(result) : (result as true);
  }

  it('allows navigation when the Staff Account holds one of the allowed Roles, once Roles have loaded', async () => {
    expect(await runGuard(['admin'], ['admin'])).toBe(true);
  });

  it('redirects to the admin Home when the current Role cannot access this section', async () => {
    // content_writer can't see Staff (admin-only); Home is open to every staff Role.
    expect(await runGuard(['admin'], ['content_writer'])).toBe('/admin');
  });

  it('redirects an Accounting Role away from a Content Writer section to the admin Home', async () => {
    expect(await runGuard(['admin', 'content_writer'], ['accounting'])).toBe('/admin');
  });

  it('redirects a user with no staff Role to the admin Home, where roleGuard turns them away', async () => {
    expect(await runGuard(['admin'], [])).toBe('/admin');
  });
});

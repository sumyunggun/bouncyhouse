import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { sectionRoleGuard } from './section-role.guard';
import { AuthService } from '../core/auth.service';
import { routes } from '../app.routes';

describe('sectionRoleGuard', () => {
  let router: Router;

  function authServiceWithRoles(roles: string[]): Partial<AuthService> {
    return {
      hasRole: (role) => roles.includes(role),
    };
  }

  function runGuard(allowedRoles: ('admin' | 'content_writer' | 'accounting')[], staffRoles: string[]) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: AuthService, useValue: authServiceWithRoles(staffRoles) },
      ],
    });
    router = TestBed.inject(Router);
    const guard = sectionRoleGuard(allowedRoles);
    return TestBed.runInInjectionContext(() =>
      guard({} as never, { url: '/admin/staff' } as never),
    );
  }

  it('allows navigation when the Staff Account holds one of the allowed Roles', () => {
    const result = runGuard(['admin'], ['admin']);
    expect(result).toBe(true);
  });

  it('redirects to the first accessible section when the current Role cannot access this one', () => {
    // content_writer can't see Staff (admin-only) but can see Content.
    const result = runGuard(['admin'], ['content_writer']);
    expect(result).not.toBe(true);
    const tree = router.serializeUrl(result as ReturnType<Router['createUrlTree']>);
    expect(tree).toBe('/admin/content');
  });

  it('redirects to / when the current Role(s) cannot access any admin section', () => {
    const result = runGuard(['admin'], []);
    expect(result).not.toBe(true);
    const tree = router.serializeUrl(result as ReturnType<Router['createUrlTree']>);
    expect(tree).toBe('/');
  });
});

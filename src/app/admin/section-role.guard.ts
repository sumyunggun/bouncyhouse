import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService, Role } from '../core/auth.service';
import { ADMIN_HOME_PATH } from '../core/staff-paths';

// Per-section route guard factory (docs/spec.md §4): gates an individual
// admin section behind the Role(s) allowed to see it, so direct URL
// navigation (e.g. a Content Writer typing /admin/staff) is redirected
// away rather than only hidden from nav. This is UX, not security — real
// enforcement is Supabase RLS on the data itself; both layers required.
//
// Anyone without an allowed Role lands on the admin Home (/admin), which
// every staff Role can see; its roleGuard sends signed-out visitors and
// users with no staff Role on to sign-in or the no-access page.
export function sectionRoleGuard(allowedRoles: readonly Role[]): CanActivateFn {
  return async () => {
    const authService = inject(AuthService);
    const router = inject(Router);

    await authService.whenReady();

    return allowedRoles.some((role) => authService.hasRole(role))
      ? true
      : router.createUrlTree([ADMIN_HOME_PATH]);
  };
}

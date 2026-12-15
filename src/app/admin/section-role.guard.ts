import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { ALL_ROLES, AuthService, Role } from '../core/auth.service';

// Per-section route guard factory (docs/spec.md §4): gates an individual
// admin section behind the Role(s) allowed to see it, so direct URL
// navigation (e.g. a Content Writer typing /admin/staff) is redirected
// away rather than only hidden from nav. This is UX, not security — real
// enforcement is Supabase RLS on the data itself; both layers required.
//
// An out-of-role URL lands on the admin Home (/admin), which every staff
// Role can see. A Staff Account with no staff Role at all goes to '/',
// matching the top-level roleGuard (src/app/core/role.guard.ts).
export function sectionRoleGuard(allowedRoles: readonly Role[]): CanActivateFn {
  return () => {
    const authService = inject(AuthService);
    const router = inject(Router);

    if (allowedRoles.some((role) => authService.hasRole(role))) {
      return true;
    }

    const isStaff = ALL_ROLES.some((role) => authService.hasRole(role));
    return router.createUrlTree(isStaff ? ['/admin'] : ['/']);
  };
}

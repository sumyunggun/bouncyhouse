import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService, Role } from './auth.service';
import { ADMIN_SECTIONS } from '../admin/admin-sections';

// Per-section route guard factory (docs/spec.md §4): gates an individual
// admin section behind the Role(s) allowed to see it, so direct URL
// navigation (e.g. a Content Writer typing /admin/staff) is redirected
// away rather than only hidden from nav. This is UX, not security — real
// enforcement is Supabase RLS on the data itself; both layers required.
//
// Unlike the top-level roleGuard (src/app/core/role.guard.ts), which
// redirects a Staff Account with no Role at all to '/', this redirects to
// the first ADMIN_SECTIONS entry the current Role(s) *can* access — a
// Staff Account that lacks one section still has others, so bouncing it
// all the way out of /admin would be the wrong UX.
export function sectionRoleGuard(allowedRoles: readonly Role[]): CanActivateFn {
  return () => {
    const authService = inject(AuthService);
    const router = inject(Router);

    if (allowedRoles.some((role) => authService.hasRole(role))) {
      return true;
    }

    const firstAccessible = ADMIN_SECTIONS.find((section) =>
      section.roles.some((role) => authService.hasRole(role)),
    );

    return router.createUrlTree(
      firstAccessible ? ['/admin', firstAccessible.path] : ['/'],
    );
  };
}

import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { ALL_ROLES, AuthService } from './auth.service';

// Route guard for /admin (docs/spec.md §4): checks the Staff Account's
// Role via AuthService and redirects away if it doesn't have access.
// This is UX only, not security — actual enforcement is Supabase RLS on
// the data itself (see docs/spec.md §2); both layers are required.
//
// AuthService.getCurrentRoles() is a hardcoded stub for now (see its
// TODO) — this guard's structure is real, the role it checks is not yet.
export const roleGuard: CanActivateFn = () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  // Any Staff Role gets into the shared admin shell; individual sections
  // hide/show per Role inside it (docs/spec.md §4) — not modeled yet in
  // this phase's routing stub. ALL_ROLES is the canonical role list
  // (defined once in auth.service.ts) so this can't drift from it.
  const hasAccess = ALL_ROLES.some((role) => authService.hasRole(role));

  return hasAccess ? true : router.createUrlTree(['/']);
};

import { inject } from '@angular/core';
import { CanActivateChildFn, CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { ADMIN_HOME_PATH, NO_STAFF_ACCESS_PATH, STAFF_SIGN_IN_PATH } from './staff-paths';

// Route guard for the admin shell (docs/spec.md §4). Waits for the session
// and Roles to load, then sends a signed-out visitor to sign-in (carrying
// the URL they asked for) and a signed-in user with no staff Role to the
// no-access page. Any staff Role gets into the shell; each section has its
// own sectionRoleGuard. This is UX only, not security — actual enforcement
// is Supabase RLS on the data itself (docs/spec.md §2); both are required.
export const roleGuard: CanActivateFn = async (_route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);

  await authService.whenReady();

  if (!authService.signedIn()) {
    return router.createUrlTree([STAFF_SIGN_IN_PATH], { queryParams: { returnUrl: state.url } });
  }
  if (authService.roles().length === 0) {
    return router.createUrlTree([NO_STAFF_ACCESS_PATH]);
  }
  return true;
};

// Guard for the no-access page itself: it is only true for a signed-in
// user with no staff Role, so anyone else is sent where they belong.
export const noStaffAccessGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  await authService.whenReady();

  if (!authService.signedIn()) {
    return router.createUrlTree([STAFF_SIGN_IN_PATH]);
  }
  return authService.roles().length === 0 ? true : router.createUrlTree([ADMIN_HOME_PATH]);
};

// Runs before each navigation between admin pages: re-reads the signed-in
// Staff Account's Roles (throttled, see AuthService.refreshRoles) so a
// revoked Role stops opening its section, and sends an account left with
// no staff Role to the no-access page. The section guards that follow see
// the fresh Roles. A failed read leaves the current Roles in place.
export const refreshRolesGuard: CanActivateChildFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  await authService.refreshRoles();

  if (!authService.signedIn()) {
    return router.createUrlTree([STAFF_SIGN_IN_PATH]);
  }
  return authService.roles().length === 0 ? router.createUrlTree([NO_STAFF_ACCESS_PATH]) : true;
};

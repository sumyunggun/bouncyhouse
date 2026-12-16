import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { NO_STAFF_ACCESS_PATH, STAFF_SIGN_IN_PATH } from './staff-paths';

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

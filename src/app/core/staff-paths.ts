// URLs of the staff pages that sit outside the Role-guarded admin shell.
// The admin routes (src/app/admin/admin.routes.ts) mount them at these
// paths; core code refers to them by URL so it never imports admin code.
export const ADMIN_HOME_PATH = '/admin';
export const STAFF_SIGN_IN_PATH = '/admin/sign-in';
export const NO_STAFF_ACCESS_PATH = '/admin/no-access';

const PLACEHOLDER_ORIGIN = 'https://origin.invalid';

// First two path segments as the router matches them (matrix parameters
// and empty segments dropped), e.g. '/admin/sign-in;x=1/' -> admin, sign-in.
function routeSegments(pathname: string): string[] {
  return pathname
    .split('/')
    .map((segment) => segment.split(';')[0])
    .filter(Boolean)
    .slice(0, 2);
}

const OUTSIDE_SHELL = [STAFF_SIGN_IN_PATH, NO_STAFF_ACCESS_PATH].map((path) =>
  routeSegments(path).join('/'),
);

// The `returnUrl` a signed-out visitor carries to the sign-in page, checked
// before it is followed: only a same-origin path inside the admin area is
// kept (never another site, a storefront page, or the sign-in and
// no-access pages themselves); anything else falls back to the admin Home.
export function safeAdminReturnUrl(value: string | null | undefined): string {
  if (!value?.startsWith('/') || value.includes('\\')) {
    return ADMIN_HOME_PATH;
  }
  const url = new URL(value, PLACEHOLDER_ORIGIN);
  const segments = routeSegments(url.pathname);
  const inAdmin = segments[0] === routeSegments(ADMIN_HOME_PATH)[0];
  if (url.origin !== PLACEHOLDER_ORIGIN || !inAdmin || OUTSIDE_SHELL.includes(segments.join('/'))) {
    return ADMIN_HOME_PATH;
  }
  return url.pathname + url.search + url.hash;
}

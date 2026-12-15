import { Role } from '../../core/auth.service';

// Admin home panels (docs/spec.md §4: the home screen adapts per Role).
// Each Role has one panel; a Staff Account with several Roles sees each of
// their panels once, always in this order.
export type HomePanel = Role;

export const HOME_PANEL_ORDER: readonly HomePanel[] = ['admin', 'accounting', 'content_writer'];

export function panelsForRoles(roles: readonly Role[]): HomePanel[] {
  return HOME_PANEL_ORDER.filter((panel) => roles.includes(panel));
}

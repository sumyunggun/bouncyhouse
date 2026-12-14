import { Injectable } from '@angular/core';

// Role — one of the three permission sets a Staff Account can hold
// (see GLOSSARY.md "Role"). Mirrors db/schema/staff.ts's `role` pgEnum.
// ALL_ROLES is the single source of truth for the full set — derive from
// it (e.g. in role.guard.ts) instead of re-listing roles elsewhere.
export const ALL_ROLES = ['admin', 'content_writer', 'accounting'] as const;
export type Role = (typeof ALL_ROLES)[number];

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  // TODO: this is a hardcoded stub. Real Role checks depend on Supabase
  // Auth (staff_accounts/staff_roles, see db/schema/staff.ts), which this
  // phase does not wire up. Replace with a call into the Supabase client
  // once auth is integrated — do not treat this as a real permission check.
  getCurrentRoles(): Role[] {
    return ['admin'];
  }

  hasRole(role: Role): boolean {
    return this.getCurrentRoles().includes(role);
  }
}

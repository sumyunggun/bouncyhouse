import { ALL_ROLES, Role } from '../core/auth.service';

// Single source of truth for admin sections: path, nav label, and which
// Role(s) grant access (docs/spec.md §4 — hidden entirely for out-of-role
// sections, not disabled). Both the admin shell's nav (filters by
// AuthService.hasRole) and each section's route guard
// (admin/section-role.guard.ts) read from this list, so they can't drift
// apart from each other.
export interface AdminSection {
  path: string;
  label: string;
  roles: readonly Role[];
}

export const ADMIN_SECTIONS: readonly AdminSection[] = [
  { path: 'bookings', label: 'Bookings', roles: ['admin', 'accounting'] },
  { path: 'inventory', label: 'Inventory', roles: ['admin'] },
  { path: 'promotions', label: 'Promotions', roles: ['admin'] },
  { path: 'inquiries', label: 'Inquiries', roles: ['admin'] },
  { path: 'staff', label: 'Staff', roles: ['admin'] },
  { path: 'settings', label: 'Settings', roles: ['admin'] },
  { path: 'events-log', label: 'Events Log', roles: ['admin'] },
  { path: 'content', label: 'Content', roles: ['admin', 'content_writer'] },
  { path: 'reviews', label: 'Reviews', roles: ['admin', 'content_writer'] },
  { path: 'quotes', label: 'Quotes', roles: ['admin', 'accounting'] },
  { path: 'invoices', label: 'Invoices', roles: ['admin', 'accounting'] },
  // Every Staff Account manages its own notifications, whatever its Role.
  { path: 'notifications', label: 'My notifications', roles: ALL_ROLES },
] as const;

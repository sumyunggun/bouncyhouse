import { sql, type SQL } from 'drizzle-orm';
import { pgPolicy, type PgPolicy } from 'drizzle-orm/pg-core';
import { anonRole, authenticatedRole } from 'drizzle-orm/supabase';
import type { role } from './staff';

// Row-level security building blocks (docs/spec.md §2). Every table enables
// RLS; with RLS on, any action no policy allows is denied.
//
// Public visitors use the `anon` role. Signed-in users use `authenticated`
// and get the same public access, plus whatever their staff_roles grant.
// Role checks go through public.has_role() (drizzle/0011, built on
// held_roles()), a SECURITY DEFINER function, so policies never query
// staff_roles directly.

export type StaffRole = (typeof role.enumValues)[number];

export const publicRoles = [anonRole, authenticatedRole];

export function hasRole(r: StaffRole): SQL {
  return sql.raw(`(select public.has_role('${r}'))`);
}

// Rows that have not been deactivated. A deactivated row is hidden from the
// public and from every Role except those that manage its table.
export function active(table: string): SQL {
  return sql.raw(`"${table}"."is_active"`);
}

// Holders of Role r, on the table's active rows only.
export function hasRoleOnActive(table: string, r: StaffRole): SQL {
  return sql`${hasRole(r)} and ${active(table)}`;
}

// Full read/write on the table for holders of Role r, the Role that manages
// it: they see every row, inactive ones included, and may deactivate and
// reactivate. Admin manages every table; Content Writer manages content;
// Accounting manages quotes, invoices and receipts. Other Roles get
// roleSelect or a table-specific policy, limited to active rows.
export function roleAll(table: string, r: StaffRole): PgPolicy {
  return pgPolicy(`${table}_${r}_all`, {
    for: 'all',
    to: authenticatedRole,
    using: hasRole(r),
    withCheck: hasRole(r),
  });
}

// Read-only access to the table's active rows for holders of Role r.
export function roleSelect(table: string, r: StaffRole): PgPolicy {
  return pgPolicy(`${table}_${r}_select`, {
    for: 'select',
    to: authenticatedRole,
    using: hasRoleOnActive(table, r),
  });
}

// Anyone (anon or signed in) may read every active row, or only the active
// rows that also pass `where`.
export function publicSelect(table: string, where?: SQL): PgPolicy {
  return pgPolicy(`${table}_public_select`, {
    for: 'select',
    to: publicRoles,
    using: where ? sql`${active(table)} and ${where}` : active(table),
  });
}

// Anyone (anon or signed in) may insert active rows that pass withCheck; no
// select, update or delete.
export function publicInsert(table: string, withCheck?: SQL): PgPolicy {
  return pgPolicy(`${table}_public_insert`, {
    for: 'insert',
    to: publicRoles,
    withCheck: withCheck ? sql`${withCheck} and ${active(table)}` : active(table),
  });
}

// True only while submit_booking() (drizzle/0015) is running: it sets this,
// local to its own transaction, before either insert. The public insert
// policies on bookings and booking_items require it, so a Booking and its
// items can only be created by going through submit_booking() — which
// stays SECURITY INVOKER, so the insert still runs, and is still checked,
// under the caller's own role and rights. Nothing grants the public roles
// a way to set this other than calling submit_booking() itself; direct SQL
// access (this test suite, a service-role script) could set it by hand,
// but the public API surface (PostgREST) exposes no way to.
export function submittingBooking(): SQL {
  return sql.raw(`coalesce(current_setting('app.submitting_booking', true), '') = 'on'`);
}

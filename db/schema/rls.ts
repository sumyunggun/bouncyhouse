import { sql, type SQL } from 'drizzle-orm';
import { pgPolicy, type PgPolicy } from 'drizzle-orm/pg-core';
import { anonRole, authenticatedRole } from 'drizzle-orm/supabase';
import type { role } from './staff';

// Row-level security building blocks (docs/spec.md §2). Every table enables
// RLS; with RLS on, any action no policy allows is denied.
//
// Public visitors use the `anon` role. Signed-in users use `authenticated`
// and get the same public access, plus whatever their staff_roles grant.
// Role checks go through public.has_role() (drizzle/0001_rls_functions.sql),
// a SECURITY DEFINER function, so policies never query staff_roles directly.

export type StaffRole = (typeof role.enumValues)[number];

export const publicRoles = [anonRole, authenticatedRole];

export function hasRole(r: StaffRole): SQL {
  return sql.raw(`(select public.has_role('${r}'))`);
}

// Full read/write on the table for holders of Role r.
export function roleAll(table: string, r: StaffRole): PgPolicy {
  return pgPolicy(`${table}_${r}_all`, {
    for: 'all',
    to: authenticatedRole,
    using: hasRole(r),
    withCheck: hasRole(r),
  });
}

// Read-only access to the table for holders of Role r.
export function roleSelect(table: string, r: StaffRole): PgPolicy {
  return pgPolicy(`${table}_${r}_select`, {
    for: 'select',
    to: authenticatedRole,
    using: hasRole(r),
  });
}

// Anyone (anon or signed in) may read every row.
export function publicSelect(table: string): PgPolicy {
  return pgPolicy(`${table}_public_select`, {
    for: 'select',
    to: publicRoles,
    using: sql`true`,
  });
}

// Anyone (anon or signed in) may insert rows that pass withCheck; no
// select, update or delete.
export function publicInsert(table: string, withCheck: SQL = sql`true`): PgPolicy {
  return pgPolicy(`${table}_public_insert`, {
    for: 'insert',
    to: publicRoles,
    withCheck,
  });
}

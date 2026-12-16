import { pgEnum, pgPolicy, pgTable, text, uuid, primaryKey } from 'drizzle-orm/pg-core';
import { authenticatedRole, authUid } from 'drizzle-orm/supabase';
import { sql } from 'drizzle-orm';
import { audited } from './audit';
import { active, roleAll } from './rls';

// Role — one of three permission sets: Admin, Content Writer, Accounting.
export const role = pgEnum('role', ['admin', 'content_writer', 'accounting']);

// Staff Account — a login identity for bouncyhouse's internal team.
// id mirrors the Supabase Auth user id (auth.users.id) — no default here,
// the row is created alongside the auth user, not generated independently.
// A signed-in user may read their own row while it is active; only Admin
// manages staff.
export const staffAccounts = pgTable(
  'staff_accounts',
  {
    id: uuid('id').primaryKey(),
    email: text('email').notNull(),
    displayName: text('display_name'),
    ...audited(),
  },
  (table) => [
    pgPolicy('staff_accounts_self_select', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${table.id} = ${authUid} and ${active('staff_accounts')}`,
    }),
    roleAll('staff_accounts', 'admin'),
  ],
).enableRLS();

// staff_roles — join table: a Staff Account can hold more than one Role.
// A signed-in user may read their own active rows (the app needs its Roles)
// while their Staff Account is active.
export const staffRoles = pgTable(
  'staff_roles',
  {
    staffAccountId: uuid('staff_account_id')
      .notNull()
      .references(() => staffAccounts.id),
    role: role('role').notNull(),
    ...audited(),
  },
  (table) => [
    primaryKey({ columns: [table.staffAccountId, table.role] }),
    pgPolicy('staff_roles_self_select', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${table.staffAccountId} = ${authUid} and ${active('staff_roles')} and exists (select 1 from "public"."staff_accounts" as sa where sa."id" = ${table.staffAccountId} and sa."is_active")`,
    }),
    roleAll('staff_roles', 'admin'),
  ],
).enableRLS();

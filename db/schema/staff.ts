import { pgEnum, pgPolicy, pgTable, text, uuid, primaryKey } from 'drizzle-orm/pg-core';
import { authenticatedRole, authUid } from 'drizzle-orm/supabase';
import { sql } from 'drizzle-orm';
import { roleAll } from './rls';

// Role — one of three permission sets: Admin, Content Writer, Accounting.
export const role = pgEnum('role', ['admin', 'content_writer', 'accounting']);

// Staff Account — a login identity for bouncyhouse's internal team.
// id mirrors the Supabase Auth user id (auth.users.id) — no default here,
// the row is created alongside the auth user, not generated independently.
// A signed-in user may read their own row; only Admin manages staff.
export const staffAccounts = pgTable(
  'staff_accounts',
  {
    id: uuid('id').primaryKey(),
    email: text('email').notNull(),
    displayName: text('display_name'),
  },
  (table) => [
    pgPolicy('staff_accounts_self_select', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${table.id} = ${authUid}`,
    }),
    roleAll('staff_accounts', 'admin'),
  ],
).enableRLS();

// staff_roles — join table: a Staff Account can hold more than one Role.
// A signed-in user may read their own rows (the app needs its Roles).
export const staffRoles = pgTable(
  'staff_roles',
  {
    staffAccountId: uuid('staff_account_id')
      .notNull()
      .references(() => staffAccounts.id),
    role: role('role').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.staffAccountId, table.role] }),
    pgPolicy('staff_roles_self_select', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${table.staffAccountId} = ${authUid}`,
    }),
    roleAll('staff_roles', 'admin'),
  ],
).enableRLS();

import { boolean, pgEnum, pgPolicy, pgTable, text, uuid, primaryKey } from 'drizzle-orm/pg-core';
import { authenticatedRole, authUid } from 'drizzle-orm/supabase';
import { sql } from 'drizzle-orm';
import { audited } from './audit';
import { active, roleAll, roleSelect } from './rls';

// Role — one of three permission sets: Admin, Content Writer, Accounting.
// The enum is the set of Roles the RLS policies can name (has_role()).
export const role = pgEnum('role', ['admin', 'content_writer', 'accounting']);

// Roles — the list of Roles with a display name and a plain-language
// description of what each can see and do. The rows are reference data
// seeded by drizzle/0009_roles_seed_and_rules.sql. What each Role may
// access is decided by the RLS policies, never by these rows; a test fails
// if the list and the Roles the policies use drift apart. A Staff Account
// may only be given an active Role, and deactivating a Role revokes it from
// everyone holding it until it is reactivated (drizzle/0011). The admin
// Role cannot be deactivated. Every Role reads the active Roles; only Admin
// manages them.
export const roles = pgTable(
  'roles',
  {
    key: role('key').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    ...audited(),
  },
  () => [
    roleAll('roles', 'admin'),
    roleSelect('roles', 'content_writer'),
    roleSelect('roles', 'accounting'),
  ],
).enableRLS();

// Staff Account — a login identity for bouncyhouse's internal team.
// id mirrors the Supabase Auth user id (auth.users.id) — no default here,
// the row is created alongside the auth user, not generated independently.
// A signed-in user may read their own row while it is active; only Admin
// manages staff.
//
// notify_new_items: whether the account is emailed about each new Booking
// and Inquiry (issue #38, docs/email.md). Null means the default for its
// Roles, on while it holds the admin Role and off otherwise, so granting or
// revoking Admin moves the default with it; true or false is the account's
// own choice and stays put. A Staff Account sets only its own value, and
// only through set_my_notifications(); staff_notified_of_new_items()
// (migration staff_new_item_notifications) is the one place that resolves
// it.
export const staffAccounts = pgTable(
  'staff_accounts',
  {
    id: uuid('id').primaryKey(),
    email: text('email').notNull(),
    displayName: text('display_name'),
    notifyNewItems: boolean('notify_new_items'),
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
// A signed-in user may read their own rows for the Roles they hold (the app
// needs its Roles): public.held_roles() (drizzle/0011) leaves out inactive
// rows, every row of an inactive Staff Account, and Roles inactive in roles.
//
// There is always an active Admin: an active admin row on an active Staff
// Account. The keep_an_admin triggers (migration last_admin_guard) refuse any
// change to either table that would leave none, whoever makes it.
export const staffRoles = pgTable(
  'staff_roles',
  {
    staffAccountId: uuid('staff_account_id')
      .notNull()
      .references(() => staffAccounts.id),
    role: role('role')
      .notNull()
      .references(() => roles.key),
    ...audited(),
  },
  (table) => [
    primaryKey({ columns: [table.staffAccountId, table.role] }),
    pgPolicy('staff_roles_self_select', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${table.staffAccountId} = ${authUid} and ${table.role} in (select public.held_roles())`,
    }),
    roleAll('staff_roles', 'admin'),
  ],
).enableRLS();

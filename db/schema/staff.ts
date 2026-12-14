import { pgEnum, pgTable, text, uuid, primaryKey } from 'drizzle-orm/pg-core';

// Role — one of three permission sets: Admin, Content Writer, Accounting.
export const role = pgEnum('role', ['admin', 'content_writer', 'accounting']);

// Staff Account — a login identity for bouncyhouse's internal team.
// id mirrors the Supabase Auth user id (auth.users.id) — no default here,
// the row is created alongside the auth user, not generated independently.
export const staffAccounts = pgTable('staff_accounts', {
  id: uuid('id').primaryKey(),
  email: text('email').notNull(),
  displayName: text('display_name'),
});

// staff_roles — join table: a Staff Account can hold more than one Role.
export const staffRoles = pgTable(
  'staff_roles',
  {
    staffAccountId: uuid('staff_account_id')
      .notNull()
      .references(() => staffAccounts.id),
    role: role('role').notNull(),
  },
  (table) => [primaryKey({ columns: [table.staffAccountId, table.role] })],
);

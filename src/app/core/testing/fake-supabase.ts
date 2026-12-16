import { AuthApiError, SupabaseClient } from '@supabase/supabase-js';
import { Role } from '../auth.service';
import { SupabaseService } from '../supabase.service';

// In-memory stand-in for the parts of the Supabase client the app uses:
// Auth (session, password sign-in, sign-out, auth events), the
// `staff_roles` table, and the `bookings`, `inquiries` and `delivery_zones`
// tables behind the admin sections (see FakeQuery). Responses follow supabase-js's documented shapes
// ({ data, error }), and wrong credentials fail the way Supabase Auth does
// (AuthApiError, status 400, code 'invalid_credentials'). Role rows are
// returned only for the signed-in user, after a network-like delay. A failed sign-out request clears
// the stored session only with scope 'local', as auth-js does.
export interface FakeStaffAccount {
  id: string;
  email: string;
  password: string;
  roles: Role[];
}

export type FakeRow = Record<string, unknown>;
export type FakeTable = 'bookings' | 'inquiries' | 'delivery_zones';

interface FakeSession {
  user: { id: string; email: string };
}

type AuthListener = (event: string, session: FakeSession | null) => void;

export class FakeSupabase {
  session: FakeSession | null = null;
  signInFailure: 'network' | 'rate-limit' | null = null;
  rolesQueryFails = false;
  signOutRequestFails = false;
  rolesQueryCount = 0;
  // Rows of the data tables FakeQuery models, keyed by table name, in the
  // database's snake_case column names.
  readonly tables: Record<FakeTable, FakeRow[]> = {
    bookings: [],
    inquiries: [],
    delivery_zones: [],
  };
  // Tables whose requests fail the way a dropped connection does.
  readonly failingTables = new Set<FakeTable>();
  private readonly listeners: AuthListener[] = [];

  constructor(private readonly users: FakeStaffAccount[] = []) {}

  // A session already open (as on page load) for a Staff Account holding
  // exactly these `staff_roles` rows.
  static signedInWith(roles: Role[]): FakeSupabase {
    return new FakeSupabase([
      { id: 'u-staff', email: 'staff@example.com', password: 'right-pass', roles },
    ]).signInAs('staff@example.com');
  }

  signInAs(email: string): this {
    const user = this.users.find((candidate) => candidate.email === email);
    if (!user) {
      throw new Error(`FakeSupabase has no user ${email}`);
    }
    this.session = { user: { id: user.id, email: user.email } };
    return this;
  }

  expireSession(): void {
    this.session = null;
    this.emit('SIGNED_OUT');
  }

  // Another browser tab signing in: auth-js broadcasts its SIGNED_IN here.
  signInElsewhere(email: string): void {
    this.signInAs(email);
    this.emit('SIGNED_IN');
  }

  readonly client = {
    auth: {
      getSession: async () => ({ data: { session: this.session }, error: null }),
      signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
        if (this.signInFailure === 'network') {
          return { data: { user: null, session: null }, error: new Error('Failed to fetch') };
        }
        if (this.signInFailure === 'rate-limit') {
          return {
            data: { user: null, session: null },
            error: new AuthApiError('Request rate limit reached', 429, 'over_request_rate_limit'),
          };
        }
        const user = this.users.find(
          (candidate) => candidate.email === email && candidate.password === password,
        );
        if (!user) {
          return {
            data: { user: null, session: null },
            error: new AuthApiError('Invalid login credentials', 400, 'invalid_credentials'),
          };
        }
        this.session = { user: { id: user.id, email: user.email } };
        this.emit('SIGNED_IN');
        return { data: { user: this.session.user, session: this.session }, error: null };
      },
      signOut: async ({ scope = 'global' }: { scope?: 'global' | 'local' | 'others' } = {}) => {
        if (this.signOutRequestFails && scope !== 'local') {
          return { error: new AuthApiError('Internal server error', 500, 'unexpected_failure') };
        }
        this.session = null;
        this.emit('SIGNED_OUT');
        return {
          error: this.signOutRequestFails
            ? new AuthApiError('Internal server error', 500, 'unexpected_failure')
            : null,
        };
      },
      onAuthStateChange: (listener: AuthListener) => {
        this.listeners.push(listener);
        return {
          data: {
            subscription: {
              unsubscribe: () => this.listeners.splice(this.listeners.indexOf(listener), 1),
            },
          },
        };
      },
    },
    from: (table: string) =>
      table === 'staff_roles' ? this.staffRolesQuery(table) : new FakeQuery(this, table),
  };

  private staffRolesQuery(table: string) {
    return {
      select: () => ({
        eq: async (column: string, value: string) => {
          this.rolesQueryCount++;
          await new Promise((resolve) => setTimeout(resolve, 5));
          if (table !== 'staff_roles' || column !== 'staff_account_id') {
            throw new Error(`FakeSupabase does not model ${table}.${column}`);
          }
          if (this.rolesQueryFails) {
            return { data: null, error: { message: 'connection lost', code: '08006' } };
          }
          const visibleTo = this.session?.user.id;
          const rows = this.users
            .filter((user) => user.id === value && user.id === visibleTo)
            .flatMap((user) => user.roles.map((role) => ({ role })));
          return { data: rows, error: null };
        },
      }),
    };
  }

  // Roles held by the signed-in Staff Account; none for a signed-out visitor.
  sessionRoles(): readonly Role[] {
    const id = this.session?.user.id;
    return this.users.find((user) => user.id === id)?.roles ?? [];
  }

  provider() {
    return {
      provide: SupabaseService,
      useValue: { client: this.client as unknown as SupabaseClient },
    };
  }

  private emit(event: string): void {
    for (const listener of [...this.listeners]) {
      listener(event, this.session);
    }
  }
}

// Who may read and update each modelled table, as tests/rls/matrix.test.ts
// asserts against the real policies: a manager sees every row, inactive
// ones included, and may update them; a reader sees active rows only; an
// update the policies deny affects no rows and raises no error.
const TABLE_ACCESS: Record<FakeTable, { manage: readonly Role[]; read: readonly Role[] | 'public' }> = {
  bookings: { manage: ['admin'], read: ['accounting'] },
  inquiries: { manage: ['admin'], read: [] },
  delivery_zones: { manage: ['admin'], read: 'public' },
};

// Foreign keys a select may embed through, e.g. 'delivery_zones(name)'
// on bookings resolves bookings.delivery_zone_id.
const EMBEDS: Partial<Record<FakeTable, Partial<Record<FakeTable, string>>>> = {
  bookings: { delivery_zones: 'delivery_zone_id' },
};

type Filter = [column: string, value: unknown];

// The slice of supabase-js's PostgREST query builder the admin sections
// use: select (plain columns and one-level embeds), eq, order and update,
// awaited for { data, error } after a network-like delay.
interface FakeResult {
  data: FakeRow[] | null;
  error: { message: string; code: string } | null;
}

class FakeQuery implements PromiseLike<FakeResult> {
  private columns: string | null = null;
  private patch: FakeRow | null = null;
  private readonly filters: Filter[] = [];
  private ordering: { column: string; ascending: boolean } | null = null;

  constructor(
    private readonly db: FakeSupabase,
    private readonly table: string,
  ) {}

  select(columns = '*'): this {
    this.columns = columns;
    return this;
  }

  update(patch: FakeRow): this {
    this.patch = patch;
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push([column, value]);
    return this;
  }

  order(column: string, { ascending = true }: { ascending?: boolean } = {}): this {
    this.ordering = { column, ascending };
    return this;
  }

  then<R1 = FakeResult, R2 = never>(
    onFulfilled?: ((value: FakeResult) => R1 | PromiseLike<R1>) | null,
    onRejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    return this.run().then(onFulfilled, onRejected);
  }

  private async run(): Promise<FakeResult> {
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (!isModelled(this.table)) {
      throw new Error(`FakeSupabase does not model table ${this.table}`);
    }
    const table = this.table;
    if (this.db.failingTables.has(table)) {
      return { data: null, error: { message: 'connection lost', code: '08006' } };
    }
    let rows = visibleRows(this.db, table).filter((row) =>
      this.filters.every(([column, value]) => row[column] === value),
    );
    if (this.patch) {
      const manages = this.db.sessionRoles().some((role) => TABLE_ACCESS[table].manage.includes(role));
      if (!manages) {
        rows = [];
      }
      for (const row of rows) {
        Object.assign(row, this.patch);
      }
      if (this.columns === null) {
        return { data: null, error: null };
      }
    }
    if (this.ordering) {
      const { column, ascending } = this.ordering;
      rows = [...rows].sort((a, b) => String(a[column]).localeCompare(String(b[column])) * (ascending ? 1 : -1));
    }
    return { data: rows.map((row) => project(this.db, table, row, this.columns ?? '*')), error: null };
  }
}

function isModelled(table: string): table is FakeTable {
  return table in TABLE_ACCESS;
}

function visibleRows(db: FakeSupabase, table: FakeTable): FakeRow[] {
  const roles = db.sessionRoles();
  const access = TABLE_ACCESS[table];
  if (roles.some((role) => access.manage.includes(role))) {
    return db.tables[table];
  }
  const reads = access.read === 'public' || roles.some((role) => access.read.includes(role));
  return reads ? db.tables[table].filter((row) => row['is_active'] === true) : [];
}

function project(db: FakeSupabase, table: FakeTable, row: FakeRow, columns: string): FakeRow {
  if (columns.trim() === '*') {
    return { ...row };
  }
  const result: FakeRow = {};
  for (const token of splitColumns(columns)) {
    const embed = /^(\w+)\((.*)\)$/.exec(token);
    if (!embed) {
      if (!(token in row)) {
        throw new Error(`FakeSupabase: ${table} has no column ${token}`);
      }
      result[token] = row[token];
      continue;
    }
    const [, target, targetColumns] = embed;
    const foreignKey = isModelled(target) ? EMBEDS[table]?.[target] : undefined;
    if (!isModelled(target) || !foreignKey) {
      throw new Error(`FakeSupabase does not model the embed ${table} -> ${target}`);
    }
    const match = visibleRows(db, target).find((candidate) => candidate['id'] === row[foreignKey]);
    result[target] = match ? project(db, target, match, targetColumns) : null;
  }
  return result;
}

// Splits a select list on its top-level commas, keeping embeds whole.
function splitColumns(columns: string): string[] {
  const tokens: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of columns) {
    if (char === ',' && depth === 0) {
      tokens.push(current.trim());
      current = '';
      continue;
    }
    depth += char === '(' ? 1 : char === ')' ? -1 : 0;
    current += char;
  }
  tokens.push(current.trim());
  return tokens.filter((token) => token !== '');
}

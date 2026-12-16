import { AuthApiError, SupabaseClient } from '@supabase/supabase-js';
import { Role } from '../auth.service';
import { SupabaseService } from '../supabase.service';

// In-memory stand-in for the parts of the Supabase client the app uses:
// Auth (session, password sign-in, sign-out, auth events), the
// `staff_roles` table AuthService reads, and read-only queries on the
// tables in `tables`, filtered by the same RLS rules as the database. Responses follow supabase-js's documented shapes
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
  // Rows of tables other than staff_roles, by table name, as PostgREST
  // returns them (snake_case columns, timestamps as ISO strings).
  readonly tables: Record<string, FakeRow[]> = {};
  readonly failingTables = new Set<string>();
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
    from: (table: string) => new FakeQuery((filters) => this.runQuery(table, filters)),
  };

  provider() {
    return {
      provide: SupabaseService,
      useValue: { client: this.client as unknown as SupabaseClient },
    };
  }

  // The `staff_roles` lookup AuthService makes: the signed-in user's own
  // Role rows, after a network-like delay.
  private async runQuery(table: string, filters: readonly Filter[]): Promise<QueryResult> {
    if (table !== 'staff_roles') {
      return this.readTable(table, filters);
    }
    this.rolesQueryCount++;
    await new Promise((resolve) => setTimeout(resolve, 5));
    const [filter] = filters;
    if (filters.length !== 1 || filter.op !== 'eq' || filter.column !== 'staff_account_id') {
      throw new Error('FakeSupabase models staff_roles only filtered by staff_account_id');
    }
    if (this.rolesQueryFails) {
      return { data: null, error: { message: 'connection lost', code: '08006' } };
    }
    const visibleTo = this.session?.user.id;
    const rows = this.users
      .filter((user) => user.id === filter.value && user.id === visibleTo)
      .flatMap((user) => user.roles.map((role) => ({ role })));
    return { data: rows, error: null };
  }

  // Any other table, read from `tables` through the RLS rules of
  // db/schema: events_log rows only for Admin; staff_accounts rows for
  // Admin, or a user's own row.
  private async readTable(table: string, filters: readonly Filter[]): Promise<QueryResult> {
    await new Promise((resolve) => setTimeout(resolve, 1));
    if (this.failingTables.has(table)) {
      return { data: null, error: { message: 'connection lost', code: '08006' } };
    }
    const rows = this.tables[table];
    if (!rows) {
      throw new Error(`FakeSupabase does not model ${table}`);
    }
    const userId = this.session?.user.id;
    const isAdmin = this.users.some((user) => user.id === userId && user.roles.includes('admin'));
    const readable = (row: FakeRow) =>
      table === 'events_log' ? isAdmin : table === 'staff_accounts' && (isAdmin || row['id'] === userId);
    return { data: applyFilters(rows.filter(readable), filters), error: null };
  }

  private emit(event: string): void {
    for (const listener of [...this.listeners]) {
      listener(event, this.session);
    }
  }
}

export type FakeRow = Record<string, unknown>;

type QueryResult =
  | { data: FakeRow[]; error: null }
  | { data: null; error: { message: string; code: string } };

type Filter =
  | { op: 'eq' | 'lt' | 'gte'; column: string; value: unknown }
  | { op: 'is'; column: string; value: null }
  | { op: 'order'; column: string; ascending: boolean }
  | { op: 'limit'; count: number };

// The chainable, awaitable part of supabase-js's PostgREST query builder
// the app uses: select, filters (eq, is, lt, gte), order and limit.
class FakeQuery implements PromiseLike<QueryResult> {
  private readonly filters: Filter[] = [];

  constructor(private readonly run: (filters: readonly Filter[]) => Promise<QueryResult>) {}

  select(): this {
    return this;
  }

  eq(column: string, value: unknown): this {
    return this.add({ op: 'eq', column, value });
  }

  is(column: string, value: null): this {
    return this.add({ op: 'is', column, value });
  }

  lt(column: string, value: unknown): this {
    return this.add({ op: 'lt', column, value });
  }

  gte(column: string, value: unknown): this {
    return this.add({ op: 'gte', column, value });
  }

  order(column: string, { ascending = true }: { ascending?: boolean } = {}): this {
    return this.add({ op: 'order', column, ascending });
  }

  limit(count: number): this {
    return this.add({ op: 'limit', count });
  }

  then<T1 = QueryResult, T2 = never>(
    onFulfilled?: ((value: QueryResult) => T1 | PromiseLike<T1>) | null,
    onRejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
  ): PromiseLike<T1 | T2> {
    return this.run(this.filters).then(onFulfilled, onRejected);
  }

  private add(filter: Filter): this {
    this.filters.push(filter);
    return this;
  }
}

// Timestamps compare as instants, whatever offset each string carries,
// as Postgres compares timestamptz values.
function compare(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }
  const [timeA, timeB] = [Date.parse(String(a)), Date.parse(String(b))];
  if (!Number.isNaN(timeA) && !Number.isNaN(timeB)) {
    return timeA - timeB;
  }
  return String(a).localeCompare(String(b));
}

// As PostgREST does, every filter applies first, then the order, then the
// limit, whatever order the builder calls came in.
function applyFilters(rows: FakeRow[], filters: readonly Filter[]): FakeRow[] {
  let result = rows.filter((row) =>
    filters.every((filter) => {
      switch (filter.op) {
        case 'eq':
          return row[filter.column] === filter.value;
        case 'is':
          return row[filter.column] === null;
        case 'lt':
          return compare(row[filter.column], filter.value) < 0;
        case 'gte':
          return compare(row[filter.column], filter.value) >= 0;
        default:
          return true;
      }
    }),
  );
  // A stable sort applied last-to-first leaves the first order() primary.
  for (const filter of [...filters].reverse()) {
    if (filter.op === 'order') {
      result.sort((a, b) => compare(a[filter.column], b[filter.column]) * (filter.ascending ? 1 : -1));
    }
  }
  for (const filter of filters) {
    if (filter.op === 'limit') {
      result = result.slice(0, filter.count);
    }
  }
  return result;
}

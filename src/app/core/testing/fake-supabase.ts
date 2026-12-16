import { AuthApiError, SupabaseClient } from '@supabase/supabase-js';
import { Role } from '../auth.service';
import { SupabaseService } from '../supabase.service';

// In-memory stand-in for the parts of the Supabase client the app uses:
// Auth (session, password sign-in, sign-out, auth events), the
// `staff_roles` table and the `settings` table. Responses follow
// supabase-js's documented shapes ({ data, error }), and wrong credentials
// fail the way Supabase Auth does (AuthApiError, status 400, code
// 'invalid_credentials'). Role rows are returned only for the signed-in
// user, after a network-like delay. A failed sign-out request clears the
// stored session only with scope 'local', as auth-js does.
//
// `settings` follows its RLS policies (db/schema/settings.ts,
// tests/rls/rules.test.ts): Admin reads and writes every row; everyone
// else reads only the active whatsapp_number row, and a write by them is
// refused with Postgres's RLS error (42501).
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

export interface FakeSettingRow {
  key: string;
  value: string;
  is_active: boolean;
}

type Row = Record<string, unknown>;

interface QueryResult {
  data: unknown;
  error: { message: string; code: string } | null;
}

interface QuerySpec {
  table: string;
  columns: string[] | null;
  filters: [column: string, value: unknown][];
  single: boolean;
  upsert: { row: Row; onConflict: string } | null;
}

// supabase-js's query builder: chainable, and awaited to run the request.
class FakeQuery implements PromiseLike<QueryResult> {
  private readonly spec: QuerySpec;

  constructor(
    table: string,
    private readonly execute: (spec: QuerySpec) => Promise<QueryResult>,
  ) {
    this.spec = { table, columns: null, filters: [], single: false, upsert: null };
  }

  select(columns = '*'): this {
    this.spec.columns = columns === '*' ? null : columns.split(',').map((column) => column.trim());
    return this;
  }

  eq(column: string, value: unknown): this {
    this.spec.filters.push([column, value]);
    return this;
  }

  maybeSingle(): this {
    this.spec.single = true;
    return this;
  }

  upsert(row: Row, { onConflict }: { onConflict: string }): this {
    this.spec.upsert = { row, onConflict };
    return this;
  }

  then<T = QueryResult, E = never>(
    onFulfilled?: ((value: QueryResult) => T | PromiseLike<T>) | null,
    onRejected?: ((reason: unknown) => E | PromiseLike<E>) | null,
  ): PromiseLike<T | E> {
    return this.execute(this.spec).then(onFulfilled, onRejected);
  }
}

const networkDelay = () => new Promise((resolve) => setTimeout(resolve, 5));

export class FakeSupabase {
  session: FakeSession | null = null;
  signInFailure: 'network' | 'rate-limit' | null = null;
  rolesQueryFails = false;
  signOutRequestFails = false;
  rolesQueryCount = 0;
  settings: FakeSettingRow[] = [];
  settingsQueryFails = false;
  settingsReadCount = 0;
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
    from: (table: string) => new FakeQuery(table, (spec) => this.execute(spec)),
  };

  withSetting(key: string, value: string, isActive = true): this {
    this.settings.push({ key, value, is_active: isActive });
    return this;
  }

  provider() {
    return {
      provide: SupabaseService,
      useValue: { client: this.client as unknown as SupabaseClient },
    };
  }

  private async execute(spec: QuerySpec): Promise<QueryResult> {
    if (spec.table === 'staff_roles') {
      return this.queryStaffRoles(spec);
    }
    if (spec.table === 'settings') {
      return this.querySettings(spec);
    }
    throw new Error(`FakeSupabase does not model table ${spec.table}`);
  }

  private async queryStaffRoles(spec: QuerySpec): Promise<QueryResult> {
    this.rolesQueryCount++;
    await networkDelay();
    const [filter] = spec.filters;
    if (spec.filters.length !== 1 || filter[0] !== 'staff_account_id') {
      throw new Error('FakeSupabase models staff_roles filtered by staff_account_id only');
    }
    if (this.rolesQueryFails) {
      return { data: null, error: { message: 'connection lost', code: '08006' } };
    }
    const visibleTo = this.session?.user.id;
    const rows = this.users
      .filter((user) => user.id === filter[1] && user.id === visibleTo)
      .flatMap((user) => user.roles.map((role) => ({ role })));
    return { data: rows, error: null };
  }

  private async querySettings(spec: QuerySpec): Promise<QueryResult> {
    await networkDelay();
    if (this.settingsQueryFails) {
      return { data: null, error: { message: 'connection lost', code: '08006' } };
    }
    const isAdmin = this.users.some(
      (user) => user.id === this.session?.user.id && user.roles.includes('admin'),
    );
    if (spec.upsert) {
      return isAdmin
        ? this.upsertSetting(spec.upsert.row, spec.upsert.onConflict)
        : {
            data: null,
            error: {
              message: 'new row violates row-level security policy for table "settings"',
              code: '42501',
            },
          };
    }
    this.settingsReadCount++;
    const rows = this.settings
      .filter((row) => isAdmin || (row.key === 'whatsapp_number' && row.is_active))
      .filter((row) => spec.filters.every(([column, value]) => (row as unknown as Row)[column] === value))
      .map((row) => project(row as unknown as Row, spec.columns));
    if (!spec.single) {
      return { data: rows, error: null };
    }
    if (rows.length > 1) {
      return {
        data: null,
        error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' },
      };
    }
    return { data: rows[0] ?? null, error: null };
  }

  private upsertSetting(row: Row, onConflict: string): QueryResult {
    if (onConflict !== 'key') {
      throw new Error('FakeSupabase models settings upserts on key only');
    }
    const incoming = { is_active: true, ...row } as unknown as FakeSettingRow;
    const index = this.settings.findIndex((existing) => existing.key === incoming.key);
    if (index === -1) {
      this.settings.push(incoming);
    } else {
      this.settings[index] = { ...this.settings[index], ...incoming };
    }
    return { data: null, error: null };
  }

  private emit(event: string): void {
    for (const listener of [...this.listeners]) {
      listener(event, this.session);
    }
  }
}

function project(row: Row, columns: string[] | null): Row {
  return columns ? Object.fromEntries(columns.map((column) => [column, row[column]])) : { ...row };
}

import { AuthApiError, SupabaseClient } from '@supabase/supabase-js';
import { Role } from '../auth.service';
import { SupabaseService } from '../supabase.service';
import { FakeQuery, FakeRow, FakeTableHost } from './fake-tables';

// In-memory stand-in for the parts of the Supabase client that AuthService
// uses: Auth (session, password sign-in, sign-out, auth events) and the
// `staff_roles` table. Responses follow supabase-js's documented shapes
// ({ data, error }), and wrong credentials fail the way Supabase Auth does
// (AuthApiError, status 400, code 'invalid_credentials'). Role rows are
// returned only for the signed-in user, after a network-like delay. A failed sign-out request clears
// the stored session only with scope 'local', as auth-js does. Other
// tables are in-memory, with their row-level security (see fake-tables.ts);
// seed them with `withRows`.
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

export class FakeSupabase implements FakeTableHost {
  session: FakeSession | null = null;
  signInFailure: 'network' | 'rate-limit' | null = null;
  rolesQueryFails = false;
  signOutRequestFails = false;
  rolesQueryCount = 0;
  readonly failingTables = new Set<string>();
  private readonly tables = new Map<string, FakeRow[]>();
  private readonly listeners: AuthListener[] = [];

  constructor(private readonly users: FakeStaffAccount[] = []) {}

  // A session already open (as on page load) for a Staff Account holding
  // exactly these `staff_roles` rows.
  static signedInWith(roles: Role[]): FakeSupabase {
    return new FakeSupabase([
      { id: 'u-staff', email: 'staff@example.com', password: 'right-pass', roles },
    ]).signInAs('staff@example.com');
  }

  withRows(table: string, rows: FakeRow[]): this {
    this.rows(table).push(...rows.map((row) => ({ is_active: true, ...row })));
    return this;
  }

  rows(table: string): FakeRow[] {
    if (!this.tables.has(table)) {
      this.tables.set(table, []);
    }
    return this.tables.get(table) as FakeRow[];
  }

  sessionRoles(): Role[] {
    return this.users.find((user) => user.id === this.session?.user.id)?.roles ?? [];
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
      table === 'staff_roles' ? this.staffRolesQuery() : new FakeQuery(this, table),
  };

  private staffRolesQuery() {
    return {
      select: () => ({
        eq: async (column: string, value: string) => {
          this.rolesQueryCount++;
          await new Promise((resolve) => setTimeout(resolve, 5));
          if (column !== 'staff_account_id') {
            throw new Error(`FakeSupabase does not model staff_roles.${column}`);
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

import { SupabaseClient } from '@supabase/supabase-js';
import { FakeSupabase } from '../../../core/testing/fake-supabase';
import { SupabaseService } from '../../../core/supabase.service';

// In-memory `quotes` and `bookings` tables layered over FakeSupabase: auth
// and `staff_roles` still go to FakeSupabase, so the signed-in Staff
// Account's Roles decide what these tables return, as the RLS policies in
// db/schema/money.ts and db/schema/bookings.ts do (tests/rls/matrix.test.ts):
//   quotes    Admin and Accounting read and write every row, inactive
//             included; everyone else sees none and cannot insert.
//   bookings  Admin reads every row, Accounting only active rows, read-only.
// Supports the PostgREST builder calls the Quotes section makes (select,
// eq, order, insert, update, single) with supabase-js's { data, error }
// shapes: an RLS-rejected insert fails with code 42501, and single() on
// zero rows fails with PGRST116. Each request answers after a short delay
// so loading states can be observed.
export interface FakeQuoteRow {
  id: string;
  booking_id: string | null;
  customer_name: string;
  amount: number;
  status: string;
  is_active: boolean;
  date_created: string;
}

export interface FakeBookingRow {
  id: string;
  customer_name: string;
  event_date: string;
  is_active: boolean;
}

type Row = Record<string, unknown>;
interface Result {
  data: unknown;
  error: { message: string; code: string } | null;
}

const CONNECTION_LOST = { message: 'connection lost', code: '08006' };

export class FakeQuotesTables {
  quotes: FakeQuoteRow[] = [];
  bookings: FakeBookingRow[] = [];
  // Tables whose requests fail as if the network dropped.
  readonly failing = new Set<'quotes' | 'bookings'>();
  private nextId = 1;
  private clock = Date.UTC(2026, 11, 1);

  constructor(private readonly supabase: FakeSupabase) {}

  addQuote(row: Partial<FakeQuoteRow> & Pick<FakeQuoteRow, 'customer_name' | 'amount'>): FakeQuoteRow {
    const quote = this.withDefaults(row);
    this.quotes.push(quote);
    return quote;
  }

  addBooking(row: Partial<FakeBookingRow> & Pick<FakeBookingRow, 'customer_name' | 'event_date'>): FakeBookingRow {
    const booking = { id: `booking-${this.nextId++}`, is_active: true, ...row };
    this.bookings.push(booking);
    return booking;
  }

  provider() {
    const client = {
      ...this.supabase.client,
      from: (table: string) =>
        table === 'quotes' || table === 'bookings'
          ? new FakeQuery(this, table)
          : this.supabase.client.from(table),
    };
    return { provide: SupabaseService, useValue: { client: client as unknown as SupabaseClient } };
  }

  async roles(): Promise<string[]> {
    const userId = this.supabase.session?.user.id;
    if (!userId) {
      return [];
    }
    const { data } = await this.supabase.client.from('staff_roles').select().eq('staff_account_id', userId);
    return (data ?? []).map((row) => row.role);
  }

  withDefaults(row: Partial<FakeQuoteRow> & Pick<FakeQuoteRow, 'customer_name' | 'amount'>): FakeQuoteRow {
    this.clock += 60_000;
    return {
      id: `quote-${this.nextId++}`,
      booking_id: null,
      status: 'draft',
      is_active: true,
      date_created: new Date(this.clock).toISOString(),
      ...row,
    };
  }
}

class FakeQuery implements PromiseLike<Result> {
  private columns: string[] | null = null;
  private readonly filters: [string, unknown][] = [];
  private ordering: { column: string; ascending: boolean } | null = null;
  private write: { kind: 'insert' | 'update'; values: Row } | null = null;
  private wantsRows = false;
  private wantsSingle = false;

  constructor(
    private readonly tables: FakeQuotesTables,
    private readonly table: 'quotes' | 'bookings',
  ) {}

  select(columns = '*'): this {
    this.wantsRows = true;
    this.columns = columns === '*' ? null : columns.split(',').map((column) => column.trim());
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

  insert(values: Row): this {
    this.write = { kind: 'insert', values };
    return this;
  }

  update(values: Row): this {
    this.write = { kind: 'update', values };
    return this;
  }

  single(): this {
    this.wantsSingle = true;
    return this;
  }

  then<A = Result, B = never>(
    onFulfilled?: ((value: Result) => A | PromiseLike<A>) | null,
    onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return this.run().then(onFulfilled, onRejected);
  }

  private async run(): Promise<Result> {
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (this.tables.failing.has(this.table)) {
      return { data: null, error: CONNECTION_LOST };
    }
    const roles = await this.tables.roles();
    const visible = this.visibleRows(roles);

    let rows: Row[];
    if (this.write?.kind === 'insert') {
      if (this.table !== 'quotes' || !canManageQuotes(roles)) {
        return {
          data: null,
          error: { message: `new row violates row-level security policy for table "${this.table}"`, code: '42501' },
        };
      }
      const created = this.tables.withDefaults(this.write.values as unknown as FakeQuoteRow);
      this.tables.quotes.push(created);
      rows = [created as unknown as Row];
    } else if (this.write?.kind === 'update') {
      const writable = this.table === 'quotes' && canManageQuotes(roles) ? visible : [];
      rows = writable.filter((row) => this.matches(row));
      for (const row of rows) {
        Object.assign(row, this.write.values);
      }
    } else {
      rows = visible.filter((row) => this.matches(row));
    }

    if (this.ordering) {
      const { column, ascending } = this.ordering;
      rows = [...rows].sort((a, b) => String(a[column]).localeCompare(String(b[column])) * (ascending ? 1 : -1));
    }
    if (!this.wantsRows) {
      return { data: null, error: null };
    }
    const projected = rows.map((row) => this.project(row));
    if (this.wantsSingle) {
      return projected.length === 1
        ? { data: projected[0], error: null }
        : {
            data: null,
            error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' },
          };
    }
    return { data: projected, error: null };
  }

  private visibleRows(roles: string[]): Row[] {
    if (this.table === 'quotes') {
      return canManageQuotes(roles) ? (this.tables.quotes as unknown as Row[]) : [];
    }
    if (roles.includes('admin')) {
      return this.tables.bookings as unknown as Row[];
    }
    if (roles.includes('accounting')) {
      return (this.tables.bookings as unknown as Row[]).filter((row) => row['is_active']);
    }
    return [];
  }

  private matches(row: Row): boolean {
    return this.filters.every(([column, value]) => row[column] === value);
  }

  private project(row: Row): Row {
    if (!this.columns) {
      return { ...row };
    }
    return Object.fromEntries(this.columns.map((column) => [column, row[column]]));
  }
}

function canManageQuotes(roles: string[]): boolean {
  return roles.includes('admin') || roles.includes('accounting');
}

import { Role } from '../auth.service';

// In-memory tables behind FakeSupabase's `from()`, for the PostgREST query
// builder calls the app makes: select, insert, update, eq, order and single.
// Responses follow supabase-js's documented shapes ({ data, error }); insert
// and update return rows only when `.select()` is chained, as with
// `Prefer: return=minimal`.
//
// Row-level security follows the table's policies in db/schema/: every
// visitor reads active rows, and only holders of a managing Role (roleAll)
// see inactive rows and may write. A write that RLS refuses fails the way
// PostgREST reports it: an insert with code 42501, an update by matching no
// rows. The database fills id, is_active and date_created.
export type FakeRow = Record<string, unknown>;

export interface FakeTableRules {
  managedBy: Role[];
  notNull: string[];
}

export interface FakeQueryError {
  message: string;
  code: string;
}

export interface FakeQueryResult {
  data: unknown;
  error: FakeQueryError | null;
}

export const FAKE_TABLE_RULES: Record<string, FakeTableRules> = {
  catalog_items: { managedBy: ['admin'], notNull: ['name', 'price', 'kind'] },
  units: { managedBy: ['admin'], notNull: ['catalog_item_id', 'label'] },
};

export interface FakeTableHost {
  rows(table: string): FakeRow[];
  sessionRoles(): Role[];
  failingTables: Set<string>;
}

export class FakeQuery implements PromiseLike<FakeQueryResult> {
  private operation: 'select' | 'insert' | 'update' = 'select';
  private columns: string | null = null;
  private payload: FakeRow[] = [];
  private readonly filters: [string, unknown][] = [];
  private ordering: { column: string; ascending: boolean } | null = null;
  private expectOne = false;

  constructor(
    private readonly host: FakeTableHost,
    private readonly table: string,
  ) {}

  select(columns = '*'): this {
    this.columns = columns;
    return this;
  }

  insert(values: FakeRow | FakeRow[]): this {
    this.operation = 'insert';
    this.payload = Array.isArray(values) ? values : [values];
    return this;
  }

  update(patch: FakeRow): this {
    this.operation = 'update';
    this.payload = [patch];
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

  single(): this {
    this.expectOne = true;
    return this;
  }

  then<TResult1 = FakeQueryResult, TResult2 = never>(
    onFulfilled?: ((value: FakeQueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onFulfilled, onRejected);
  }

  private async execute(): Promise<FakeQueryResult> {
    await new Promise((resolve) => setTimeout(resolve, 5));
    const rules = FAKE_TABLE_RULES[this.table];
    if (!rules) {
      throw new Error(`FakeSupabase does not model table ${this.table}`);
    }
    if (this.host.failingTables.has(this.table)) {
      return { data: null, error: { message: 'connection lost', code: '08006' } };
    }
    const manages = this.host.sessionRoles().some((role) => rules.managedBy.includes(role));
    const stored = this.host.rows(this.table);
    const visible = (row: FakeRow) => manages || row['is_active'] === true;
    const matches = (row: FakeRow) => this.filters.every(([column, value]) => row[column] === value);

    let result: FakeRow[];
    if (this.operation === 'insert') {
      if (!manages) {
        return { data: null, error: this.rlsError() };
      }
      const missing = this.payload.flatMap((row) => rules.notNull.filter((column) => row[column] == null));
      if (missing.length > 0) {
        return {
          data: null,
          error: {
            message: `null value in column "${missing[0]}" of relation "${this.table}" violates not-null constraint`,
            code: '23502',
          },
        };
      }
      result = this.payload.map((row) => ({
        id: crypto.randomUUID(),
        is_active: true,
        date_created: new Date().toISOString(),
        ...row,
      }));
      stored.push(...result);
    } else if (this.operation === 'update') {
      result = manages ? stored.filter((row) => visible(row) && matches(row)) : [];
      for (const row of result) {
        Object.assign(row, this.payload[0], { date_modified: new Date().toISOString() });
      }
    } else {
      result = stored.filter((row) => visible(row) && matches(row));
    }

    if (this.ordering) {
      const { column, ascending } = this.ordering;
      result = [...result].sort(
        (a, b) => String(a[column]).localeCompare(String(b[column])) * (ascending ? 1 : -1),
      );
    }
    if (this.operation !== 'select' && this.columns === null) {
      return { data: null, error: null };
    }
    const projected = result.map((row) => this.project(row));
    if (this.expectOne) {
      if (projected.length !== 1) {
        return {
          data: null,
          error: {
            message: 'JSON object requested, multiple (or no) rows returned',
            code: 'PGRST116',
          },
        };
      }
      return { data: projected[0], error: null };
    }
    return { data: projected, error: null };
  }

  private project(row: FakeRow): FakeRow {
    const columns = (this.columns ?? '*').split(',').map((column) => column.trim());
    if (columns.includes('*')) {
      return { ...row };
    }
    return Object.fromEntries(columns.map((column) => [column, row[column]]));
  }

  private rlsError(): FakeQueryError {
    return {
      message: `new row violates row-level security policy for table "${this.table}"`,
      code: '42501',
    };
  }
}

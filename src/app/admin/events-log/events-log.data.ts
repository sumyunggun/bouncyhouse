import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../core/supabase.service';

// One events_log row (GLOSSARY.md "Events Log"; written by log_event() in
// drizzle/0006_audit_triggers.sql). row_id is the changed row's primary
// key as an object; changes is the new row for an insert, otherwise
// { column: { old, new } } for each changed column.
export interface LoggedEvent {
  id: number;
  occurred_at: string;
  actor_id: string | null;
  actor_roles: string[];
  table_name: string;
  row_id: Record<string, unknown>;
  action: 'insert' | 'update' | 'deactivate' | 'reactivate';
  changes: Record<string, unknown>;
}

export const PAGE_SIZE = 25;

// The tables log_event() records (the triggers in
// drizzle/0006_audit_triggers.sql and 0009_roles_seed_and_rules.sql).
export const LOGGED_TABLES = [
  'booking_items',
  'bookings',
  'catalog_items',
  'content',
  'delivery_zones',
  'inquiries',
  'invoices',
  'quotes',
  'receipts',
  'reviews',
  'roles',
  'settings',
  'staff_accounts',
  'staff_roles',
  'units',
] as const;

// The Person filter's value for changes with no signed-in user.
export const PUBLIC_VISITOR = 'public';

// Empty strings mean "no filter". person is a Staff Account id or
// PUBLIC_VISITOR; from and to are whole days (YYYY-MM-DD) in
// Africa/Johannesburg, both included.
export interface EventFilters {
  person: string;
  table: string;
  from: string;
  to: string;
}

export const NO_FILTERS: EventFilters = { person: '', table: '', from: '', to: '' };

export interface StaffName {
  id: string;
  name: string;
}

export interface EventsPage {
  events: LoggedEvent[];
  // Whether there are events older than the last one on this page.
  hasOlder: boolean;
}

// The Events Log as Admin reads it, newest first, one page at a time:
// each page asks for the events older than the last one shown (by id, which
// the database hands out in the order events are written). Row-level security returns rows to
// Admin only; to anyone else the log reads as empty.
@Injectable()
export class EventsLogData {
  private readonly supabase = inject(SupabaseService);

  async loadPage(filters: EventFilters, olderThanId?: number): Promise<EventsPage> {
    let query = this.supabase.client
      .from('events_log')
      .select('id, occurred_at, actor_id, actor_roles, table_name, row_id, action, changes');
    if (filters.person === PUBLIC_VISITOR) {
      query = query.is('actor_id', null);
    } else if (filters.person) {
      query = query.eq('actor_id', filters.person);
    }
    if (filters.table) {
      query = query.eq('table_name', filters.table);
    }
    if (filters.from) {
      query = query.gte('occurred_at', startOfSastDay(filters.from));
    }
    if (filters.to) {
      query = query.lt('occurred_at', startOfSastDay(nextDay(filters.to)));
    }
    if (olderThanId !== undefined) {
      query = query.lt('id', olderThanId);
    }
    const { data, error } = await query.order('id', { ascending: false }).limit(PAGE_SIZE + 1);
    if (error) {
      throw new Error(`Could not load the Events Log: ${error.message}`);
    }
    const events = data as LoggedEvent[];
    return { events: events.slice(0, PAGE_SIZE), hasOlder: events.length > PAGE_SIZE };
  }

  // Display name, or email when there is none, of every Staff Account,
  // sorted by it.
  async loadStaffNames(): Promise<StaffName[]> {
    const { data, error } = await this.supabase.client
      .from('staff_accounts')
      .select('id, email, display_name');
    if (error) {
      throw new Error(`Could not load Staff Accounts: ${error.message}`);
    }
    return (data as { id: string; email: string; display_name: string | null }[])
      .map((account) => ({ id: account.id, name: account.display_name || account.email }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}

// South Africa keeps UTC+2 all year, so a day there starts at 00:00+02:00.
function startOfSastDay(day: string): string {
  return `${day}T00:00:00+02:00`;
}

function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

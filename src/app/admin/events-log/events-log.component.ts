import { Component, OnInit, computed, inject, signal } from '@angular/core';
import {
  EventFilters,
  EventsLogData,
  LOGGED_TABLES,
  LoggedEvent,
  NO_FILTERS,
  PUBLIC_VISITOR,
  StaffName,
} from './events-log.data';
import { columnChanges, formatRowId, formatSast } from './events-log.format';

// Events Log (GLOSSARY.md): who changed what, and when, newest first.
// Admin only: the section guard and nav hide it from other Roles, and RLS
// is the boundary.
@Component({
  selector: 'app-admin-events-log',
  imports: [],
  providers: [EventsLogData],
  templateUrl: './events-log.component.html',
  styleUrl: './events-log.component.css',
})
export class EventsLogComponent implements OnInit {
  private readonly data = inject(EventsLogData);

  readonly tables = LOGGED_TABLES;
  readonly publicVisitor = PUBLIC_VISITOR;

  readonly staff = signal<readonly StaffName[]>([]);
  readonly filters = signal<EventFilters>(NO_FILTERS);
  readonly events = signal<readonly LoggedEvent[]>([]);
  readonly hasOlder = signal(false);
  readonly status = signal<'loading' | 'ready' | 'failed'>('loading');
  readonly expanded = signal<ReadonlySet<number>>(new Set());

  private readonly staffNames = computed(
    () => new Map(this.staff().map((account) => [account.id, account.name])),
  );
  // Only the latest request may fill the list, so a slow answer to an
  // earlier filter never replaces a newer one.
  private request = 0;

  readonly formatSast = formatSast;
  readonly formatRowId = formatRowId;
  readonly columnChanges = columnChanges;

  async ngOnInit(): Promise<void> {
    try {
      this.staff.set(await this.data.loadStaffNames());
    } catch {
      this.status.set('failed');
      return;
    }
    await this.reload();
  }

  setFilter(name: keyof EventFilters, value: string): Promise<void> {
    this.filters.set({ ...this.filters(), [name]: value });
    return this.reload();
  }

  async showOlder(): Promise<void> {
    const shown = this.events();
    await this.load(shown, shown[shown.length - 1]?.id);
  }

  actorName(event: LoggedEvent): string {
    if (event.actor_id === null) {
      return 'Public visitor';
    }
    return this.staffNames().get(event.actor_id) ?? event.actor_id;
  }

  toggle(eventId: number): void {
    const expanded = new Set(this.expanded());
    if (!expanded.delete(eventId)) {
      expanded.add(eventId);
    }
    this.expanded.set(expanded);
  }

  private reload(): Promise<void> {
    return this.load([]);
  }

  private async load(shown: readonly LoggedEvent[], olderThanId?: number): Promise<void> {
    const request = ++this.request;
    try {
      const page = await this.data.loadPage(this.filters(), olderThanId);
      if (request === this.request) {
        this.events.set([...shown, ...page.events]);
        this.hasOlder.set(page.hasOlder);
        this.status.set('ready');
      }
    } catch {
      if (request === this.request) {
        this.status.set('failed');
      }
    }
  }
}

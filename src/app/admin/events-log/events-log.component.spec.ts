import { ComponentFixture, TestBed } from '@angular/core/testing';

import { EventsLogComponent } from './events-log.component';
import { Role } from '../../core/auth.service';
import { FakeRow, FakeSupabase } from '../../core/testing/fake-supabase';

const ADMIN_ID = '00000000-0000-4000-8000-0000000000a1';
const WRITER_ID = '00000000-0000-4000-8000-0000000000b2';

const STAFF_ACCOUNTS: FakeRow[] = [
  { id: ADMIN_ID, email: 'pat@example.com', display_name: 'Pat Example', is_active: true },
  { id: WRITER_ID, email: 'sam@example.com', display_name: null, is_active: true },
];

function event(overrides: Partial<FakeRow> & { id: number }): FakeRow {
  return {
    occurred_at: '2026-12-15T08:00:00+00:00',
    actor_id: ADMIN_ID,
    actor_roles: ['admin'],
    table_name: 'content',
    row_id: { key: 'hero_title' },
    action: 'update',
    changes: { value: { old: 'Old title', new: 'New title' } },
    ...overrides,
  };
}

describe('EventsLogComponent', () => {
  let fixture: ComponentFixture<EventsLogComponent>;
  let supabase: FakeSupabase;
  let supabaseFailures: string[] = [];

  afterEach(() => (supabaseFailures = []));

  async function open(events: FakeRow[], roles: Role[] = ['admin']): Promise<HTMLElement> {
    supabase = new FakeSupabase([
      { id: ADMIN_ID, email: 'pat@example.com', password: 'x', roles },
    ]).signInAs('pat@example.com');
    supabase.tables['events_log'] = events;
    supabase.tables['staff_accounts'] = STAFF_ACCOUNTS;
    supabaseFailures.forEach((table) => supabase.failingTables.add(table));
    TestBed.configureTestingModule({
      imports: [EventsLogComponent],
      providers: [supabase.provider()],
    });
    fixture = TestBed.createComponent(EventsLogComponent);
    return settle();
  }

  async function settle(): Promise<HTMLElement> {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 10));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function eventRows(page: HTMLElement): string[][] {
    return Array.from(page.querySelectorAll('tbody tr.event')).map((row) =>
      Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent?.trim() ?? ''),
    );
  }

  it('lists events newest first with actor, action, table, row and Johannesburg time', async () => {
    const page = await open([
      event({ id: 1, occurred_at: '2026-12-14T21:30:05+00:00', action: 'insert', table_name: 'bookings', row_id: { id: 'b-17' } }),
      event({ id: 2, occurred_at: '2026-12-15T13:04:09.123456+00:00', actor_id: WRITER_ID }),
    ]);

    expect(eventRows(page).map((cells) => cells.slice(0, 5))).toEqual([
      ['2026-12-15 15:04:09 SAST', 'sam@example.com', 'update', 'content', 'key: hero_title'],
      ['2026-12-14 23:30:05 SAST', 'Pat Example', 'insert', 'bookings', 'id: b-17'],
    ]);
  });

  it('shows a change with no signed-in user as made by a public visitor', async () => {
    const page = await open([event({ id: 1, actor_id: null, actor_roles: [], table_name: 'inquiries' })]);

    expect(eventRows(page)[0][1]).toBe('Public visitor');
  });

  it('shows the old and new value of each changed column when an event is expanded', async () => {
    const page = await open([
      event({ id: 1, changes: { status: { old: 'pending', new: 'confirmed' }, notes: { old: null, new: 'Gate code 4411' } } }),
    ]);
    expect(page.querySelector('.event-changes')).toBeNull();

    page.querySelector<HTMLButtonElement>('tr.event button')?.click();
    await settle();

    const changes = Array.from(page.querySelectorAll('.event-changes tbody tr')).map((row) =>
      Array.from(row.querySelectorAll('th, td')).map((cell) => cell.textContent?.trim()),
    );
    expect(changes).toEqual([
      ['status', 'pending', 'confirmed'],
      ['notes', 'null', 'Gate code 4411'],
    ]);
  });

  it('shows an inserted row\'s values as new values with no old ones', async () => {
    const page = await open([
      event({ id: 1, action: 'insert', changes: { id: 'b-17', customer_name: 'Alex Sample', is_active: true } }),
    ]);

    page.querySelector<HTMLButtonElement>('tr.event button')?.click();
    await settle();

    const changes = Array.from(page.querySelectorAll('.event-changes tbody tr')).map((row) =>
      Array.from(row.querySelectorAll('th, td')).map((cell) => cell.textContent?.trim()),
    );
    expect(changes).toEqual([
      ['id', '', 'b-17'],
      ['customer_name', '', 'Alex Sample'],
      ['is_active', '', 'true'],
    ]);
  });

  it('shows 25 events at a time and loads older ones on request', async () => {
    const events = Array.from({ length: 30 }, (_, index) =>
      event({ id: index + 1, row_id: { key: `row-${index + 1}` } }),
    );
    const page = await open(events);

    const rowIds = () => eventRows(page).map((cells) => cells[4]);
    expect(rowIds().length).toBe(25);
    expect(rowIds()[0]).toBe('key: row-30');
    expect(rowIds()[24]).toBe('key: row-6');

    olderButton(page)?.click();
    await settle();

    expect(rowIds().length).toBe(30);
    expect(rowIds()[29]).toBe('key: row-1');
    expect(olderButton(page)).toBeUndefined();
  });

  it('filters by the person who made the change', async () => {
    const page = await open([
      event({ id: 1, actor_id: ADMIN_ID }),
      event({ id: 2, actor_id: WRITER_ID }),
      event({ id: 3, actor_id: null, actor_roles: [] }),
    ]);
    const people = () => eventRows(page).map((cells) => cells[1]);

    await choose(page, 'Person', 'sam@example.com');
    expect(people()).toEqual(['sam@example.com']);

    await choose(page, 'Person', 'Public visitor');
    expect(people()).toEqual(['Public visitor']);

    await choose(page, 'Person', 'Everyone');
    expect(people()).toEqual(['Public visitor', 'sam@example.com', 'Pat Example']);
  });

  it('filters by table', async () => {
    const page = await open([
      event({ id: 1, table_name: 'bookings' }),
      event({ id: 2, table_name: 'quotes' }),
      event({ id: 3, table_name: 'bookings' }),
    ]);

    await choose(page, 'Table', 'quotes');

    expect(eventRows(page).map((cells) => cells[3])).toEqual(['quotes']);
  });

  it('filters by a date range of whole Johannesburg days', async () => {
    const page = await open([
      event({ id: 1, occurred_at: '2026-12-14T21:59:59+00:00', row_id: { key: 'late-on-the-14th' } }),
      event({ id: 2, occurred_at: '2026-12-14T22:00:00+00:00', row_id: { key: 'start-of-the-15th' } }),
      event({ id: 3, occurred_at: '2026-12-16T21:59:59+00:00', row_id: { key: 'end-of-the-16th' } }),
      event({ id: 4, occurred_at: '2026-12-16T22:00:00+00:00', row_id: { key: 'start-of-the-17th' } }),
    ]);

    await enter(page, 'From', '2026-12-15');
    await enter(page, 'To', '2026-12-16');

    expect(eventRows(page).map((cells) => cells[4])).toEqual(['key: end-of-the-16th', 'key: start-of-the-15th']);
  });

  it('keeps the filters when loading older events', async () => {
    const events = Array.from({ length: 60 }, (_, index) =>
      event({ id: index + 1, actor_id: index % 2 ? WRITER_ID : ADMIN_ID }),
    );
    const page = await open(events);

    await choose(page, 'Person', 'sam@example.com');
    olderButton(page)?.click();
    await settle();

    const people = eventRows(page).map((cells) => cells[1]);
    expect(people.length).toBe(30);
    expect(new Set(people)).toEqual(new Set(['sam@example.com']));
  });

  it('says so when no events match', async () => {
    const page = await open([event({ id: 1, table_name: 'bookings' })]);

    await choose(page, 'Table', 'quotes');

    expect(page.textContent).toContain('No events match these filters.');
  });

  for (const table of ['events_log', 'staff_accounts']) {
    it(`reports a failure to read ${table} instead of an empty log`, async () => {
      supabaseFailures = [table];
      const page = await open([event({ id: 1 })]);

      expect(page.querySelector('[role="alert"]')?.textContent).toContain('Could not load the Events Log');
      expect(page.textContent).not.toContain('No events match');
    });
  }

  async function choose(page: HTMLElement, label: string, optionText: string): Promise<void> {
    const select = control<HTMLSelectElement>(page, label);
    const option = Array.from(select.options).find((candidate) => candidate.text.trim() === optionText);
    if (!option) {
      throw new Error(`No ${label} option ${optionText}`);
    }
    select.value = option.value;
    select.dispatchEvent(new Event('change'));
    await settle();
  }

  async function enter(page: HTMLElement, label: string, value: string): Promise<void> {
    const input = control<HTMLInputElement>(page, label);
    input.value = value;
    input.dispatchEvent(new Event('change'));
    await settle();
  }
});

function control<T extends HTMLElement>(page: HTMLElement, labelText: string): T {
  const label = Array.from(page.querySelectorAll('label')).find(
    (candidate) => candidate.textContent?.trim() === labelText,
  );
  const target = label && page.querySelector<T>(`#${label.htmlFor}`);
  if (!target) {
    throw new Error(`No control labelled ${labelText}`);
  }
  return target;
}

function olderButton(page: HTMLElement): HTMLButtonElement | undefined {
  return Array.from(page.querySelectorAll('button')).find(
    (button) => button.textContent?.trim() === 'Show older events',
  );
}

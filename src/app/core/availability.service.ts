import { Injectable, computed, inject, signal } from '@angular/core';
import { BookingDraftService } from './booking-draft.service';
import { PricedCatalogItem } from './catalog-item.model';
import { SupabaseService } from './supabase.service';

// What the Customer can still book of a Catalog Item on the draft's event
// date: `unknown` until counts for that date are in, `unlimited` for an
// item that does not track Units, `unavailable` when none are free,
// `capped` when the draft already holds every free one.
export type ItemAvailability =
  | { state: 'unknown' }
  | { state: 'unlimited' }
  | { state: 'unavailable' }
  | { state: 'available' | 'capped'; free: number };

// A draft line the event date cannot cover.
export interface AvailabilityProblem {
  item: PricedCatalogItem;
  quantity: number;
  free: number;
}

// idle: no date chosen. out-of-range: the database refuses the date
// (before today or more than two years ahead). error: counts could not
// be read.
export type AvailabilityStatus = 'idle' | 'loading' | 'ready' | 'out-of-range' | 'error';

interface AvailabilityRow {
  catalog_item_id: string;
  tracks_units: boolean;
  free_units: number | null;
}

const OUT_OF_RANGE = '22023';

export function availabilityProblemText({ item, quantity, free }: AvailabilityProblem): string {
  return free === 0
    ? `${item.name}: not available on this date`
    : `${item.name}: only ${free} free on this date, you have ${quantity}`;
}

// What a catalog card says about the item on the chosen date, if anything.
export function availabilityNote(availability: ItemAvailability): string | null {
  switch (availability.state) {
    case 'unavailable':
      return 'Unavailable on this date';
    case 'capped':
      return `All ${availability.free} free are in your booking`;
    case 'available':
      return `${availability.free} free on this date`;
    default:
      return null;
  }
}

// Free Unit counts per Catalog Item for the draft's event date, read
// through item_availability() (migration item_availability), which
// answers with counts only. Advisory: Units can be claimed between this
// read and submitting, and submit_booking() has the final say.
@Injectable({
  providedIn: 'root',
})
export class AvailabilityService {
  private readonly supabaseService = inject(SupabaseService);
  private readonly draft = inject(BookingDraftService);

  // Free Units by Catalog Item id (null: not tracked) and the date they
  // were read for.
  private readonly counts = signal<{ date: string; free: Map<string, number | null> } | null>(null);
  private latestRequest = 0;

  readonly status = signal<AvailabilityStatus>('idle');

  // The counts, only while they are for the draft's current date.
  private readonly current = computed(() => {
    const counts = this.counts();
    return counts !== null && counts.date === this.draft.eventDate() ? counts.free : null;
  });

  readonly problems = computed<AvailabilityProblem[]>(() => {
    const free = this.current();
    if (free === null) {
      return [];
    }
    return this.draft
      .lines()
      .map((line) => ({ ...line, free: free.has(line.item.id) ? free.get(line.item.id)! : 0 }))
      .filter((line): line is AvailabilityProblem => line.free !== null && line.quantity > line.free);
  });

  of(itemId: string): ItemAvailability {
    const counts = this.current();
    if (counts === null) {
      return { state: 'unknown' };
    }
    const free = counts.has(itemId) ? counts.get(itemId)! : 0;
    if (free === null) {
      return { state: 'unlimited' };
    }
    if (free === 0) {
      return { state: 'unavailable' };
    }
    const picked = this.draft.lines().find((line) => line.item.id === itemId)?.quantity ?? 0;
    return { state: picked >= free ? 'capped' : 'available', free };
  }

  // Whether one more of the item may go into the draft.
  canAdd(itemId: string): boolean {
    const availability = this.of(itemId);
    return availability.state === 'unknown' || availability.state === 'unlimited' || availability.state === 'available';
  }

  // Reads the counts for the draft's current date. An answer that arrives
  // after a later request was made is dropped.
  async refresh(): Promise<void> {
    const request = ++this.latestRequest;
    const date = this.draft.eventDate();
    if (!date) {
      this.counts.set(null);
      this.status.set('idle');
      return;
    }
    this.status.set('loading');
    const { data, error } = await this.supabaseService.client.rpc('item_availability', { event_date: date });
    if (request !== this.latestRequest) {
      return;
    }
    if (error) {
      this.counts.set(null);
      this.status.set(error.code === OUT_OF_RANGE ? 'out-of-range' : 'error');
      return;
    }
    const rows = (data ?? []) as AvailabilityRow[];
    this.counts.set({
      date,
      free: new Map(rows.map((row) => [row.catalog_item_id, row.tracks_units ? row.free_units : null])),
    });
    this.status.set('ready');
  }

  // Reads fresh counts and says whether the draft may go on to the
  // booking wizard: a date is chosen, the database accepts it, and it
  // covers every line. Counts that cannot be read do not hold the
  // Customer back.
  async confirm(): Promise<boolean> {
    await this.refresh();
    const status = this.status();
    return status !== 'idle' && status !== 'out-of-range' && this.problems().length === 0;
  }
}

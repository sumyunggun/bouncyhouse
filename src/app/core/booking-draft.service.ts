import { Injectable, computed, signal } from '@angular/core';
import { PricedCatalogItem } from './catalog-item.model';
import { DeliveryZone } from './delivery-zone.model';

// A Catalog Item in the Booking being built, and how many.
export interface DraftLine {
  item: PricedCatalogItem;
  quantity: number;
}

// The Booking a Customer builds on the products page and completes in the
// booking wizard: the picked Catalog Items, event date and Delivery Zone,
// with the running total at each item's effective price, as the catalog
// last loaded it. Held in memory until it is submitted; submit_booking()
// prices each item again itself.
@Injectable({
  providedIn: 'root',
})
export class BookingDraftService {
  private readonly picked = signal<DraftLine[]>([]);

  readonly lines = this.picked.asReadonly();
  readonly eventDate = signal('');
  readonly deliveryZone = signal<DeliveryZone | null>(null);

  readonly isEmpty = computed(() => this.picked().length === 0);
  readonly itemsTotal = computed(() =>
    this.picked().reduce((sum, line) => sum + line.item.effectivePrice * line.quantity, 0),
  );
  // A Price On Application zone has no fee to add yet.
  readonly deliveryPoa = computed(() => this.deliveryZone()?.fee === null);
  readonly total = computed(() => this.itemsTotal() + (this.deliveryZone()?.fee ?? 0));

  add(item: PricedCatalogItem): void {
    this.picked.update((lines) =>
      lines.some((line) => line.item.id === item.id)
        ? lines.map((line) => (line.item.id === item.id ? { ...line, quantity: line.quantity + 1 } : line))
        : [...lines, { item, quantity: 1 }],
    );
  }

  removeOne(itemId: string): void {
    this.picked.update((lines) =>
      lines
        .map((line) => (line.item.id === itemId ? { ...line, quantity: line.quantity - 1 } : line))
        .filter((line) => line.quantity > 0),
    );
  }

  clear(): void {
    this.picked.set([]);
    this.eventDate.set('');
    this.deliveryZone.set(null);
  }
}

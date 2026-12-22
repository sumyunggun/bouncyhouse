import { Component, OnInit, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AvailabilityService } from '../../../core/availability.service';
import { BookingDraftService } from '../../../core/booking-draft.service';
import { PricedCatalogItem } from '../../../core/catalog-item.model';
import { DeliveryZone } from '../../../core/delivery-zone.model';
import { DeliveryZoneService } from '../../../core/delivery-zone.service';

// The Booking being built on the products page (docs/spec.md §3): event
// date, Delivery Zone, the picked Catalog Items and the running total, with
// the way on to the booking wizard once something is picked and a date
// is chosen. Lines the date cannot cover are flagged and hold the
// Customer here until fixed; availability is read again on every date
// change and on Continue.
@Component({
  selector: 'app-booking-sidebar',
  standalone: true,
  imports: [CurrencyPipe, FormsModule],
  templateUrl: './booking-sidebar.component.html',
  styleUrl: './booking-sidebar.component.css',
})
export class BookingSidebarComponent implements OnInit {
  private readonly deliveryZoneService = inject(DeliveryZoneService);
  private readonly router = inject(Router);
  readonly draft = inject(BookingDraftService);
  readonly availability = inject(AvailabilityService);

  readonly zones = signal<DeliveryZone[]>([]);
  readonly zonesLoadError = signal(false);
  readonly continuing = signal(false);

  ngOnInit(): void {
    this.deliveryZoneService
      .getAll()
      .then((zones) => this.zones.set(zones))
      .catch(() => this.zonesLoadError.set(true));
  }

  chooseZone(id: string): void {
    this.draft.deliveryZone.set(this.zones().find((zone) => zone.id === id) ?? null);
  }

  chooseDate(date: string): void {
    this.draft.eventDate.set(date);
    void this.availability.refresh();
  }

  addOne(item: PricedCatalogItem): void {
    if (this.availability.canAdd(item.id)) {
      this.draft.add(item);
    }
  }

  // The free count to flag a line with, or null when the date covers it.
  shortBy(itemId: string): number | null {
    return this.availability.problems().find((problem) => problem.item.id === itemId)?.free ?? null;
  }

  canContinue(): boolean {
    return (
      this.draft.eventDate() !== '' &&
      this.availability.status() !== 'out-of-range' &&
      this.availability.problems().length === 0 &&
      !this.continuing()
    );
  }

  async continueToBooking(): Promise<void> {
    this.continuing.set(true);
    try {
      if (await this.availability.confirm()) {
        await this.router.navigateByUrl('/book');
      }
    } finally {
      this.continuing.set(false);
    }
  }
}

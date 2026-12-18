import { Component, OnInit, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { BookingDraftService } from '../../../core/booking-draft.service';
import { DeliveryZone } from '../../../core/delivery-zone.model';
import { DeliveryZoneService } from '../../../core/delivery-zone.service';

// The Booking being built on the products page (docs/spec.md §3): event
// date, Delivery Zone, the picked Catalog Items and the running total, with
// the way on to the booking wizard once something is picked.
@Component({
  selector: 'app-booking-sidebar',
  standalone: true,
  imports: [CurrencyPipe, FormsModule, RouterLink],
  templateUrl: './booking-sidebar.component.html',
  styleUrl: './booking-sidebar.component.css',
})
export class BookingSidebarComponent implements OnInit {
  private readonly deliveryZoneService = inject(DeliveryZoneService);
  readonly draft = inject(BookingDraftService);

  readonly zones = signal<DeliveryZone[]>([]);
  readonly zonesLoadError = signal(false);

  ngOnInit(): void {
    this.deliveryZoneService
      .getAll()
      .then((zones) => this.zones.set(zones))
      .catch(() => this.zonesLoadError.set(true));
  }

  chooseZone(id: string): void {
    this.draft.deliveryZone.set(this.zones().find((zone) => zone.id === id) ?? null);
  }
}

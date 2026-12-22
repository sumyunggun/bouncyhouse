import { Component, OnInit, inject } from '@angular/core';
import { CatalogItemCardComponent } from '../../shared/catalog-item-card/catalog-item-card.component';
import { AvailabilityService, availabilityNote } from '../../core/availability.service';
import { CatalogService } from '../../core/catalog.service';
import { PricedCatalogItem } from '../../core/catalog-item.model';
import { BookingDraftService } from '../../core/booking-draft.service';
import { BookingSidebarComponent } from './booking-sidebar/booking-sidebar.component';

// The catalog, where a Customer builds a Booking: each card adds its
// Catalog Item to the sidebar (docs/spec.md §3), as far as the chosen
// event date has free Units for it.
@Component({
  selector: 'app-products',
  standalone: true,
  imports: [BookingSidebarComponent, CatalogItemCardComponent],
  templateUrl: './products.component.html',
  styleUrl: './products.component.css',
})
export class ProductsComponent implements OnInit {
  private readonly catalogService = inject(CatalogService);
  readonly draft = inject(BookingDraftService);
  readonly availability = inject(AvailabilityService);

  items: PricedCatalogItem[] = [];
  loadError: string | null = null;

  ngOnInit(): void {
    void this.availability.refresh();
    this.catalogService
      .getAll()
      .then((items) => {
        this.items = items;
      })
      .catch(() => {
        this.loadError = 'Could not load the catalog right now — please try again shortly.';
      });
  }

  note(itemId: string): string | null {
    return availabilityNote(this.availability.of(itemId));
  }

  addItem(item: PricedCatalogItem): void {
    if (this.availability.canAdd(item.id)) {
      this.draft.add(item);
    }
  }
}

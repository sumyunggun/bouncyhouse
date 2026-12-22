import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { PricedCatalogItem } from '../../core/catalog-item.model';
import { placeholderImageFor } from '../placeholder-image';

// A Catalog Item as a fixed-size card: every card is the same width and
// height whatever its name or description length (text is clamped), so
// grids line up. The featured card takes the brand pink fill and a hard
// shadow. Its round action links to the booking form, or, where the page
// lets the Customer pick items (addable), adds the item to their Booking.
// While a Promotion is live it shows the discounted price, with the
// regular price struck through. Where the page knows the item's
// availability on the Customer's event date it passes a note to show on
// the picture, and canAdd false when no more can be added.
@Component({
  selector: 'app-catalog-item-card',
  standalone: true,
  imports: [CurrencyPipe, RouterLink],
  templateUrl: './catalog-item-card.component.html',
  styleUrl: './catalog-item-card.component.css',
  host: { class: 'fixed-size' },
})
export class CatalogItemCardComponent {
  @Input({ required: true }) item!: PricedCatalogItem;
  @Input() addable = false;
  @Input() availabilityNote: string | null = null;
  @Input() canAdd = true;
  @Output() readonly add = new EventEmitter<PricedCatalogItem>();

  // The staffed Bar Service is the featured card wherever the catalog shows.
  get featured(): boolean {
    return this.item.kind === 'bar_service';
  }

  get discounted(): boolean {
    return this.item.effectivePrice < this.item.price;
  }

  get image(): string {
    return placeholderImageFor(this.item.name);
  }

  get nameId(): string {
    return `catalog-item-name-${this.item.id}`;
  }

  get kindLabel(): string {
    return this.featured ? 'Bar service' : 'Equipment';
  }
}

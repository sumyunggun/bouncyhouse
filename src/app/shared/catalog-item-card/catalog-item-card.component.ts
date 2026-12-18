import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { CatalogItem } from '../../core/catalog-item.model';
import { placeholderImageFor } from '../placeholder-image';

// A Catalog Item as a fixed-size card: every card is the same width and
// height whatever its name or description length (text is clamped), so
// grids line up. The featured card takes the brand pink fill and a hard
// shadow. Its round action links to the booking form, or, where the page
// lets the Customer pick items (addable), adds the item to their Booking.
@Component({
  selector: 'app-catalog-item-card',
  standalone: true,
  imports: [CurrencyPipe, RouterLink],
  templateUrl: './catalog-item-card.component.html',
  styleUrl: './catalog-item-card.component.css',
  host: { class: 'fixed-size' },
})
export class CatalogItemCardComponent {
  @Input({ required: true }) item!: CatalogItem;
  @Input() addable = false;
  @Output() readonly add = new EventEmitter<CatalogItem>();

  // The staffed Bar Service is the featured card wherever the catalog shows.
  get featured(): boolean {
    return this.item.kind === 'bar_service';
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

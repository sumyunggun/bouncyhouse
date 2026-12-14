import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { CatalogItem } from '../../core/catalog-item.model';

@Component({
  selector: 'app-catalog-item-card',
  standalone: true,
  imports: [CurrencyPipe],
  templateUrl: './catalog-item-card.component.html',
  styleUrl: './catalog-item-card.component.css',
})
export class CatalogItemCardComponent {
  @Input({ required: true }) item!: CatalogItem;
  @Input() ctaLabel = 'Add';
  @Output() ctaClick = new EventEmitter<CatalogItem>();
}

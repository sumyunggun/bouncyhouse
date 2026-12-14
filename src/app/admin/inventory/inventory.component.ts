import { Component } from '@angular/core';

// Catalog Item / Unit — db/schema/catalog.ts. kind mirrors
// catalog_item_kind ('equipment' | 'bar_service').
interface CatalogItemRow {
  name: string;
  kind: 'equipment' | 'bar_service';
  price: number;
  unitCount: number;
}

@Component({
  selector: 'app-admin-inventory',
  imports: [],
  templateUrl: './inventory.component.html',
  styleUrl: './inventory.component.css',
})
export class InventoryComponent {
  readonly catalogItems: CatalogItemRow[] = [
    { name: 'Jumping Castle', kind: 'equipment', price: 850, unitCount: 3 },
    { name: 'Stretch Tent', kind: 'equipment', price: 1200, unitCount: 2 },
    { name: 'Bar Service', kind: 'bar_service', price: 1500, unitCount: 1 },
  ];
}

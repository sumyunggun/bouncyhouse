import { Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CatalogItemCardComponent } from '../../shared/catalog-item-card/catalog-item-card.component';
import { CatalogService } from '../../core/catalog.service';
import { CatalogItem } from '../../core/catalog-item.model';

@Component({
  selector: 'app-products',
  standalone: true,
  imports: [RouterLink, CatalogItemCardComponent],
  templateUrl: './products.component.html',
  styleUrl: './products.component.css',
})
export class ProductsComponent implements OnInit {
  private readonly catalogService = inject(CatalogService);

  items: CatalogItem[] = [];
  loadError: string | null = null;

  ngOnInit(): void {
    this.catalogService
      .getAll()
      .then((items) => {
        this.items = items;
      })
      .catch(() => {
        this.loadError = 'Could not load the catalog right now — please try again shortly.';
      });
  }
}

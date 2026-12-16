import { Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HeroComponent } from './hero/hero.component';
import { CatalogItemCardComponent } from '../../shared/catalog-item-card/catalog-item-card.component';
import { CatalogService } from '../../core/catalog.service';
import { CatalogItem } from '../../core/catalog-item.model';

const FEATURED_COUNT = 4;

@Component({
  selector: 'app-landing',
  standalone: true,
  imports: [RouterLink, HeroComponent, CatalogItemCardComponent],
  templateUrl: './landing.component.html',
  styleUrl: './landing.component.css',
})
export class LandingComponent implements OnInit {
  private readonly catalogService = inject(CatalogService);

  featuredItems: CatalogItem[] = [];
  loadError: string | null = null;

  ngOnInit(): void {
    this.catalogService
      .getAll()
      .then((items) => {
        this.featuredItems = items.slice(0, FEATURED_COUNT);
      })
      .catch(() => {
        this.loadError = 'Could not load the catalog right now — please try again shortly.';
      });
  }
}

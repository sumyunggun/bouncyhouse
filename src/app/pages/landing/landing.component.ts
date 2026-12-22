import { Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BarServiceComponent } from './bar-service/bar-service.component';
import { HeroComponent } from './hero/hero.component';
import { HowItWorksComponent } from './how-it-works/how-it-works.component';
import { MoodsComponent } from './moods/moods.component';
import { PromoComponent } from './promo/promo.component';
import { ReviewsComponent } from './reviews/reviews.component';
import { WhyUsComponent } from './why-us/why-us.component';
import { CatalogItemCardComponent } from '../../shared/catalog-item-card/catalog-item-card.component';
import { CatalogService } from '../../core/catalog.service';
import { PricedCatalogItem } from '../../core/catalog-item.model';

const FEATURED_COUNT = 6;

@Component({
  selector: 'app-landing',
  standalone: true,
  imports: [
    RouterLink,
    HeroComponent,
    CatalogItemCardComponent,
    WhyUsComponent,
    MoodsComponent,
    BarServiceComponent,
    ReviewsComponent,
    HowItWorksComponent,
    PromoComponent,
  ],
  templateUrl: './landing.component.html',
  styleUrl: './landing.component.css',
})
export class LandingComponent implements OnInit {
  private readonly catalogService = inject(CatalogService);

  featuredItems: PricedCatalogItem[] = [];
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

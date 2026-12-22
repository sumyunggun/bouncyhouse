import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PROMO } from '../../../core/landing-content/promo';
import { LandingContentService } from '../../../core/landing-content.service';

// Seasonal promo block in deep purple, with a sticker over its corner. The
// copy is landing content.
@Component({
  selector: 'app-promo',
  imports: [RouterLink],
  templateUrl: './promo.component.html',
  styleUrl: './promo.component.css',
})
export class PromoComponent {
  readonly content = inject(LandingContentService);
  readonly fields = PROMO;
}

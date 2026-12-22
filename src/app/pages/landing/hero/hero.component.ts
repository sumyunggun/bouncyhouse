import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HERO } from '../../../core/landing-content/hero';
import { LandingContentService } from '../../../core/landing-content.service';

// Full-screen split hero: deep purple copy block with the two CTAs, a
// full-bleed illustration, a starburst sticker over the seam and a ticker
// strip along the bottom. Copy and picture are landing content.
@Component({
  selector: 'app-hero',
  imports: [RouterLink],
  templateUrl: './hero.component.html',
  styleUrl: './hero.component.css',
})
export class HeroComponent {
  readonly content = inject(LandingContentService);
  readonly fields = HERO;
}

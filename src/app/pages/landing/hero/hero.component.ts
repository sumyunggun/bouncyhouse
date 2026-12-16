import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

// Full-screen split hero: deep purple copy block with the two CTAs, a
// full-bleed illustration, a starburst sticker over the seam and a ticker
// strip along the bottom.
@Component({
  selector: 'app-hero',
  imports: [RouterLink],
  templateUrl: './hero.component.html',
  styleUrl: './hero.component.css',
})
export class HeroComponent {
  readonly tickerItems = [
    'Jumping castles',
    'Stretch & cabana tents',
    'Staffed bar',
    'Mobile fridge',
    'Generators',
    'Tables & chairs',
    'Themed decor',
    'Free Local delivery',
  ];
}

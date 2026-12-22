import { Component, inject } from '@angular/core';
import { MOODS } from '../../../core/landing-content/moods';
import { LandingContentService } from '../../../core/landing-content.service';

// Your event / 03: three staggered event moods, the first one featured.
// Copy and pictures are landing content.
@Component({
  selector: 'app-moods',
  templateUrl: './moods.component.html',
  styleUrl: './moods.component.css',
})
export class MoodsComponent {
  readonly content = inject(LandingContentService);
  readonly fields = MOODS;
}

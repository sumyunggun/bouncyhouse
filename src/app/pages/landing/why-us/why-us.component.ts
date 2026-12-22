import { Component, inject } from '@angular/core';
import { WHY_US } from '../../../core/landing-content/why-us';
import { LandingContentService } from '../../../core/landing-content.service';

// Why us / 02: three colour-blocked panels, copy | illustration | four
// feature points. Copy and picture are landing content.
@Component({
  selector: 'app-why-us',
  templateUrl: './why-us.component.html',
  styleUrl: './why-us.component.css',
})
export class WhyUsComponent {
  readonly content = inject(LandingContentService);
  readonly fields = WHY_US;
  readonly icons = ['truck', 'pin', 'glass', 'sparkle'];
}

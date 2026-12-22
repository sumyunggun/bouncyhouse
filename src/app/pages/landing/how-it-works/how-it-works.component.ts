import { Component, inject } from '@angular/core';
import { HOW_IT_WORKS } from '../../../core/landing-content/how-it-works';
import { LandingContentService } from '../../../core/landing-content.service';

// How it works / 06: five numbered steps on a connecting line. The copy is
// landing content.
@Component({
  selector: 'app-how-it-works',
  templateUrl: './how-it-works.component.html',
  styleUrl: './how-it-works.component.css',
})
export class HowItWorksComponent {
  readonly content = inject(LandingContentService);
  readonly fields = HOW_IT_WORKS;
  readonly icons = ['pointer', 'send', 'check', 'truck', 'party'];
}

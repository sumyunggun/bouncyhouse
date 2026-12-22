import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BAR } from '../../../core/landing-content/bar';
import { LandingContentService } from '../../../core/landing-content.service';

// The bar / 04: illustration | copy with spec rows and a CTA. Copy and
// picture are landing content.
@Component({
  selector: 'app-bar-service',
  imports: [RouterLink],
  templateUrl: './bar-service.component.html',
  styleUrl: './bar-service.component.css',
})
export class BarServiceComponent {
  readonly content = inject(LandingContentService);
  readonly fields = BAR;
}

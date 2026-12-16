import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

// The bar / 04: illustration | copy with spec rows and a CTA.
@Component({
  selector: 'app-bar-service',
  imports: [RouterLink],
  templateUrl: './bar-service.component.html',
  styleUrl: './bar-service.component.css',
})
export class BarServiceComponent {
  readonly specs = [
    { term: 'Bartender', detail: 'Staffed for your event' },
    { term: 'Cold drinks', detail: 'We also hire out a mobile fridge' },
    { term: 'Booking', detail: 'We confirm the details with you' },
  ];
}

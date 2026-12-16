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
    ['Bartender', 'Staffed for your event'],
    ['Cold drinks', 'Add a mobile fridge'],
    ['Booking', 'Request it with the rest of your hire'],
  ];
}

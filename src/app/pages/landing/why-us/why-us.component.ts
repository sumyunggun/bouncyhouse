import { Component } from '@angular/core';

// Why us / 02: three colour-blocked panels, copy | illustration | four
// feature points.
@Component({
  selector: 'app-why-us',
  templateUrl: './why-us.component.html',
  styleUrl: './why-us.component.css',
})
export class WhyUsComponent {
  readonly features = [
    { icon: 'truck', title: 'Delivered to you', text: 'We deliver to your event.' },
    { icon: 'pin', title: 'Free Local delivery', text: 'No delivery fee in our Local zone. Further out, we confirm the price with you.' },
    { icon: 'glass', title: 'A staffed bar', text: 'A staffed bar service, so you can be a guest.' },
    { icon: 'sparkle', title: 'No account needed', text: 'Request a Booking with just your contact details and date.' },
  ];
}

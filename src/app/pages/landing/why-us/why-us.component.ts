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
    { icon: 'truck', title: 'Delivered & set up', text: 'We bring it, set it up and check it works.' },
    { icon: 'pin', title: 'Free Local delivery', text: 'No delivery fee in our Local zone. Further out, we quote.' },
    { icon: 'glass', title: 'A staffed bar', text: 'Our bartender runs the bar, so you can be a guest.' },
    { icon: 'sparkle', title: 'Clean & safe', text: 'Equipment is cleaned and checked between bookings.' },
  ];
}

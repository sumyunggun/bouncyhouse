import { Component } from '@angular/core';

// How it works / 06: five numbered steps on a connecting line.
@Component({
  selector: 'app-how-it-works',
  templateUrl: './how-it-works.component.html',
  styleUrl: './how-it-works.component.css',
})
export class HowItWorksComponent {
  readonly steps = [
    { icon: 'pointer', title: 'Browse', text: 'See what we offer in the catalog.' },
    { icon: 'send', title: 'Request', text: 'Send your name, contact details, date and delivery zone.' },
    { icon: 'check', title: 'We confirm', text: 'We confirm the details with you, including availability and delivery.' },
    { icon: 'truck', title: 'Delivery', text: 'We deliver to your event.' },
    { icon: 'party', title: 'Party', text: 'Enjoy the day.' },
  ];
}

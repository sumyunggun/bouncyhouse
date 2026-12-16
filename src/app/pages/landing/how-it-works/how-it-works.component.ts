import { Component } from '@angular/core';

// How it works / 06: five numbered steps on a connecting line.
@Component({
  selector: 'app-how-it-works',
  templateUrl: './how-it-works.component.html',
  styleUrl: './how-it-works.component.css',
})
export class HowItWorksComponent {
  readonly steps = [
    { icon: 'pointer', title: 'Pick', text: 'Choose what you need from the catalog.' },
    { icon: 'send', title: 'Request', text: 'Send your date and where the party is.' },
    { icon: 'check', title: 'We confirm', text: 'We confirm availability, delivery and the deposit.' },
    { icon: 'truck', title: 'Delivered & set up', text: 'We bring it and set it up before you start.' },
    { icon: 'party', title: 'Party', text: 'Enjoy the day.' },
  ];
}

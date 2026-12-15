import { Component } from '@angular/core';
import { SAMPLE_BOOKINGS } from './bookings.data';

@Component({
  selector: 'app-admin-bookings',
  imports: [],
  templateUrl: './bookings.component.html',
  styleUrl: './bookings.component.css',
})
export class BookingsComponent {
  readonly bookings = SAMPLE_BOOKINGS;
}

import { Component } from '@angular/core';

// Booking — GLOSSARY.md "Booking". Placeholder rows only (Phase 2b is UI
// shape + role-gating, not a real Supabase query — see docs/spec.md §2).
interface BookingRow {
  customerName: string;
  itemsBooked: string;
  eventDate: string;
  status: string;
}

@Component({
  selector: 'app-admin-bookings',
  imports: [],
  templateUrl: './bookings.component.html',
  styleUrl: './bookings.component.css',
})
export class BookingsComponent {
  readonly bookings: BookingRow[] = [
    {
      customerName: 'Naledi Mokoena',
      itemsBooked: 'Jumping Castle #2, Tables & Chairs',
      eventDate: '2027-01-17',
      status: 'confirmed',
    },
    {
      customerName: 'Johan Pretorius',
      itemsBooked: 'Stretch Tent, Bar Service',
      eventDate: '2027-01-24',
      status: 'pending',
    },
    {
      customerName: 'Thandiwe Dlamini',
      itemsBooked: 'Mobile Fridge, Generator',
      eventDate: '2027-02-02',
      status: 'confirmed',
    },
  ];
}

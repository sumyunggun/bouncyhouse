// Booking — GLOSSARY.md "Booking". Placeholder rows only (Phase 2b is UI
// shape + role-gating, not a real Supabase query — see docs/spec.md §2).
// Shared by the Bookings section and the admin home summary.
export interface BookingRow {
  customerName: string;
  itemsBooked: string;
  eventDate: string;
  status: string;
}

export const SAMPLE_BOOKINGS: readonly Readonly<BookingRow>[] = [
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

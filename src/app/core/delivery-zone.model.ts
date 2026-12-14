// Delivery Zone — a named, flat-rate area used to price delivery for a
// Booking (see GLOSSARY.md "Delivery Zone"). fee === null means Price On
// Application (POA).
export interface DeliveryZone {
  id: string;
  name: string;
  fee: number | null;
}

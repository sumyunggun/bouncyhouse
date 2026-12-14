// Pure, framework-free validation for the Book and Inquire forms — matches
// Booking/Inquiry's data model (docs/spec.md §2, GLOSSARY.md). Kept out of
// Angular's reactive-forms Validators so the rules themselves are testable
// without TestBed/component setup.

export type FormErrors = Record<string, string>;

function isBlank(value: string): boolean {
  return value.trim().length === 0;
}

function isPastDate(isoDate: string): boolean {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const eventDate = new Date(isoDate);
  return eventDate.getTime() < today.getTime();
}

export interface BookingFormInput {
  customerName: string;
  customerContact: string;
  eventDate: string;
  deliveryZoneId: string;
}

export function validateBookingForm(input: BookingFormInput): FormErrors {
  const errors: FormErrors = {};

  if (isBlank(input.customerName)) {
    errors['customerName'] = 'Please enter your name.';
  }

  if (isBlank(input.customerContact)) {
    errors['customerContact'] = 'Please enter a phone number or email so we can reach you.';
  }

  if (isBlank(input.eventDate) || isPastDate(input.eventDate)) {
    errors['eventDate'] = 'Event date must be today or later.';
  }

  if (isBlank(input.deliveryZoneId)) {
    errors['deliveryZoneId'] = 'Please choose a delivery zone.';
  }

  return errors;
}

export interface InquiryFormInput {
  customerName: string;
  customerContact: string;
  eventDate: string;
  guestCount: number | null;
  note?: string;
}

export function validateInquiryForm(input: InquiryFormInput): FormErrors {
  const errors: FormErrors = {};

  if (isBlank(input.customerName)) {
    errors['customerName'] = 'Please enter your name.';
  }

  if (isBlank(input.customerContact)) {
    errors['customerContact'] = 'Please enter a phone number or email so we can reach you.';
  }

  if (isBlank(input.eventDate) || isPastDate(input.eventDate)) {
    errors['eventDate'] = 'Event date must be today or later.';
  }

  if (input.guestCount !== null && input.guestCount < 1) {
    errors['guestCount'] = 'Guest count must be at least 1.';
  }

  return errors;
}

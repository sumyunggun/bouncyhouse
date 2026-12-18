// Pure, framework-free validation for the Book and Inquire forms — matches
// Booking/Inquiry's data model (db/schema/bookings.ts, db/schema/inquiries.ts,
// GLOSSARY.md). Kept out of Angular's reactive-forms Validators so the rules
// themselves are testable without TestBed/component setup.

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

// customerName/customerContact/eventDate travel together and validate
// identically on both Booking and Inquiry (they're both "who's asking and
// when", per GLOSSARY.md's Customer/Booking/Inquiry definitions) — shared
// here so the two forms' rules can't drift apart.
export interface ContactDetails {
  customerName: string;
  customerContact: string;
  eventDate: string;
}

function validateContactDetails(input: ContactDetails): FormErrors {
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

  return errors;
}

// Something@something.something with no spaces: enough to catch a typo,
// not a full address check.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// customerEmail is optional: blank means none.
export interface BookingFormInput extends ContactDetails {
  customerEmail: string;
  deliveryZoneId: string;
}

export function validateBookingForm(input: BookingFormInput): FormErrors {
  const errors = validateContactDetails(input);

  if (!isBlank(input.customerEmail) && !EMAIL.test(input.customerEmail.trim())) {
    errors['customerEmail'] = 'Please enter a valid email address, or leave it blank.';
  }

  if (isBlank(input.deliveryZoneId)) {
    errors['deliveryZoneId'] = 'Please choose a delivery zone.';
  }

  return errors;
}

export interface InquiryFormInput extends ContactDetails {
  guestCount: number | null;
  note?: string;
}

export function validateInquiryForm(input: InquiryFormInput): FormErrors {
  const errors = validateContactDetails(input);

  if (input.guestCount !== null && input.guestCount < 1) {
    errors['guestCount'] = 'Guest count must be at least 1.';
  }

  return errors;
}

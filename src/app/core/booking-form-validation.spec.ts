import { validateBookingForm, validateInquiryForm } from './booking-form-validation';

describe('validateBookingForm', () => {
  const validInput = {
    customerName: 'Thandi Mokoena',
    customerContact: '0821234567',
    customerEmail: '',
    eventDate: '2099-01-01',
    deliveryZoneId: 'local',
  };

  it('returns no errors for a fully valid booking', () => {
    expect(validateBookingForm(validInput)).toEqual({});
  });

  it('requires a customer name', () => {
    const errors = validateBookingForm({ ...validInput, customerName: '' });
    expect(errors['customerName']).toBe('Please enter your name.');
  });

  it('requires a customer contact', () => {
    const errors = validateBookingForm({ ...validInput, customerContact: '  ' });
    expect(errors['customerContact']).toBe('Please enter a phone number or email so we can reach you.');
  });

  it('requires an event date that is not in the past', () => {
    const errors = validateBookingForm({ ...validInput, eventDate: '2000-01-01' });
    expect(errors['eventDate']).toBe('Event date must be today or later.');
  });

  it('requires a delivery zone to be chosen', () => {
    const errors = validateBookingForm({ ...validInput, deliveryZoneId: '' });
    expect(errors['deliveryZoneId']).toBe('Please choose a delivery zone.');
  });

  it('accepts a booking with an email address', () => {
    expect(validateBookingForm({ ...validInput, customerEmail: ' thandi@example.co.za ' })).toEqual({});
  });

  it('refuses an email address that cannot be one', () => {
    for (const customerEmail of ['thandi', 'thandi@', '@example.com', 'thandi @example.com', 'thandi@example']) {
      const errors = validateBookingForm({ ...validInput, customerEmail });
      expect(errors['customerEmail']).withContext(customerEmail).toBe('Please enter a valid email address, or leave it blank.');
    }
  });
});

describe('validateInquiryForm', () => {
  const validInput = {
    customerName: 'Thandi Mokoena',
    customerContact: '0821234567',
    eventDate: '2099-01-01',
    guestCount: 50,
  };

  it('returns no errors for a fully valid inquiry', () => {
    expect(validateInquiryForm(validInput)).toEqual({});
  });

  it('requires a positive guest count when provided', () => {
    const errors = validateInquiryForm({ ...validInput, guestCount: 0 });
    expect(errors['guestCount']).toBe('Guest count must be at least 1.');
  });

  it('allows a missing guest count (optional per the data model)', () => {
    const errors = validateInquiryForm({ ...validInput, guestCount: null });
    expect(errors['guestCount']).toBeUndefined();
  });
});

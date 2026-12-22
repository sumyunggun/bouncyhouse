import { describe, expect, test } from 'bun:test';
import { renderEmail, TemplateError } from './templates.ts';

// The staff_new_booking and staff_new_inquiry templates (issue #38),
// rendering payloads shaped as migration staff_new_item_notifications
// queues them.

const booking = (overrides: Record<string, unknown> = {}) => ({
  customer_name: 'Sam Mokoena',
  event_date: '2028-03-04',
  delivery_zone: 'Local',
  item_count: 3,
  admin_url: 'https://shop.example.test/admin/bookings',
  ...overrides,
});

const inquiry = (overrides: Record<string, unknown> = {}) => ({
  customer_name: 'Lerato Dube',
  event_date: '2028-05-06',
  guest_count: 40,
  excerpt: 'Can we have the castle on the lawn?',
  admin_url: 'https://shop.example.test/admin/inquiries',
  ...overrides,
});

describe('the new Booking staff email', () => {
  test('gives the name, date, zone, item count and a link to Bookings', () => {
    const email = renderEmail('staff_new_booking', booking());
    expect(email.subject).toBe('New Booking request: Sam Mokoena, Saturday 4 March 2028');
    expect(email.text).toContain(
      'Customer: Sam Mokoena\nEvent date: Saturday 4 March 2028\nDelivery zone: Local\nItems: 3\n',
    );
    expect(email.text).toContain('Open Bookings: https://shop.example.test/admin/bookings');
    expect(email.text).toContain('Switch them off under My notifications');
    expect(email.html).toContain('<a href="https://shop.example.test/admin/bookings">Open Bookings</a>');
  });

  test('outside every Delivery Zone it says delivery is priced on application', () => {
    const email = renderEmail('staff_new_booking', booking({ delivery_zone: null }));
    expect(email.text).toContain('Delivery zone: outside the delivery zones (price on application)');
  });

  test('with no admin link it says where to look instead', () => {
    const email = renderEmail('staff_new_booking', booking({ admin_url: null }));
    expect(email.text).toContain('Open Bookings in the admin area to see the details.');
    expect(email.html).not.toContain('<a ');
  });

  test('a name carrying header or markup injection stays inert text', () => {
    const email = renderEmail(
      'staff_new_booking',
      booking({ customer_name: 'Sam\r\nBcc: everyone@example.test\r\n<img src=x onerror=alert(1)>', delivery_zone: '<b>Local</b>' }),
    );
    expect(email.subject).not.toMatch(/[\r\n]/);
    expect(email.text.split('\n').some((line) => line.startsWith('Bcc:'))).toBe(false);
    expect(email.html).not.toContain('<img');
    expect(email.html).not.toContain('<b>');
    expect(email.html).toContain('Customer: Sam Bcc: everyone@example.test &lt;img src=x onerror=alert(1)&gt;');
    expect(email.html).toContain('Delivery zone: &lt;b&gt;Local&lt;/b&gt;');
  });

  for (const [label, payload] of [
    ['a missing name', booking({ customer_name: ' ' })],
    ['an impossible date', booking({ event_date: '2028-02-31' })],
    ['a negative item count', booking({ item_count: -1 })],
    ['a fractional item count', booking({ item_count: 1.5 })],
    ['a non-https link', booking({ admin_url: 'http://shop.example.test/admin/bookings' })],
    ['a script link', booking({ admin_url: 'javascript:alert(1)' })],
    ['a link that breaks out of the attribute', booking({ admin_url: 'https://x.test/"><script>' })],
    ['a link outside the admin area', booking({ admin_url: 'https://shop.example.test/review/x' })],
    ['a link with a user part', booking({ admin_url: 'https://evil@shop.example.test/admin/bookings' })],
    ['a non-object payload', ['nope']],
  ] as const) {
    test(`refuses a payload with ${label}`, () => {
      expect(() => renderEmail('staff_new_booking', payload)).toThrow(TemplateError);
    });
  }
});

describe('the new Inquiry staff email', () => {
  test('gives the name, date, guests, the excerpt and a link to Inquiries', () => {
    const email = renderEmail('staff_new_inquiry', inquiry());
    expect(email.subject).toBe('New Inquiry: Lerato Dube, Saturday 6 May 2028');
    expect(email.text).toContain(
      'Customer: Lerato Dube\nEvent date: Saturday 6 May 2028\nGuests: 40\nNote: Can we have the castle on the lawn?\n',
    );
    expect(email.html).toContain('<a href="https://shop.example.test/admin/inquiries">Open Inquiries</a>');
  });

  test('with no guest count or note it says so and leaves the note out', () => {
    const email = renderEmail('staff_new_inquiry', inquiry({ guest_count: null, excerpt: null }));
    expect(email.text).toContain('Guests: not given');
    expect(email.text).not.toContain('Note:');
  });

  test('an excerpt carrying markup stays inert text', () => {
    const email = renderEmail('staff_new_inquiry', inquiry({ excerpt: '<a href="https://evil.test">click</a>\r\nBcc: x@y.z' }));
    expect(email.html).not.toContain('evil.test">');
    expect(email.html).toContain('Note: &lt;a href=&quot;https://evil.test&quot;&gt;click&lt;/a&gt; Bcc: x@y.z');
    expect(email.text.split('\n').some((line) => line.startsWith('Bcc:'))).toBe(false);
  });

  for (const [label, payload] of [
    ['a whole note instead of an excerpt', inquiry({ excerpt: 'x'.repeat(141) })],
    ['a zero guest count', inquiry({ guest_count: 0 })],
    ['a missing date', inquiry({ event_date: null })],
    ['a non-https link', inquiry({ admin_url: 'ftp://shop.example.test' })],
  ] as const) {
    test(`refuses a payload with ${label}`, () => {
      expect(() => renderEmail('staff_new_inquiry', payload)).toThrow(TemplateError);
    });
  }
});

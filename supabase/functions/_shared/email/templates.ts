import { escapeHtml, singleLine } from './message.ts';

// The emails the outbox can send, by template key (email_outbox.template).
// Each template turns the payload queued with its row into a subject and a
// plain-text and HTML body. Customer-supplied values go through
// singleLine() in the subject and text, and escapeHtml() in the HTML, so
// they can neither start a header nor add markup. docs/email.md describes
// how to add a template.

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

// A payload its template cannot render, or an unknown template. Retrying
// cannot fix either, so the sender marks the row failed at once.
export class TemplateError extends Error {}

type Template = (payload: unknown) => RenderedEmail;

const TEMPLATES: Record<string, Template> = {
  booking_confirmation: bookingConfirmation,
  review_request: reviewRequest,
};

export function renderEmail(template: string, payload: unknown): RenderedEmail {
  if (!Object.hasOwn(TEMPLATES, template)) throw new TemplateError(`no email template named ${template}`);
  return TEMPLATES[template](payload);
}

// Shared payload checks: each returns the value or throws TemplateError
// naming the template and field.

function record(template: string, payload: unknown): Record<string, unknown> {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new TemplateError(`${template}: the payload is not an object`);
  }
  return payload as Record<string, unknown>;
}

function text(template: string, value: unknown, field: string): string {
  if (typeof value !== 'string' || singleLine(value) === '') {
    throw new TemplateError(`${template}: ${field} is missing`);
  }
  return singleLine(value);
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// A calendar date (YYYY-MM-DD, as Postgres prints a date) written out in
// full, e.g. "Saturday 4 March 2028". Worked out in UTC from the date
// alone, so the sender's time zone never shifts the day.
function longDate(template: string, value: unknown, field: string): string {
  const match = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  const date = match ? new Date(Date.UTC(+match[1], +match[2] - 1, +match[3])) : null;
  if (!match || !date || date.getUTCDate() !== +match[3] || date.getUTCMonth() !== +match[2] - 1) {
    throw new TemplateError(`${template}: ${field} is not a date`);
  }
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

// Payload: customer_name, event_date (YYYY-MM-DD), delivery_zone (the
// Delivery Zone's name, or null outside every zone) and items, each a
// Catalog Item name and a quantity. Queued by
// queue_booking_confirmation() (drizzle/0028).
function bookingConfirmation(payload: unknown): RenderedEmail {
  const t = 'booking_confirmation';
  const p = record(t, payload);
  const name = text(t, p['customer_name'], 'customer_name');
  const date = longDate(t, p['event_date'], 'event_date');
  const zone =
    p['delivery_zone'] === null
      ? 'outside our delivery zones (price on application)'
      : text(t, p['delivery_zone'], 'delivery_zone');
  if (!Array.isArray(p['items']) || p['items'].length === 0) throw new TemplateError(`${t}: items is empty`);
  const items = p['items'].map((raw) => {
    const item = record(t, raw);
    const quantity = item['quantity'];
    if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1) {
      throw new TemplateError(`${t}: an item quantity is not a positive whole number`);
    }
    return `${quantity} x ${text(t, item['name'], 'an item name')}`;
  });

  const intro = 'Thank you for your booking request. We have received it and will contact you to confirm the details and the deposit.';
  const note = 'This email confirms that we received your request. Your booking is confirmed once we have been in touch.';

  return {
    subject: `We received your booking request for ${date}`,
    text: [
      `Hi ${name},`,
      '',
      intro,
      '',
      `Event date: ${date}`,
      `Delivery zone: ${zone}`,
      '',
      'Items:',
      ...items.map((line) => `- ${line}`),
      '',
      note,
      '',
    ].join('\n'),
    html: [
      `<p>Hi ${escapeHtml(name)},</p>`,
      `<p>${escapeHtml(intro)}</p>`,
      `<p>Event date: ${escapeHtml(date)}<br>Delivery zone: ${escapeHtml(zone)}</p>`,
      '<p>Items:</p>',
      `<ul>${items.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>`,
      `<p>${escapeHtml(note)}</p>`,
    ].join('\n'),
  };
}

// The link queue_review_requests() builds: the site_url origin, then
// /review/ and the 43-character URL-safe token. Nothing else is accepted,
// so a payload can never put other text, markup or a header into the email.
const REVIEW_LINK = /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?\/review\/[A-Za-z0-9_-]{43}$/;

// Payload: customer_name, event_date and expires_on (YYYY-MM-DD), and
// secret_review_url, the single-use review link. Queued by
// queue_review_requests() (migration review_link). The outbox drops every
// secret_ key once the row is sent or failed, so a row reset to pending
// afterwards fails here instead of sending a link-less email.
function reviewRequest(payload: unknown): RenderedEmail {
  const t = 'review_request';
  const p = record(t, payload);
  const name = text(t, p['customer_name'], 'customer_name');
  const date = longDate(t, p['event_date'], 'event_date');
  const expires = longDate(t, p['expires_on'], 'expires_on');
  const link = p['secret_review_url'];
  if (typeof link !== 'string' || !REVIEW_LINK.test(link)) {
    throw new TemplateError(`${t}: secret_review_url is not a review link`);
  }

  const intro = `Thank you for celebrating with us on ${date}. We would love to hear how it went.`;
  const ask = 'You can leave a short review here:';
  const note = `The link is yours alone and works once, until ${expires}. Your review appears on our website once we have read it.`;

  return {
    subject: `How was your event on ${date}?`,
    text: [`Hi ${name},`, '', intro, ask, '', link, '', note, ''].join('\n'),
    html: [
      `<p>Hi ${escapeHtml(name)},</p>`,
      `<p>${escapeHtml(intro)} ${escapeHtml(ask)}</p>`,
      `<p><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`,
      `<p>${escapeHtml(note)}</p>`,
    ].join('\n'),
  };
}

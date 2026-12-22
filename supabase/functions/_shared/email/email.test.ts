import { describe, expect, test } from 'bun:test';
import { describeError, escapeHtml, isDeliverableAddress, singleLine } from './message.ts';
import { renderEmail, TemplateError } from './templates.ts';
import { MAX_ATTEMPTS, retryDelaySeconds } from './retry.ts';
import { ConfigError, smtpConfigFromEnv } from './transport.ts';
import { bearerTokenMatches } from './auth.ts';
import { sendPending } from './sender.ts';
import type { OutboxRow, OutboxStore } from './outbox.ts';
import type { MailTransport, OutgoingEmail } from './transport.ts';

const confirmation = (overrides: Record<string, unknown> = {}) => ({
  customer_name: 'Sam Mokoena',
  event_date: '2028-03-04',
  delivery_zone: 'Local',
  items: [
    { name: 'Cabana Tent', quantity: 1 },
    { name: 'Generator', quantity: 2 },
  ],
  ...overrides,
});

describe('addresses', () => {
  for (const ok of ['a@b.co', 'a.b+c@x.y.za', 'émile@exämple.co.za']) {
    test(`accepts ${ok}`, () => expect(isDeliverableAddress(ok)).toBe(true));
  }
  for (const bad of [
    '',
    'a@b',
    'a b@c.d',
    'a@b.co\r\nBcc: x@y.z',
    'a@b.co\nBcc: x@y.z',
    'a;b@c.d',
    'a,b@c.d',
    '<a@b.c>',
    'a"b@c.d',
    'x@@y.z',
    'a@c..d',
    'a@b.co.',
    `${'a'.repeat(250)}@b.co`,
  ]) {
    test(`refuses ${JSON.stringify(bad)}`, () => expect(isDeliverableAddress(bad)).toBe(false));
  }
});

describe('escaping', () => {
  test('escapeHtml escapes every character that can start or end markup or an attribute', () => {
    expect(escapeHtml(`<script>alert("x")</script> & 'y'`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;',
    );
  });

  test('singleLine turns every line break and control character into one space', () => {
    expect(singleLine('Sam\r\nBcc: evil@example.test\u2028\u0085\tX\u0000')).toBe('Sam Bcc: evil@example.test X');
  });

  test('describeError keeps one short line and never more than 500 characters', () => {
    expect(describeError(new Error('550 no\r\nsuch user'))).toBe('550 no such user');
    expect(describeError('plain')).toBe('plain');
    expect(describeError(new Error('x'.repeat(2000))).length).toBe(500);
  });
});

describe('the booking confirmation template', () => {
  test('lists the items with quantities, the event date and the Delivery Zone', () => {
    const email = renderEmail('booking_confirmation', confirmation());
    expect(email.subject).toBe('We received your booking request for Saturday 4 March 2028');
    expect(email.text).toContain('Hi Sam Mokoena,');
    expect(email.text).toContain('Event date: Saturday 4 March 2028');
    expect(email.text).toContain('Delivery zone: Local');
    expect(email.text).toContain('- 1 x Cabana Tent\n- 2 x Generator');
    expect(email.html).toContain('<li>2 x Generator</li>');
    expect(email.html).toContain('Saturday 4 March 2028');
  });

  test('a Booking outside every Delivery Zone says delivery is priced on application', () => {
    const email = renderEmail('booking_confirmation', confirmation({ delivery_zone: null }));
    expect(email.text).toContain('Delivery zone: outside our delivery zones (price on application)');
  });

  test('a name carrying header or markup injection stays inert text', () => {
    const email = renderEmail(
      'booking_confirmation',
      confirmation({
        customer_name: 'Sam\r\nBcc: everyone@example.test\r\n\r\n<img src=x onerror=alert(1)>',
        items: [{ name: '<b>Castle</b>', quantity: 1 }],
      }),
    );
    expect(email.subject).not.toMatch(/[\r\n]/);
    expect(email.text).toContain('Hi Sam Bcc: everyone@example.test <img src=x onerror=alert(1)>,');
    expect(email.text.split('\n').some((line) => line.startsWith('Bcc:'))).toBe(false);
    expect(email.html).not.toContain('<img');
    expect(email.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(email.html).toContain('&lt;b&gt;Castle&lt;/b&gt;');
  });

  for (const [label, payload] of [
    ['no items', confirmation({ items: [] })],
    ['a missing name', confirmation({ customer_name: '  ' })],
    ['a malformed date', confirmation({ event_date: '04/03/2028' })],
    ['an impossible date', confirmation({ event_date: '2028-02-31' })],
    ['a zero quantity', confirmation({ items: [{ name: 'Tent', quantity: 0 }] })],
    ['a non-object payload', 'nope'],
  ] as const) {
    test(`refuses a payload with ${label}`, () => {
      expect(() => renderEmail('booking_confirmation', payload)).toThrow(TemplateError);
    });
  }

  test('refuses an unknown template', () => {
    expect(() => renderEmail('no_such_template', {})).toThrow(TemplateError);
  });
});

describe('retry policy', () => {
  test('backs off after each failed attempt, then gives up', () => {
    const delays = Array.from({ length: MAX_ATTEMPTS }, (_, i) => retryDelaySeconds(i + 1));
    expect(delays).toEqual([60, 300, 1800, 7200, null]);
    expect(retryDelaySeconds(MAX_ATTEMPTS + 1)).toBeNull();
  });
});

describe('SMTP settings come from the environment', () => {
  const env = (values: Record<string, string>) => (name: string) => values[name];
  const complete = {
    SMTP_HOST: 'smtp.example.test',
    SMTP_USER: 'bookings@example.test',
    SMTP_PASSWORD: 'secret-value',
    EMAIL_FROM: 'Bookings <bookings@example.test>',
  };

  test('defaults to port 465 with implicit TLS', () => {
    expect(smtpConfigFromEnv(env(complete))).toEqual({
      host: 'smtp.example.test',
      port: 465,
      secure: true,
      user: 'bookings@example.test',
      password: 'secret-value',
      from: 'Bookings <bookings@example.test>',
    });
  });

  test('uses STARTTLS on any other allowed port', () => {
    expect(smtpConfigFromEnv(env({ ...complete, SMTP_PORT: '2525' }))).toMatchObject({ port: 2525, secure: false });
  });

  for (const port of ['25', '587']) {
    test(`refuses port ${port}, which Supabase Edge Functions block`, () => {
      expect(() => smtpConfigFromEnv(env({ ...complete, SMTP_PORT: port }))).toThrow(ConfigError);
    });
  }

  test('names every missing setting, and never echoes a value', () => {
    let message = '';
    try {
      smtpConfigFromEnv(env({ SMTP_PASSWORD: 'secret-value' }));
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('SMTP_HOST');
    expect(message).toContain('SMTP_USER');
    expect(message).toContain('EMAIL_FROM');
    expect(message).not.toContain('secret-value');
  });

  test('refuses a From address that could inject a header', () => {
    expect(() => smtpConfigFromEnv(env({ ...complete, EMAIL_FROM: 'x@example.test\r\nBcc: y@example.test' }))).toThrow(
      ConfigError,
    );
  });
});

describe('the sender is only run by a caller holding its token', () => {
  test('matches the exact bearer token only', () => {
    expect(bearerTokenMatches('Bearer s3cret-token', 's3cret-token')).toBe(true);
    expect(bearerTokenMatches('Bearer s3cret-tokem', 's3cret-token')).toBe(false);
    expect(bearerTokenMatches('Bearer s3cret', 's3cret-token')).toBe(false);
    expect(bearerTokenMatches('s3cret-token', 's3cret-token')).toBe(false);
    expect(bearerTokenMatches(null, 's3cret-token')).toBe(false);
    expect(bearerTokenMatches('Bearer ', '')).toBe(false);
  });
});

// Exercises sendPending's decisions with the claimed rows handed in
// directly; tests/rls/email-outbox.test.ts runs it against the real store.
describe('sendPending', () => {
  class Store implements OutboxStore {
    readonly outcomes: string[] = [];
    constructor(private rows: OutboxRow[]) {}
    async claim(): Promise<OutboxRow[]> {
      const rows = this.rows;
      this.rows = [];
      return rows;
    }
    async markSent(id: string) {
      this.outcomes.push(`${id} sent`);
    }
    async markRetry(id: string, error: string, delaySeconds: number) {
      this.outcomes.push(`${id} retry in ${delaySeconds}s: ${error}`);
    }
    async markFailed(id: string, error: string) {
      this.outcomes.push(`${id} failed: ${error}`);
    }
  }

  const row = (id: string, overrides: Partial<OutboxRow> = {}): OutboxRow => ({
    id,
    template: 'booking_confirmation',
    toAddress: `${id}@example.test`,
    payload: confirmation(),
    attempts: 1,
    ...overrides,
  });

  test('refuses an undeliverable address without handing it to the transport', async () => {
    const sent: OutgoingEmail[] = [];
    const transport: MailTransport = { send: async (m) => void sent.push(m) };
    const store = new Store([row('a', { toAddress: 'a@example.test\r\nBcc: b@example.test' })]);
    const result = await sendPending({ store, transport, from: 'x@example.test' });
    expect(result).toEqual({ claimed: 1, sent: 0, retrying: 0, failed: 1 });
    expect(sent).toEqual([]);
    expect(store.outcomes).toEqual(['a failed: the recipient address is not deliverable']);
  });

  test('one failing email does not stop the rest of the batch', async () => {
    const transport: MailTransport = {
      send: async (m) => {
        if (m.to.startsWith('b@')) throw new Error('451 busy');
      },
    };
    const store = new Store([row('a'), row('b', { attempts: 2 }), row('c', { attempts: MAX_ATTEMPTS })]);
    const result = await sendPending({ store, transport, from: 'x@example.test' });
    expect(result).toEqual({ claimed: 3, sent: 2, retrying: 1, failed: 0 });
    expect(store.outcomes).toEqual(['a sent', 'b retry in 300s: 451 busy', 'c sent']);
  });
});

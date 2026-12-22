import { describe, expect, test } from 'bun:test';
import { renderEmail, TemplateError } from './templates.ts';

const TOKEN = 'abcDEF0123456789_-abcDEF0123456789_-abcDEF0';
const URL = `https://bouncy.example/review/${TOKEN}`;

const request = (overrides: Record<string, unknown> = {}) => ({
  customer_name: 'Thandi Mokoena',
  event_date: '2028-03-04',
  expires_on: '2028-05-03',
  secret_review_url: URL,
  ...overrides,
});

describe('the review request template', () => {
  test('asks about the event and carries the link and when it expires, in text and HTML', () => {
    const email = renderEmail('review_request', request());
    expect(email.subject).toBe('How was your event on Saturday 4 March 2028?');
    expect(email.text).toContain('Hi Thandi Mokoena,');
    expect(email.text).toContain(`\n${URL}\n`);
    expect(email.text).toContain('Wednesday 3 May 2028');
    expect(email.html).toContain(`<a href="${URL}">${URL}</a>`);
    expect(email.html).toContain('Wednesday 3 May 2028');
  });

  test('a name carrying header or markup injection stays inert text', () => {
    const email = renderEmail('review_request', request({ customer_name: 'Sam\r\nBcc: x@y.z <b onclick="x">&' }));
    expect(email.subject).not.toMatch(/[\r\n]/);
    expect(email.text).toContain('Hi Sam Bcc: x@y.z <b onclick="x">&,');
    expect(email.html).toContain('Hi Sam Bcc: x@y.z &lt;b onclick=&quot;x&quot;&gt;&amp;,');
    expect(email.html).not.toContain('<b onclick');
  });

  for (const [why, value] of [
    ['missing', undefined],
    ['not https', `http://bouncy.example/review/${TOKEN}`],
    ['not a review path', `https://bouncy.example/other/${TOKEN}`],
    ['a short token', 'https://bouncy.example/review/abc'],
    ['carrying markup', `https://bouncy.example/review/${TOKEN}"><script>`],
    ['carrying a line break', `https://bouncy.example/review/${TOKEN}\nBcc: x@y.z`],
    ['with a user part', `https://evil@bouncy.example/review/${TOKEN}`],
  ] as const) {
    test(`a link that is ${why} is refused`, () => {
      expect(() => renderEmail('review_request', request({ secret_review_url: value }))).toThrow(TemplateError);
    });
  }

  test('a payload whose link was already removed cannot be sent again', () => {
    const redacted: Record<string, unknown> = request();
    delete redacted['secret_review_url'];
    expect(() => renderEmail('review_request', redacted)).toThrow(TemplateError);
  });

  for (const field of ['customer_name', 'event_date', 'expires_on']) {
    test(`a missing ${field} is refused`, () => {
      expect(() => renderEmail('review_request', request({ [field]: undefined }))).toThrow(TemplateError);
    });
  }
});

// Text helpers every email template and the sender share. Each runs in
// both Bun (tests) and Deno (the send-email Edge Function), so they use
// only the language itself.

// The same rule as the database's is_deliverable_address()
// (drizzle/0026): one @, a dotted domain with no empty label, at most 254
// characters, and no whitespace, control characters or characters that
// separate, group or quote addresses in a header.
const LOCAL = String.raw`[^\s\p{Cc}@<>(),:;"\\[\]]+`;
const LABEL = String.raw`[^\s\p{Cc}@<>(),:;"\\[\].]+`;
const ADDRESS = new RegExp(`^${LOCAL}@${LABEL}(\\.${LABEL})+$`, 'u');

export function isDeliverableAddress(address: string): boolean {
  return address.length <= 254 && ADDRESS.test(address);
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

// Collapses every run of whitespace, line or paragraph separator and
// control character into one space and trims the ends, so a value placed
// in a header or on one line of a body cannot start a new line.
export function singleLine(value: string): string {
  return value.replace(/[\s\p{Cc}\u2028\u2029]+/gu, ' ').trim();
}

// A failure as recorded in email_outbox.last_error: its message on one
// line, cut to 500 characters. Never the message body or a credential:
// callers pass only the error a transport or template raised.
export function describeError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return singleLine(message).slice(0, 500);
}

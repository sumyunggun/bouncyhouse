import type { RenderedEmail } from './templates.ts';
import { isDeliverableAddress, singleLine } from './message.ts';

export interface OutgoingEmail extends RenderedEmail {
  from: string;
  to: string;
}

// What delivers a message. The Edge Function passes an SMTP transport;
// tests pass one that records or fails. send() resolves once the server
// has accepted the message and rejects with the server's error otherwise.
export interface MailTransport {
  send(email: OutgoingEmail): Promise<void>;
}

export interface SmtpConfig {
  host: string;
  port: number;
  // true: TLS from the first byte (port 465). false: STARTTLS, required.
  secure: boolean;
  user: string;
  password: string;
  from: string;
}

// A missing or unusable setting. Its message names settings, never values.
export class ConfigError extends Error {}

const REQUIRED = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'EMAIL_FROM'] as const;

// Supabase Edge Functions may not open connections to these ports.
const BLOCKED_PORTS = [25, 587];

// The SMTP server and sender address, read from the Edge Function's
// secrets (docs/email.md). Switching provider is a change of these
// secrets only.
export function smtpConfigFromEnv(get: (name: string) => string | undefined): SmtpConfig {
  const missing = REQUIRED.filter((name) => !get(name)?.trim());
  if (missing.length > 0) throw new ConfigError(`missing email settings: ${missing.join(', ')}`);

  const port = Number(get('SMTP_PORT')?.trim() || '465');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ConfigError('SMTP_PORT is not a port number');
  if (BLOCKED_PORTS.includes(port)) {
    throw new ConfigError(`SMTP_PORT ${port} is blocked for Supabase Edge Functions; use 465 or 2525`);
  }

  const from = (get('EMAIL_FROM') ?? '').trim();
  if (!isFromAddress(from)) throw new ConfigError('EMAIL_FROM is not an address or "Name <address>"');

  return {
    host: (get('SMTP_HOST') ?? '').trim(),
    port,
    secure: port === 465,
    user: (get('SMTP_USER') ?? '').trim(),
    password: get('SMTP_PASSWORD') ?? '',
    from,
  };
}

// "address" or "Display Name <address>", all on one line.
function isFromAddress(value: string): boolean {
  if (value !== singleLine(value)) return false;
  const named = /^([^<>"]+) <([^<>]+)>$/.exec(value);
  return isDeliverableAddress(named ? named[2] : value);
}

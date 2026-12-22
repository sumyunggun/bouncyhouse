// send-email: delivers the emails queued in public.email_outbox
// (docs/email.md). Everything it decides lives in ../_shared/email/,
// tested with Bun; this file only reads the secrets, opens the database
// and SMTP connections and runs one batch per request.
import nodemailer from 'nodemailer';
import postgres from 'postgres';
import { bearerTokenMatches } from '../_shared/email/auth.ts';
import { createOutboxStore } from '../_shared/email/outbox.ts';
import { sendPending } from '../_shared/email/sender.ts';
import { ConfigError, smtpConfigFromEnv, type MailTransport } from '../_shared/email/transport.ts';

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  if (!bearerTokenMatches(request.headers.get('Authorization'), Deno.env.get('EMAIL_SENDER_TOKEN') ?? '')) {
    return new Response(null, { status: 401 });
  }

  let config;
  try {
    config = smtpConfigFromEnv((name) => Deno.env.get(name));
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    console.error(err.message);
    return Response.json({ error: err.message }, { status: 500 });
  }

  const smtp = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: !config.secure,
    auth: { user: config.user, pass: config.password },
  });
  const transport: MailTransport = {
    async send(email) {
      await smtp.sendMail({ from: email.from, to: email.to, subject: email.subject, text: email.text, html: email.html });
    },
  };
  const sql = postgres(Deno.env.get('SUPABASE_DB_URL') ?? '', { prepare: false, max: 1 });

  try {
    const result = await sendPending({ store: createOutboxStore(sql), transport, from: config.from });
    console.log(JSON.stringify(result));
    return Response.json(result);
  } finally {
    smtp.close();
    await sql.end();
  }
});

# Email

How bouncyhouse sends email: today the booking confirmation ([#37](https://github.com/sumyunggun/bouncyhouse/issues/37)) and the new Booking and Inquiry staff notifications ([#38](https://github.com/sumyunggun/bouncyhouse/issues/38)); next the review links ([#42](https://github.com/sumyunggun/bouncyhouse/issues/42)), which reuse the same path.

## How it works

```
storefront ──rpc──> submit_booking()                       one transaction
                      ├─ insert bookings, booking_items, booking_item_units
                      └─ queue_booking_confirmation()  ──> email_outbox row (pending)
                    at commit: queue_staff_new_booking()   ──> one row per notified Staff Account

storefront ──insert──> inquiries
                      └─ queue_staff_new_inquiry()     ──> one row per notified Staff Account

pg_cron, every minute ──pg_net──> Edge Function send-email
                      ├─ claim due rows (FOR UPDATE SKIP LOCKED, 5-minute lease)
                      ├─ render template + payload  (supabase/functions/_shared/email/templates.ts)
                      ├─ send over SMTP              (credentials from function secrets)
                      └─ mark sent, or schedule a retry, or mark failed
```

1. **Transactional outbox.** `submit_booking()` queues the email in the same transaction as the Booking, so they are saved together or not at all. Sending happens later, outside that transaction, so an SMTP failure never undoes a Booking.
2. **No address, no email.** A blank or undeliverable address (see `is_deliverable_address()`, drizzle/0026) queues nothing, and the Booking is still saved.
3. **Exactly one per Booking.** `email_outbox.idempotency_key` is unique and set to `<template>:<booking id>`. A retried submission returns before queuing, and a repeat queue is a no-op.
4. **Who can see it.** The outbox holds customer personal data. The public and every Role but Admin have no access. Admin may read it but not change it. Only the database owner writes to it: `queue_booking_confirmation()` (SECURITY DEFINER) and the sender.
5. **The public cannot queue mail.** `queue_booking_confirmation()` takes only a Booking id and reads the address and text from the Booking. It refuses unless `submit_booking()` is running (`app.submitting_booking`), and it queues only for a Booking created in the current transaction. tests/rls/email-outbox.test.ts covers each of these. The staff notification queue functions are triggers, which cannot be called at all, and nobody but the owner holds EXECUTE on them (tests/rls/staff-notifications.test.ts).
6. **Claimed once.** Each claim counts an attempt and leases the row for 5 minutes. Two senders running at once never get the same row. If a sender dies mid-send, the row comes back when the lease ends, so the worst case is one duplicate email, never a lost one.
7. **Retries.** After a failed attempt the row waits 1 minute, then 5 minutes, 30 minutes and 2 hours. After 5 failed attempts it is marked `failed` and `last_error` keeps the server's reply. A row whose payload its template cannot render, or whose address is undeliverable, fails at once.
8. **Escaping.** The subject and plain-text body put customer values on one line (`singleLine()`), so a name cannot add a header or a line. The HTML body escapes them (`escapeHtml()`). Addresses with CR, LF or header punctuation are refused both in the database and in the sender.
9. **Secrets stay on the server.** SMTP credentials exist only as Edge Function secrets. They are not in the repo, the browser bundle, Netlify or the database. The sender logs counts only, never a body, an address or a credential.

## Staff notifications (#38)

1. **Who gets them.** Every Staff Account that is active, holds at least one active Role and has notifications on, at the address it signs in with. An address that is not deliverable is skipped. `staff_notified_of_new_items()` is the one place that decides.
2. **The default.** `staff_accounts.notify_new_items` is null until the account makes a choice. Null means on while the account holds the admin Role and off otherwise, so a new Staff Account starts on the default for its Roles, and granting or revoking Admin moves the default with it. Once the account chooses on or off, that choice stays, whatever its Roles do.
3. **Who changes it.** Each Staff Account, in any Role, changes its own choice under **My notifications** in the admin area, through `set_my_notifications(boolean)`. That function changes only `notify_new_items`, only on the caller's own row, and only while the account is active and holds a Role. Non-Admin staff still have no UPDATE on `staff_accounts`. Admin, who manages Staff Accounts, can also set it on any account through the table.
4. **When they are queued.** Triggers on the data queue them, so `submit_booking()` and the public Inquiry insert are unchanged. A Booking's notifications are queued by a deferred constraint trigger at commit, once its items are saved, so the item count is right. An Inquiry's are queued straight after its insert. The idempotency key is `staff_new_booking:<booking id>:<staff account id>` (or `staff_new_inquiry:...`), so a retried submission or a repeat never queues twice.
5. **A failure never blocks a submission.** If queuing raises any error, the trigger catches it and logs a warning with the Booking or Inquiry id and the SQLSTATE only. The Booking (with its confirmation) or the Inquiry is still saved, and no staff email goes out for it. With nobody to notify, nothing is queued and the submission succeeds.
6. **What they contain.** These emails go to staff mailboxes but carry customer personal data, so they hold only enough to triage, never contact details or a whole note:
   | template | contents |
   | --- | --- |
   | `staff_new_booking` | Customer name, event date, Delivery Zone (or "price on application"), number of items booked, link to Bookings |
   | `staff_new_inquiry` | Customer name, event date, guest count, the start of the note (whitespace collapsed, at most 140 characters), link to Inquiries |
   Every customer value is kept on one line in the subject and text and HTML-escaped in the HTML, as in the confirmation.
7. **The admin link.** The database does not know the site's address, so the link comes from an optional `site_url` Setting (for example `https://bouncyhouse.example`). Without one, or if it is not a plain `https://` address, the email says to open the section in the admin area instead of linking. The Settings page does not edit it yet; set it in the SQL editor (step 8 below).

## Why not "Supabase's SMTP"

Issue [#14](https://github.com/sumyunggun/bouncyhouse/issues/14) chose Supabase's own email. Supabase's built-in email service only sends Auth emails (sign-up, magic link, password reset) to the project's own team members, at 2 messages per hour ([Supabase docs: custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)). It is not a relay that app code can send through.

So the sender talks SMTP itself, to whatever server the secrets name. Today that can be any SMTP mailbox you control. Once the custom domain is live it becomes the Afrihost mailbox. Either way it is a change of secrets, with no code change, which keeps the intent of #14. The same SMTP details can also go into **Authentication → Emails → SMTP Settings** in the dashboard, so Auth emails come from the same mailbox.

## Secrets

Set these on the Edge Functions (dashboard **Edge Functions → Secrets**, or `supabase secrets set`). Never commit them, and never set them on Netlify.

| name | value |
| --- | --- |
| `SMTP_HOST` | SMTP server host name |
| `SMTP_PORT` | `465` (TLS from the start, the default) or `2525` (STARTTLS). Supabase blocks outbound ports 25 and 587, and the function refuses them. |
| `SMTP_USER` | SMTP login, usually the mailbox address |
| `SMTP_PASSWORD` | SMTP password |
| `EMAIL_FROM` | Sender as `address` or `Name <address>`. Most servers require it to be the authenticated mailbox. |
| `EMAIL_SENDER_TOKEN` | A long random string. Only callers that send it as `Authorization: Bearer <token>` can run the function. If it is unset, nobody can. |

The function also reads `SUPABASE_DB_URL`, which Supabase provides to every Edge Function.

## Go live

None of these steps has been run. They need the live project, so you run them yourself. Each step starts with a check.

1. Apply the migrations that add the outbox (the `is_deliverable_address`, `email_outbox`, `booking_confirmation_email`, `staff_notify_new_items` and `staff_new_item_notifications` files in drizzle/) with the usual `bun run db:migrate`. Check first how many migrations the live database has applied, in the SQL editor, and compare with the number of files in drizzle/:
   ```sql
   select count(*) from drizzle.__drizzle_migrations;
   ```
   Then, from the main checkout, as your user:
   ```sh
   bun run db:migrate
   ```
   Once applied, a Booking with an email address queues a `pending` row in `email_outbox`, and each new Booking or Inquiry queues one for each Admin. Nothing is sent until step 6.

2. Install the Supabase CLI if it is not installed, and link the project. Check first:
   ```sh
   bunx supabase --version
   ```
   ```sh
   bunx supabase login
   ```
   ```sh
   bunx supabase link --project-ref <project-ref>
   ```

3. Set the secrets. Check what is set already (it lists names and digests, not values):
   ```sh
   bunx supabase secrets list
   ```
   Make a token:
   ```sh
   openssl rand -hex 32
   ```
   Put the six values in a file outside the repo (for example `~/bouncyhouse-email.env`, one `NAME=value` per line), then:
   ```sh
   bunx supabase secrets set --env-file ~/bouncyhouse-email.env
   ```
   Delete the file afterwards, or keep it in your password manager. You need the token again in step 5.

4. Deploy the function with JWT checking off. It checks `EMAIL_SENDER_TOKEN` itself, so the cron job does not need a user JWT. Check first:
   ```sh
   bunx supabase functions list
   ```
   ```sh
   bunx supabase functions deploy send-email --no-verify-jwt
   ```
   Test it by hand. An empty queue answers `{"claimed":0,...}`, and a wrong token answers 401:
   ```sh
   curl -sS -X POST -H "Authorization: Bearer <token>" https://<project-ref>.supabase.co/functions/v1/send-email
   ```

5. In the dashboard enable the **pg_cron** and **pg_net** extensions (Database → Extensions). Then, in the SQL editor, store the two values the schedule reads. Check first:
   ```sql
   select name from vault.decrypted_secrets where name in ('project_url', 'email_sender_token');
   ```
   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
   select vault.create_secret('<token from step 3>', 'email_sender_token');
   ```

6. Schedule the sender: run `supabase/sql/schedule-send-email.sql` in the SQL editor. Check that it runs (the queries are at the top of that file).

7. Submit a test Booking from the storefront with your own address. Within about a minute the row in `email_outbox` should be `sent`, and the email should arrive. Each Admin should also get a "New Booking request" email.

8. Optional: give the staff emails a link to the admin area. Check first:
   ```sql
   select key, value, is_active from settings where key = 'site_url';
   ```
   ```sql
   insert into settings (key, value) values ('site_url', 'https://<your site>');
   ```

## Switching SMTP provider

Change the `SMTP_*` and `EMAIL_FROM` secrets (`bunx supabase secrets set ...`). Secrets take effect on the next run, with no redeploy. Then send a test Booking as in step 7. For Afrihost, use the mailbox's SMTP host, port 465, the full mailbox address as user and as `EMAIL_FROM`, and set SPF/DKIM for the domain so mail is not marked as spam.

## Operating it

1. **See what happened** (Admin, or the SQL editor):
   ```sql
   select date_created, template, status, attempts, last_error, sent_at from email_outbox order by date_created desc limit 20;
   ```
2. **Send a failed email again** (SQL editor, as the owner):
   ```sql
   update email_outbox set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null where id = '<id>';
   ```
3. **Stop sending** without losing anything: `select cron.unschedule('send-email-every-minute');`. Rows keep queuing and are sent once it is scheduled again.

## Adding an email (#38, #42)

1. Add a template to `TEMPLATES` in `supabase/functions/_shared/email/templates.ts`. It validates its payload, throws `TemplateError` when the payload is wrong, and passes every customer-supplied value through `singleLine()` (subject, text) and `escapeHtml()` (HTML). Add tests next to `email.test.ts` (the staff templates' are in `staff-notifications.test.ts`).
2. Queue it from the database in the same transaction as the change it reports. Either a SECURITY DEFINER function like `queue_booking_confirmation()`, which takes ids only, reads the address and text itself and runs only from the code path it belongs to, or a SECURITY DEFINER trigger like `queue_staff_new_booking()`, which nobody can call. Either way set `idempotency_key` to something unique per email, such as `staff_new_booking:<booking id>:<staff account id>`. A link that carries a token (#42 review links) should store the token in its own table and put only what the template needs into the payload.
3. Add RLS tests for the new queue function in the style of tests/rls/email-outbox.test.ts, and one that renders every payload the database queues with its template.

The sender, retries and secrets need no change.

## Cost and limits (estimates)

1. One invocation per minute is about 43,000 Edge Function invocations a month. Supabase's free plan includes 500,000. Each run with an empty queue is one short database query.
2. Each run sends at most 20 emails, which keeps a run well inside the Edge Function time limit.
3. Your mailbox provider's sending limit applies. At a few emails per Booking it is far from any limit.

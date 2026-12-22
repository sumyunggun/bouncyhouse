# Email

How bouncyhouse sends email: the booking confirmation ([#37](https://github.com/sumyunggun/bouncyhouse/issues/37)), the new Booking and Inquiry staff notifications ([#38](https://github.com/sumyunggun/bouncyhouse/issues/38)) and the review link after an event ([#42](https://github.com/sumyunggun/bouncyhouse/issues/42), see [Review links](#review-links)), all on the same path.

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
9. **Secrets stay on the server.** SMTP credentials exist only as Edge Function secrets. They are not in the repo, the browser bundle, Netlify or the database. The sender logs counts only, never a body, an address, a payload or a credential.
10. **Secret payload values are dropped once used.** A payload key that starts with `secret_` (today only the review link) stays in `email_outbox` only while the row is `pending`. A trigger removes it when the row becomes `sent` or `failed`, and `log_event()` never writes it to `events_log`.

## Review links

After their event, a Customer who gave an email address gets one link to leave a Review for their Booking, with no login (`/review/<token>`). The Content Writer approves or rejects it in **Admin → Reviews**, and approved Reviews show on the landing page.

```
pg_cron, daily 06:00 UTC ──> queue_review_requests()          one transaction per run
                      ├─ for each eligible Booking: 32 random bytes -> token (43 URL-safe characters)
                      ├─ review_requests row: booking_id (unique), sha256(token), expires_at
                      └─ email_outbox row: review_request, payload.secret_review_url = <site_url>/review/<token>

send-email (every minute) ──> sends it, then the trigger drops secret_review_url from the payload

/review/<token> ──rpc──> review_link_greeting(token)   first name, or null for any unusable link
                ──rpc──> submit_review(token, rating, body, display_name)
                      ├─ check rating 1-5, text 1-2000, name up to 60 (before looking at the token)
                      ├─ find the request by sha256(token), lock it (FOR UPDATE)
                      ├─ unused, not expired, active, Booking active and its event before today
                      ├─ insert reviews (pending, booking_id and review_request_id of that request)
                      └─ set used_at
```

1. **Who is asked.** A Booking that is active, whose status is not `cancelled` or `rejected`, whose event date was 1 to 14 days before today, with a deliverable email address, no review request yet and no Review yet. Booking status is free text and only `pending` is decided (docs/spec.md §2), so the sweep leaves out the two statuses that mean the event did not happen. Once a confirmed status exists, this should become "confirmed only". The 14-day window lets the sweep catch up after missed runs, and keeps the first run after go-live from writing to Customers whose events were long ago.
2. **South African dates.** Event dates are South African calendar dates, and the database and pg_cron run in UTC. "Today" is `sa_today()`, the date in `Africa/Johannesburg`. Between 22:00 and 24:00 UTC the UTC date is a day behind.
3. **One per Booking.** `review_requests.booking_id` is unique, the email's idempotency key is `review_request:<booking id>`, and `reviews.review_request_id` is unique. A second sweep, two sweeps at once, or a second submit with the same link add nothing.
4. **Expiry.** A link works until the end of the 60th day after the event, South African time (`expires_at`). The email says until when.
5. **The token is never stored.** `review_requests` holds only the hex SHA-256 of the token, and every lookup is by hash. A database read (or a backup) of that table cannot be turned into a working link.
6. **Single use.** `submit_review()` locks the request row before it checks `used_at`. Of two submits at the same moment, the second waits, then finds the link used. tests/rls/review-link.test.ts runs that race on two connections.
7. **No probing.** Every unusable link, whether unknown, used, expired, deactivated, or for a Booking that was deactivated or moved to a later date, gets the same error (`this review link is no longer valid`, SQLSTATE `22023`), and `review_link_greeting()` answers `null` for all of them. The input checks run first, so their answers are the same for a valid link and a made-up one. The page shows one "This review link is no longer valid" state.
8. **No attempt limit.** A token is 256 random bits, so guessing one is not feasible however many requests are made. A wrong guess matches no row, so a per-link attempt counter would count nothing. Supabase's API has no per-function rate limit to add here.
9. **What the public can do.** Anon and signed-in users may only execute `submit_review()` and `review_link_greeting()` (SECURITY DEFINER, `search_path = ''`). They cannot read `review_requests`, cannot read any Review that is not approved, and cannot run `queue_review_requests()`, `review_token_hash()`, `sa_today()` or `without_secrets()`. The page shows the Customer's first name only, never other Booking data.
10. **Moderation is unchanged.** A link's Review is saved `pending`, like any other. The Content Writer sees it in Admin → Reviews and can change only its status (`reviews_guard_status_only` now compares every column, the two new ones included).

### Where the plaintext link exists, and for how long

The email has to carry the link, so the token exists in plaintext in a few places:

1. **`email_outbox.payload.secret_review_url`, from the sweep until the row is `sent` or `failed`.** Admin can read the outbox, so in that window an Admin could copy a link and write a Review as the Customer. With the sender scheduled, the window is about a minute after the 06:00 UTC run. If SMTP keeps failing it lasts through the retries (about 2 hours 40 minutes), then the row fails and the link is removed. If the sender is not running, the window lasts until it is, so schedule the sweep only after the sender (go-live step 3 below).
2. **Database backups and the write-ahead log** taken during that window still hold the old payload. Supabase keeps them for the plan's backup period.
3. **The email itself**: the Customer's mailbox, and the SMTP provider's copy if it keeps sent mail.
4. **The page URL** `/review/<token>`: the Customer's browser history, and Netlify's request logs. The browser's default referrer policy sends only the site's origin, not the path, to Google Fonts and Supabase.

It never reaches `review_requests`, `events_log`, the sender's logs or the API's request logs (the token goes in the RPC's POST body, not its URL).

### Configuration: `site_url`

Every link into the site that an email carries, the review link and the staff emails' admin link, starts with `site_origin()`, which reads the `site_url` row in `settings`. Its value must be the site's https origin, with no path, such as `https://bouncyhouse.netlify.app` today or the custom domain later. A trailing `/` is dropped. Anything else (http, a path, a user part, spaces) counts as no value. Only Admin can read or change it (the admin Settings page does not show it today, so set it in the SQL editor); the public cannot read it.

Without a valid value the review sweep raises an error (visible in `cron.job_run_details`) and queues nothing, because a review email is no use without its link. Staff emails still go out, without the link (see [Staff notifications](#staff-notifications-38)).

### Go live (review links)

None of these steps has been run. Do them after the email [Go live](#go-live) steps below.

1. Apply the migrations (`notify_new_items_review_requests` and `review_link` files in drizzle/) with `bun run db:migrate`, as in step 1 of [Go live](#go-live).
2. Store the site URL. Check first, in the SQL editor:
   ```sql
   select key, value, is_active from settings where key = 'site_url';
   ```
   ```sql
   insert into settings (key, value) values ('site_url', 'https://<your site>');
   ```
3. Check the sender is scheduled (step 6 of [Go live](#go-live)):
   ```sql
   select jobname, active from cron.job where jobname = 'send-email-every-minute';
   ```
   Then try the sweep once by hand. It queues the emails for every eligible Booking from the last 14 days, so check who that is first:
   ```sql
   select id, customer_name, event_date from bookings
   where is_active and status not in ('cancelled', 'rejected')
     and event_date < public.sa_today() and event_date >= public.sa_today() - 14
     and public.is_deliverable_address(btrim(customer_email));
   ```
   ```sql
   select public.queue_review_requests();
   ```
4. Schedule it: run `supabase/sql/schedule-review-requests.sql` in the SQL editor. The checks are at the top of that file.
5. Test with a Booking of your own whose event was yesterday: run the sweep, open the link from the email, send a Review, approve it in Admin → Reviews, and check it shows on the landing page. Opening the link again should say it is no longer valid.

### Operating review links

1. **Stop asking for Reviews**: `select cron.unschedule('queue-review-requests-daily');`.
2. **A failed review email cannot be sent again** by resetting the outbox row: its link was removed when it failed, so the template refuses it and the row fails again. Nothing is sent without a link.
3. **Withdraw a link** (SQL editor): `update review_requests set is_active = false where booking_id = '<id>';`. The page then says it is no longer valid.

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
7. **The admin link.** The database does not know the site's address, so the link is `site_origin()` followed by `/admin/<section>`, from the optional `site_url` Setting (see [Configuration: `site_url`](#configuration-site_url)). Without a valid one the email says to open the section in the admin area instead of linking. The Settings page does not edit it yet; set it in the SQL editor (step 8 below).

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

1. Apply the migrations that add the outbox (the `is_deliverable_address`, `email_outbox`, `booking_confirmation_email`, `notify_new_items_review_requests` and `staff_new_item_notifications` files in drizzle/) with the usual `bun run db:migrate`. Check first how many migrations the live database has applied, in the SQL editor, and compare with the number of files in drizzle/:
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

8. Optional: give the staff emails a link to the admin area (the review links need it anyway; see [Configuration: `site_url`](#configuration-site_url)). Check first:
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

## Adding an email (#38)

1. Add a template to `TEMPLATES` in `supabase/functions/_shared/email/templates.ts`. It validates its payload, throws `TemplateError` when the payload is wrong, and passes every customer-supplied value through `singleLine()` (subject, text) and `escapeHtml()` (HTML). Add tests next to `email.test.ts` (the staff templates' are in `staff-notifications.test.ts`, the review request's in `review-request.test.ts`).
2. Queue it from the database in the same transaction as the change it reports. Either a SECURITY DEFINER function like `queue_booking_confirmation()`, which takes ids only, reads the address and text itself and runs only from the code path it belongs to, or a SECURITY DEFINER trigger like `queue_staff_new_booking()`, which nobody can call. Either way set `idempotency_key` to something unique per email, such as `staff_new_booking:<booking id>:<staff account id>`. A scheduled email can instead come from an owner-only function run by pg_cron, like `queue_review_requests()`. Anything that must not outlive the send (a token, a link carrying one) goes under a `secret_` payload key: the outbox drops it once the row is sent or failed, and the events log never records it. Store only a hash of a token in its own table, as `review_requests` does. A link into the site starts with `site_origin()` (see [Configuration: `site_url`](#configuration-site_url)).
3. Add RLS tests for the new queue function in the style of tests/rls/email-outbox.test.ts, and one that renders every payload the database queues with its template.

The sender, retries and secrets need no change.

## Cost and limits (estimates)

1. One invocation per minute is about 43,000 Edge Function invocations a month. The daily review sweep runs inside the database and adds no invocations. Supabase's free plan includes 500,000. Each run with an empty queue is one short database query.
2. Each run sends at most 20 emails, which keeps a run well inside the Edge Function time limit.
3. Your mailbox provider's sending limit applies. At a few emails per Booking it is far from any limit.

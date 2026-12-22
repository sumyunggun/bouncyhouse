-- Runs the send-email Edge Function once a minute, so every queued email
-- is sent within about a minute and a failed one is retried on schedule.
--
-- Not a migration: drizzle/ never applies this. Run it once, by hand, in
-- the live project's SQL editor, after steps 1 to 5 of "Go live" in
-- docs/email.md (function deployed, secrets set, pg_cron and pg_net
-- enabled, project_url and email_sender_token stored in Vault). It reads
-- both values from Vault, so no secret is written here.
--
-- Check it afterwards with:
--   select jobname, schedule, active from cron.job where jobname = 'send-email-every-minute';
--   select status_code, content from net._http_response order by created desc limit 5;
select cron.schedule(
  'send-email-every-minute',
  '* * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/send-email',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'email_sender_token')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

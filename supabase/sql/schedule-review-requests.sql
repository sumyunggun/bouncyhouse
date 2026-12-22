-- Runs the review-link sweep, public.queue_review_requests(), once a day
-- at 06:00 UTC (08:00 in South Africa). It queues one review_request
-- email for each Booking whose event was in the last 14 days (South
-- African dates) and that has not been asked yet; the send-email job
-- (schedule-send-email.sql) sends them within about a minute.
--
-- Not a migration: drizzle/ never applies this. Run it once, by hand, in
-- the live project's SQL editor, after the send-email job is scheduled and
-- the site_url setting is stored (docs/email.md, "Review links"). The
-- sweep runs inside the database as the job's owner, so no secret is
-- written here.
--
-- Check it afterwards with:
--   select jobname, schedule, active from cron.job where jobname = 'queue-review-requests-daily';
--   select status, return_message, start_time from cron.job_run_details
--     where jobid = (select jobid from cron.job where jobname = 'queue-review-requests-daily')
--     order by start_time desc limit 5;
select cron.schedule(
  'queue-review-requests-daily',
  '0 6 * * *',
  $$ select public.queue_review_requests(); $$
);

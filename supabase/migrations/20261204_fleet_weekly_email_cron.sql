-- Monday 7 am Eastern "Fleet week in review" email (Jake, 2026-12-04).
-- Already applied to the live database; kept here as the record.
-- pg_cron runs in UTC, so the job fires at 11:00 and 12:00 UTC and only the one
-- that is 7 am in Toronto goes ahead (same trick as driving-report-trigger).
-- Who gets it is the fleet_email_to row of public.cron_config (comma-separated).
-- That row is set by hand so no address is in the repo.

select cron.schedule('fleet-weekly-email', '0 11,12 * * 1', $job$DO $tz$ BEGIN IF extract(hour from now() at time zone 'America/Toronto') = 7 THEN PERFORM net.http_post(url := 'https://okoqzbdyfjfgcdgmcamq.supabase.co/functions/v1/fleet-weekly-email', headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select value from public.cron_config where key = 'edge_secret')), body := '{}'::jsonb, timeout_milliseconds := 60000); END IF; END $tz$$job$);

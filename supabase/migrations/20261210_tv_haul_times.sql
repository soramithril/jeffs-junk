-- Office TV messages, H.A.U.L. edition (Jake 2026-12-10). The TV app now wakes the TV at 8:45
-- and Haul speaks the morning briefing right away, so it is built at 8:10 instead of 8:40
-- (the coach voice takes 6 to 16 minutes). New: the night message, built at 6:15 PM and
-- spoken at 6:40, just before the app switches the TV off at 6:45. office-tv.html holds the
-- speaking times. Same two-UTC-hours trick as 20261023_cron_follows_ontario_time.sql.
-- Applied 2026-12-10.
select cron.alter_job(
  (select jobid from cron.job where jobname = 'daily-briefing-trigger'),
  schedule := '10 12,13 * * 1-5',
  command := $cmd$DO $tz$ BEGIN IF extract(hour from now() at time zone 'America/Toronto') = 8 THEN EXECUTE 'select public.trigger_daily_briefing()'; END IF; END $tz$$cmd$
);
select cron.schedule('night-message-trigger', '15 22,23 * * 1-5',
  $cmd$DO $tz$ BEGIN IF extract(hour from now() at time zone 'America/Toronto') = 18 THEN EXECUTE 'select public.trigger_daily_briefing(''night'')'; END IF; END $tz$$cmd$
);

-- The morning briefing plays at 9 AM (Jake, 2026-12-09), so it is built at 8:40 instead of
-- 6:45: the numbers are 20 minutes old when spoken, not two hours. The render takes 7 to 10
-- minutes on a normal morning (16 at worst), so the file is up before 9:00; if it is ever
-- late the TV plays it at the first minute after it lands. office-tv.html holds the 9.
-- Same two UTC hours trick as 20261023_cron_follows_ontario_time.sql. Applied 2026-12-09.
select cron.alter_job(
  (select jobid from cron.job where jobname = 'daily-briefing-trigger'),
  schedule := '40 12,13 * * 1-5',
  command := $cmd$DO $tz$ BEGIN IF extract(hour from now() at time zone 'America/Toronto') = 8 THEN EXECUTE 'select public.trigger_daily_briefing()'; END IF; END $tz$$cmd$
);

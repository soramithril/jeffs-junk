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

-- trigger_daily_briefing() only sends the kinds it knows: add 'night'.
CREATE OR REPLACE FUNCTION public.trigger_daily_briefing(kind text DEFAULT 'briefing'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  tok text;
begin
  if kind not in ('briefing', 'driving', 'night') then
    raise exception 'trigger_daily_briefing: unknown kind %', kind;
  end if;
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'github_briefing_token';
  if tok is null then
    raise exception 'github_briefing_token is not in the vault, so the office TV briefing cannot be started';
  end if;
  return net.http_post(
    url := 'https://api.github.com/repos/soramithril/jeffs-junk/dispatches',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || tok,
      'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'jeffs-junk-pg-cron',
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object('event_type', kind)
  );
end;
$function$;

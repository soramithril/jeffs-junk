-- 8 AM Toronto: each of the quoting team gets their quote visits for today (Jake, 2026-12-15).
-- pg_cron runs on UTC, so it is scheduled at 12:00 and 13:00 UTC and only sends at 8 local,
-- which keeps it at 8 AM through both summer and winter time.
create or replace function public.morning_quote_visits()
returns void language plpgsql security definer set search_path = public as $$
declare sec text;
begin
  if extract(hour from now() at time zone 'America/Toronto') <> 8 then return; end if;
  select trigger_secret into sec from push_config where id = 1;
  if sec is null then return; end if;
  perform net.http_post(
    url := 'https://okoqzbdyfjfgcdgmcamq.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('action','notify','secret',sec,'event','visits-today'),
    timeout_milliseconds := 20000
  );
end $$;

select cron.schedule('morning-quote-visits', '0 12,13 * * *', 'select public.morning_quote_visits()');

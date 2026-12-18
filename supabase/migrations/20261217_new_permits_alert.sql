-- New permits alert (Jake, 2026-12-17): at 8 AM, after permit-leads-sync (6:15 AM) has run,
-- tell the Prospects team how many permits came in since yesterday, and how many have a
-- number to call. Nothing new, nothing sent.
create or replace function public.new_permits_alert()
returns void language plpgsql security definer set search_path to 'public' as $$
declare sec text; n_call int; n_other int; where_ text;
begin
  if extract(hour from now() at time zone 'America/Toronto') <> 8 then return; end if;
  select trigger_secret into sec from push_config where id = 1;
  if sec is null then return; end if;
  select count(*) filter (where coalesce(client_phone,'') <> '' or coalesce(company_phone,'') <> ''),
         count(*) filter (where coalesce(client_phone,'') = '' and coalesce(company_phone,'') = '')
    into n_call, n_other
    from permit_leads_list() where state = 'new' and first_seen > now() - interval '24 hours';
  if n_call + n_other = 0 then return; end if;
  select string_agg(town || ' ' || n, ', ' order by n desc) into where_
    from (select town, count(*) n from permit_leads where state = 'new' and first_seen > now() - interval '24 hours' group by town) t;
  perform net.http_post(
    url := 'https://okoqzbdyfjfgcdgmcamq.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('action','notify','secret',sec,'event','new-permits','call',n_call,'other',n_other,'towns',where_),
    timeout_milliseconds := 20000
  );
end $$;

select cron.schedule('new-permits-alert', '5 12,13 * * *', 'select public.new_permits_alert()');

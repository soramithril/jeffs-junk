-- Permits show only what the town printed on them (Jake, 2026-12-28: "zero guessing").
--
-- permit_leads_list() used to add the last customer we had at the same address (which put
-- a 2022 bin customer's name on another tenant's permit), how many jobs we had under the
-- company's name, and a phone / email / website looked up from the company's name. None of
-- that is on a permit, so none of it is returned any more.
--
-- Safe with the page as it was before v858: a field that is missing draws as blank.

drop function public.permit_leads_list();
create function public.permit_leads_list()
 returns table(id bigint, town text, permit_no text, address text, work text, value numeric,
               issued_on date, first_seen timestamp with time zone, state text, state_by text,
               state_at timestamp with time zone, call_back date, note text,
               company text, company_role text)
 language sql
 stable
 set search_path to 'public'
as $function$
  select pl.id, pl.town, pl.permit_no, pl.address, pl.work, pl.value,
         pl.issued_on, pl.first_seen, pl.state, pl.state_by, pl.state_at,
         pl.call_back, pl.note, pl.company, pl.company_role
  from permit_leads pl
  where pl.issued_on >= current_date - 120
  order by pl.issued_on desc, pl.id desc;
$function$;
revoke all on function public.permit_leads_list() from anon, public;
grant execute on function public.permit_leads_list() to authenticated;

-- The 8 AM alert counted permits "to call" by those looked-up numbers. No permit has a
-- number, so it now says only how many came in.
create or replace function public.new_permits_alert()
returns void language plpgsql security definer set search_path to 'public' as $$
declare sec text; n_new int; where_ text;
begin
  if extract(hour from now() at time zone 'America/Toronto') <> 8 then return; end if;
  select trigger_secret into sec from push_config where id = 1;
  if sec is null then return; end if;
  select sum(n), string_agg(town || ' ' || n, ', ' order by n desc) into n_new, where_
    from (select town, count(*) n from permit_leads
          where state = 'new' and first_seen > now() - interval '24 hours' group by town) t;
  if n_new is null then return; end if;
  perform net.http_post(
    url := 'https://okoqzbdyfjfgcdgmcamq.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('action','notify','secret',sec,'event','new-permits','call',0,'other',n_new,'towns',where_),
    timeout_milliseconds := 20000
  );
end $$;

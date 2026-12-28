-- A Barrie permit the City has taken off its issued list is hidden (Jake, 2026-12-28).
-- permit-leads-sync looks every one up again each morning and sets gone_on; the row, its
-- marks and its notes stay. One the team has already worked on (a call back, a note) keeps
-- showing, so a promised call is never lost.
alter table public.permit_leads add column gone_on date;

create or replace function public.permit_leads_list()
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
    and (pl.gone_on is null or pl.state <> 'new' or pl.note is not null)
  order by pl.issued_on desc, pl.id desc;
$function$;

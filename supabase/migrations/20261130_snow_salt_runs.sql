-- Salt runs in Snow Times (Jake, 2026-11-30). Until now an event was only a night the
-- tractors plowed, so the salting nights of Nov 24 and Nov 27 showed nothing. An event
-- now has a kind: 'plow' (the tractor rule, unchanged) or 'salt' (no tractors working,
-- but at least two trucks each stopped at five or more winter sites, starting before
-- 6 am). snow-times-sync decides which; see the header of that function.

alter table public.jwg_snow_events
  add column kind text not null default 'plow' check (kind in ('plow', 'salt'));

-- The summary view lists its columns at creation, so it is rebuilt to pick up kind.
drop view public.jwg_snow_event_summary;
create view public.jwg_snow_event_summary with (security_invoker = true) as
select e.*,
  (select count(*)::int from public.jwg_snow_machines m where m.event_date = e.event_date) as machines,
  (select count(distinct v.location_id)::int from public.jwg_snow_visits v where v.event_date = e.event_date) as sites_visited
from public.jwg_snow_events e;

-- Site times are how long a site takes to PLOW. A salt stop is a few minutes, so
-- counting it would drag every average down.
create or replace view public.jwg_snow_site_stats with (security_invoker = true) as
with per as (
  select v.event_date, v.location_id, sum(v.dur_min) as m
  from public.jwg_snow_visits v
  join public.jwg_snow_events e on e.event_date = v.event_date and e.kind = 'plow'
  group by v.event_date, v.location_id
)
select extract(year from event_date - interval '6 months')::int as season,
  location_id, count(*)::int as events_visited,
  round(avg(m), 1) as avg_min, round(min(m), 1) as min_min, round(max(m), 1) as max_min
from per group by 1, 2;

revoke all on public.jwg_snow_event_summary from anon;
revoke insert, update, delete, truncate on public.jwg_snow_event_summary from authenticated;
grant select on public.jwg_snow_event_summary to authenticated;

-- Client job stats in one call (2026-12-09).
--
-- The Clients page used to download every job (client_cid, name, service, date) a thousand
-- rows at a time, 22 requests, and count them in the browser, on every visit and every
-- search. That query had run 227,000 times. This returns the finished counts as one object
-- keyed by client number, in the shape the page already uses (app.js v793, applied 2026-12-09):
--   { "<cid>": { total, recent, lastDate, bins, junk, furn, lastBin }, ... }
--
-- Same rules as the browser code it replaces: cancelled jobs are left out, "recent" is the
-- last 180 days (future-dated work counts), and a job with no client number is matched to
-- a client by name. Runs as the caller, so row security on jobs and clients still applies.
create or replace function public.client_job_stats()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with by_name as (
    select lower(trim(name)) as n, max(cid) as cid
    from clients
    where name is not null and coalesce(cid, '') <> ''
    group by 1
  ),
  j as (
    select coalesce(nullif(j.client_cid, ''), b.cid) as cid, j.date, j.service
    from jobs j
    left join by_name b
      on coalesce(j.client_cid, '') = '' and b.n = lower(trim(j.name))
    where j.status <> 'Cancelled'
  )
  select coalesce(jsonb_object_agg(cid, s), '{}'::jsonb)
  from (
    select cid, jsonb_build_object(
      'total',    count(*),
      'recent',   count(*) filter (where date >= current_date - 180),
      'lastDate', max(date),
      'bins',     count(*) filter (where service = 'Bin Rental'),
      'junk',     count(*) filter (where service = 'Junk Removal'),
      'furn',     count(*) filter (where service in ('Furniture Pickup', 'Furniture Delivery')),
      'lastBin',  max(date) filter (where service = 'Bin Rental')
    ) as s
    from j
    where cid is not null
    group by cid
  ) t;
$$;

revoke execute on function public.client_job_stats() from public, anon;
grant execute on function public.client_job_stats() to authenticated;

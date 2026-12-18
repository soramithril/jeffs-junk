-- Marketing page, round 4 (2026-12-17): what they booked, which towns, who has a job
-- coming up, and Sam's saved lists. Only adds things: safe to run before the app uses them.

-- ── 1. Facts per customer ──────────────────────────────────────────────────────
-- { cid: { "s": ["b","j","f"], "t": ["Barrie","Innisfil"], "up": true } }
--   s  = what they have ever booked: b bins, j junk removal (and junk quotes), f furniture
--   t  = every town they have had a job in, tidied to Title Case
--   up = a job still to come, or a bin still out
-- Jobs match a customer by number, or by name when the job has none (same as
-- client_jobs_between). Cancelled jobs are left out.
create or replace function public.marketing_customer_facts()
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
    select coalesce(nullif(j.client_cid, ''), b.cid) as cid,
           case j.service
             when 'Bin Rental' then 'b'
             when 'Junk Removal' then 'j'
             when 'Junk Quote' then 'j'
             when 'Furniture Pickup' then 'f'
             when 'Furniture Delivery' then 'f'
           end as s,
           nullif(initcap(trim(j.city)), '') as t,
           (j.date >= current_date or (j.service = 'Bin Rental' and j.bin_pickup >= current_date)) as up
    from jobs j
    left join by_name b
      on coalesce(j.client_cid, '') = '' and b.n = lower(trim(j.name))
    where j.status <> 'Cancelled'
  )
  select coalesce(jsonb_object_agg(cid, jsonb_build_object(
           's', coalesce(to_jsonb(ss), '[]'::jsonb),
           't', coalesce(to_jsonb(tt), '[]'::jsonb),
           'up', up)), '{}'::jsonb)
  from (
    select cid,
           array_agg(distinct s) filter (where s is not null) as ss,
           array_agg(distinct t) filter (where t is not null) as tt,
           coalesce(bool_or(up), false) as up
    from j where cid is not null group by cid
  ) x;
$$;

revoke execute on function public.marketing_customer_facts() from public, anon;
grant execute on function public.marketing_customer_facts() to authenticated;

-- ── 2. Saved lists ─────────────────────────────────────────────────────────────
-- Sam names a set of choices once; it comes back as her own quick-list button.
create table public.marketing_saved_lists (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) between 1 and 60),
  settings jsonb not null,
  made_by text not null,
  made_at timestamptz not null default now()
);

alter table public.marketing_saved_lists enable row level security;
revoke all on public.marketing_saved_lists from anon;
grant select, insert, delete on public.marketing_saved_lists to authenticated;

create policy staff_read on public.marketing_saved_lists for select to authenticated
  using ((select staff_tier()) = any (array['developer', 'owner', 'lead', 'office']));
create policy staff_insert on public.marketing_saved_lists for insert to authenticated
  with check ((select staff_tier()) = any (array['developer', 'owner', 'lead', 'office']));
create policy staff_delete on public.marketing_saved_lists for delete to authenticated
  using ((select staff_tier()) = any (array['developer', 'owner', 'lead', 'office']));

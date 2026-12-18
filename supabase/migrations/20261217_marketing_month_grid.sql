-- Marketing page month grid (2026-12-17): how many bookings each month had, so the
-- grid can shade busy months darker. { "2025-12": 214, ... }, cancelled jobs left out.
-- Only adds a function: safe to run before the app that uses it.
create or replace function public.jobs_per_month()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(jsonb_object_agg(m, n), '{}'::jsonb)
  from (
    select to_char(date, 'YYYY-MM') as m, count(*) as n
    from jobs
    where status <> 'Cancelled' and date is not null
    group by 1
  ) t;
$$;

revoke execute on function public.jobs_per_month() from public, anon;
grant execute on function public.jobs_per_month() to authenticated;

-- Marketing area for Sam (2026-12-17): customer lists exported as a CSV for Mailchimp.
-- Page: More tools → Admin → Marketing (app-marketing.js).
--
-- Run this BEFORE the app that uses it goes live: the new app reads and writes
-- clients.customer_type and clients.do_not_email.

-- ── 1. Customer type ─────────────────────────────────────────────────────────────
-- Before this a contractor was a tick box and a business only showed as a company name.
-- One field now says which of the three a customer is. Filled from what we already know:
-- the contractor tick first, then a company name, everyone else a homeowner.
--
-- The old contractor column stays for now and the new app no longer reads or writes it.
-- Browsers still on the old app keep writing it until they reload, which is harmless.
-- 20261217_marketing_drop_contractor_after_deploy.sql removes it once everyone is on the
-- new app.
alter table public.clients
  add column customer_type text not null default 'homeowner'
  check (customer_type in ('homeowner', 'contractor', 'business'));

update public.clients set customer_type = case
  when contractor then 'contractor'
  when coalesce(trim(business_name), '') <> '' then 'business'
  else 'homeowner'
end;

-- ── 2. Do not email ──────────────────────────────────────────────────────────────
-- The customer said no to marketing emails. Every marketing export leaves them out,
-- with no way to put them back in.
alter table public.clients add column do_not_email boolean not null default false;

-- ── 3. Export history ────────────────────────────────────────────────────────────
-- One row per export: when, who, which list and filters, which columns, how many people,
-- and whether it went to Mailchimp or was only a records copy. Who was in it stays in
-- marketing_exports (one row per person), now tied to its export by batch.
create table public.marketing_export_runs (
  batch text primary key,
  made_at timestamptz not null default now(),
  made_by text not null,
  list text not null,              -- the list's name as Sam saw it, e.g. "Win-back"
  filters jsonb not null,          -- every setting the list was made with
  fields text[] not null,          -- the CSV columns
  people int not null check (people >= 0),
  for_mailchimp boolean not null   -- false = records copy, nobody is marked as sent
);

alter table public.marketing_export_runs enable row level security;
revoke all on public.marketing_export_runs from anon;
grant select, insert on public.marketing_export_runs to authenticated;

create policy staff_read on public.marketing_export_runs for select to authenticated
  using ((select staff_tier()) = any (array['developer', 'owner', 'lead', 'office']));
create policy staff_insert on public.marketing_export_runs for insert to authenticated
  with check ((select staff_tier()) = any (array['developer', 'owner', 'lead', 'office']));

-- Fails if marketing_exports already has rows from the old Clients-page Email List pull
-- (none on 2026-12-17). Stop and look at them rather than lose them.
alter table public.marketing_exports
  add constraint marketing_exports_batch_fkey
  foreign key (batch) references public.marketing_export_runs (batch);
create index marketing_exports_batch_idx on public.marketing_exports (batch);
create index marketing_exports_cid_idx on public.marketing_exports (cid);

-- ── 4. Record an export in one go ────────────────────────────────────────────────
-- The run and everyone in it are written together or not at all, so the history never
-- says a list went out that is missing people, or the other way round.
-- p_people = [{"cid": "...", "email": "..."}, ...]
create or replace function public.record_marketing_export(p_run jsonb, p_people jsonb)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if jsonb_array_length(p_people) <> (p_run->>'people')::int then
    raise exception 'people count % does not match the % people sent', p_run->>'people', jsonb_array_length(p_people);
  end if;
  insert into marketing_export_runs (batch, made_by, list, filters, fields, people, for_mailchimp)
  values (
    p_run->>'batch', p_run->>'made_by', p_run->>'list', p_run->'filters',
    array(select jsonb_array_elements_text(p_run->'fields')),
    (p_run->>'people')::int, (p_run->>'for_mailchimp')::boolean
  );
  insert into marketing_exports (cid, email, batch, exported_by)
  select p->>'cid', p->>'email', p_run->>'batch', p_run->>'made_by'
  from jsonb_array_elements(p_people) p;
end;
$$;

revoke execute on function public.record_marketing_export(jsonb, jsonb) from public, anon;
grant execute on function public.record_marketing_export(jsonb, jsonb) to authenticated;

-- ── 5. Who has been sent to Mailchimp before ─────────────────────────────────────
-- { "<cid>": "<date of the latest Mailchimp export they were in>", ... }
-- Records copies don't count: nobody in one was sent anything.
create or replace function public.marketing_sent_before()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(jsonb_object_agg(cid, last_sent), '{}'::jsonb)
  from (
    select e.cid, max(e.exported_on) as last_sent
    from marketing_exports e
    join marketing_export_runs r on r.batch = e.batch
    where r.for_mailchimp and e.cid is not null
    group by e.cid
  ) t;
$$;

revoke execute on function public.marketing_sent_before() from public, anon;
grant execute on function public.marketing_sent_before() to authenticated;

-- ── 6. Who booked between two dates ──────────────────────────────────────────────
-- { "<cid>": { "n": jobs in the range, "last": latest job date in the range }, ... }
-- Same rules as client_job_stats: cancelled jobs are left out, and a job with no client
-- number is matched to a client by name.
create or replace function public.client_jobs_between(p_from date, p_to date)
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
    select coalesce(nullif(j.client_cid, ''), b.cid) as cid, j.date
    from jobs j
    left join by_name b
      on coalesce(j.client_cid, '') = '' and b.n = lower(trim(j.name))
    where j.status <> 'Cancelled' and j.date between p_from and p_to
  )
  select coalesce(jsonb_object_agg(cid, jsonb_build_object('n', n, 'last', last)), '{}'::jsonb)
  from (select cid, count(*) as n, max(date) as last from j where cid is not null group by cid) t;
$$;

revoke execute on function public.client_jobs_between(date, date) from public, anon;
grant execute on function public.client_jobs_between(date, date) to authenticated;

-- Closed days (Jake, 2026-12-14): the days nothing is booked, or only bin drop-offs are.
-- Kept by the office in All Jobs → Closed Days (app-closed-days.js).
create table public.closed_days (
  day date primary key,
  kind text not null check (kind in ('closed', 'drops')),
  note text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now()
);

alter table public.closed_days enable row level security;
revoke all on public.closed_days from anon;
grant select, insert, update, delete on public.closed_days to authenticated;

create policy staff_read on public.closed_days for select to authenticated
  using ((select staff_tier()) = any (array['developer', 'owner', 'lead', 'office', 'display']));
create policy staff_insert on public.closed_days for insert to authenticated
  with check ((select staff_tier()) = any (array['developer', 'owner', 'lead', 'office']));
create policy staff_update on public.closed_days for update to authenticated
  using ((select staff_tier()) = any (array['developer', 'owner', 'lead', 'office']))
  with check ((select staff_tier()) = any (array['developer', 'owner', 'lead', 'office']));
create policy staff_delete on public.closed_days for delete to authenticated
  using ((select staff_tier()) = any (array['developer', 'owner', 'lead', 'office']));

insert into public.closed_days (day, kind, note, created_by) values
  ('2026-12-24', 'closed', 'Christmas Eve',  'Jake'),
  ('2026-12-25', 'closed', 'Christmas Day',  'Jake'),
  ('2026-12-31', 'drops',  'New Year''s Eve', 'Jake'),
  ('2027-01-01', 'closed', 'New Year''s Day', 'Jake');

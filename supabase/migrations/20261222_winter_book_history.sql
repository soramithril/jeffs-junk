-- Winter book history (Jake, 2026-12-22). Two things:
--   jwg_winter_book_log    every change to something the printed winter book shows:
--                          what, from, to, when and by whom. Written by triggers only.
--   jwg_winter_book_pages  what each page said when it was last put in the books. The
--                          print window compares today's pages with these and offers
--                          only the ones that differ (app-winter-book.js).

create table public.jwg_winter_book_log (
  id          bigint generated always as identity primary key,
  -- no foreign key: the history outlives a deleted site
  location_id uuid not null,
  site_name   text not null,
  code        text,
  what        text not null,
  old_value   text,
  new_value   text,
  changed_at  timestamptz not null default now(),
  changed_by  text not null
);
create index jwg_winter_book_log_site on public.jwg_winter_book_log (location_id, changed_at desc);

create table public.jwg_winter_book_pages (
  page        text primary key,          -- 'cover', 'contents', 'area-SV' or a site id
  label       text not null,
  snap        jsonb not null,
  printed_at  timestamptz not null default now()
);

alter table public.jwg_winter_book_log enable row level security;
alter table public.jwg_winter_book_pages enable row level security;
revoke all on public.jwg_winter_book_log, public.jwg_winter_book_pages from anon;
revoke insert, update, delete, truncate on public.jwg_winter_book_log from authenticated;

create policy staff_read on public.jwg_winter_book_log for select to authenticated
  using ((select public.staff_tier()) = any (array['developer','owner','lead','office']));
create policy staff_all on public.jwg_winter_book_pages for all to authenticated
  using ((select public.staff_tier()) = any (array['developer','owner','lead','office']))
  with check ((select public.staff_tier()) = any (array['developer','owner','lead','office']));

-- When each site last changed, for the "Updated" date on its page.
create view public.jwg_winter_book_last with (security_invoker = true) as
  select location_id, max(changed_at) as changed_at from public.jwg_winter_book_log group by location_id;
revoke all on public.jwg_winter_book_last from anon;

create function public.winter_code(g text, s integer) returns text
language sql immutable set search_path = '' as
$$ select case when g is null or s is null then null else g || '-' || lpad(s::text, 2, '0') end $$;

-- "5 drop zones, 1 sidewalk" for a site's marks.
create function public.winter_marks_text(marks jsonb) returns text
language sql immutable set search_path = '' as $$
  select coalesce(string_agg(n || ' ' || name || case when n = 1 then '' else 's' end, ', ' order by name), 'none')
  from (select case m ->> 't' when 'zone' then 'drop zone' when 'nopile' then 'don’t-do area'
                 when 'clear' then 'keep-clear area' when 'walk' then 'sidewalk' when 'push' then 'push arrow'
                 when 'hazard' then 'hazard' when 'salt' then 'salt bin' when 'site' then 'site boundary'
                 else m ->> 't' end as name, count(*) as n
          from jsonb_array_elements(case when jsonb_typeof(marks) = 'array' then marks else '[]'::jsonb end) m
         group by 1) k
$$;

create function public.winter_book_actor() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(current_setting('app.actor', true), ''),
                  (select nullif(username, '') from public.user_profiles where id = auth.uid()), 'system')
$$;

create function public.log_winter_site() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r   public.jwg_service_locations := case when tg_op = 'DELETE' then old else new end;
  who text := public.winter_book_actor();
  was boolean := tg_op <> 'INSERT' and coalesce(old.has_winter_service, false) and not coalesce(old.is_archived, false);
  is_ boolean := tg_op <> 'DELETE' and coalesce(new.has_winter_service, false) and not coalesce(new.is_archived, false);
  c   text := public.winter_code(r.winter_group, r.winter_stop);
begin
  if was <> is_ then
    insert into public.jwg_winter_book_log (location_id, site_name, code, what, changed_by)
    values (r.id, coalesce(r.client_name, r.address), c, case when is_ then 'Site added' else 'Site taken out' end, who);
  elsif was and is_ then
    insert into public.jwg_winter_book_log (location_id, site_name, code, what, old_value, new_value, changed_by)
    select r.id, coalesce(r.client_name, r.address), c, d.what, d.o, d.n, who
      from (values
        ('Nickname', old.client_name, new.client_name),
        ('Address',  old.address, new.address),
        ('City',     old.city, new.city),
        ('Notes',    nullif(old.notes, ''), nullif(new.notes, '')),
        ('Page code', public.winter_code(old.winter_group, old.winter_stop), c)
      ) d(what, o, n)
     where d.o is distinct from d.n;
    if old.site_marks is distinct from new.site_marks then
      insert into public.jwg_winter_book_log (location_id, site_name, code, what, old_value, new_value, changed_by)
      values (r.id, coalesce(r.client_name, r.address), c, 'Map marks',
              public.winter_marks_text(old.site_marks), public.winter_marks_text(new.site_marks), who);
    end if;
    if old.photo_path is distinct from new.photo_path then
      insert into public.jwg_winter_book_log (location_id, site_name, code, what, changed_by)
      values (r.id, coalesce(r.client_name, r.address), c, 'Photo', who);
    end if;
  end if;
  return null;
end $$;

create trigger trg_log_winter_site after insert or update or delete on public.jwg_service_locations
  for each row execute function public.log_winter_site();

-- A service ticked or unticked. A deleted site takes its services with it; the site is
-- already gone by then, so only "Site taken out" is logged.
create function public.log_winter_service() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r public.jwg_location_services := case when tg_op = 'DELETE' then old else new end;
begin
  insert into public.jwg_winter_book_log (location_id, site_name, code, what, old_value, new_value, changed_by)
  select l.id, coalesce(l.client_name, l.address), public.winter_code(l.winter_group, l.winter_stop), 'Service',
         case when tg_op = 'DELETE' then t.name end, case when tg_op = 'INSERT' then t.name end, public.winter_book_actor()
    from public.jwg_service_locations l, public.jwg_service_types t
   where l.id = r.location_id and t.id = r.service_type_id and t.season = 'winter'
     and l.has_winter_service and not coalesce(l.is_archived, false);
  return null;
end $$;

create trigger trg_log_winter_service after insert or delete on public.jwg_location_services
  for each row execute function public.log_winter_service();

revoke execute on function public.log_winter_site(), public.log_winter_service(), public.winter_book_actor() from public, anon, authenticated;

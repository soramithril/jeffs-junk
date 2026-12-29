-- The "View only" login (Jake, 2026-12-28): opens the dashboard, sees the real pages, and
-- cannot change anything. Role 'viewer' in user_profiles.
--
-- Closed to it on purpose: staff messages, the quoting team's prices on photo quotes,
-- employee ratings and incentives, other people's logins, the time clock.

-- 1. Every read rule that lets the office in lets a viewer in too. Read rules only.
do $$
declare p record;
begin
  for p in
    select schemaname, tablename, policyname, qual from pg_policies
     where schemaname in ('public', 'storage') and cmd = 'SELECT'
       and qual like '%''office''::text%' and qual not like '%''viewer''::text%'
  loop
    execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename,
      replace(p.qual, '''office''::text', '''office''::text, ''viewer''::text'));
  end loop;
end $$;

-- 2. Tables the office reads some other way (admins only, or one rule for read and write).
create policy viewer_read on public.prospects for select to authenticated using ((select public.staff_tier()) = 'viewer');
create policy viewer_read on public.prospect_visits for select to authenticated using ((select public.staff_tier()) = 'viewer');
create policy viewer_read on public.written_quotes for select to authenticated using ((select public.staff_tier()) = 'viewer');
create policy viewer_read on public.photo_quotes for select to authenticated using ((select public.staff_tier()) = 'viewer');
create policy viewer_read on public.jwg_winter_book_pages for select to authenticated using ((select public.staff_tier()) = 'viewer');

-- 3. The lock. The API runs this before every request; for a viewer it makes the whole
--    request read only, so no table rule or function can write, now or added later.
--    GET requests are read only already and skip the lookup.
--    Security definer because a visitor who hasn't signed in may not call staff_tier(),
--    and sign-in itself starts with such a request.
create function public.api_pre_request() returns void
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if current_setting('request.method', true) in ('GET', 'HEAD') then return; end if;
  if public.staff_tier() = 'viewer' then
    perform set_config('transaction_read_only', 'on', true);
  end if;
end;
$$;
grant execute on function public.api_pre_request() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'public.api_pre_request';
notify pgrst, 'reload config';

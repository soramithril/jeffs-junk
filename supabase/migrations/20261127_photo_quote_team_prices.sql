-- Needs quoting, round 2 (Jake, 2026-11-27):
--  * Everyone on the quoting team puts in their own price (was: first price wins). A
--    quoter sees the others' prices, and the AI's read of the photos, only after
--    putting in their own, so nobody copies anybody and the AI learns from honest numbers.
--  * The office picks which price goes on the Junk Quote (chosen_price_id).
--  * The AI (photo-estimate edge function, Gemini) lists what it sees in the photos and
--    how much of the 800 ft3 truck it fills, using the item sizes from our furniture
--    price list. It suggests a dollar figure only once 30 requests have been priced:
--    photo_price_fit() is a straight line through our own past prices against the AI's
--    cubic feet. Until then it only lists items and size.

-- 1. Prices move to their own table: one per quoter per request.
drop trigger photo_quotes_notify on public.photo_quotes;
drop function public.notify_photo_quote();
alter table public.photo_quotes
  drop column price, drop column price_high, drop column quote_note,
  drop column quoted_by, drop column quoted_by_name, drop column quoted_at;

create table public.photo_quote_prices (
  id          bigint generated always as identity primary key,
  request_id  bigint not null references public.photo_quotes(id),
  quoter_id   uuid not null,
  quoter_name text not null,
  price       numeric not null check (price > 0),
  price_high  numeric check (price_high is null or price_high >= price),
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (request_id, quoter_id)
);

alter table public.photo_quotes add column chosen_price_id bigint references public.photo_quote_prices(id);

-- What the AI made of the photos. Written only by the photo-estimate edge function.
create table public.photo_quote_ai (
  request_id bigint primary key references public.photo_quotes(id),
  status     text not null default 'pending' check (status in ('pending', 'done', 'error')),
  items      jsonb,            -- [{name, qty, ft3_each}]
  total_ft3  numeric,
  flags      text[],           -- things that change the price: freon, stairs, heavy, paint…
  summary    text,
  price      numeric,          -- suggestion, only once photo_price_fit() has 30 requests
  price_high numeric,
  based_on   int,              -- how many priced requests the suggestion came from
  error      text,
  updated_at timestamptz not null default now()
);

-- 2. Who may see prices: the office always; a quoter once they have priced it.
create or replace function public.has_priced(req bigint)
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select exists (select 1 from photo_quote_prices where request_id = req and quoter_id = auth.uid()); $$;
revoke all on function public.has_priced(bigint) from public, anon;
grant execute on function public.has_priced(bigint) to authenticated;

create or replace function public.can_see_prices(req bigint)
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select is_messenger() and (not is_photo_quoter() or has_priced(req)); $$;
revoke all on function public.can_see_prices(bigint) from public, anon;
grant execute on function public.can_see_prices(bigint) to authenticated;

-- 3. Rules on the request: it never changes once posted; the chosen price must be one of
--    its own; done is set once.
create or replace function public.photo_quotes_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare me text;
begin
  select username into me from user_profiles
   where id = auth.uid() and lower(role) = any (array['developer','owner','lead','office']);
  if me is null then raise exception 'Only dashboard staff can use Needs quoting'; end if;

  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_by_name := me;
    new.chosen_price_id := null;
    new.done_at := null; new.done_by_name := null;
    return new;
  end if;

  if (new.customer_name, new.phone, new.address, new.city, new.service, new.note, new.photos, new.created_by, new.created_at)
     is distinct from (old.customer_name, old.phone, old.address, old.city, old.service, old.note, old.photos, old.created_by, old.created_at) then
    raise exception 'A posted request cannot be changed';
  end if;

  if new.chosen_price_id is distinct from old.chosen_price_id then
    if old.done_at is not null then raise exception 'This request is already done'; end if;
    if new.chosen_price_id is not null
       and not exists (select 1 from photo_quote_prices where id = new.chosen_price_id and request_id = new.id) then
      raise exception 'That price is not on this request';
    end if;
  end if;

  if old.done_at is not null then
    new.done_at := old.done_at; new.done_by_name := old.done_by_name;
  elsif new.done_at is not null then
    new.done_at := now(); new.done_by_name := me;
  end if;
  return new;
end $$;

-- 4. Rules on a price: quoting team only, filled in as yourself, not on a done request,
--    and you can change your own price until the request is done.
create or replace function public.photo_quote_prices_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare me text;
begin
  if not is_photo_quoter() then raise exception 'Only the quoting team can send a price'; end if;
  if exists (select 1 from photo_quotes where id = new.request_id and done_at is not null) then
    raise exception 'This request is already done';
  end if;
  if tg_op = 'INSERT' then
    select username into me from user_profiles where id = auth.uid();
    new.quoter_id := auth.uid();
    new.quoter_name := me;
    new.created_at := now();
  else
    if new.request_id <> old.request_id or new.quoter_id <> old.quoter_id then
      raise exception 'A price cannot be moved to another request or person';
    end if;
    new.quoter_name := old.quoter_name;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger photo_quote_prices_guard
  before insert or update on public.photo_quote_prices
  for each row execute function public.photo_quote_prices_guard();

-- 5. A new request: start the AI and buzz the quoting team. A new price: buzz the poster.
create or replace function public.photo_quote_posted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare sec text;
begin
  insert into photo_quote_ai (request_id) values (new.id);
  select trigger_secret into sec from push_config where id = 1;
  if sec is null then raise exception 'push_config has no trigger secret'; end if;
  perform net.http_post(
    url := 'https://okoqzbdyfjfgcdgmcamq.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('action','notify','secret',sec,'event','photo-quote','id',new.id));
  perform net.http_post(
    url := 'https://okoqzbdyfjfgcdgmcamq.supabase.co/functions/v1/photo-estimate',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('secret',sec,'id',new.id),
    timeout_milliseconds := 120000);
  return new;
end $$;

create trigger photo_quotes_posted
  after insert on public.photo_quotes
  for each row execute function public.photo_quote_posted();

create or replace function public.photo_quote_priced()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare sec text;
begin
  select trigger_secret into sec from push_config where id = 1;
  if sec is null then raise exception 'push_config has no trigger secret'; end if;
  perform net.http_post(
    url := 'https://okoqzbdyfjfgcdgmcamq.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('action','notify','secret',sec,'event','photo-priced','id',new.id));
  return new;
end $$;

create trigger photo_quote_prices_notify
  after insert on public.photo_quote_prices
  for each row execute function public.photo_quote_priced();

-- 6. Learning. One point per request: the AI's cubic feet against the middle of the
--    team's prices. Straight-line fit plus the typical miss (mean absolute % off the
--    line), which becomes the suggestion's range.
create or replace function public.photo_price_fit()
returns table (n int, intercept numeric, slope numeric, spread numeric)
language sql
stable
security definer
set search_path = public
as $$
  with t as (
    select a.total_ft3 as x, avg((p.price + coalesce(p.price_high, p.price)) / 2) as y
    from photo_quote_ai a join photo_quote_prices p on p.request_id = a.request_id
    where a.status = 'done' and a.total_ft3 > 0
    group by a.request_id, a.total_ft3
  ), f as (
    select count(*)::int as n, regr_intercept(y, x) as a, regr_slope(y, x) as b from t
  )
  select f.n, round(f.a::numeric, 2), round(f.b::numeric, 4),
         (select round(avg(abs(t.y - (f.a + f.b * t.x)) / t.y)::numeric, 3) from t)
  from f;
$$;
revoke all on function public.photo_price_fit() from public, anon, authenticated;

-- For the dashboard: how far along the learning is, and how close the AI's suggestions
-- have been to what the team actually priced. Numbers only, no prices.
create or replace function public.photo_ai_stats()
returns table (priced int, compared int, avg_off numeric)
language sql
stable
security definer
set search_path = public
as $$
  with mid as (
    select request_id, avg((price + coalesce(price_high, price)) / 2) as team
    from photo_quote_prices group by request_id
  ), cmp as (
    select abs((a.price + coalesce(a.price_high, a.price)) / 2 - m.team) / m.team as off
    from photo_quote_ai a join mid m on m.request_id = a.request_id
    where a.price is not null
  )
  select (select n from photo_price_fit()), (select count(*)::int from cmp), (select round(avg(off)::numeric, 3) from cmp)
  where is_messenger();
$$;
revoke all on function public.photo_ai_stats() from public, anon;
grant execute on function public.photo_ai_stats() to authenticated;

-- 7. Access.
alter table public.photo_quote_prices enable row level security;
alter table public.photo_quote_ai enable row level security;

-- Your own price is always readable: has_priced() cannot see a row while it is being
-- inserted, so without the first half an insert that reads its row back is refused.
create policy photo_quote_prices_read on public.photo_quote_prices for select to authenticated
  using (quoter_id = (select auth.uid()) or (select public.can_see_prices(request_id)));
create policy photo_quote_prices_insert on public.photo_quote_prices for insert to authenticated
  with check ((select public.is_photo_quoter()));
create policy photo_quote_prices_update on public.photo_quote_prices for update to authenticated
  using (quoter_id = (select auth.uid())) with check (quoter_id = (select auth.uid()));

create policy photo_quote_ai_read on public.photo_quote_ai for select to authenticated
  using ((select public.can_see_prices(request_id)));

revoke all on public.photo_quote_prices from anon;
revoke all on public.photo_quote_ai from anon;
revoke delete on public.photo_quote_prices from authenticated;
revoke insert, update, delete on public.photo_quote_ai from authenticated;

alter publication supabase_realtime add table public.photo_quote_prices;
alter publication supabase_realtime add table public.photo_quote_ai;

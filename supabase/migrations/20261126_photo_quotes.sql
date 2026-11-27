-- Needs quoting (Jake, 2026-11-26): the office posts a customer's photos, Jeff, Josh or Jake
-- sends a price back from their phone, and it comes back to whoever posted it.
--
-- One row per request. The database fills in who posted and who quoted, so nobody can
-- post or quote as someone else. Only the people in photo_quoter_names() can price a
-- request, and the first price stands: a second one is refused with who already quoted.
-- Photos are Cloudinary URLs (the same place job photos go), at least one per request.
--
-- Phone alerts go through the send-push edge function: 'photo-quote' to the quoters when a
-- request is posted, 'photo-quoted' to the poster when a price comes back.

-- The people who quote. The one list both the rules and the phone alerts read.
create or replace function public.photo_quoter_names()
returns text[]
language sql
immutable
as $$ select array['Jeff','Josh','Jake'] $$;

create or replace function public.is_photo_quoter()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from user_profiles where id = auth.uid() and username = any (photo_quoter_names()));
$$;
revoke all on function public.is_photo_quoter() from public, anon;
grant execute on function public.is_photo_quoter() to authenticated;

-- For the push function (service key): the quoters' accounts.
create or replace function public.photo_quoter_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$ select id from user_profiles where username = any (photo_quoter_names()); $$;
revoke all on function public.photo_quoter_ids() from public, anon, authenticated;

create table public.photo_quotes (
  id              bigint generated always as identity primary key,
  created_at      timestamptz not null default now(),
  created_by      uuid not null,
  created_by_name text not null,
  customer_name   text not null check (length(btrim(customer_name)) > 0),
  phone           text,
  address         text,
  city            text,
  service         text not null default 'Junk Removal'
                  check (service in ('Junk Removal', 'Furniture Pickup', 'Bin Rental', 'Extra Jobs')),
  note            text,
  photos          text[] not null check (cardinality(photos) between 1 and 20),
  price           numeric check (price > 0),
  price_high      numeric,
  quote_note      text,
  quoted_by       uuid,
  quoted_by_name  text,
  quoted_at       timestamptz,
  done_at         timestamptz,
  done_by_name    text,
  check (price_high is null or price_high >= price)
);
create index photo_quotes_created_at_idx on public.photo_quotes (created_at desc);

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
    new.price := null; new.price_high := null; new.quote_note := null;
    new.quoted_by := null; new.quoted_by_name := null; new.quoted_at := null;
    new.done_at := null; new.done_by_name := null;
    return new;
  end if;

  -- The request itself never changes after it is posted.
  if (new.customer_name, new.phone, new.address, new.city, new.service, new.note, new.photos, new.created_by, new.created_at)
     is distinct from (old.customer_name, old.phone, old.address, old.city, old.service, old.note, old.photos, old.created_by, old.created_at) then
    raise exception 'A posted request cannot be changed';
  end if;

  -- A price coming in.
  if (new.price, new.price_high, new.quote_note) is distinct from (old.price, old.price_high, old.quote_note) then
    if not is_photo_quoter() then raise exception 'Only % can send a price', array_to_string(photo_quoter_names(), ', '); end if;
    if old.quoted_at is not null then raise exception 'Already quoted by %', old.quoted_by_name; end if;
    if new.price is null then raise exception 'A quote needs a price'; end if;
    new.quoted_by := auth.uid();
    new.quoted_by_name := me;
    new.quoted_at := now();
  else
    new.quoted_by := old.quoted_by; new.quoted_by_name := old.quoted_by_name; new.quoted_at := old.quoted_at;
  end if;

  -- Marked done (handled by the office) — once.
  if old.done_at is not null then
    new.done_at := old.done_at; new.done_by_name := old.done_by_name;
  elsif new.done_at is not null then
    new.done_at := now(); new.done_by_name := me;
  end if;
  return new;
end $$;

create trigger photo_quotes_guard
  before insert or update on public.photo_quotes
  for each row execute function public.photo_quotes_guard();

-- Phone alerts.
create or replace function public.notify_photo_quote()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare sec text; ev text;
begin
  if tg_op = 'INSERT' then ev := 'photo-quote';
  elsif old.quoted_at is null and new.quoted_at is not null then ev := 'photo-quoted';
  else return new;
  end if;
  select trigger_secret into sec from push_config where id = 1;
  if sec is null then return new; end if;   -- push not initialized yet
  perform net.http_post(
    url := 'https://okoqzbdyfjfgcdgmcamq.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('action','notify','secret',sec,'event',ev,'id',new.id)
  );
  return new;
end $$;

create trigger photo_quotes_notify
  after insert or update on public.photo_quotes
  for each row execute function public.notify_photo_quote();

alter table public.photo_quotes enable row level security;

-- Every office/lead/owner/developer login sees the feed, posts and marks done; who may
-- price is enforced in the guard above.
create policy photo_quotes_read on public.photo_quotes for select to authenticated
  using ((select public.is_messenger()));
create policy photo_quotes_insert on public.photo_quotes for insert to authenticated
  with check ((select public.is_messenger()));
create policy photo_quotes_update on public.photo_quotes for update to authenticated
  using ((select public.is_messenger())) with check ((select public.is_messenger()));

revoke all on public.photo_quotes from anon;
revoke delete on public.photo_quotes from authenticated;

alter publication supabase_realtime add table public.photo_quotes;

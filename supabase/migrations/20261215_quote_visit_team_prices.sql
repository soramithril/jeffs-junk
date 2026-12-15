-- Team prices on quote visits (Jake, 2026-12-15).
-- On any Junk Quote, anyone on the quoting team may add their own price suggestion,
-- with their name, whether or not they went. It is optional: when the price was agreed
-- in person nobody adds one. Unlike photo quotes nothing is blind: the office and the
-- quoting team see every suggestion with its name. The price on the quote itself
-- (jobs.price) stays the visiting person's; these are only suggestions, kept beside the
-- visit's answers (quote_bins, quote_crew, quote_hours) so a price can later be
-- suggested from how the team priced similar jobs.

create table public.quote_visit_prices (
  id          bigint generated always as identity primary key,
  job_id      text not null references public.jobs(job_id) on delete cascade,
  quoter_id   uuid not null,
  quoter_name text not null,
  price       numeric not null check (price > 0),
  price_high  numeric check (price_high is null or price_high >= price),
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (job_id, quoter_id)
);
create index quote_visit_prices_job on public.quote_visit_prices(job_id);

-- Who and when come from the sign-in, never from the phone.
create or replace function public.quote_visit_prices_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare me text;
begin
  if not is_photo_quoter() then raise exception 'Only the quoting team can add a price'; end if;
  if not exists (select 1 from jobs where job_id = new.job_id and service = 'Junk Quote') then
    raise exception 'Team prices are only for Junk Quotes';
  end if;
  if tg_op = 'INSERT' then
    select username into me from user_profiles where id = auth.uid();
    if me is null then raise exception 'No profile for this sign-in'; end if;
    new.quoter_id := auth.uid();
    new.quoter_name := me;
    new.created_at := now();
  else
    if new.job_id <> old.job_id or new.quoter_id <> old.quoter_id then
      raise exception 'A price cannot be moved to another quote or person';
    end if;
    new.quoter_name := old.quoter_name;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger quote_visit_prices_guard
  before insert or update on public.quote_visit_prices
  for each row execute function public.quote_visit_prices_guard();

alter table public.quote_visit_prices enable row level security;
create policy quote_visit_prices_read on public.quote_visit_prices for select to authenticated
  using ((select public.is_photo_quoter())
         or (select staff_tier()) = any (array['developer','owner','lead','office']));
create policy quote_visit_prices_insert on public.quote_visit_prices for insert to authenticated
  with check ((select public.is_photo_quoter()));
create policy quote_visit_prices_update on public.quote_visit_prices for update to authenticated
  using (quoter_id = (select auth.uid())) with check (quoter_id = (select auth.uid()));
create policy quote_visit_prices_delete on public.quote_visit_prices for delete to authenticated
  using (quoter_id = (select auth.uid()));

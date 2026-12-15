-- Quote visit alerts for the quoting team (Jake, 2026-12-15), sent through send-push:
--   * "Your price is needed" when someone answers a quote visit (quote_bins goes from empty
--     to set), to the rest of the team;
--   * "Quote visit in an hour" about an hour before each visit that has a time.
-- Same no-key call as notify_new_junk_quote (send-push checks push_config.trigger_secret).

create or replace function public.notify_quote_visit_answered()
returns trigger language plpgsql security definer set search_path = public as $$
declare sec text;
begin
  select trigger_secret into sec from push_config where id = 1;
  if sec is null then return new; end if;
  perform net.http_post(
    url := 'https://okoqzbdyfjfgcdgmcamq.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('action','notify','secret',sec,'event','visit-answered','id',new.job_id)
  );
  return new;
end $$;

drop trigger if exists trg_notify_quote_visit_answered on public.jobs;
create trigger trg_notify_quote_visit_answered
  after update of quote_bins on public.jobs
  for each row
  when (new.service = 'Junk Quote' and old.quote_bins is null and new.quote_bins is not null)
  execute function public.notify_quote_visit_answered();

-- One row per visit already reminded, so a visit is never reminded twice.
create table if not exists public.quote_visit_reminders (
  job_id text primary key references public.jobs(job_id) on delete cascade,
  sent_at timestamptz not null default now()
);
alter table public.quote_visit_reminders enable row level security;  -- server only, no policies

create or replace function public.remind_quote_visits()
returns void language plpgsql security definer set search_path = public as $$
declare sec text; r record;
begin
  select trigger_secret into sec from push_config where id = 1;
  if sec is null then return; end if;
  for r in
    insert into quote_visit_reminders (job_id)
    select j.job_id from jobs j
    where j.service = 'Junk Quote'
      and coalesce(j.status, '') <> 'Cancelled'
      and j.quote_bins is null
      and j.junk_date = (now() at time zone 'America/Toronto')::date
      and j.junk_time ~ '^\d{1,2}:\d{2}$'
      and ((j.junk_date + j.junk_time::time) at time zone 'America/Toronto')
          between now() + interval '50 minutes' and now() + interval '65 minutes'
    on conflict (job_id) do nothing
    returning job_id
  loop
    perform net.http_post(
      url := 'https://okoqzbdyfjfgcdgmcamq.supabase.co/functions/v1/send-push',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := jsonb_build_object('action','notify','secret',sec,'event','visit-soon','id',r.job_id)
    );
  end loop;
end $$;

select cron.schedule('quote-visit-reminders', '*/5 * * * *', 'select public.remind_quote_visits()');

-- The big reminder (app-forgotten.js), Jake 2026-12-28.
--
-- 1. jobs.follow_up_date: a postponed job stays off the reminder until this day. Added
--    with no default, so no row is rewritten and the per-row triggers do not fire.
-- 2. log_job_follow_up: writes a change of that date to the job's history. Its own small
--    trigger, so the long log_job_changes function is left alone.
-- 3. log_job_delete: deleting a job left no trace of who or what (job 39512, 2026-12-28).
--    Now the whole row goes into job_changes as field "Deleted", so it can be put back.

alter table public.jobs add column if not exists follow_up_date date;

create or replace function public.job_change_actor()
returns text language plpgsql stable set search_path = public as $$
declare who text;
begin
  who := nullif(current_setting('app.actor', true), '');
  if who is null then
    select nullif(username, '') into who from public.user_profiles where id = auth.uid();
  end if;
  return coalesce(who, 'system');
end $$;

create or replace function public.log_job_follow_up()
returns trigger language plpgsql set search_path = public as $$
begin
  insert into public.job_changes (job_id, field_name, old_value, new_value, changed_by)
  values (new.job_id, 'Follow Up On', old.follow_up_date::text, new.follow_up_date::text, public.job_change_actor());
  return new;
end $$;

drop trigger if exists trg_log_job_follow_up on public.jobs;
create trigger trg_log_job_follow_up after update of follow_up_date on public.jobs
  for each row when (old.follow_up_date is distinct from new.follow_up_date)
  execute function public.log_job_follow_up();

create or replace function public.log_job_delete()
returns trigger language plpgsql set search_path = public as $$
begin
  insert into public.job_changes (job_id, field_name, old_value, new_value, changed_by)
  values (old.job_id, 'Deleted', to_jsonb(old)::text, null, public.job_change_actor());
  return old;
end $$;

drop trigger if exists trg_log_job_delete on public.jobs;
create trigger trg_log_job_delete after delete on public.jobs
  for each row execute function public.log_job_delete();

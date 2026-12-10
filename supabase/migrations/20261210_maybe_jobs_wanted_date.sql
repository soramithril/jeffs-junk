-- Maybe jobs (Jake, 2026-12-10): a job waiting on the customer to say yes. It holds no
-- schedule dates, so nothing date-driven sees it; the date they asked for sits here.
alter table public.jobs add column if not exists wanted_date date;
alter table public.jobs drop constraint jobs_status_allowed;
alter table public.jobs add constraint jobs_status_allowed
  check (status = any (array[''::text, 'Cancelled'::text, 'Postponed'::text, 'Maybe'::text]));

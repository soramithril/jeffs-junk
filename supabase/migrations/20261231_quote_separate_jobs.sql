-- "Is this from the quote?" answered No: remember it on the quote, so nobody is asked twice.
-- Nullable and no default on purpose: existing jobs are not rewritten.
alter table public.jobs add column if not exists quote_separate text[];
comment on column public.jobs.quote_separate is 'On a Junk Quote: job numbers someone said are NOT from this quote, so the app stops asking.';

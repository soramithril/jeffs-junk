-- Who to ask for at a prospect (2026-12-01). contact_name was already there and empty on
-- all 756 businesses. These two say what that person does and where the name came from,
-- so the call card can show a name read off a website as "not confirmed".
-- Applied 2026-12-01. Safe for the live version: nothing read these columns before v785.
alter table public.prospects
  add column if not exists contact_title text,
  add column if not exists contact_source text;

comment on column public.prospects.contact_title is
  'Job title of contact_name, e.g. Owner, President.';
comment on column public.prospects.contact_source is
  'Where contact_name came from: a page address when read off the business''s own website (not confirmed), or ''confirmed'' once someone has checked it on a call.';

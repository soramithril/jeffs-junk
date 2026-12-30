-- What is in each quote photo: {"<photo url>": "junk" | "fb" | "both"} (Jake, 2026-12-30).
-- No default, so no existing job is rewritten.
alter table public.jobs add column if not exists photo_kinds jsonb;

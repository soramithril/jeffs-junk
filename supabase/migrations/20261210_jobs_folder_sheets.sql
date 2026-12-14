-- Dispatch "sheet in the driver's folder" ticks (Jake, 2026-12-10).
-- { "drop":   {"crew": "<crew id>", "date": "YYYY-MM-DD"},
--   "pickup": {"crew": "<crew id>", "date": "YYYY-MM-DD"} }
-- A leg counts as filed only while its driver and date still match what is stored.
alter table public.jobs add column if not exists folder_sheets jsonb;
comment on column public.jobs.folder_sheets is 'Dispatch: whose folder each leg''s printed sheet went into, and for which day. Written only by the Dispatch list.';

-- Index tidy-up (2026-12-09). Applied 2026-12-09. Nothing in the site depends on these:
-- an index only changes how fast a query runs, never what it returns.
--
-- Never used since the project was created (2026-03-04), per pg_stat_user_indexes.
drop index if exists public.idx_jobs_fts;
drop index if exists public.idx_geofences_zone_name;
drop index if exists public.prospects_stage_idx;
drop index if exists public.damage_reports_job_id_idx;
drop index if exists public.photo_quotes_created_at_idx;
drop index if exists public.marketing_exports_exported_on_idx;
drop index if exists public.prospect_visits_permit_lead_idx;
drop index if exists public.messages_recipient_idx;
-- Exact duplicates of another index on the same column.
drop index if exists public.idx_jobs_job_id;   -- jobs_job_id_key (unique) covers it
drop index if exists public.idx_clients_cid;   -- clients_cid_key (unique) covers it
drop index if exists public.idx_jobs_date;     -- idx_jobs_date_desc reads both directions

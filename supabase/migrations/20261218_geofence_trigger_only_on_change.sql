-- geofence-sync used to be called for EVERY update to a job (2026-12-18).
-- Today's material_paid_by backfill updated all 21,863 jobs in one statement, which fired
-- 21,807 geofence-sync calls in an hour (normally ~15) and left ~36 MB of dead rows behind.
-- geofence-sync only reads job_id, service, status, date, address, city, bin_dropoff and
-- bin_pickup (that is the whole payload invoke_geofence_sync sends), so an update that changes
-- none of them sends the same payload again and the function does the same thing again.
-- Now an UPDATE only calls it when one of those changes. INSERT and DELETE always call it.
drop trigger if exists trg_geofence_job_change on public.jobs;

create trigger trg_geofence_job_change
  after insert or delete on public.jobs
  for each row execute function public.invoke_geofence_sync();

create trigger trg_geofence_job_update
  after update on public.jobs
  for each row
  when ((old.job_id, old.service, old.status, old.date, old.address, old.city, old.bin_dropoff, old.bin_pickup)
        is distinct from
        (new.job_id, new.service, new.status, new.date, new.address, new.city, new.bin_dropoff, new.bin_pickup))
  execute function public.invoke_geofence_sync();

-- Material Delivery: who pays CARR for the material (Jake, 2026-12-18).
--   'customer' - they pay CARR, we charge our delivery fee (the usual way)
--   'us'       - we pay CARR and bill the material in our fee
-- The default covers Material Delivery jobs saved by pages still on the old code
-- (which never send this column) until everyone has reloaded. The new code sends null
-- for every other service.
alter table public.jobs
  add column if not exists material_paid_by text default 'customer'
  check (material_paid_by in ('customer', 'us'));

update public.jobs set material_paid_by = null where service <> 'Material Delivery';

-- material_form ('loose'|'bags') is no longer read or written: Caddy bags were dropped
-- the same day (we can't lift them). Drop it once the new code is live everywhere.

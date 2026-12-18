-- Material Delivery jobs (Jake, 2026-12-18): our truck picks up at CARR Landscape Depot and dumps at the customer.
-- Applied to production 2026-12-18.
alter table public.jobs
  add column if not exists material_form text check (material_form is null or material_form in ('loose','bags')),
  add column if not exists material_product text,
  add column if not exists material_qty numeric check (material_qty is null or material_qty > 0),
  add column if not exists dump_spot text;
comment on column public.jobs.material_form is 'Material Delivery: loose (dumped) or bags (CARR Caddy, 1 yard each)';
comment on column public.jobs.material_product is 'Material Delivery: CARR product name';
comment on column public.jobs.material_qty is 'Material Delivery: tonnes or yards for loose (unit follows the product), bag count for bags';
comment on column public.jobs.dump_spot is 'Material Delivery: where on the property to dump it';

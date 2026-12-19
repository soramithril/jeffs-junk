-- Material Delivery is always loose now (CARR Caddy bags dropped in v837), so the
-- loose/bags column has no reader or writer left. Applied 2026-12-18.
alter table public.jobs drop column material_form;

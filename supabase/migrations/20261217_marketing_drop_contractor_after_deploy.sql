-- Run a day AFTER the Marketing app is live, not with 20261217_marketing_export.sql.
--
-- clients.customer_type replaced the contractor tick box. Browsers still on the old app
-- write contractor on every customer save; the update banner moves everyone to the new
-- app within minutes, so by the next day nothing writes it. Dropping it any sooner would
-- make a customer save fail in a browser that hasn't reloaded yet.
alter table public.clients drop column contractor;

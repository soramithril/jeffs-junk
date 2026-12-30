-- What the person at the quote says is going to Furniture Bank: [{"name": "Sofa", "qty": 1}].
-- The phone's AI makes the first count and they confirm it (Jake, 2026-12-30).
-- No default, so no existing job is rewritten.
alter table public.jobs add column if not exists quote_fb_items jsonb;

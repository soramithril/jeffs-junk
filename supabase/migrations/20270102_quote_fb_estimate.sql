-- The Furniture Bank price the office confirmed on a quote (Jake, 2026-12-30):
--   {"price": 250, "by": "Rachel", "at": "..."}   before HST; null = not confirmed yet.
-- The items it is for are in quote_fb_items. An item that is not on our price list carries
-- its own "fee" there. No default, so no existing job is rewritten.
alter table public.jobs add column if not exists quote_fb_estimate jsonb;

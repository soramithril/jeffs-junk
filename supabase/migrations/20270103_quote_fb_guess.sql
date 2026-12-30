-- The AI's first look at a quote's Furniture Bank photos, kept so it is only done once
-- (Jake, 2026-12-30: the free plan allows 20 looks a day):
--   {"items": [{name, qty, look, photos, spots}], "looked": [photo urls], "at": "..."}
-- What a person confirmed is in quote_fb_items. No default, so no existing job is rewritten.
alter table public.jobs add column if not exists quote_fb_guess jsonb;

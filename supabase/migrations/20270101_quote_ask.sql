-- The day a customer asked for at the end of a quote visit (Jake, 2026-12-30):
--   {"date": "2027-01-05", "time": "10:30", "by": "Jake", "at": "..."}
-- time null = the day but no time yet; date null = no date yet; the column null = never asked.
-- It is a request, not a booking: the office confirms it. Not wanted_date, which the booking
-- form clears on every save.
-- No default, so no existing job is rewritten.
alter table public.jobs add column if not exists quote_ask jsonb;

-- Why a customer is blacklisted (Jake, 2026-12-30): required when someone is newly
-- blacklisted, shown on their card. Null = blacklisted before this, or not blacklisted.
-- Run this BEFORE the page goes live: every customer query asks for the column.
alter table public.clients add column if not exists blacklist_reason text;

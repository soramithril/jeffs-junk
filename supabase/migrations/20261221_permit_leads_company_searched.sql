-- permit-leads-sync v5: a company with no phone on its own website is searched once in
-- Google's business listings; this marks that it was (found or not), so it is never searched again.
alter table public.permit_leads add column company_searched timestamptz;
comment on column public.permit_leads.company_searched is 'When permit-leads-sync searched Google business listings for this company''s phone (once per company, found or not).';

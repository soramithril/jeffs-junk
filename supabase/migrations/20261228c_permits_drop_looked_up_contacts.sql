-- The phone, email, website and description looked up from a company's name are deleted
-- (Jake, 2026-12-28), with the two dates that tracked the lookups. None of it came from a
-- permit, some of it belonged to another company, and nothing reads it since v858.
-- company and company_role stay: those are printed on the permit.
alter table public.permit_leads
  drop column company_phone,
  drop column company_email,
  drop column company_site,
  drop column company_about,
  drop column company_checked,
  drop column company_searched;

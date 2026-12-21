/**
 * Supabase Edge Function: permit-leads-sync (v5, 2026-12-21)
 *
 * Pulls the building permits the towns publish into public.permit_leads, which
 * the Prospects page shows as "Permit leads". Called once a morning by pg_cron
 * (permit-leads-daily).
 *
 * Sources - all public, no key, no sign-in:
 *   Barrie    the city's own "Issued Building Permits" map layer. Runs about a
 *             week behind. No construction value.
 *   Innisfil  one web page per month, posted around the 12th of the NEXT month.
 *             Before that the page says "no report found", which is normal.
 *   Oro-Medonte  the township's permit layer on the County's map server, fed
 *             from its permit system the same day a permit is issued.
 *   Ramara    v4: a monthly PDF list (permit no., address, type of work), posted
 *             about three weeks after the month ends. The list has no day, only
 *             the month, so issued_on is the month's LAST day and the pages say
 *             "Issued in <month>" for Ramara. No value, no company.
 *
 * What is kept: the address, the work, the value, the date and - v2, on Jake's
 * word - the COMPANY named on the permit (Oro-Medonte only; the builder first,
 * then the applicant's firm). The Oro-Medonte layer's raw record (original_json)
 * also holds people's names, emails and phone numbers. That looks like a mistake
 * on the township's side: it is read here only to pick out the company name, and
 * no person's name, email or phone is ever kept or written anywhere. The raw
 * record is cut off at 2,000 characters, so it is walked party by party instead
 * of parsed whole.
 *
 * v3: the company's own website. The web address comes from the company's
 * email on the permit (the part after the @; gmail and the like are skipped),
 * and only that address is kept. Each new site is opened once and its public
 * phone, email and one-line description are saved beside the lead, so the
 * office knows who they are calling.
 *
 * v5: a company still without a phone after its own website was read (or with
 * no website at all) is searched ONCE in Google's business listings (Places Text
 * Search). The phone and website are kept only when the listing's name matches
 * the company on the permit and the listing is in Ontario. The phone field makes
 * it Google's "Text Search Enterprise" kind of call: 1,000 free a month. Every
 * call is counted in google_api_usage (api 'places_text_search') and the search
 * stops for the month at MONTH_CAP, so it cannot leave the free tier.
 *
 * A permit is written once and never touched again (unique town + permit_no,
 * duplicates ignored), so whatever the office marked on a lead survives every
 * later run.
 *
 * verify_jwt is off; the caller is checked here: only the database (x-cron-secret
 * from public.cron_config) may call it.
 *
 * POST {"dryRun": true} fetches and counts but writes nothing.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { extractText, getDocumentProxy } from "npm:unpdf@1";

const BARRIE_URL =
  "https://gispublic.barrie.ca/arcgis/rest/services/Open_Data/APLI/MapServer/1/query";
const INNISFIL_URL = "https://eservices.innisfil.ca/BuildingIssuedReports/GetReport";
const ORO_URL =
  "https://maps2.simcoe.ca/arcgis/rest/services/SimcoeCounty/Oro_Medonte_Building_Permits/MapServer/0/query";
const RAMARA_PAGE = "https://www.ramara.ca/en/municipal-office/building-permit-reports.aspx";
const PLACES_SEARCH_URL = "https://places.googleapis.com/v1/places:searchText";
const PLACES_API = "places_text_search";
const MONTH_CAP = 900; // Google gives 1,000 free a month
const SEARCHES_PER_RUN = 25;
const BARRIE_LOOKBACK_DAYS = 45;
const ORO_LOOKBACK_DAYS = 45;

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SB_SECRET_KEY")!,
);

interface Lead {
  town: string;
  permit_no: string;
  address: string;
  work: string;
  value: number | null;
  issued_on: string; // YYYY-MM-DD
  company: string | null;
  company_role: string | null;
  company_site: string | null;
}

const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();

/** Barrie: every permit whose status date falls in the lookback window.
 *  Date_Status is text, "YYYY.MM.DD", so a text comparison sorts correctly. */
async function barrie(today: Date): Promise<Lead[]> {
  const from = new Date(today.getTime() - BARRIE_LOOKBACK_DAYS * 86400000);
  const stamp = from.toISOString().slice(0, 10).replaceAll("-", ".");
  const q = new URLSearchParams({
    where: `Date_Status >= '${stamp}'`,
    outFields: "RECORD_ID,Full_Address,Sub_Type,Description,Date_Status",
    returnGeometry: "false",
    resultRecordCount: "2000",
    f: "json",
  });
  const res = await fetch(`${BARRIE_URL}?${q}`);
  if (!res.ok) throw new Error(`Barrie answered ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`Barrie: ${body.error.message}`);
  if (!Array.isArray(body.features)) throw new Error("Barrie: no features in the answer");
  if (body.exceededTransferLimit) throw new Error("Barrie: more rows than one page holds");

  const leads: Lead[] = [];
  for (const f of body.features) {
    const a = f.attributes;
    const permit = clean(a.RECORD_ID), address = clean(a.Full_Address);
    const date = clean(a.Date_Status).replaceAll(".", "-");
    if (!permit || !address || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    leads.push({
      town: "Barrie",
      permit_no: permit,
      address,
      work: clean(a.Description) || clean(a.Sub_Type) || "Building permit",
      value: null,
      issued_on: date,
      company: null,
      company_role: null,
      company_site: null,
    });
  }
  return leads;
}

const BACKSLASH = String.fromCharCode(92);
// Whose company is worth a call, best first. Designers and consultants are left
// out: they draw the job, they do not order the bin.
const COMPANY_ROLES = ["Builder", "Applicant", "Payer", "Sewage system installer", "Property owner"];

/** The complete party records at the start of a (possibly cut-off) raw permit
 *  record. A party that the 2,000-character cut lands inside is dropped. */
function partiesIn(raw: string): Array<Record<string, unknown>> {
  const start = raw.indexOf('"parties":[');
  if (start < 0) return [];
  const out: Array<Record<string, unknown>> = [];
  let depth = 0, inStr = false, esc = false, objStart = -1;
  for (let i = start + 11; i < raw.length; i++) {
    const ch = raw[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === BACKSLASH) esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") { if (depth === 0) objStart = i; depth++; }
    else if (ch === "}") { depth--; if (depth === 0) out.push(JSON.parse(raw.slice(objStart, i + 1))); }
    else if (ch === "]" && depth === 0) break;
  }
  return out;
}

// Mailbox providers: an address here says nothing about the company's website.
const FREE_MAIL = new Set(("gmail.com hotmail.com hotmail.ca outlook.com outlook.ca yahoo.com yahoo.ca " +
  "live.com live.ca icloud.com me.com mac.com msn.com rogers.com bell.net sympatico.ca bellnet.ca " +
  "cogeco.ca cogeco.net eastlink.ca shaw.ca telus.net aol.com protonmail.com proton.me ymail.com " +
  "gmx.com mail.com").split(" "));

/** "someone@smithhomes.ca" -> "smithhomes.ca". Only the web address is kept. */
function siteOf(email: unknown): string | null {
  const m = /^[^@\s]+@([a-z0-9.-]+\.[a-z]{2,})$/i.exec(clean(email));
  if (!m) return null;
  const site = m[1].toLowerCase();
  return FREE_MAIL.has(site) ? null : site;
}

/** The one company to show for a permit, its role and its web address. */
function companyOn(raw: string): { company: string | null; company_role: string | null; company_site: string | null } {
  const parties = partiesIn(raw);
  for (const role of COMPANY_ROLES) {
    for (const p of parties) {
      const name = clean(p.corporationOrPartnership);
      if (name && Array.isArray(p.roles) && p.roles.includes(role)) {
        return { company: name, company_role: role, company_site: siteOf(p.email) };
      }
    }
  }
  return { company: null, company_role: null, company_site: null };
}

const plain = (html: string) =>
  clean(html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'").replace(/&nbsp;/g, " "));

/** What a company's own home page says about how to reach it. */
async function readSite(site: string): Promise<{ phone: string | null; email: string | null; about: string | null }> {
  const res = await fetch(`https://${site}/`, {
    signal: AbortSignal.timeout(8000),
    redirect: "follow",
    headers: { "User-Agent": "Mozilla/5.0 (compatible; permit-leads)" },
  });
  if (!res.ok) throw new Error(`${site} answered ${res.status}`);
  const html = (await res.text()).slice(0, 400000);
  const tel = /href=["']tel:([^"']+)["']/i.exec(html);
  const loose = /\(?\b(?:705|249|905|289|365|416|647|437|519|226|613|343|800|888|877|866|855)\)?[\s.-]{1,2}\d{3}[\s.-]\d{4}\b/
    .exec(html.replace(/<script[\s\S]*?<\/script>/gi, " "));
  const mail = /href=["']mailto:([^"'?]+)/i.exec(html);
  const desc = /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i.exec(html) ||
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i.exec(html);
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return {
    phone: tel ? clean(decodeURIComponent(tel[1])) : (loose ? clean(loose[0]) : null),
    email: mail ? clean(decodeURIComponent(mail[1])) : null,
    about: plain((desc && desc[1]) || (title && title[1]) || "").slice(0, 220) || null,
  };
}

/** Open every company site not looked at yet and save what it says. A site
 *  that will not open is still marked as looked at, so it is not retried every
 *  morning; the count of those is reported. */
async function lookUpCompanies(): Promise<{ looked: number; unreachable: number }> {
  const { data, error } = await supabase.from("permit_leads")
    .select("company_site").not("company_site", "is", null).is("company_checked", null);
  if (error) throw new Error(`read company sites: ${error.message}`);
  const sites = [...new Set(data.map((r) => r.company_site as string))].slice(0, 25);
  let unreachable = 0;
  await Promise.all(sites.map(async (site) => {
    let found: { phone: string | null; email: string | null; about: string | null } | null = null;
    try { found = await readSite(site); } catch (_) { unreachable++; }
    const { error: e } = await supabase.from("permit_leads").update({
      company_phone: found ? found.phone : null,
      company_email: found ? found.email : null,
      company_about: found ? found.about : null,
      company_checked: new Date().toISOString(),
    }).eq("company_site", site);
    if (e) throw new Error(`write company info for ${site}: ${e.message}`);
  }));
  return { looked: sites.length, unreachable };
}

// Words that say what kind of company it is, not which one.
const NAME_FILLER = new Set(("inc incorporated ltd ltee limited corp corporation co company the and of " +
  "ontario canada o a").split(" "));

/** "1953409 Ontario Ltd o/a Jackson Developments" -> "Jackson Developments";
 *  a numbered company with no trading name gives null (nothing to search for). */
function tradingName(company: string): string | null {
  const oa = /\b(?:o\/a|operat(?:ed|ing) as)\b(.+)$/i.exec(company);
  const name = clean(oa ? oa[1] : company);
  return nameWords(name).length ? name : null;
}

const nameWords = (s: string) =>
  s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").split(" ")
    .filter((w) => w.length > 1 && !NAME_FILLER.has(w) && !/^\d+$/.test(w));

/** The listing is the company when every telling word of the shorter name is in
 *  the other. A one-word name must match exactly: "B & C Construction" leaves only
 *  "construction", which would otherwise match every builder in the county. */
function sameCompany(a: string, b: string): boolean {
  const wa = nameWords(a), wb = nameWords(b);
  const [short, long] = wa.length <= wb.length ? [wa, new Set(wb)] : [wb, new Set(wa)];
  if (short.length === 0) return false;
  if (short.length === 1) return wa.length === 1 && wb.length === 1 && wa[0] === wb[0];
  return short.every((w) => long.has(w));
}

async function countPlacesCall() {
  const { error } = await supabase.rpc("bump_google_api", { p_api: PLACES_API });
  if (error) throw new Error(`count Google call: ${error.message}`);
}

async function placesCallsThisMonth(): Promise<number> {
  const first = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date()).slice(0, 8) + "01";
  const { data, error } = await supabase.from("google_api_usage")
    .select("calls").eq("api", PLACES_API).gte("day", first);
  if (error) throw new Error(`read google_api_usage: ${error.message}`);
  return data.reduce((n, r) => n + (r.calls as number), 0);
}

/** One Google search for a company in Ontario; the matching listing or null. */
async function searchListing(name: string, key: string): Promise<{ phone: string | null; site: string | null } | null> {
  const res = await fetch(PLACES_SEARCH_URL, {
    method: "POST",
    signal: AbortSignal.timeout(10000),
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": "places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.websiteUri",
    },
    // Biased (not limited) to a 50 km circle around Oro-Medonte, where these permits are.
    body: JSON.stringify({
      textQuery: `${name}, Ontario`,
      regionCode: "ca",
      pageSize: 5,
      locationBias: { circle: { center: { latitude: 44.5, longitude: -79.55 }, radius: 50000 } },
    }),
  });
  await countPlacesCall();
  if (!res.ok) throw new Error(`Google search answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = await res.json();
  for (const p of body.places ?? []) {
    const listed = clean(p.displayName?.text);
    if (!/,\s*ON\b/.test(clean(p.formattedAddress)) || !sameCompany(name, listed)) continue;
    const site = p.websiteUri ? new URL(p.websiteUri).hostname.replace(/^www\./, "") : null;
    return { phone: clean(p.nationalPhoneNumber) || null, site };
  }
  return null;
}

/** Search Google once for each company that still has no phone. Runs after
 *  lookUpCompanies, so a company with a website not read yet waits for that. */
async function searchCompanies(): Promise<{ searched: number; found: number; skipped: string | null }> {
  const key = Deno.env.get("GOOGLE_PLACES_KEY");
  if (!key) throw new Error("GOOGLE_PLACES_KEY is not set");
  const { data, error } = await supabase.from("permit_leads")
    .select("company, company_site, company_checked")
    .not("company", "is", null).is("company_phone", null).is("company_searched", null);
  if (error) throw new Error(`read companies to search: ${error.message}`);
  const companies = [...new Set(data
    .filter((r) => r.company_site === null || r.company_checked !== null)
    .map((r) => r.company as string))];
  if (!companies.length) return { searched: 0, found: 0, skipped: null };

  const room = MONTH_CAP - await placesCallsThisMonth();
  if (room <= 0) return { searched: 0, found: 0, skipped: `month cap of ${MONTH_CAP} Google searches reached` };
  let found = 0;
  const batch = companies.slice(0, Math.min(SEARCHES_PER_RUN, room));
  for (const company of batch) {
    const name = tradingName(company);
    const hit = name ? await searchListing(name, key) : null;
    const now = new Date().toISOString();
    const change: Record<string, unknown> = { company_searched: now };
    if (hit && hit.phone) {
      found++;
      change.company_phone = hit.phone;
    }
    const { error: e } = await supabase.from("permit_leads").update(change)
      .eq("company", company).is("company_phone", null);
    if (e) throw new Error(`write search result for ${company}: ${e.message}`);
    // A website Google knows and the permit did not. With a phone found it is
    // marked read, so the site reader cannot overwrite that phone; without one,
    // the site reader opens it next morning and may find a number there.
    if (hit && hit.site) {
      const { error: e2 } = await supabase.from("permit_leads")
        .update(hit.phone ? { company_site: hit.site, company_checked: now } : { company_site: hit.site })
        .eq("company", company).is("company_site", null);
      if (e2) throw new Error(`write site for ${company}: ${e2.message}`);
    }
  }
  return { searched: batch.length, found, skipped: null };
}

/** Oro-Medonte: permits issued in the lookback window. `issued` is a real
 *  timestamp; the day is read on the Ontario clock. */
async function oroMedonte(today: Date): Promise<Lead[]> {
  const from = new Date(today.getTime() - ORO_LOOKBACK_DAYS * 86400000);
  const q = new URLSearchParams({
    where: `issued >= DATE '${from.toISOString().slice(0, 10)}'`,
    outFields: "municipalCaseId,address,title,projectValue,issued,original_json",
    returnGeometry: "false",
    f: "json",
  });
  const res = await fetch(`${ORO_URL}?${q}`);
  if (!res.ok) throw new Error(`Oro-Medonte answered ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`Oro-Medonte: ${body.error.message}`);
  if (!Array.isArray(body.features)) throw new Error("Oro-Medonte: no features in the answer");
  if (body.exceededTransferLimit) throw new Error("Oro-Medonte: more rows than one page holds");

  const ontarioDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" });
  const leads: Lead[] = [];
  for (const f of body.features) {
    const a = f.attributes;
    const permit = clean(a.municipalCaseId), address = clean(a.address);
    if (!permit || !address || typeof a.issued !== "number") continue;
    const value = Number(a.projectValue);
    leads.push({
      town: "Oro-Medonte",
      permit_no: permit,
      address,
      work: clean(a.title) || "Building permit",
      value: Number.isFinite(value) && value > 0 ? value : null,
      issued_on: ontarioDay.format(new Date(a.issued)),
      ...companyOn(String(a.original_json ?? "")),
    });
  }
  return leads;
}

/** Innisfil: one month's page. Returns [] when the month is not posted yet. */
async function innisfilMonth(month: number, year: number): Promise<Lead[]> {
  const res = await fetch(`${INNISFIL_URL}/${month}/${year}`);
  if (!res.ok) throw new Error(`Innisfil ${month}/${year} answered ${res.status}`);
  const html = await res.text();
  if (/no report found/i.test(html)) return [];

  // The town builds these pages by hand: October 2026 has a proper header row,
  // September 2026 has the whole header squashed into one cell. The ten columns
  // are in the same order on both, so a permit row is recognised by its shape
  // (ten cells, a permit number first, a date fifth), not by the header.
  const table = /<table[^>]*>([\s\S]*?)<\/table>/i.exec(html);
  if (!table) throw new Error(`Innisfil ${month}/${year}: no table on the page`);
  const rows = table[1].split(/<tr[^>]*>/i).slice(1).map((r) =>
    [...r.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) =>
      clean(c[1].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&"))
    )
  );
  const cPermit = 0, cAddr = 1, cTitle = 3, cDate = 4, cValue = 8;
  const permitRows = rows.filter((r) =>
    r.length === 10 && /^\d{4}-\d{3,5}$/.test(r[cPermit]) && /^\d{4}-\d{2}-\d{2}$/.test(r[cDate])
  );
  if (!permitRows.length) {
    throw new Error(`Innisfil ${month}/${year}: a report is posted but no permit rows were recognised`);
  }

  const leads: Lead[] = [];
  for (const r of permitRows) {
    const permit = r[cPermit], address = r[cAddr], date = r[cDate];
    if (!address) continue;
    const value = Number(r[cValue]);
    leads.push({
      town: "Innisfil",
      permit_no: permit,
      address,
      work: r[cTitle] || "Building permit",
      value: Number.isFinite(value) && value > 0 ? value : null,
      issued_on: date,
      company: null,
      company_role: null,
      company_site: null,
    });
  }
  return leads;
}

/** This month and the two before it, so a late posting is still picked up. */
async function innisfil(today: Date): Promise<Lead[]> {
  const leads: Lead[] = [];
  for (let back = 0; back < 3; back++) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1));
    leads.push(...await innisfilMonth(d.getUTCMonth() + 1, d.getUTCFullYear()));
  }
  return leads;
}

/** Ramara: the report PDFs for this month and the two before it. Each month's
 *  file sits behind a random link (/media/<hash>/cw-1126-building-report.pdf),
 *  so the links are read off the reports page; a month not posted yet has none. */
async function ramara(today: Date): Promise<Lead[]> {
  const res = await fetch(RAMARA_PAGE, { headers: { "User-Agent": "Mozilla/5.0 (compatible; permit-leads)" } });
  if (!res.ok) throw new Error(`Ramara page answered ${res.status}`);
  const page = await res.text();
  const leads: Lead[] = [];
  for (let back = 0; back < 3; back++) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1));
    const mmyy = String(d.getUTCMonth() + 1).padStart(2, "0") + String(d.getUTCFullYear()).slice(2);
    const link = new RegExp(`href="(/media/[a-z0-9]+/c[pw]-${mmyy}[^"]*\\.pdf)"`, "i").exec(page);
    if (!link) continue;
    const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    leads.push(...await ramaraMonth(`https://www.ramara.ca${link[1]}`, lastDay));
  }
  return leads;
}

/** One month's PDF. A row is "PRM-2026-0233 4150 GLEN CEDAR DRIVE Garage - New/ Repair":
 *  the address is in capitals, the work starts at the first Capital-lowercase
 *  pair. The header's "Permits Issued <last year> <this year>" must equal the
 *  rows read, or the layout changed and the month is refused. */
async function ramaraMonth(url: string, issuedOn: string): Promise<Lead[]> {
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; permit-leads)" } });
  if (!res.ok) throw new Error(`Ramara ${url} answered ${res.status}`);
  const pdf = await getDocumentProxy(new Uint8Array(await res.arrayBuffer()));
  const { text } = await extractText(pdf, { mergePages: true });
  const rows = [...text.matchAll(/(PRM-\d{4}-\d{3,5})\s+([\s\S]+?)(?=PRM-\d{4}-\d{3,5}|$)/g)];
  const count = /Permits Issued\s+(\d+)\s+(\d+)/.exec(text);
  if (!count) throw new Error(`Ramara ${issuedOn.slice(0, 7)}: no "Permits Issued" count in the report`);
  if (Number(count[2]) !== rows.length) {
    throw new Error(`Ramara ${issuedOn.slice(0, 7)}: report says ${count[2]} permits, ${rows.length} rows read`);
  }
  return rows.map((m) => {
    const rest = clean(m[2]);
    const cut = rest.search(/[A-Z][a-z]/);
    if (cut < 1) throw new Error(`Ramara ${m[1]}: cannot split address from work in "${rest}"`);
    return {
      town: "Ramara",
      permit_no: m[1],
      address: rest.slice(0, cut).trim(),
      work: rest.slice(cut).trim(),
      value: null,
      issued_on: issuedOn,
      company: null,
      company_role: null,
      company_site: null,
    };
  });
}

async function callerIsDatabase(req: Request): Promise<boolean> {
  const { data, error } = await supabase
    .from("cron_config").select("value").eq("key", "edge_secret").single();
  if (error) throw new Error(`cron_config read failed: ${error.message}`);
  return req.headers.get("x-cron-secret") === data.value;
}

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  try {
    if (!(await callerIsDatabase(req))) return json({ ok: false, error: "unauthorized" }, 401);
    let body: Record<string, unknown> = {};
    try { body = await req.json(); } catch (_) { /* empty body = a normal run */ }

    // One town failing must not cost the other town its run; the failure is
    // still reported, and the whole call answers 500 so it shows in the logs.
    const today = new Date();
    const summary: Record<string, unknown> = {};
    const leads: Lead[] = [];
    const failures: string[] = [];
    for (const [town, fetchTown] of [["Barrie", barrie], ["Innisfil", innisfil], ["Oro-Medonte", oroMedonte], ["Ramara", ramara]] as const) {
      try {
        const got = await fetchTown(today);
        summary[town] = got.length;
        leads.push(...got);
      } catch (e) {
        failures.push(`${town}: ${(e as Error).message}`);
      }
    }

    let added = 0;
    if (body.dryRun !== true && leads.length) {
      const { data, error } = await supabase.from("permit_leads")
        .upsert(leads, { onConflict: "town,permit_no", ignoreDuplicates: true })
        .select("id");
      if (error) throw new Error(`write permit_leads: ${error.message}`);
      added = data.length;
    }
    const companies = body.dryRun === true ? null : await lookUpCompanies();
    const google = body.dryRun === true ? null : await searchCompanies();
    return json({ ok: failures.length === 0, fetched: summary, added, companies, google, failures },
      failures.length ? 500 : 200);
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 500);
  }
});

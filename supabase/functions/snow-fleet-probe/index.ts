/**
 * Supabase Edge Function: snow-fleet-probe
 *
 * A read-only look at who went to the winter sites, night by night (Jake, 2026-11-29).
 * Snow Times only counts nights the tractors plow; a salt-only night is left out on
 * purpose, so it never shows there. This lists every vehicle that is not in the
 * junk fleet and stopped at a winter site, per snow day, so the salt runs can be
 * picked out by eye before any rule is written for them.
 *
 *   POST { from: "YYYY-MM-DD", to: "YYYY-MM-DD" }   (keep it to about ten days)
 *
 * It writes nothing, here or in Geotab. Three Geotab calls a run (sign in, trips,
 * one batched GPS pull). The sites, the yard, the 6 pm to 6 pm snow day and the
 * visit rule are the same as snow-times-sync, copied so that function is untouched.
 * Only the database may call it: the x-cron-secret header, like snow-times-sync.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SB_SECRET_KEY")!);
const AUTH_URL = "https://my.geotab.com/apiv1";
const TRACTORS = new Set(["bE", "bF", "bC", "bD", "bB"]);
const JUNK_FLEET = new Set(["b3", "b4", "b5", "b6", "b10", "b7", "b2"]);
const TZ = "America/Toronto";
const DAY_STARTS_HOUR = 18, YARD_M = 200, SITE_M = 80, SAME_VISIT_MIN = 15, MIN_VISIT_MIN = 3;
const YARD = [{ lat: 44.40353, lon: -79.69292 }, { lat: 44.40405, lon: -79.69155 }, { lat: 44.40399, lon: -79.69106 }];

let creds: Record<string, unknown> | null = null, server = AUTH_URL;
async function rpc(url: string, method: string, params: Record<string, unknown>): Promise<unknown> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: 0, method, params }) });
  if (!res.ok) throw new Error(`Geotab HTTP ${res.status}: ${await res.text()}`);
  const j = await res.json();
  if (j.error) throw new Error(`Geotab API error: ${JSON.stringify(j.error)}`);
  return j.result;
}
async function signIn(): Promise<void> {
  const database = Deno.env.get("GEOTAB_DATABASE"), userName = Deno.env.get("GEOTAB_USERNAME"), password = Deno.env.get("GEOTAB_PASSWORD");
  if (!database || !userName || !password) throw new Error("Missing GEOTAB_DATABASE, GEOTAB_USERNAME, or GEOTAB_PASSWORD");
  const a = await rpc(AUTH_URL, "Authenticate", { database, userName, password }) as { credentials: Record<string, unknown>; path: string };
  creds = a.credentials;
  if (a.path && a.path !== "ThisServer") server = `https://${a.path}/apiv1`;
}
const call = (method: string, params: Record<string, unknown>) => rpc(server, method, { ...params, credentials: creds });

function metres(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371000, rad = Math.PI / 180, dLat = (bLat - aLat) * rad, dLon = (bLon - aLon) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
const yardDistance = (lat: number, lon: number) => Math.min(...YARD.map((y) => metres(lat, lon, y.lat, y.lon)));
function eastern(d: Date): { date: string; hour: number } {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false });
  const p: Record<string, string> = {};
  for (const part of f.formatToParts(d)) p[part.type] = part.value;
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 };
}
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
function easternInstant(date: string, hour: number): Date {
  for (const offset of [4, 5]) {
    const d = new Date(Date.parse(`${date}T${String(hour).padStart(2, "0")}:00:00Z`) + offset * 3600000);
    const e = eastern(d);
    if (e.date === date && e.hour === hour) return d;
  }
  throw new Error(`No Eastern ${hour}:00 on ${date}`);
}
const snowDayOf = (t: Date) => eastern(new Date(t.getTime() + (24 - DAY_STARTS_HOUR) * 3600000)).date;
const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-CA", { timeZone: TZ, hour: "numeric", minute: "2-digit" });

interface Fix { lat: number; lon: number; t: number }
interface Site { id: string; name: string; lat: number; lon: number }
interface Visit { site: string; arrive: number; depart: number; min: number }

function visitsFrom(fixes: Fix[], sites: Site[]): Visit[] {
  const at = (f: Fix) => { let hit: string | null = null, best = SITE_M; for (const s of sites) { const d = metres(f.lat, f.lon, s.lat, s.lon); if (d <= best) { best = d; hit = s.id; } } return hit; };
  const spells: { site: string; arrive: number; depart: number }[] = [];
  let open: { site: string; arrive: number; depart: number } | null = null;
  for (const f of fixes) {
    const s = at(f);
    if (open && s === open.site) { open.depart = f.t; continue; }
    if (open) { spells.push(open); open = null; }
    if (s) open = { site: s, arrive: f.t, depart: f.t };
  }
  if (open) spells.push(open);
  const visits: Visit[] = [], last = new Map<string, Visit>();
  for (const sp of spells) {
    const prev = last.get(sp.site);
    if (prev && sp.arrive - prev.depart <= SAME_VISIT_MIN * 60000) { prev.min += (sp.depart - sp.arrive) / 60000; prev.depart = sp.depart; }
    else { const v = { site: sp.site, arrive: sp.arrive, depart: sp.depart, min: (sp.depart - sp.arrive) / 60000 }; visits.push(v); last.set(sp.site, v); }
  }
  return visits.filter((v) => v.min >= MIN_VISIT_MIN).sort((a, b) => a.arrive - b.arrive);
}

const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  try {
    const secret = await supabase.from("cron_config").select("value").eq("key", "edge_secret").single();
    if (secret.error) throw new Error(`cron_config read failed: ${secret.error.message}`);
    if (req.headers.get("x-cron-secret") !== secret.data.value) return json({ ok: false, error: "unauthorized" }, 401);
    const body = await req.json();
    if (typeof body.from !== "string" || typeof body.to !== "string") throw new Error("needs from and to dates");
    const from = easternInstant(addDays(body.from, -1), DAY_STARTS_HOUR), to = easternInstant(body.to, DAY_STARTS_HOUR);

    const loc = await supabase.from("jwg_service_locations").select("id,client_name,lat,lng")
      .eq("has_winter_service", true).eq("is_archived", false).not("lat", "is", null);
    if (loc.error) throw new Error(`read jwg_service_locations: ${loc.error.message}`);
    const sites: Site[] = loc.data.map((r) => ({ id: r.id as string, name: String(r.client_name), lat: Number(r.lat), lon: Number(r.lng) }))
      .filter((s) => yardDistance(s.lat, s.lon) > YARD_M);
    const siteName = new Map(sites.map((s) => [s.id, s.name]));

    await signIn();
    const devices = await call("Get", { typeName: "Device" }) as { id: string; name: string }[];
    const names = new Map(devices.map((d) => [d.id, d.name]));
    const trips = await call("Get", { typeName: "Trip", search: { fromDate: from.toISOString(), toDate: to.toISOString() }, resultsLimit: 50000 }) as { device?: { id: string }; distance: number }[];
    if (trips.length === 50000) throw new Error("Trip pull hit its 50,000 limit; narrow the dates");
    const ids = [...new Set(trips.filter((t) => t.device?.id && !JUNK_FLEET.has(t.device.id) && t.distance > 0).map((t) => t.device!.id))];
    if (!ids.length) return json({ ok: true, from: body.from, to: body.to, days: [] }, 200);

    const res = await call("ExecuteMultiCall", { calls: ids.map((id) => ({ method: "Get", params: { typeName: "LogRecord", resultsLimit: 50000,
      search: { deviceSearch: { id }, fromDate: from.toISOString(), toDate: to.toISOString() } } })) }) as { latitude: number; longitude: number; dateTime: string }[][];

    const days = new Map<string, Record<string, unknown>[]>();
    ids.forEach((id, i) => {
      if (res[i].length === 50000) throw new Error(`GPS pull for ${names.get(id)} hit its 50,000 limit; narrow the dates`);
      const fixes = res[i].map((r) => ({ lat: r.latitude, lon: r.longitude, t: Date.parse(r.dateTime) })).filter((f) => f.lat !== 0 || f.lon !== 0).sort((a, b) => a.t - b.t);
      const byDay = new Map<string, Visit[]>();
      for (const v of visitsFrom(fixes, sites)) { const d = snowDayOf(new Date(v.arrive)); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d)!.push(v); }
      for (const [d, vs] of byDay) {
        if (!days.has(d)) days.set(d, []);
        const uniq = [...new Set(vs.map((v) => v.site))];
        days.get(d)!.push({
          vehicle: names.get(id) ?? id, tractor: TRACTORS.has(id), sites: uniq.length,
          minutes_on_site: Math.round(vs.reduce((a, v) => a + v.min, 0)),
          first: clock(vs[0].arrive), last: clock(vs[vs.length - 1].depart),
          some_sites: uniq.slice(0, 5).map((s) => siteName.get(s)),
        });
      }
    });
    return json({ ok: true, from: body.from, to: body.to, winter_sites: sites.length,
      days: [...days.entries()].sort().map(([date, v]) => ({ date, vehicles: v.sort((a, b) => Number(b.sites) - Number(a.sites)) })) }, 200);
  } catch (err) {
    console.error("snow-fleet-probe error:", err);
    return json({ ok: false, error: (err as Error).message }, 500);
  }
});

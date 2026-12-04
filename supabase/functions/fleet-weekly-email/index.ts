/**
 * Supabase Edge Function: fleet-weekly-email
 *
 * The Monday "Fleet week in review" email for the owners (Jake, 2026-12-04): one
 * page that reads on a phone, built from MyGeotab, no PDF or spreadsheet to open.
 *
 *   POST {}                       -> build last week's email and send it
 *   POST { preview: true }        -> build it and return the HTML, send nothing
 *   POST { to: ["a@b.c"] }        -> send to these addresses instead (a test send)
 *   POST { endDate: "YYYY-MM-DD" } -> the 7 days ending on that date (default: yesterday)
 *
 * What it says:
 *   - Needs attention: a vehicle whose engine light was on, whose tracker reported
 *     being unplugged, or whose tracker has not reported for over a week.
 *   - Driving this week: hours behind the wheel and km, for every vehicle that
 *     drove at least an hour.
 * Driver behaviour (speeding, harsh braking, seatbelts) is left out on purpose: it
 * is about people, not vehicles, and there are hundreds of events a week.
 *
 * Read-only against Geotab: six calls a run (sign in, devices, device status,
 * rules, trips, events), inside the 10/min quota. Writes nothing to the database.
 *
 * Secrets: GEOTAB_DATABASE / GEOTAB_USERNAME / GEOTAB_PASSWORD (already set),
 * and RESEND_KEY (the one send-report-email already uses). Who gets the email is
 * the fleet_email_to row of public.cron_config (comma-separated), so the
 * addresses are never in the repo.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const GEOTAB_AUTH_URL = "https://my.geotab.com/apiv1";
let _credentials: Record<string, unknown> | null = null;
let _serverUrl = GEOTAB_AUTH_URL;

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SB_SECRET_KEY")!,
);

async function rpc(url: string, method: string, params: Record<string, unknown>): Promise<unknown> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: 0, method, params }),
  });
  if (!res.ok) throw new Error(`Geotab HTTP ${res.status}: ${await res.text()}`);
  const json = await res.json();
  if (json.error) throw new Error(`Geotab API error: ${JSON.stringify(json.error)}`);
  return json.result;
}

async function authenticate(): Promise<void> {
  const database = Deno.env.get("GEOTAB_DATABASE");
  const userName = Deno.env.get("GEOTAB_USERNAME");
  const password = Deno.env.get("GEOTAB_PASSWORD");
  if (!database || !userName || !password) {
    throw new Error("Missing GEOTAB_DATABASE, GEOTAB_USERNAME, or GEOTAB_PASSWORD env vars");
  }
  const auth = await rpc(GEOTAB_AUTH_URL, "Authenticate", { database, userName, password }) as
    { credentials: Record<string, unknown>; path: string };
  _credentials = auth.credentials;
  if (auth.path && auth.path !== "ThisServer") _serverUrl = `https://${auth.path}/apiv1`;
}

function call(method: string, params: Record<string, unknown>): Promise<unknown> {
  if (!_credentials) throw new Error("Not authenticated");
  return rpc(_serverUrl, method, { ...params, credentials: _credentials });
}

const TZ = "America/Toronto";
const DAYS = 7;
const SILENT_DAYS = 7;        // a tracker quiet this long is "silent"
const DROVE_HOURS = 1;        // under this a vehicle did not really go out
const RULE_ENGINE_LIGHT = "RuleEngineLightOnId";
const RULE_UNPLUGGED = "RuleUnauthorizedDeviceRemovalId";
const FROM = "Jeff's Junk Fleet <jeffsjunk@resend.dev>";   // same sender as send-report-email
const RULE_FAULT_NAME = "Engine Fault Exception";   // a rule made in this database

// --- dates ---

/** The UTC instant of midnight Eastern at the start of a YYYY-MM-DD day. */
function easternMidnight(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  for (const offset of [4, 5]) {
    const at = new Date(Date.UTC(y, m - 1, d, offset));
    const hour = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(at);
    if (Number(hour) === 0) return at;
  }
  throw new Error(`no Eastern midnight found for ${date}`);
}

function easternDate(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function shortDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })
    .format(new Date(Date.UTC(y, m - 1, d)));
}

/** Geotab TimeSpan ("hh:mm:ss.fff" or "d.hh:mm:ss.fff") to hours. */
function spanHours(span: string): number {
  const m = /^(?:(\d+)\.)?(\d+):(\d+):(\d+(?:\.\d+)?)$/.exec(span);
  if (!m) throw new Error(`unreadable Geotab duration: ${span}`);
  return Number(m[1] || 0) * 24 + Number(m[2]) + Number(m[3]) / 60 + Number(m[4]) / 3600;
}

function daysAndHours(hours: number): string {
  const total = Math.round(hours);
  const d = Math.floor(total / 24);
  const h = total - d * 24;
  const hs = h === 1 ? "1 hour" : `${h} hours`;
  if (d === 0) return hs;
  const ds = `${d} day${d === 1 ? "" : "s"}`;
  return h === 0 ? ds : `${ds} ${hs}`;
}

// --- the week ---

interface Device { id: string; name: string; activeTo?: string }
interface Status { device: { id: string }; dateTime: string }
interface Trip { device: { id: string }; start: string; drivingDuration: string; distance: number }
interface Event { device: { id: string }; rule: { id: string }; activeFrom: string; activeTo: string }

interface Problem { name: string; lines: string[] }
interface Drove { name: string; hours: number; km: number }
interface Week {
  from: string; to: string;
  fleet: number;
  problems: Problem[];
  minorFaults: { name: string; faults: number }[];
  drove: Drove[];
  notDriven: string[];
  totalHours: number;
}

async function buildWeek(endDate: string): Promise<Week> {
  const fromDate = addDays(endDate, -(DAYS - 1));
  const from = easternMidnight(fromDate);
  const to = easternMidnight(addDays(endDate, 1));

  await authenticate();
  const allDevices = await call("Get", { typeName: "Device" }) as Device[];
  const devices = allDevices.filter((d) => !d.activeTo || new Date(d.activeTo) > to);
  const statuses = await call("Get", { typeName: "DeviceStatusInfo" }) as Status[];
  const rules = await call("Get", { typeName: "Rule" }) as { id: string; name: string }[];
  const faultRule = rules.find((r) => r.name === RULE_FAULT_NAME);
  if (!faultRule) throw new Error(`MyGeotab has no rule named "${RULE_FAULT_NAME}"`);

  const search = { fromDate: from.toISOString(), toDate: to.toISOString() };
  const trips = await call("Get", { typeName: "Trip", search, resultsLimit: 50000 }) as Trip[];
  if (trips.length === 50000) throw new Error("Geotab trip pull hit its 50,000 limit");
  const events = await call("Get", { typeName: "ExceptionEvent", search, resultsLimit: 50000 }) as Event[];
  if (events.length === 50000) throw new Error("Geotab event pull hit its 50,000 limit");

  const hours = new Map<string, number>();
  const km = new Map<string, number>();
  for (const t of trips) {
    const start = new Date(t.start);
    if (start < from || start >= to) continue;
    hours.set(t.device.id, (hours.get(t.device.id) || 0) + spanHours(t.drivingDuration));
    km.set(t.device.id, (km.get(t.device.id) || 0) + t.distance);
  }

  // Geotab returns every event that overlaps the week. A count is of the ones that
  // began in it (what MyGeotab's own Events page shows); an engine light that came
  // on earlier and is still on is counted for the hours it was on inside the week.
  const overlapping = (ruleId: string, deviceId: string) =>
    events.filter((e) => e.rule.id === ruleId && e.device.id === deviceId);
  const began = (ruleId: string, deviceId: string) =>
    overlapping(ruleId, deviceId).filter((e) => new Date(e.activeFrom) >= from && new Date(e.activeFrom) < to).length;
  const hoursInWeek = (e: Event) =>
    (Math.min(new Date(e.activeTo).getTime(), to.getTime()) -
      Math.max(new Date(e.activeFrom).getTime(), from.getTime())) / 3600000;
  const lastSeen = new Map(statuses.map((s) => [s.device.id, new Date(s.dateTime)]));

  const problems: Problem[] = [];
  const minorFaults: { name: string; faults: number }[] = [];
  const drove: Drove[] = [];
  const notDriven: string[] = [];

  for (const d of devices) {
    const lines: string[] = [];
    const light = overlapping(RULE_ENGINE_LIGHT, d.id);
    if (light.length) {
      const on = light.reduce((sum, e) => sum + hoursInWeek(e), 0);
      lines.push(on >= DAYS * 24 - 1 ? "Engine light on all week" : `Engine light on for ${daysAndHours(on)}`);
    }
    const unplugged = began(RULE_UNPLUGGED, d.id);
    if (unplugged) lines.push(`Tracker unplugged ${unplugged} time${unplugged === 1 ? "" : "s"}`);
    const seen = lastSeen.get(d.id);
    if (!seen) throw new Error(`MyGeotab has no status for ${d.name} (${d.id})`);
    if ((to.getTime() - seen.getTime()) / 86400000 > SILENT_DAYS) {
      lines.push(`Tracker silent since ${shortDay(easternDate(seen))}`);
    }
    const faults = began(faultRule.id, d.id);
    if (lines.length) {
      if (faults) lines.push(`${faults} engine fault${faults === 1 ? "" : "s"}`);
      problems.push({ name: d.name, lines });
    } else if (faults) {
      minorFaults.push({ name: d.name, faults });
    }

    const h = hours.get(d.id) || 0;
    if (h >= DROVE_HOURS) drove.push({ name: d.name, hours: h, km: km.get(d.id) || 0 });
    else notDriven.push(d.name);
  }

  drove.sort((a, b) => b.hours - a.hours);
  notDriven.sort();
  return {
    from: fromDate, to: endDate, fleet: devices.length,
    problems, minorFaults, drove, notDriven,
    totalHours: drove.reduce((sum, v) => sum + v.hours, 0),
  };
}

// --- the email ---

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function subjectFor(w: Week): string {
  const n = w.problems.length;
  const lead = n === 0 ? "all clear" : `${n} need${n === 1 ? "s" : ""} attention`;
  return `Fleet week: ${lead} (${shortDay(w.from)} to ${shortDay(w.to)})`;
}

function htmlFor(w: Week): string {
  const tile = (label: string, value: string, bg: string, fg: string) =>
    `<td width="33%" style="padding:0 4px;"><div style="background:${bg};border-radius:8px;padding:10px 12px;">` +
    `<div style="font-size:12px;color:${fg};">${label}</div>` +
    `<div style="font-size:22px;font-weight:600;color:${fg};">${value}</div></div></td>`;
  const red = w.problems.length > 0;

  const problems = w.problems.length
    ? w.problems.map((p) =>
      `<tr><td style="padding:10px 0;border-bottom:1px solid #e8e6e1;">` +
      `<div style="font-size:15px;font-weight:600;color:#1f1f1e;">${esc(p.name)}</div>` +
      `<div style="font-size:14px;color:#5f5e5a;">${p.lines.map(esc).join(" &middot; ")}</div></td></tr>`
    ).join("")
    : `<tr><td style="padding:10px 0;font-size:14px;color:#3b6d11;">All clear. No engine lights, unplugged trackers or silent trackers this week.</td></tr>`;

  const minor = w.minorFaults.length
    ? `<p style="font-size:12px;color:#888780;margin:8px 0 0;">Also: ` +
      w.minorFaults.map((m) => `${m.faults} engine fault${m.faults === 1 ? "" : "s"} on ${esc(m.name)}`).join(", ") +
      `.</p>`
    : "";

  const drove = w.drove.map((v) =>
    `<tr><td style="padding:4px 0;font-size:14px;color:#1f1f1e;">${esc(v.name)}</td>` +
    `<td align="right" style="padding:4px 0;font-size:14px;color:#5f5e5a;white-space:nowrap;">` +
    `${v.hours.toFixed(1)} h &middot; ${Math.round(v.km).toLocaleString("en-CA")} km</td></tr>`
  ).join("");

  const idle = w.notDriven.length
    ? `<p style="font-size:12px;color:#888780;margin:12px 0 0;">Under an hour of driving: ${w.notDriven.map(esc).join(", ")}.</p>`
    : "";

  return `<!DOCTYPE html><html><body style="margin:0;padding:16px;background:#f4f2ec;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:12px;">` +
    `<tr><td style="padding:20px;">` +
    `<div style="font-size:20px;font-weight:600;color:#1f1f1e;">Fleet week in review</div>` +
    `<div style="font-size:14px;color:#5f5e5a;margin-bottom:16px;">${shortDay(w.from)} to ${shortDay(w.to)}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -4px 18px;"><tr>` +
    tile("Need attention", String(w.problems.length), red ? "#fcebeb" : "#eaf3de", red ? "#a32d2d" : "#3b6d11") +
    tile("Vehicles driven", `${w.drove.length} of ${w.fleet}`, "#f1efe8", "#444441") +
    tile("Hours driven", String(Math.round(w.totalHours)), "#f1efe8", "#444441") +
    `</tr></table>` +
    `<div style="font-size:15px;font-weight:600;color:#1f1f1e;border-bottom:1px solid #e8e6e1;padding-bottom:6px;">Needs attention</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${problems}</table>${minor}` +
    `<div style="font-size:15px;font-weight:600;color:#1f1f1e;margin:20px 0 6px;">Driving this week</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${drove}</table>${idle}` +
    `<p style="font-size:12px;color:#888780;margin:18px 0 0;">From MyGeotab. Hours are time spent driving, not time out of the yard.</p>` +
    `</td></tr></table></td></tr></table></body></html>`;
}

async function send(to: string[], subject: string, html: string): Promise<string> {
  const key = Deno.env.get("RESEND_KEY");
  if (!key) throw new Error("Missing RESEND_KEY secret");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to, subject, html }),
  });
  if (!res.ok) throw new Error(`Resend HTTP ${res.status}: ${await res.text()}`);
  return (await res.json()).id;
}

async function recipients(body: Record<string, unknown>): Promise<string[]> {
  if (Array.isArray(body.to)) return body.to.map(String);
  const { data, error } = await supabase
    .from("cron_config").select("value").eq("key", "fleet_email_to").single();
  if (error) throw new Error(`cron_config has no fleet_email_to row: ${error.message}`);
  return data.value.split(",").map((s: string) => s.trim()).filter(Boolean);
}

/** Only the database calls this function (pg_cron). It sends the shared secret
 *  from public.cron_config in the x-cron-secret header; anyone else gets a 401. */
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
    try { body = await req.json(); } catch (_) { /* empty body = last week, send */ }

    const endDate = typeof body.endDate === "string"
      ? body.endDate
      : addDays(easternDate(new Date()), -1);
    const week = await buildWeek(endDate);
    const subject = subjectFor(week);
    const html = htmlFor(week);
    if (body.preview === true) return json({ ok: true, subject, week, html }, 200);

    const to = await recipients(body);
    const id = await send(to, subject, html);
    return json({ ok: true, subject, sent_to: to.length, id }, 200);
  } catch (err) {
    console.error("fleet-weekly-email error:", err);
    return json({ ok: false, error: (err as Error).message }, 500);
  }
});

/**
 * Supabase Edge Function: truck-details  (Vehicles page, 2026-12-28)
 *
 * Read-only. Everything MyGeotab knows about each of our trucks, in one answer:
 *
 *   POST {} -> { ok, readAt, trucks: { [vid]: { ... } } }
 *
 * A truck is linked by vehicles.geotab_device_id, never by its name. All trucks go in
 * two ExecuteMultiCall requests, and the answer is kept for CACHE_MS, so an office full
 * of open Vehicles pages stays far under Geotab's per-minute quota.
 *
 * A sensor a truck does not report is left out of `sensors`; it is never sent as 0.
 * Signed-in staff only, checked here the same way geotab-proxy does it.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { authenticate, call } from "../_shared/geotab-client.ts";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SB_SECRET_KEY")!);

const CORS = {
  "Access-Control-Allow-Origin": "https://soramithril.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const CACHE_MS = 2 * 60 * 1000;
const DAY = 86400000;

// What we call each sensor -> Geotab's id for it.
const SENSORS: Record<string, string> = {
  fuelPct: "DiagnosticFuelLevelId",
  defPct: "DiagnosticDieselExhaustFluidId",
  coolantPct: "DiagnosticCoolantLevelId",
  coolantC: "DiagnosticEngineCoolantTemperatureId",
  oilPressurePa: "DiagnosticOilPressureId",
  oilLifePct: "DiagnosticEngineOilLifeRemainingId",
  transmissionC: "DiagnosticEngineTransmissionOilTemperatureId",
  batteryV: "DiagnosticGoDeviceVoltageId",
  crankingV: "DiagnosticCrankingVoltageId",
  electricalPct: "DiagnosticElectricalSystemRatingId",
  breakdownRiskPct: "DiagnosticPredictedRiskOfBreakdownId",
  exhaustFilterPct: "aYtF4cSGobUSRCKo8yfjyIg", // Diesel particulate filter 1 soot load percent
  idleSeconds: "DiagnosticTotalIdleHoursId",
};

// Geotab carries an old and a "(New)" rule for the same driving; only the new one counts here.
const EVENTS: Record<string, string> = {
  RuleGpsSpeedingWindowId: "speeding",
  RuleHarshGpsBrakingId: "braking",
  RuleHarshGpsCorneringId: "corners",
  RuleHarshGpsAccelerationId: "starts",
  RuleIdlingId: "idling",
  RuleEnhancedMajorCollisionId: "collision",
  RuleEnhancedMinorCollisionId: "collision",
};
const SEATBELT_RULE = "Seatbelt 40km/h over";

const WARNING_LIGHTS = ["DiagnosticGeneralVehicleWarningLightId", "DiagnosticLowPriorityWarningLightId", "DiagnosticEngineWarningLightId"];

// deno-lint-ignore no-explicit-any
type Any = any;
const get = (typeName: string, search?: Any, resultsLimit?: number) => ({
  method: "Get",
  params: { typeName, ...(search ? { search } : {}), ...(resultsLimit ? { resultsLimit } : {}) },
});
const idOf = (x: Any): string => (typeof x === "string" ? x : x?.id);

/** Geotab writes a length of time as "[d.]hh:mm:ss[.fraction]". */
function minutes(value: string): number {
  const m = /^(?:(\d+)\.)?(\d+):(\d+):(\d+(?:\.\d+)?)$/.exec(value);
  if (!m) throw new Error(`Geotab duration not understood: "${value}"`);
  return Number(m[1] || 0) * 1440 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 60;
}

/** 1284 -> "P0504", the code a mechanic reads off the truck. */
function obdCode(n: number): string {
  return "PCBU"[(n >> 14) & 3] + (n & 0x3fff).toString(16).toUpperCase().padStart(4, "0");
}

async function readTrucks(): Promise<Any> {
  const { data: linked, error } = await supabase
    .from("vehicles").select("vid, geotab_device_id")
    .eq("leaderboard_only", false).not("geotab_device_id", "is", null);
  if (error) throw new Error(`vehicles read failed: ${error.message}`);

  await authenticate();
  const now = Date.now();
  const at = (ms: number) => new Date(ms).toISOString();
  const week = at(now - 7 * DAY), month = at(now - 30 * DAY), today = at(now);

  const PER_TRUCK = 8;
  const calls: Any[] = [get("Rule")];
  for (const v of linked!) {
    const deviceSearch = { id: v.geotab_device_id };
    // Asking for one instant gives the reading AT that instant; a range gives its oldest first.
    const instant = (id: string) => get("StatusData", { deviceSearch, diagnosticSearch: { id }, fromDate: today, toDate: today });
    calls.push(
      get("Device", deviceSearch),
      get("DeviceStatusInfo", { deviceSearch, diagnostics: Object.values(SENSORS).map((id) => ({ id })) }),
      instant("DiagnosticOdometerAdjustmentId"),
      instant("DiagnosticEngineHoursAdjustmentId"),
      get("FaultData", { deviceSearch, fromDate: week, toDate: today }, 2000),
      get("ExceptionEvent", { deviceSearch, fromDate: week, toDate: today }, 5000),
      get("Trip", { deviceSearch, fromDate: month, toDate: today }, 5000),
      get("FuelAndEnergyUsed", { deviceSearch, fromDate: month, toDate: today }, 5000),
    );
  }
  const answers = await call("ExecuteMultiCall", { calls }) as Any[];
  const seatbeltRule = answers[0].find((r: Any) => r.name === SEATBELT_RULE)?.id;
  const perTruck = linked!.map((v, i) => ({ vid: v.vid, a: answers.slice(1 + i * PER_TRUCK, 1 + (i + 1) * PER_TRUCK) }));

  // Second round: names for the fault codes, and a street address for each truck.
  const faultIds = [...new Set(perTruck.flatMap((t) => t.a[4].map((f: Any) => idOf(f.diagnostic))))] as string[];
  const round2 = await call("ExecuteMultiCall", {
    calls: [
      ...faultIds.map((id) => get("Diagnostic", { id })),
      ...perTruck.map((t) => ({ method: "GetAddresses", params: { coordinates: [{ x: t.a[1][0].longitude, y: t.a[1][0].latitude }] } })),
    ],
  }) as Any[];
  const names: Record<string, Any> = {};
  faultIds.forEach((id, i) => { names[id] = round2[i][0]; });

  const trucks: Record<string, Any> = {};
  perTruck.forEach(({ vid, a: [device, status, odo, hours, faults, events, trips, fuel] }, i) => {
    const s = status[0];
    const sensors: Record<string, Any> = {};
    for (const [key, id] of Object.entries(SENSORS)) {
      const r = (s.statusData || []).find((x: Any) => idOf(x.diagnostic) === id);
      if (r) sensors[key] = { value: r.data, at: r.dateTime };
    }

    const lights: Any[] = [], byFault: Record<string, Any> = {};
    for (const f of faults) {
      const id = idOf(f.diagnostic), d = names[id];
      if (WARNING_LIGHTS.includes(id)) { lights.push({ name: d.name, at: f.dateTime }); continue; }
      if (!/obd|j1939|j1708|sid|pid|suspect/i.test(d.diagnosticType)) continue; // the tracker's own faults
      const seen = byFault[id];
      if (seen && seen.at > f.dateTime) continue;
      byFault[id] = {
        code: /obd/i.test(d.diagnosticType) ? obdCode(d.code) : String(d.code),
        name: d.name, at: f.dateTime, severity: f.severity,
        riskPct: f.riskOfBreakdown ?? null,
        effect: f.effectOnComponent || "", advice: f.recommendation || "",
      };
    }
    lights.sort((x, y) => (x.at < y.at ? 1 : -1));

    const count: Record<string, number> = { speeding: 0, braking: 0, corners: 0, starts: 0, idling: 0, seatbelt: 0, collision: 0 };
    for (const e of events) {
      const rule = idOf(e.rule), kind = rule === seatbeltRule ? "seatbelt" : EVENTS[rule];
      if (kind) count[kind]++;
    }

    const recent = trips.filter((t: Any) => t.start >= week);
    const sum = (list: Any[], f: (x: Any) => number) => list.reduce((n, x) => n + f(x), 0);
    const spot = round2[faultIds.length + i][0];
    const d = device[0];
    trucks[vid] = {
      odometerKm: odo.length ? Math.round(odo[0].data / 1000) : null,
      engineHours: hours.length ? Math.round(hours[0].data / 3600) : null,
      sensors,
      light: lights[0] || null,
      faults: Object.values(byFault).sort((x, y) => (y.riskPct || 0) - (x.riskPct || 0)),
      where: { address: spot?.formattedAddress || "", at: s.dateTime, driving: !!s.isDriving, speed: s.speed },
      week: {
        km: sum(recent, (t) => t.distance),
        driveMin: sum(recent, (t) => minutes(t.drivingDuration)),
        idleMin: sum(recent, (t) => minutes(t.idlingDuration)),
        trips: recent.length,
        topSpeed: recent.reduce((n: number, t: Any) => Math.max(n, t.maximumSpeed), 0),
        events: count,
      },
      month: {
        km: sum(trips, (t) => t.distance),
        fuelL: sum(fuel, (f) => f.totalFuelUsed || 0),
        idleFuelL: sum(fuel, (f) => f.totalIdlingFuelUsedL || 0),
      },
      vin: d.vehicleIdentificationNumber || "",
      make: [d.vinInfoYear, d.vinInfoMake, d.vinInfoModel].filter(Boolean).join(" "),
    };
  });
  return { ok: true, readAt: today, trucks };
}

let kept: { at: number; body: Any } | null = null;

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: who } = await supabase.auth.getUser(token);
    if (!who?.user) return reply({ ok: false, error: "Sign in first" }, 401);
    const { data: prof } = await supabase.from("user_profiles").select("role").eq("id", who.user.id).maybeSingle();
    if (!prof?.role) return reply({ ok: false, error: "Not a staff account" }, 401);

    if (!kept || Date.now() - kept.at > CACHE_MS) kept = { at: Date.now(), body: await readTrucks() };
    return reply(kept.body);
  } catch (e) {
    console.error("truck-details error:", e);
    return reply({ ok: false, error: (e as Error).message }, 500);
  }
});

/**
 * Supabase Edge Function: vehicle-telemetry
 *
 * Polls Geotab for:
 *   1. Odometer readings → vehicle_odometers table → checks maintenance_schedules
 *   2. Driver safety/efficiency data → driver_scores table
 *   3. Individual safety events → safety_events table → crew attribution
 *
 * Called every 6 hours by pg_cron.
 *
 * 2026-09-06: reads the project's elevated key from the SB_SECRET_KEY secret
 * instead of the auto-injected SUPABASE_SERVICE_ROLE_KEY, which carries the
 * LEGACY key and stops working once the legacy keys are switched off.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { authenticate, call as geotabCall } from "../_shared/geotab-client.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SB_SECRET_KEY")!,
);

// ── Helpers ──

function todayISO(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
}

type Vehicle = { vid: string; name: string; geotab_device_id: string | null };

// A truck linked to its tracker (vehicles.geotab_device_id) is only ever that tracker. Names are
// compared only for trucks not linked yet: by name alone "Darrin Truck" was taking its odometer
// from "TRACTOR 4 - DARRIN" (found 2026-12-28).
function vehicleFor(device: { id: string; name?: string }, vehicles: Vehicle[]): Vehicle | undefined {
  return vehicles.find((v) => v.geotab_device_id === device.id) ||
    matchVehicle(device.name || "", vehicles.filter((v) => !v.geotab_device_id));
}

// Flexible vehicle matching: exact first, then normalized words overlap
function matchVehicle(geotabName: string, vehicles: Vehicle[]): Vehicle | undefined {
  const gn = geotabName.toLowerCase().trim();
  const exact = vehicles.find(v => v.name.toLowerCase().trim() === gn);
  if (exact) return exact;
  const gWords = gn.replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w.length >= 2);
  let bestMatch: Vehicle | undefined;
  let bestScore = 0;
  for (const v of vehicles) {
    const vn = v.name.toLowerCase().trim();
    const vWords = vn.replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w.length >= 2);
    const overlap = gWords.filter(w => vWords.some(vw => vw.includes(w) || w.includes(vw))).length;
    const score = overlap / Math.max(gWords.length, vWords.length);
    if (score > bestScore && score >= 0.4) { bestScore = score; bestMatch = v; }
  }
  return bestMatch;
}

// Geotab serialises every TimeSpan as a STRING in .NET form - "hh:mm:ss", with an
// optional "d." day part and optional fractional seconds - never as a number.
//
// The code this replaces read those fields behind `typeof x === 'number' ? x : 0`,
// so the test never once matched and a zero was booked every single time. That is
// why driver_scores.stop_minutes and idle_minutes are 0 in every row written since
// this function shipped, while distance_km (a real JSON number) came through fine.
// The old line also guessed the unit afterwards - `x > 1000 ? x/60000 : x/60` -
// which would have been a coin flip even if the field had ever been a number.
//
// Throws rather than returning 0 on anything unexpected. A zero here is
// indistinguishable from "this truck never stopped", and that silence is exactly
// what hid the bug for six months. The caller catches per-truck, so a surprise
// costs one truck's row for one day and says so in the log.
function durationMinutes(value: unknown, field: string): number {
  if (typeof value !== "string") {
    throw new Error(`Geotab ${field}: expected a duration string, got ${typeof value} (${JSON.stringify(value)})`);
  }
  const m = /^(-)?(?:(\d+)\.)?(\d+):([0-5]\d):([0-5]\d(?:\.\d+)?)$/.exec(value.trim());
  if (!m) throw new Error(`Geotab ${field}: not [d.]hh:mm:ss - "${value}"`);
  const minutes = Number(m[2] || 0) * 1440 + Number(m[3]) * 60 + Number(m[4]) + Number(m[5]) / 60;
  return m[1] ? -minutes : minutes;
}

// Geotab's stopDuration is the gap BETWEEN trips, so the last trip of the day
// carries the whole overnight in the yard. Unfiltered it made a truck that drove
// two hours read 19.4 hours "stopped", which is not a working-day figure at all.
//
// Jake's rule, in his words: over two hours means "they are done with truck that
// day". So a gap that long is the end of the shift, not someone sitting in the
// cab, and it does not count. Everything shorter is time the truck was out and
// standing still, which is the thing worth measuring.
const STOP_COUNTS_UNDER_MINUTES = 120;

// Categorize a Geotab exception event by its rule's id and name. Our own rules (the seatbelt
// one) have a random id, so only the name says what they are. Geotab has an old and a "(New)"
// rule for hard braking and fast starts; the new one is counted, as on the Vehicles page.
// Until 2026-12-28 this looked for "harshbrake", which no Geotab id contains, and for
// "seatbelt" in the id, so all three were booked as 0 for every truck, every day.
function categorizeException(ruleId: string, ruleName: string): string | null {
  if (ruleId === "RuleHarshGpsBrakingId") return "harsh_braking";
  if (ruleId === "RuleHarshGpsAccelerationId") return "harsh_accel";
  const r = ruleId.toLowerCase(), belt = ruleName.toLowerCase();
  if (r.includes("speed") || r.includes("posted")) return "speeding";
  // Only count the 40km/h seatbelt rule, ignore the 10km/h one
  if (belt.includes("seatbelt") && belt.includes("40")) return "seatbelt_off";
  if (r.includes("corner") || r.includes("cornering")) return "cornering";
  return null;
}

// ── Odometer Polling ──

async function pollOdometers(): Promise<{ device: { id: string; name: string }; km: number }[]> {
  const devices = await geotabCall("Get", {
    typeName: "Device",
    search: { groups: [{ id: "GroupCompanyId" }] },
  }) as any[];

  if (!devices?.length) return [];

  const results: { device: { id: string; name: string }; km: number }[] = [];
  const now = new Date().toISOString();

  for (const device of devices) {
    try {
      const statusData = await geotabCall("Get", {
        typeName: "StatusData",
        search: {
          deviceSearch: { id: device.id },
          diagnosticSearch: { id: "DiagnosticOdometerAdjustmentId" },
          // One instant = the reading at that instant. A 7-day range with a limit of 1 gave the
          // OLDEST reading, so every odometer in the app ran a week behind.
          fromDate: now,
          toDate: now,
        },
      }) as any[];

      if (statusData?.length) {
        const km = Math.round(statusData[0].data / 1000);
        results.push({ device, km });
      }
    } catch (e) {
      console.warn(`Odometer fetch failed for ${device.name}:`, e);
    }
  }

  return results;
}

async function updateOdometersAndCheckMaintenance(readings: { device: { id: string; name: string }; km: number }[]): Promise<void> {
  const { data: vehicles } = await supabase.from("vehicles").select("vid, name, geotab_device_id");
  if (!vehicles?.length) return;

  for (const reading of readings) {
    const vehicle = vehicleFor(reading.device, vehicles as Vehicle[]);
    if (!vehicle) { console.log(`No vehicle match for Geotab device: "${reading.device.name}"`); continue; }

    await supabase.from("vehicle_odometers").upsert({
      vid: vehicle.vid,
      geotab_device_id: reading.device.id,
      odometer_km: reading.km,
      updated_at: new Date().toISOString(),
    }, { onConflict: "vid" });

    const { data: schedules } = await supabase
      .from("maintenance_schedules")
      .select("*")
      .eq("vid", vehicle.vid);

    if (!schedules?.length) continue;

    for (const sched of schedules) {
      const nextDue = sched.last_service_km + sched.interval_km;
      let status = "ok";
      if (reading.km >= nextDue) status = "overdue";
      else if (reading.km >= nextDue - Math.round(sched.interval_km * 0.1)) status = "due";

      await supabase.from("maintenance_schedules").update({
        next_due_km: nextDue,
        status,
        updated_at: new Date().toISOString(),
      }).eq("id", sched.id);
    }
  }
}

// ── Driver Safety Polling ──

async function pollDriverScores(): Promise<void> {
  const today = todayISO();
  const yesterday = new Date(Date.now() - 86400000).toLocaleDateString("en-CA", { timeZone: "America/Toronto" });

  const devices = await geotabCall("Get", {
    typeName: "Device",
    search: { groups: [{ id: "GroupCompanyId" }] },
  }) as any[];

  if (!devices?.length) return;

  const { data: vehicles } = await supabase.from("vehicles").select("vid, name, geotab_device_id");
  if (!vehicles?.length) return;

  const rules = await geotabCall("Get", { typeName: "Rule" }) as any[];
  const ruleNames: Record<string, string> = {};
  for (const r of rules) ruleNames[r.id] = r.name;

  for (const device of devices) {
    const vehicle = vehicleFor(device, vehicles as Vehicle[]);
    if (!vehicle) { console.log(`No vehicle match for Geotab device: "${device.name}"`); continue; }

    try {
      const trips = await geotabCall("Get", {
        typeName: "Trip",
        search: {
          deviceSearch: { id: device.id },
          fromDate: yesterday + "T00:00:00Z",
          toDate: today + "T00:00:00Z",
        },
      }) as any[];

      const exceptions = await geotabCall("Get", {
        typeName: "ExceptionEvent",
        search: {
          deviceSearch: { id: device.id },
          fromDate: yesterday + "T00:00:00Z",
          toDate: today + "T00:00:00Z",
        },
      }) as any[];

      const fuel = await geotabCall("Get", {
        typeName: "FuelAndEnergyUsed",
        search: {
          deviceSearch: { id: device.id },
          fromDate: yesterday + "T00:00:00Z",
          toDate: today + "T00:00:00Z",
        },
      }) as any[];
      const fuelUsedL = fuel.reduce((n: number, f: any) => n + (f.totalFuelUsed || 0), 0);

      // Compute trip metrics
      let totalDistanceKm = 0;
      let totalDriveMinutes = 0;
      let totalStopMinutes = 0;
      let totalIdleMinutes = 0;

      if (trips?.length) {
        for (const trip of trips) {
          totalDistanceKm += (trip.distance || 0);
          const start = new Date(trip.start).getTime();
          const stop = new Date(trip.stop).getTime();
          totalDriveMinutes += Math.max(0, (stop - start) / 60000);
          const stopped = durationMinutes(trip.stopDuration, "stopDuration");
          if (stopped <= STOP_COUNTS_UNDER_MINUTES) totalStopMinutes += stopped;
          totalIdleMinutes += durationMinutes(trip.idlingDuration, "idlingDuration");
        }
      }

      // Categorize exceptions and store individual events
      let harshBraking = 0, harshAccel = 0, speedingEvents = 0, seatbeltOff = 0, corneringEvents = 0;
      const eventRows: { vid: string; event_type: string; event_time: string; period_date: string }[] = [];

      if (exceptions?.length) {
        for (const ex of exceptions) {
          const ruleId = typeof ex.rule === "string" ? ex.rule : ex.rule?.id || "";
          const eventType = categorizeException(ruleId, ruleNames[ruleId] || "");
          if (!eventType) continue;

          // Count for vehicle aggregate
          if (eventType === "harsh_braking") harshBraking++;
          else if (eventType === "harsh_accel") harshAccel++;
          else if (eventType === "speeding") speedingEvents++;
          else if (eventType === "seatbelt_off") seatbeltOff++;
          else if (eventType === "cornering") corneringEvents++;

          // Collect for individual event storage
          const eventTime = ex.activeFrom || ex.dateTime || new Date().toISOString();
          eventRows.push({
            vid: vehicle.vid,
            event_type: eventType,
            event_time: eventTime,
            period_date: yesterday,
          });
        }
      }

      // Store individual events in safety_events table
      if (eventRows.length) {
        // Delete old events for this vid+date first (idempotent on re-run)
        await supabase.from("safety_events")
          .delete()
          .eq("vid", vehicle.vid)
          .eq("period_date", yesterday);

        // Insert fresh
        const { error: evtErr } = await supabase.from("safety_events").insert(eventRows);
        if (evtErr) console.warn(`Failed to insert safety_events for ${vehicle.vid}:`, evtErr.message);
      }

      // Calculate scores
      const totalEvents = harshBraking + harshAccel + speedingEvents + seatbeltOff + corneringEvents;
      const safetyScore = Math.max(0, Math.min(100, 100 - (totalEvents * 10)));

      const idleRatio = totalDriveMinutes > 0 ? Math.min(1, totalIdleMinutes / totalDriveMinutes) : 0;
      const efficiencyScore = Math.max(0, Math.min(100, 100 - (idleRatio * 100)));

      const totalTime = totalDriveMinutes + totalStopMinutes;
      const productivityScore = totalTime > 0
        ? Math.max(0, Math.min(100, (totalDriveMinutes / totalTime) * 100))
        : (totalDriveMinutes > 0 ? 50 : 0);

      const overallScore = (safetyScore * 0.65) + (efficiencyScore * 0.35);

      // Upsert vehicle-level driver score
      await supabase.from("driver_scores").upsert({
        vid: vehicle.vid,
        driver_name: device.name || "",
        period_date: yesterday,
        safety_score: Math.round(safetyScore * 10) / 10,
        harsh_braking: harshBraking,
        harsh_accel: harshAccel,
        speeding_events: speedingEvents,
        seatbelt_off: seatbeltOff,
        cornering_events: corneringEvents,
        efficiency_score: Math.round(efficiencyScore * 10) / 10,
        idle_minutes: Math.round(totalIdleMinutes),
        fuel_used_l: Math.round(fuelUsedL * 10) / 10,
        distance_km: Math.round(totalDistanceKm * 10) / 10,
        productivity_score: Math.round(productivityScore * 10) / 10,
        jobs_completed: 0,
        drive_minutes: Math.round(totalDriveMinutes),
        stop_minutes: Math.round(totalStopMinutes),
        overall_score: Math.round(overallScore * 10) / 10,
      }, { onConflict: "vid,period_date" });

    } catch (e) {
      console.warn(`Driver score poll failed for ${device.name}:`, e);
    }
  }

  // After all vehicles processed, attribute events to crew members
  await attributeEventsToCrew(yesterday);
}

// ── Crew Attribution ──

async function attributeEventsToCrew(periodDate: string): Promise<void> {
  // Get all unattributed events for this date
  const { data: events } = await supabase
    .from("safety_events")
    .select("*")
    .eq("period_date", periodDate)
    .is("crew_member_id", null);

  if (!events?.length) {
    console.log(`No unattributed events for ${periodDate}`);
    return;
  }

  // Get all assignments that overlap this date
  const dayStart = periodDate + "T00:00:00";
  const dayEnd = periodDate + "T23:59:59";
  const { data: assignments } = await supabase
    .from("vehicle_assignments")
    .select("*")
    .gte("started_at", dayStart)
    .lte("started_at", dayEnd);

  if (!assignments?.length) {
    console.log(`No crew assignments for ${periodDate}, events stay unattributed`);
    return;
  }

  // Build lookup: vid → sorted assignments by started_at
  const byVid: Record<string, any[]> = {};
  for (const a of assignments) {
    if (!byVid[a.vid]) byVid[a.vid] = [];
    byVid[a.vid].push(a);
  }
  for (const vid of Object.keys(byVid)) {
    byVid[vid].sort((a: any, b: any) => new Date(a.started_at).getTime() - new Date(b.started_at).getTime());
  }

  // Attribute each event to the crew member who was driving at that time
  for (const evt of events) {
    const vidAssignments = byVid[evt.vid];
    if (!vidAssignments?.length) continue;

    const evtTime = new Date(evt.event_time).getTime();
    let matchedCrew: string | null = null;

    for (const a of vidAssignments) {
      const start = new Date(a.started_at).getTime();
      const end = a.ended_at ? new Date(a.ended_at).getTime() : Infinity;
      if (evtTime >= start && evtTime <= end) {
        matchedCrew = a.crew_member_id;
        break;
      }
    }

    if (matchedCrew) {
      await supabase.from("safety_events")
        .update({ crew_member_id: matchedCrew })
        .eq("id", evt.id);
    }
  }

  // Now aggregate into crew_driver_scores for this date
  await aggregateCrewScores(periodDate);
}

async function aggregateCrewScores(periodDate: string): Promise<void> {
  // Get all attributed events grouped by crew member
  const { data: events } = await supabase
    .from("safety_events")
    .select("*")
    .eq("period_date", periodDate)
    .not("crew_member_id", "is", null);

  if (!events?.length) return;

  // Group by crew_member_id
  const byCrew: Record<string, { harsh_braking: number; harsh_accel: number; speeding: number; seatbelt_off: number; cornering: number; vids: Set<string> }> = {};

  for (const evt of events) {
    const cid = evt.crew_member_id;
    if (!byCrew[cid]) byCrew[cid] = { harsh_braking: 0, harsh_accel: 0, speeding: 0, seatbelt_off: 0, cornering: 0, vids: new Set() };
    const c = byCrew[cid];
    c.vids.add(evt.vid);
    if (evt.event_type === "harsh_braking") c.harsh_braking++;
    else if (evt.event_type === "harsh_accel") c.harsh_accel++;
    else if (evt.event_type === "speeding") c.speeding++;
    else if (evt.event_type === "seatbelt_off") c.seatbelt_off++;
    else if (evt.event_type === "cornering") c.cornering++;
  }

  // Also get drive time/distance from driver_scores for the vehicles each crew drove
  for (const [crewId, data] of Object.entries(byCrew)) {
    const vids = Array.from(data.vids);
    let totalDistance = 0;
    let totalDriveMin = 0;

    for (const vid of vids) {
      const { data: scores } = await supabase
        .from("driver_scores")
        .select("distance_km, drive_minutes")
        .eq("vid", vid)
        .eq("period_date", periodDate)
        .limit(1);

      if (scores?.length) {
        // Proportional: if multiple crew drove this vehicle, split evenly
        const crewOnVid = Object.values(byCrew).filter(d => d.vids.has(vid)).length || 1;
        totalDistance += Number(scores[0].distance_km) / crewOnVid;
        totalDriveMin += Math.round(scores[0].drive_minutes / crewOnVid);
      }
    }

    const totalEvents = data.harsh_braking + data.harsh_accel + data.speeding + data.seatbelt_off + data.cornering;
    const safetyScore = Math.max(0, Math.min(100, 100 - (totalEvents * 10)));

    await supabase.from("crew_driver_scores").upsert({
      crew_member_id: crewId,
      period_date: periodDate,
      safety_score: Math.round(safetyScore * 10) / 10,
      harsh_braking: data.harsh_braking,
      harsh_accel: data.harsh_accel,
      speeding_events: data.speeding,
      seatbelt_off: data.seatbelt_off,
      cornering_events: data.cornering,
      total_events: totalEvents,
      distance_km: Math.round(totalDistance * 10) / 10,
      drive_minutes: totalDriveMin,
      vehicles_driven: vids,
    }, { onConflict: "crew_member_id,period_date" });
  }

  // Also insert zero-event rows for crew who were assigned but had no events
  const { data: allAssignments } = await supabase
    .from("vehicle_assignments")
    .select("crew_member_id, vid")
    .gte("started_at", periodDate + "T00:00:00")
    .lte("started_at", periodDate + "T23:59:59");

  if (allAssignments?.length) {
    for (const a of allAssignments) {
      if (byCrew[a.crew_member_id]) continue; // Already handled above
      // This crew had no events — clean record
      await supabase.from("crew_driver_scores").upsert({
        crew_member_id: a.crew_member_id,
        period_date: periodDate,
        safety_score: 100,
        harsh_braking: 0,
        harsh_accel: 0,
        speeding_events: 0,
        seatbelt_off: 0,
        cornering_events: 0,
        total_events: 0,
        distance_km: 0,
        drive_minutes: 0,
        vehicles_driven: [a.vid],
      }, { onConflict: "crew_member_id,period_date" });
    }
  }

  console.log(`Crew scores aggregated for ${periodDate}: ${Object.keys(byCrew).length} crew with events`);
}

// ── Caller check ──

/** Only the database calls this function (pg_cron). It sends the shared secret
 *  from public.cron_config in the x-cron-secret header; anyone else gets a 401.
 *  Added 2026-11-17 — before that the function was open to the internet. */
async function callerIsDatabase(req: Request): Promise<boolean> {
  const { data, error } = await supabase
    .from("cron_config")
    .select("value")
    .eq("key", "edge_secret")
    .single();
  if (error) throw new Error(`cron_config read failed: ${error.message}`);
  return req.headers.get("x-cron-secret") === data.value;
}

// ── Main Handler ──

Deno.serve(async (req) => {
  try {
    if (!(await callerIsDatabase(req))) {
      return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    await authenticate();

    const readings = await pollOdometers();
    console.log(`Polled odometers for ${readings.length} devices`);
    await updateOdometersAndCheckMaintenance(readings);

    await pollDriverScores();
    console.log("Driver scores updated");

    return new Response(JSON.stringify({ ok: true, devices: readings.length }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("vehicle-telemetry error:", e);
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});

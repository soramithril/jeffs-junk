// ─── DISPATCH (Bin Rental routing) ───
// Depends on app.js globals: db, toast, todayStr, fd, dbToJob, crewMembers,
// crewAvatarColor, refreshDashJobs, renderLiveJobs.
// Called by render('dispatch') in app.js.
// 92 Davidson St. Re-geocoded 2026-09-05 — the old 44.3683,-79.6831 was Tower Crescent, 4 km south.
var YARD_LATLNG = {lat: 44.4040, lng: -79.6911};
var _dispatchCityTimes = {};
var _dispatchDate = null;
var _dispatchJobsCache = [];
var _dispatchGeofences = {};

async function dispatchLoadCityTimes(){
  var r = await db.from('city_drive_times').select('*');
  if(!r.error && r.data){
    _dispatchCityTimes = {};
    r.data.forEach(function(row){ _dispatchCityTimes[row.city] = row.minutes; });
    _dispatchCityIndex = {};
    Object.keys(_dispatchCityTimes).forEach(function(name){ _dispatchCityIndex[_dispatchCityNorm(name)] = name; });
  }
}
// Town matching is forgiving: case/space-insensitive, en-dashes unified, and a
// trailing " Township" is dropped ("Ramara Township" → "Ramara"). The alias map
// points hamlets the office types at the table row that covers them (Minesing is
// in Springwater, Shanty Bay is in Oro, …). A town that still doesn't resolve is
// flagged on its card (⚠) instead of silently getting the 20-minute guess.
var _dispatchCityIndex = {};
var DISPATCH_CITY_ALIASES = {
  'essa':'Angus', 'minesing':'Springwater', 'shanty bay':'Oro',
  'horseshoe valley':'Oro-Medonte', 'clearview':'Stayner',
  'adjala-tosorontio':'Alliston', 'adjala':'Alliston',
  'blue mountain':'The Blue Mountains', 'blue mountains':'The Blue Mountains',
  'georgian bay':'Georgian Bay Township'
};
function _dispatchCityNorm(s){
  return String(s||'').toLowerCase().replace(/[–—]/g,'-').replace(/\s+/g,' ').trim();
}
// Resolves a typed town to its drive-time table row name, or null when unknown.
function dispatchCityResolve(city){
  var n = _dispatchCityNorm(city);
  if(!n) return null;
  var stripped = n.replace(/\s+(township|twp\.?)$/,'');
  var cands = [n, stripped,
    DISPATCH_CITY_ALIASES[n] ? _dispatchCityNorm(DISPATCH_CITY_ALIASES[n]) : null,
    DISPATCH_CITY_ALIASES[stripped] ? _dispatchCityNorm(DISPATCH_CITY_ALIASES[stripped]) : null];
  for(var i=0;i<cands.length;i++){
    if(cands[i] && _dispatchCityIndex[cands[i]]) return _dispatchCityIndex[cands[i]];
  }
  return null;
}
function dispatchCityMins(city){
  var row = dispatchCityResolve(city);
  return row != null ? _dispatchCityTimes[row] : 20;
}
function dispatchCityKnown(city){ return dispatchCityResolve(city) != null; }
function dispatchJobMins(j){
  return dispatchCityMins(j.city);
}
// ── Travel time ──
// Stop-to-stop minutes come from the free OSRM router as ONE table per day
// (yard, dump and every stop with a coordinate). A stop without a coordinate
// falls back to the town table, which only knows the run to the yard, so a hop
// to or from it goes by way of the yard.
//
// Jake, 2026-09-05: the old model booked every stop as its own round trip from
// the yard unless two stops sat within 15 km, which is why Max's Friday morning
// read 3h19 for work his truck did in 2h14 — the crew chains stops through the
// dump and never comes home between them. Now the day is walked the way the
// truck drives it (dispatchSimulateLane).
var DUMP_LATLNG = {lat: 44.3769, lng: -79.7216};   // 26 Ferndale Dr, Barrie — beside the yard
// Measured on the crew's Friday (2026-09-04, three trucks, 20 GPS zone visits):
// setting a fresh bin down is quick, hooking a loaded one is not. Every drop on
// site came in under 17 min and three were under 8 (Ilavsky 3.7, Jephson 1.5,
// Rai 7.2); every one of the 13 pickups took at least 9. The exact figure —
// pickup handling plus the dump, which the 15-minute GPS poll cannot distort —
// ran 30 to 38 min against the model's old 25 on the three clean cycles.
var DISPATCH_DROP_HANDLE_MINS   = 5;    // setting a fresh bin down
var DISPATCH_PICKUP_HANDLE_MINS = 10;   // hooking a loaded one
var DISPATCH_DUMP_MINS      = 20;  // Jake's average time spent inside the dump
var DISPATCH_YARD_DUMP_MINS = 7;   // shop <-> dump hop
var _dispatchMatrix = {key:'', idx:{}, dur:null};
function _dispatchPtKey(p){ return p.lat.toFixed(5)+','+p.lng.toFixed(5); }
function dispatchPoint(x){
  if(x === 'yard') return YARD_LATLNG;
  if(x === 'dump') return DUMP_LATLNG;
  return dispatchJobCoord(x);
}
// One request for the whole day. Reloaded only when the set of points changes
// (a geocode landing, a job added), never per render.
async function dispatchLoadTravelMatrix(jobsList){
  var pts = [YARD_LATLNG, DUMP_LATLNG], seen = {};
  pts.forEach(function(p){ seen[_dispatchPtKey(p)] = 1; });
  jobsList.forEach(function(j){
    var p = dispatchJobCoord(j);
    if(p && !seen[_dispatchPtKey(p)]){ seen[_dispatchPtKey(p)] = 1; pts.push(p); }
  });
  var key = pts.map(_dispatchPtKey).join(';');
  if(key === _dispatchMatrix.key) return;
  try {
    var url = 'https://router.project-osrm.org/table/v1/driving/'
      + pts.map(function(p){ return p.lng+','+p.lat; }).join(';') + '?annotations=duration';
    var r = await fetch(url);
    var json = await r.json();
    if(json.code !== 'Ok' || !json.durations) throw new Error(json.code || 'no durations');
    var idx = {};
    pts.forEach(function(p, i){ idx[_dispatchPtKey(p)] = i; });
    _dispatchMatrix = {key:key, idx:idx, dur:json.durations};
  } catch(e){
    console.warn('OSRM table failed — times fall back to the town table', e);
    _dispatchMatrix = {key:'', idx:{}, dur:null};
  }
}
function dispatchMatrixMins(a, b){
  var m = _dispatchMatrix;
  if(!m.dur) return null;
  var i = m.idx[_dispatchPtKey(a)], k = m.idx[_dispatchPtKey(b)];
  if(i == null || k == null) return null;
  var sec = m.dur[i][k];
  return (sec == null) ? null : Math.round(sec/60);
}
function dispatchTownMins(x){
  if(x === 'yard') return 0;
  if(x === 'dump') return DISPATCH_YARD_DUMP_MINS;
  return dispatchJobMins(x);
}
// Minutes from a to b, each a job or 'yard' / 'dump'.
function dispatchTravel(a, b){
  if(a === b) return 0;
  var pa = dispatchPoint(a), pb = dispatchPoint(b);
  if(pa && pb){
    if(_dispatchPtKey(pa) === _dispatchPtKey(pb)) return 0;
    var m = dispatchMatrixMins(pa, pb);
    if(m != null) return m;
  }
  return dispatchTownMins(a) + dispatchTownMins(b);
}
// What one stop costs on its own, from the yard: the figure an unassigned card
// shows and the weight the planner sorts by. In a lane the real figure comes
// from dispatchSimulateLane, where it depends on what the truck did before.
function dispatchEstimateMinutes(job){
  var out = dispatchTravel('yard', job) + dispatchHandleMins(job);
  if(job._isPickup) out += dispatchTravel(job, 'dump') + DISPATCH_DUMP_MINS;
  return out;
}
// One leg from the truck's current state: everything before the stop (drives,
// the dump, a bin swap at the yard) and the handling at it.
//   full bin on board  -> the dump first; the tipped bin then goes straight to the
//                         next drop if it is the right size, else swapped at the yard
//   empty, after a drop -> a drop means a bin from the yard (unless the two are a
//                         double stack, which rode out together); a pickup is a straight hop
function dispatchHandleMins(j){ return j._isPickup ? DISPATCH_PICKUP_HANDLE_MINS : DISPATCH_DROP_HANDLE_MINS; }
function dispatchLegMins(st, j){
  var H = dispatchHandleMins(j), D = DISPATCH_DUMP_MINS, Y = DISPATCH_YARD_DUMP_MINS;
  var size = String(j.binSize || '');
  if(j._isPickup){
    if(st.full) return {toSite: dispatchTravel(st.at, 'dump') + D + dispatchTravel('dump', j), atSite: H};
    return {toSite: dispatchTravel(st.at, j), atSite: H};
  }
  if(st.full){
    var toDump = dispatchTravel(st.at, 'dump') + D;
    if(st.full === size) return {toSite: toDump + dispatchTravel('dump', j), atSite: H};
    return {toSite: toDump + Y + DISPATCH_DROP_HANDLE_MINS + dispatchTravel('yard', j), atSite: H};
  }
  if(st.at === 'yard') return {toSite: dispatchTravel('yard', j), atSite: H};
  if(st.prev && j._partnerId === st.prev.id && String(j._kind).indexOf('stack') === 0) return {toSite: dispatchTravel(st.at, j), atSite: H};
  return {toSite: dispatchTravel(st.at, 'yard') + DISPATCH_DROP_HANDLE_MINS + dispatchTravel('yard', j), atSite: H};
}
function dispatchAfterLeg(j){ return {at: j, full: j._isPickup ? String(j.binSize || '') : null, prev: j}; }
function dispatchHomeMins(st){
  if(st.full) return dispatchTravel(st.at, 'dump') + DISPATCH_DUMP_MINS + DISPATCH_YARD_DUMP_MINS;
  return dispatchTravel(st.at, 'yard');
}
// Only Kevin's big truck can haul a loaded 4 or 7 yard bin away. Dropping one
// off is fine for anyone — an empty bin going out is no trouble — so this is a
// pickup-leg rule, tested per leg and never on the job as a whole.
var DISPATCH_BIG_TRUCK_SIZES = [4, 7];
var DISPATCH_BIG_TRUCK_DRIVER = 'Kevin';
function dispatchNeedsBigTruck(j){
  return !!j._isPickup && DISPATCH_BIG_TRUCK_SIZES.indexOf(parseInt(j.binSize, 10)) !== -1;
}
function dispatchBigTruckDriverId(){
  var k = crewMembers.find(function(c){
    return String(c.name||'').trim().toLowerCase() === DISPATCH_BIG_TRUCK_DRIVER.toLowerCase();
  });
  return k ? k.id : null;
}
function dispatchHaversineKm(a, b){
  if(!a || !b) return Infinity;
  var R = 6371, dLat = (b.lat-a.lat)*Math.PI/180, dLng = (b.lng-a.lng)*Math.PI/180;
  var la1 = a.lat*Math.PI/180, la2 = b.lat*Math.PI/180;
  var h = Math.sin(dLat/2)*Math.sin(dLat/2) + Math.cos(la1)*Math.cos(la2)*Math.sin(dLng/2)*Math.sin(dLng/2);
  return 2*R*Math.asin(Math.sqrt(h));
}
function dispatchJobAddrStr(j){
  var a = (j.address||'').trim();
  if(!a) return '';
  return a + ', ' + (j.city||'').trim() + ', ON, Canada';
}
// Resolved coordinate for a job: geofence coord (best) else cached geocode of its address.
// A geocoder that cannot find the address quietly hands back somewhere else
// entirely — on Friday two of 24 stops came back in the wrong part of the
// province (an "Alliston" job 153 km away, a "Barrie" job 265 km away), and one
// bad coordinate adds hours of imaginary driving to whoever is holding it. So a
// coordinate has to be possible for the town on the job: past twice the town's
// own drive time it is thrown away and the stop falls back to the town table.
// This cannot catch a wrong point that happens to sit at a believable distance.
function dispatchCoordFitsTown(j, c){
  var mins = dispatchCityResolve(j.city) ? dispatchCityMins(j.city) : null;
  if(mins == null) return true;
  var km = dispatchHaversineKm(YARD_LATLNG, c);
  return km <= mins * 2 + 15;
}
function dispatchJobCoord(j){
  var c = null;
  if(j._lat != null && j._lng != null) c = {lat:j._lat, lng:j._lng};
  else {
    var addr = dispatchJobAddrStr(j);
    if(addr && geoCache[addr]) c = geoCache[addr];
  }
  if(!c) return null;
  if(!dispatchCoordFitsTown(j, c)){
    if(!j._coordWarned){ j._coordWarned = true; console.warn('Dispatch: job '+j.id+' has a coordinate too far from '+j.city+' — using the town time instead'); }
    return null;
  }
  return c;
}
// A swap-out: pickup and drop at the SAME address the same day — one visit, the
// fresh bin arriving on the truck that takes the full one away. Stops at
// different addresses used to be paired here too, within 15 km; every stop is
// now timed from the one before it, so that pairing bought nothing and is gone.
function dispatchFindSwaps(jobsList){
  var partner = {}, used = {};
  var deliveries = jobsList.filter(function(j){ return j._isDelivery; });
  jobsList.filter(function(j){ return j._isPickup; }).forEach(function(p){
    var pAddr = dispatchJobAddrStr(p);
    if(!pAddr || used[p.id]) return;
    var d = deliveries.find(function(x){ return !used[x.id] && dispatchJobAddrStr(x) === pAddr; });
    if(!d) return;
    partner[p.id] = d.id; partner[d.id] = p.id;
    used[p.id] = true; used[d.id] = true;
  });
  return partner;
}
// Double stacking: only 14-yard bins stack (a regular rides inside a low-wide),
// and it only pays off on far runs — Jake's rule of thumb is ~20-30+ minutes out,
// Orillia being the classic case. Two far 14-yard deliveries near each other
// (same resolved town, or within DISPATCH_STACK_MAX_KM when we have coordinates)
// get matched as one trip. Runs after pair matching over the deliveries no pair
// claimed; greedy nearest-first, same shape as dispatchFindSwaps.
// Two 14-yard drops can share a trip because a regular bin nests inside a
// low-wide. It only used to be considered 22+ minutes out, back when every stop
// was priced as its own round trip and stacking paid only on a far run; that
// minimum cost the crew a trip on Friday, when the two Georgian Green bins at
// 140 and 144 Bell Farm Road — one address apart, no drive between them — sat
// 3 minutes from the yard and so were never paired. Next door now counts however
// close to home it is. The 22-minute rule still governs everything further
// apart, because two bins only ride together when one nests in the other, and
// which bins those are is not known when the day is planned.
var DISPATCH_STACK_MIN_ONEWAY = 22;
var DISPATCH_STACK_NEXT_DOOR_KM = 2;
var DISPATCH_STACK_MAX_KM = 15;
function dispatchFindStacks(jobsList, taken){
  var ds = jobsList.filter(function(j){
    return j._isDelivery && !taken[j.id] && parseInt(j.binSize,10) === 14;
  });
  var cand = [];
  for(var i=0;i<ds.length;i++){
    for(var k=i+1;k<ds.length;k++){
      var a = ds[i], b = ds[k];
      var ra = dispatchCityResolve(a.city), rb = dispatchCityResolve(b.city);
      var sameTown = !!(ra && ra === rb);
      var dist = dispatchHaversineKm(dispatchJobCoord(a), dispatchJobCoord(b));
      var nextDoor = dist <= DISPATCH_STACK_NEXT_DOOR_KM;
      var farRun = dispatchJobMins(a) >= DISPATCH_STACK_MIN_ONEWAY && dispatchJobMins(b) >= DISPATCH_STACK_MIN_ONEWAY;
      if(!nextDoor && !farRun) continue;
      if(sameTown || dist <= DISPATCH_STACK_MAX_KM)
        cand.push({a:a.id, b:b.id, dist: dist <= DISPATCH_STACK_MAX_KM ? dist : 5});
    }
  }
  cand.sort(function(x,y){return x.dist - y.dist;});
  var partner = {}, used = {};
  cand.forEach(function(c2){
    if(used[c2.a] || used[c2.b]) return;
    partner[c2.a] = c2.b; partner[c2.b] = c2.a;
    used[c2.a] = true; used[c2.b] = true;
  });
  return partner;
}
// Reorders a list so every combo pair is back-to-back (pickup immediately
// followed by its delivery partner); non-combo cards keep their order.
function dispatchGroupCombos(list){
  var byId = {}; list.forEach(function(j){ byId[j.id]=j; });
  var done = {}, out = [];
  list.forEach(function(j){
    if(done[j.id]) return;
    var p = j._partnerId && byId[j._partnerId];
    if(p && !done[p.id]){
      var jFirst = j._isPickup || j._kind === 'stack-first';
      var pick = jFirst ? j : p, drop = jFirst ? p : j;
      out.push(pick); done[pick.id] = true;
      out.push(drop); done[drop.id] = true;
    } else { out.push(j); done[j.id] = true; }
  });
  return out;
}
// A promised time on either leg: the drop-off time on a drop, the pickup time on a
// pickup. Both mean "there by then" (Jake, 2026-12-10). Minutes after midnight, or null.
function dispatchApptOf(j){ return dispatchParseClock(j._isPickup ? j.binPickupTime : j.binDropoffTime); }
function dispatchApptTxt(j){ return j._isPickup ? j.binPickupTime : j.binDropoffTime; }
// Pickups are not done before 10 AM (Jake, 2026-12-10). Three exceptions: a far
// town, where the truck may be out there early anyway (Collingwood is the example
// he gave; "far" is 45+ minutes in the town table); a swap-out, whose pickup is the
// same visit as its drop; and a pickup the customer asked for before 10, which goes
// by its own time.
var DISPATCH_PICKUP_FROM = 600;        // 10 AM
var DISPATCH_FAR_TOWN_MINS = 45;
function dispatchPickupFar(j){ return dispatchJobMins(j) >= DISPATCH_FAR_TOWN_MINS; }
function dispatchPickupNotBefore(j){
  if(!j._isPickup || j._kind === 'swap-pickup-onsite' || dispatchPickupFar(j)) return null;
  var appt = dispatchApptOf(j);
  if(appt != null && appt < DISPATCH_PICKUP_FROM) return null;
  return DISPATCH_PICKUP_FROM;
}
// A pickup done before 10 because its town is far: allowed, and shown.
function dispatchIsEarlyPickup(j, arrive){
  return !!j._isPickup && j._kind !== 'swap-pickup-onsite' && dispatchApptOf(j) == null && arrive < DISPATCH_PICKUP_FROM;
}
// Walks one driver's day the way the truck drives it, and orders it: a promised
// time is the latest the bin may arrive, so work that still fits in front of it
// goes first and reaching it early is fine; swap-outs and stacks travel as one
// unit. 5+ minutes late is a miss. A pickup that may not happen before 10 waits
// for 10 (at the yard if it is the first stop, which just means leaving later).
// endMins is when the truck is back at the yard. Returns {ordered, steps,
// warnings, endMins, earlyMins, misses, earlyPicks}; each step is {job, start,
// arrive, end, mins, earlyPickup}. startMins is where the clock was anchored and
// `anchored` says whether a promised time did the anchoring.
function dispatchSimulateLane(laneJobs, startMins){
  var jobs = laneJobs || [];
  // Called with no start (the normal way), the run anchors itself: see dispatchLaneStart.
  var start = (typeof startMins === 'number') ? startMins : dispatchLaneStart(jobs);
  var anchored = start !== DISPATCH_NOMINAL_START;
  var warnings = [];
  var byId = {}; jobs.forEach(function(j){ byId[j.id] = j; });
  var claimed = {}, units = [];
  jobs.forEach(function(j){
    if(claimed[j.id]) return;
    var p = j._partnerId && byId[j._partnerId];
    // Drop first for a swap-out (the truck arrives with the fresh bin), nearer drop first for a stack.
    var members = (p && !claimed[p.id]) ? ((j._isDelivery || j._kind === 'stack-first') ? [j, p] : [p, j]) : [j];
    members.forEach(function(m){ claimed[m.id] = true; });
    var appts = members.map(dispatchApptOf).filter(function(t){ return t != null; });
    units.push({members: members, appt: appts.length ? Math.min.apply(null, appts) : null});
  });
  var timed = units.filter(function(u){ return u.appt != null; }).sort(function(a,b){ return a.appt - b.appt; });
  for(var i=1;i<timed.length;i++){
    if(timed[i].appt === timed[i-1].appt){
      var dup = timed[i].members.filter(function(m){ return dispatchApptOf(m) === timed[i].appt; })[0];
      if(dup) warnings.push('Two promised times at '+ft(dispatchApptTxt(dup)));
    }
  }
  var flex = units.filter(function(u){ return u.appt == null; });
  var st = {at:'yard', full:null, prev:null}, clock = start, early = 0, misses = 0, earlyPicks = 0, steps = [], ordered = [];
  // Minutes spent waiting for 10 AM if this stop is reached at `arrive`.
  function waitFor(m, arrive){
    var nb = dispatchPickupNotBefore(m);
    return (nb != null && arrive < nb) ? nb - arrive : 0;
  }
  // What a unit would take from a state, without moving. Returns the end state too.
  function tryUnit(u, from, at){
    var s = from, t = at;
    u.members.forEach(function(m){ var leg = dispatchLegMins(s, m); t += leg.toSite; t += waitFor(m, t) + leg.atSite; s = dispatchAfterLeg(m); });
    return {clock: t, state: s};
  }
  function place(u){
    u.members.forEach(function(m){
      var leg = dispatchLegMins(st, m);
      var wait = waitFor(m, clock + leg.toSite);
      // Nothing done yet: the truck leaves later instead of idling at the kerb.
      if(wait && !steps.length){ start += wait; clock += wait; wait = 0; }
      var arrive = clock + leg.toSite + wait;
      // A promised time is the LATEST the bin may arrive, never a start time.
      // The model used to hold the truck at the kerb until the clock came round;
      // on Friday Kevin reached the 9am Kawartha Lakes drop at 8:13 and was gone
      // by 8:30, and the old rule booked him idle there until 9:05. Early is
      // counted and shown, not waited out; late is still a miss.
      var appt = dispatchApptOf(m);
      if(appt != null){
        if(arrive > appt + 5){ misses++; warnings.push('May miss '+ft(dispatchApptTxt(m))+' '+(m._isPickup ? 'pickup' : 'drop')); }
        else if(arrive < appt) early += appt - arrive;
      }
      var earlyPickup = dispatchIsEarlyPickup(m, arrive);
      if(earlyPickup) earlyPicks++;
      var end = arrive + leg.atSite;
      steps.push({job: m, start: clock, arrive: arrive, end: end, mins: end - clock, earlyPickup: earlyPickup});
      ordered.push(m);
      clock = end; st = dispatchAfterLeg(m);
    });
  }
  // Nearest next: from wherever the truck is, the flexible unit that adds the
  // least time goes next — which is what chains a pickup into the drop beside
  // it. A timed drop takes its turn as soon as nothing else can still fit in
  // front of it and leave the truck at its door on time.
  while(flex.length || timed.length){
    var best = -1, bestAdd = Infinity, bestAfter = null;
    for(var k = 0; k < flex.length; k++){
      var a = tryUnit(flex[k], st, clock);
      if(a.clock - clock < bestAdd){ best = k; bestAdd = a.clock - clock; bestAfter = a; }
    }
    var t = timed.length ? timed[0] : null;
    if(t && (best < 0 || bestAfter.clock + dispatchLegMins(bestAfter.state, t.members[0]).toSite > t.appt)){
      place(timed.shift());
    } else {
      place(flex.splice(best, 1)[0]);
    }
  }
  return {ordered: ordered, steps: steps, warnings: warnings, startMins: start, endMins: clock + dispatchHomeMins(st),
          anchored: anchored, earlyMins: early, misses: misses, earlyPicks: earlyPicks};
}
async function dispatchLoadJobs(dateISO){
  var r = await db.from('jobs').select('*').eq('service','Bin Rental').neq('status','Cancelled')
    .or('bin_dropoff.eq.'+dateISO+',bin_pickup.eq.'+dateISO);
  if(r.error){ console.error('Dispatch jobs error:', r.error); return []; }
  return (r.data||[]).map(dbToJob);
}
async function dispatchLoadGeofences(jobIds){
  if(!jobIds.length) return {};
  var r = await db.from('geofences').select('job_id,lat,lng').in('job_id', jobIds);
  if(r.error) return {};
  var map = {};
  (r.data||[]).forEach(function(g){ map[g.job_id] = g; });
  return map;
}
var _dispatchGeoInflight = false;
// Geocodes addresses that have no coordinate yet (so combo matching can use real
// distance), one per ~1.2s to respect Nominatim, then re-renders once.
function dispatchFillMissingCoords(){
  if(_dispatchGeoInflight) return;
  var queue = [];
  _dispatchJobsCache.forEach(function(j){
    if(dispatchJobCoord(j)) return;
    var addr = dispatchJobAddrStr(j);
    if(addr && queue.indexOf(addr) < 0) queue.push(addr);
  });
  if(!queue.length) return;
  _dispatchGeoInflight = true;
  var i = 0, anyFilled = false;
  (function next(){
    if(i >= queue.length){
      _dispatchGeoInflight = false;
      if(anyFilled) renderDispatch();
      return;
    }
    geocode(queue[i], function(r){
      if(r) anyFilled = true;
      i++;
      setTimeout(next, 1200);
    });
  })();
}
function dispatchFmtTotal(mins){
  if(!mins) return '0m';
  var h = Math.floor(mins/60), m = mins % 60;
  return (h?h+'h ':'') + (m?m+'m':(h?'':'0m'));
}
function _dPad2(n){ return n<10 ? '0'+n : ''+n; }
function dispatchFmtClock(totalMins){
  totalMins = Math.round(totalMins);
  var h = Math.floor(totalMins/60), m = ((totalMins % 60) + 60) % 60;
  var ampm = h >= 12 ? 'pm' : 'am';
  var h12 = h % 12; if(h12 === 0) h12 = 12;
  return h12 + ':' + _dPad2(m) + ampm;
}
function dispatchParseClock(s){
  if(!s) return null;
  var p = s.split(':');
  if(p.length !== 2) return null;
  var h = parseInt(p[0], 10), m = parseInt(p[1], 10);
  if(isNaN(h) || isNaN(m)) return null;
  return h*60 + m;
}
function dispatchGetWorkingIds(){
  if(!_dispatchDate) return [];
  try { return JSON.parse(localStorage.getItem('dispatch_working_'+_dispatchDate)||'[]'); }
  catch(e){ return []; }
}
function dispatchSetWorkingIds(ids){
  if(!_dispatchDate) return;
  localStorage.setItem('dispatch_working_'+_dispatchDate, JSON.stringify(ids));
}
function dispatchToggleWorking(crewId){
  var ids = dispatchGetWorkingIds();
  var i = ids.indexOf(crewId);
  if(i>=0) ids.splice(i,1); else ids.push(crewId);
  dispatchSetWorkingIds(ids);
  // Changing who's working invalidates any plan built from the old driver list.
  if(_dispatchPreview){ _dispatchPreview = null; toast('Preview cleared — the driver list changed.'); }
  renderDispatch();
}
// When a run begins is not something the board asks for any more. The crew do not
// start at the same time every day (Jake, 2026-09-05), so a start typed in once
// was wrong by the next morning — and it was wrong in a way that mattered: on
// 2026-09-04 Kevin left at 6:40 for a 9am drop two hours out, and the board,
// assuming 8:00, called that drop a miss all day.
//
// So the clock is anchored by the day's own promises instead. A run carrying a
// timed drop starts as late as it can and still make every one of them, which is
// the useful thing to know: leave by this time. A run with nothing promised is
// laid out from 8am purely so its stops have a clock beside them, and only its
// LENGTH is claimed — the board says so rather than inventing a finish time.
var DISPATCH_NOMINAL_START = 480;   // 8am, the reference for a run with nothing promised
function dispatchLaneStart(laneJobs){
  var jobs = laneJobs || [];
  var hasAppt = jobs.some(function(j){ return dispatchApptOf(j) != null; });
  if(!hasAppt) return DISPATCH_NOMINAL_START;
  // The order can itself depend on the clock, so solve, re-order, solve again.
  // A wait for 10 AM between the start and a promise makes this a little early,
  // never late: a later start would only shorten that wait.
  var start = DISPATCH_NOMINAL_START;
  for(var pass = 0; pass < 2; pass++){
    var sim = dispatchSimulateLane(jobs, start), latest = null;
    sim.steps.forEach(function(st){
      var appt = dispatchApptOf(st.job);
      if(appt == null) return;
      var need = appt - (st.arrive - sim.startMins);   // the start that lands this arrival exactly on the promise
      if(latest === null || need < latest) latest = need;
    });
    if(latest === null) return DISPATCH_NOMINAL_START;
    start = latest;
  }
  return start;
}
function dispatchShiftDate(days){
  var d = new Date((_dispatchDate || todayStr())+'T00:00:00');
  d.setDate(d.getDate() + days);
  _dispatchDate = d.toISOString().split('T')[0];
  renderDispatch();
}
// ─── Who the trucks say was there ───
// The GPS knows which TRUCK stood at a job. It never knows who was driving:
// there is no fob and no sign-in, so a truck belongs to nobody. The board used
// to guess an owner from the truck's first stop of the day and then question
// everything that disagreed, which had it backwards — on 2026-09-04 that would
// have told the office to move a stop off Max because "Jordan's truck" was
// there, when Rachel had picked Max herself and he had simply taken the other
// truck that afternoon.
//
// A person's choice wins, always (Jake, 2026-09-06). So the only stop worth
// raising is one NOBODY ever chose: a name that has sat on the job untouched
// since it was booked, while the truck that turned up spent its day on another
// driver's work. The board shows what that truck did and a person decides.
var _dispatchVisits = [], _dispatchChosen = {};
async function dispatchLoadVisits(dateISO){
  var r = await db.from('geofence_visits').select('device_id,job_id,entered_at')
    .gte('entered_at', dateISO+'T00:00:00').lt('entered_at', dateISO+'T23:59:59.999')
    .order('entered_at', {ascending:true});
  if(r.error){ console.warn('Dispatch: could not read truck visits — '+r.error.message); return []; }
  return r.data || [];
}
// Legs a person actually picked a driver for, keyed "jobId:leg". Read from the
// job history, which has recorded driver changes by name since 2026-09-04 — so
// for anything older this cannot tell "chosen" from "never touched" and says
// never touched. That only ever makes the board quieter, never wrong.
async function dispatchLoadChosenDrivers(jobIds){
  if(!jobIds.length) return {};
  var r = await db.from('job_changes').select('job_id,field_name')
    .in('job_id', jobIds).in('field_name', ['Drop-off Driver','Pickup Driver']);
  if(r.error){ console.warn('Dispatch: could not read the job history — '+r.error.message); return {}; }
  var out = {};
  (r.data||[]).forEach(function(c){
    out[c.job_id + ':' + (c.field_name === 'Pickup Driver' ? 'pickup' : 'dropoff')] = true;
  });
  return out;
}
// Which leg of a job a visit on this date belongs to, and who is down for it.
function dispatchLegOfDate(j){
  if(j.binPickup === _dispatchDate && j.binDropoff !== _dispatchDate) return 'pickup';
  if(j.binDropoff === _dispatchDate && j.binPickup !== _dispatchDate) return 'dropoff';
  return j.binDropoff === _dispatchDate ? 'dropoff' : 'pickup';   // a live load is one visit; call it the drop
}
function dispatchLegCrewId(j, leg){ return ((leg === 'pickup' ? j.pickupCrewId : j.dropoffCrewId) || ''); }
// Stops nobody chose, where the truck spent its day on another driver's work.
// Returns [{job, leg, assignedId, suggestId, others, at}].
function dispatchGpsMismatches(){
  var byDevice = {};
  _dispatchVisits.forEach(function(v){ (byDevice[v.device_id] = byDevice[v.device_id] || []).push(v); });
  var out = [];
  Object.keys(byDevice).forEach(function(dev){
    var stops = [];
    byDevice[dev].forEach(function(v){
      var j = _dispatchJobsCache.find(function(x){ return String(x.id) === String(v.job_id); });
      if(j) stops.push({job:j, leg:dispatchLegOfDate(j), at:v.entered_at});
    });
    // Whose day this truck has been having: the driver most of its stops belong
    // to. On its first stop that is simply that stop's driver, and it only gets
    // surer as the day fills in. This is NOT an owner for the truck — it is the
    // yardstick for spotting the one stop that does not fit the rest.
    var tally = {};
    stops.forEach(function(o){
      var who = dispatchLegCrewId(o.job, o.leg);
      if(who) tally[who] = (tally[who] || 0) + 1;
    });
    var best = null;
    Object.keys(tally).forEach(function(id){ if(best === null || tally[id] > tally[best]) best = id; });
    if(!best) return;
    stops.forEach(function(st){
      if(_dispatchChosen[st.job.id + ':' + st.leg]) return;   // a person picked this — their word stands
      var mine = dispatchLegCrewId(st.job, st.leg);
      if(mine === best) return;                               // fits the rest of the truck's day
      out.push({job:st.job, leg:st.leg, assignedId:mine, suggestId:best, others:tally[best], at:st.at});
    });
  });
  return out;
}
function dispatchMismatchBannerHtml(){
  if(_dispatchPreview) return '';
  var ms = dispatchGpsMismatches();
  if(!ms.length) return '';
  var rows = ms.map(function(m){
    var sug = dispatchCrewById(m.suggestId), had = dispatchCrewById(m.assignedId);
    if(!sug) return '';
    var when = new Date(m.at).toLocaleTimeString('en-CA', {hour:'numeric', minute:'2-digit'});
    return '<div style="display:flex;align-items:center;gap:9px;padding:6px 0 6px 16px;font-size:12.5px;border-bottom:1px dashed var(--border)">'
      + dispatchSizeTag(m.job)
      + '<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+dispatchStopLabel(m.job)+' &middot; '+when+'</span>'
      + '<span style="font-size:11px;color:var(--muted);white-space:nowrap">says '+(had ? escHtml(had.name) : 'nobody')+', but that truck did '+m.others+' of '+dispatchCrewDot(sug)+escHtml(sug.name)+'&rsquo;s stops</span>'
      + '<button onclick="dispatchAssignJob(&#39;'+m.job.id+'&#39;,&#39;'+m.suggestId+'&#39;,&#39;'+m.leg+'&#39;)" style="flex:none;background:var(--surface2);border:1px solid var(--border);color:var(--text);font-family:inherit;font-size:12px;font-weight:700;padding:5px 11px;border-radius:8px;cursor:pointer">Change to '+escHtml(sug.name)+'</button>'
      + '</div>';
  }).join('');
  if(!rows) return '';
  return '<div style="background:var(--surface);color:var(--text);border:1px solid var(--border);border-left:4px solid #2563eb;border-radius:14px;padding:13px 16px;margin-bottom:14px">'
    + '<div style="font-size:14px;font-weight:800;letter-spacing:-.2px">Nobody picked a driver for these</div>'
    + '<div style="font-size:11.5px;color:var(--muted);margin-bottom:4px">The name on them has sat there since the job was booked, and the truck that turned up spent its day on someone else&rsquo;s work. Anything you or the office chose is left alone.</div>'
    + rows + '</div>';
}
// ─── One check before anything saves ───
// Every write on this board — a drag, the Assign menu, a click on the map, the plan
// buttons, undo — goes through this dialog first. Jake (2026-09-04): the board must
// double-check before it changes who is doing what. Resolves true on the green button.
function dispatchConfirm(o){
  return new Promise(function(resolve){
    var ov = document.getElementById('dispatch-confirm');
    if(!ov){
      ov = document.createElement('div');
      ov.id = 'dispatch-confirm';
      ov.className = 'modal-overlay';
      document.body.appendChild(ov);
    }
    var okBg = o.danger ? '#d97706' : 'var(--accent)';
    ov.innerHTML = '<div style="width:470px;max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);overflow:auto;background:var(--surface);color:var(--text);border-radius:16px;box-shadow:0 30px 60px rgba(0,0,0,.45);font-family:inherit">'
      + '<div style="padding:16px 20px 12px"><div style="font-size:17px;font-weight:800;letter-spacing:-.2px">'+o.title+'</div>'
      + (o.sub ? '<div style="font-size:12.5px;color:var(--muted);margin-top:3px">'+o.sub+'</div>' : '')+'</div>'
      + (o.body ? '<div style="padding:0 20px 14px">'+o.body+'</div>' : '')
      + '<div style="display:flex;justify-content:flex-end;gap:8px;padding:12px 20px 16px;border-top:1px solid var(--border)">'
      + '<button data-x="0" style="border:1px solid var(--border);background:var(--surface2);color:var(--text);padding:9px 15px;border-radius:10px;font-weight:700;font-size:13px;cursor:pointer;font-family:inherit">'+(o.cancel||'Cancel')+'</button>'
      + '<button data-x="1" style="border:0;background:'+okBg+';color:#fff;padding:9px 16px;border-radius:10px;font-weight:700;font-size:13px;cursor:pointer;font-family:inherit">'+(o.ok||'Yes')+'</button>'
      + '</div></div>';
    function done(v){
      ov.classList.remove('open');
      document.removeEventListener('keydown', onKey);
      resolve(v);
    }
    function onKey(e){ if(e.key === 'Escape') done(false); }
    ov.querySelectorAll('button[data-x]').forEach(function(b){ b.onclick = function(){ done(b.getAttribute('data-x') === '1'); }; });
    ov.onclick = function(e){ if(e.target === ov) done(false); };
    document.addEventListener('keydown', onKey);
    ov.classList.add('open');
    ov.querySelector('button[data-x="1"]').focus();
  });
}
function dispatchCrewById(id){ return id ? crewMembers.find(function(c){ return c.id === id; }) : null; }
function dispatchCrewDot(c){
  var col = c ? (c.color || crewAvatarColor(c.id)) : '#868e96';
  return '<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:'+col+';vertical-align:-1px;margin-right:6px"></span>';
}
function dispatchStopLabel(j){ return escHtml(j.name || j.city || ('#'+j.id))+' &middot; '+escHtml(j.city || '—')+' &middot; '+(j._isPickup ? 'pickup' : 'drop'); }
function dispatchStopSub(j){
  var sz = binSizeLabel(j.binSize);
  return '#'+j.id+' &middot; '+escHtml(j.name || '—')+(sz ? ' &middot; '+sz : '')+' &middot; '+escHtml(j.city || '—')+' &middot; about '+(j._estMinutes||0)+' min';
}
function dispatchSizeTag(j){
  var n = parseInt(j.binSize, 10);
  return '<span style="display:inline-block;min-width:34px;text-align:center;font-family:\'Bebas Neue\',sans-serif;font-size:15px;letter-spacing:.5px;color:#fff;background:'+binSizeColor(j.binSize)+';border-radius:4px;padding:1px 5px">'+(isNaN(n) ? 'BIN' : n)+'</span>';
}
// What a driver's day looks like with a given set of stops.
function dispatchLoadOf(crewId, list){
  if(!list.length) return {stops:0, mins:0, misses:0, endMins:DISPATCH_NOMINAL_START};
  var sim = dispatchSimulateLane(list);
  return {stops:list.length, mins:sim.endMins - sim.startMins, misses:sim.misses, endMins:sim.endMins};
}
function dispatchLoadTxt(l){ return l.stops+' stop'+(l.stops===1?'':'s')+(l.stops ? ' &middot; '+dispatchFmtTotal(l.mins) : ''); }
// Both drivers' days before and after one stop changes hands. toId '' = back to the pool.
function dispatchMoveSummaryHtml(job, fromId, toId){
  function others(id){ return _dispatchJobsCache.filter(function(x){ return x !== job && dispatchProposedCrewId(x) === id; }); }
  var warns = [];
  function side(label, id, gains){
    var c = dispatchCrewById(id);
    var bd = gains && c ? (c.color || crewAvatarColor(c.id)) : 'var(--border)';
    var h = '<div style="border:1px solid '+bd+';border-radius:10px;padding:10px 12px;min-width:0">';
    h += '<div style="font-size:10px;text-transform:uppercase;letter-spacing:.6px;color:var(--muted);font-weight:700">'+label+'</div>';
    h += '<div style="font-size:14px;font-weight:800;margin-top:3px">'+dispatchCrewDot(c)+(c ? escHtml(c.name) : 'Unassigned')+'</div>';
    if(c){
      var o = others(id);
      var before = dispatchLoadOf(id, gains ? o : o.concat([job]));
      var after  = dispatchLoadOf(id, gains ? o.concat([job]) : o);
      h += '<div style="font-size:12px;color:var(--muted);margin-top:2px">'+dispatchLoadTxt(before)+' &rarr; <b style="color:var(--text)">'+dispatchLoadTxt(after)+'</b>'+(gains && after.stops ? ' &middot; done ~'+dispatchFmtClock(after.endMins) : '')+'</div>';
      if(gains && after.misses > before.misses) warns.push(escHtml(c.name)+' would miss a promised time with this on the run.');
    } else {
      var pool = _dispatchJobsCache.filter(function(x){ return x !== job && !dispatchProposedCrewId(x); }).length;
      h += '<div style="font-size:12px;color:var(--muted);margin-top:2px">'+(gains ? pool : pool+1)+' waiting &rarr; <b style="color:var(--text)">'+(gains ? pool+1 : pool)+' waiting</b></div>';
    }
    return h+'</div>';
  }
  var h = '<div style="display:grid;grid-template-columns:1fr 22px 1fr;gap:10px;align-items:center">'
    + side('From', fromId, false)
    + '<div style="text-align:center;font-size:18px;color:var(--muted)">&rarr;</div>'
    + side('To', toId, true) + '</div>';
  if(toId && dispatchNeedsBigTruck(job) && toId !== dispatchBigTruckDriverId()) warns.push(DISPATCH_BIG_TRUCK_DRIVER+' only &mdash; a loaded '+binSizeLabel(job.binSize)+' needs the big truck.');
  warns.forEach(function(w){ h += '<div style="margin-top:10px;font-size:12px;background:#f59e0b1a;border:1px solid #f59e0b66;color:#92400e;border-radius:8px;padding:7px 10px">&#9888; '+w+'</div>'; });
  return h;
}
// The plan, spelled out: every stop that changes hands under the driver who gets it,
// with where it came from, and each driver's day before and after. Shown in the
// preview banner and in the check before Auto-assign / Replan write anything.
function dispatchPlanListHtml(assignments){
  var proposed = {};
  assignments.forEach(function(a){ proposed[String(a.jobId)] = a.crewId || ''; });
  function curOf(j){ return (j._isPickup ? j.pickupCrewId : j.dropoffCrewId) || ''; }
  function newOf(j){ return proposed.hasOwnProperty(String(j.id)) ? proposed[String(j.id)] : curOf(j); }
  var before = {}, after = {}, gains = {}, loses = {}, moved = 0;
  _dispatchJobsCache.forEach(function(j){
    var c = curOf(j), n = newOf(j);
    if(c) (before[c] = before[c] || []).push(j);
    if(n) (after[n] = after[n] || []).push(j);
    if(c === n) return;
    moved++;
    if(n) (gains[n] = gains[n] || []).push(j);
    else (loses[c] = loses[c] || []).push(j);
  });
  var ids = [];
  Object.keys(after).concat(Object.keys(before)).forEach(function(id){ if(ids.indexOf(id) < 0) ids.push(id); });
  var rowSt = 'display:flex;align-items:center;gap:8px;padding:4px 0 4px 16px;font-size:12.5px;border-bottom:1px dashed var(--border)';
  var h = '';
  ids.forEach(function(id){
    var c = dispatchCrewById(id);
    if(!c) return;
    var b = dispatchLoadOf(id, before[id] || []), a = dispatchLoadOf(id, after[id] || []);
    var same = (b.stops === a.stops && b.mins === a.mins);
    h += '<div style="margin-top:10px"><div style="display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:800">'+dispatchCrewDot(c)+escHtml(c.name)
      + '<span style="margin-left:auto;font-family:ui-monospace,monospace;font-size:11px;font-weight:500;color:var(--muted)">'+dispatchLoadTxt(b)+(same ? ' &middot; no change' : ' &rarr; <b style="color:var(--text)">'+dispatchLoadTxt(a)+'</b>')
      + (a.misses ? ' <span title="Would miss '+a.misses+' promised time'+(a.misses===1?'':'s')+'" style="color:var(--bad);font-weight:800">&#9888;'+a.misses+'</span>' : '')+'</span></div>';
    (gains[id] || []).forEach(function(j){
      var f = dispatchCrewById(curOf(j));
      h += '<div style="'+rowSt+'">'+dispatchSizeTag(j)+'<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+dispatchStopLabel(j)+'</span>'
        + '<span style="font-size:11px;color:var(--muted);white-space:nowrap">'+(f ? 'from <b style="color:#d97706">'+escHtml(f.name)+'</b>' : 'was <b style="color:var(--accent)">unassigned</b>')+'</span></div>';
    });
    (loses[id] || []).forEach(function(j){
      h += '<div style="'+rowSt+'">'+dispatchSizeTag(j)+'<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+dispatchStopLabel(j)+'</span>'
        + '<span style="font-size:11px;color:var(--muted);white-space:nowrap">back to <b>unassigned</b></span></div>';
    });
    h += '</div>';
  });
  if(!moved) h += '<div style="font-size:12.5px;color:var(--muted);font-style:italic;padding:6px 0">Nothing would change hands.</div>';
  return {html:h, moved:moved};
}
// Toolbar button: what it does on the first line, a one-line hint under it. Only
// the two that change the whole day carry colour.
function dispatchBtnHtml(onclick, label, hint, kind, T, dim, attrs){
  var base = (dim ? 'opacity:.4;' : '')+'display:inline-flex;flex-direction:column;align-items:flex-start;gap:1px;line-height:1.2;padding:7px 13px;border-radius:10px;font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit;';
  var look = kind === 'go'  ? 'background:var(--accent);color:#fff;border:0;'
           : kind === 'hot' ? 'background:#f59e0b18;border:1px solid #f59e0b80;color:#d97706;'
           : T ? 'background:'+T.chip+';border:1px solid '+T.chipbd+';color:'+T.ink+';'
               : 'background:var(--surface2);border:1px solid var(--border);color:var(--text);';
  var hintCol = kind === 'go' ? 'rgba(255,255,255,.85)' : kind === 'hot' ? '#d97706' : (T ? T.sub : 'var(--muted)');
  return '<button '+(attrs||'')+' onclick="'+onclick+'" style="'+base+look+'">'+label+'<small style="font-weight:500;font-size:10.5px;color:'+hintCol+'">'+hint+'</small></button>';
}
// ─── Swap ideas (Jake, 2026-12-10) ───
// "Say I want to move something to a different person. Give me options of what to
// switch with it." When a stop moves to a driver, each of that driver's other stops
// is tried on every other working driver. A swap is offered only when it makes the
// longest of the days it touches shorter than just moving the stop, misses no
// promised time that just moving makes, and never hands a loaded 4 or 7 yard to
// anyone but Kevin. Swap-out pairs and stacked stops are left out: they travel together.
// Best first: fewest misses, then the shortest longest day, then the most driving saved.
function dispatchSwapIdeas(job, fromId, toId){
  if(!toId) return [];
  var cur = dispatchProposedCrewId;   // the plan on screen, when there is one
  var partner = dispatchFindSwaps(_dispatchJobsCache);
  var stacks = dispatchFindStacks(_dispatchJobsCache, partner);
  function lane(id, give, take){
    var out = _dispatchJobsCache.filter(function(x){ return x !== job && x !== take && cur(x) === id; });
    if(id === toId) out.push(job);
    if(give) out.push(give);
    return out;
  }
  var bigId = dispatchBigTruckDriverId();
  var others = dispatchGetWorkingIds().filter(function(id){ return id !== toId; });
  if(fromId && others.indexOf(fromId) < 0) others.push(fromId);
  function score(ids, give, recv, take){
    var r = {misses: 0, longest: 0, total: 0, lens: {}};
    ids.forEach(function(id){
      var l = dispatchLoadOf(id, lane(id, id === recv ? give : null, take));
      r.misses += l.misses; r.total += l.mins; r.longest = Math.max(r.longest, l.mins); r.lens[id] = l.mins;
    });
    return r;
  }
  var ideas = [];
  _dispatchJobsCache.forEach(function(s){
    if(s === job || cur(s) !== toId || partner[s.id] || stacks[s.id]) return;
    others.forEach(function(recv){
      if(dispatchNeedsBigTruck(s) && recv !== bigId) return;
      var ids = [toId, recv];
      if(fromId && ids.indexOf(fromId) < 0) ids.push(fromId);
      var just = score(ids, null, null, null), sw = score(ids, s, recv, s);
      if(sw.misses > just.misses || sw.longest >= just.longest) return;
      ideas.push({stop: s, recv: recv, ids: ids, after: sw, just: just});
    });
  });
  ideas.sort(function(a, b){
    return dispatchKeyLess([a.after.misses, a.after.longest, a.after.total - a.just.total], [b.after.misses, b.after.longest, b.after.total - b.just.total]) ? -1 : 1;
  });
  return ideas.slice(0, 3);
}
function dispatchSwapIdeasHtml(ideas, toName){
  if(!ideas.length) return '';
  var opt = 'display:flex;align-items:center;gap:10px;margin-top:7px;padding:8px 11px;border-radius:10px;cursor:pointer;font-size:12.5px;';
  function onPick(label){ return ' onchange="this.closest(\'#dispatch-confirm\').querySelector(\'button[data-x=&quot;1&quot;]\').textContent=\''+label+'\'"'; }
  var h = '<div style="margin-top:14px;font-size:13px;font-weight:800">Switch something back?'
    + ' <span style="font-size:11.5px;font-weight:500;color:var(--muted)">Best first. Kevin-only bins and promised times are checked.</span></div>';
  ideas.forEach(function(d, i){
    var r = dispatchCrewById(d.recv), s = d.stop;
    var lens = d.ids.map(function(id){ var c = dispatchCrewById(id); return (c ? escHtml(c.name) : '?')+' '+dispatchFmtTotal(d.after.lens[id]); }).join(' &middot; ');
    var diff = d.after.total - d.just.total;
    var drive = diff < -2 ? dispatchFmtTotal(-diff)+' less driving' : diff > 2 ? dispatchFmtTotal(diff)+' more driving' : 'same driving';
    h += '<label style="'+opt+'border:'+(i === 0 ? '2px solid var(--accent)' : '1px solid var(--border)')+'">'
      + '<input type="radio" name="dispatch-swap" value="'+i+'"'+(i === 0 ? ' checked' : '')+onPick('Move and swap')+'>'
      + dispatchSizeTag(s)
      + '<span style="flex:1;min-width:0">'+escHtml(toName)+'&rsquo;s <b>'+escHtml(s.city || s.name || '#'+s.id)+' '+(s._isPickup ? 'pickup' : 'drop')+'</b> goes to '+(r ? escHtml(r.name) : '?')
      + '<br><span style="font-size:11.5px;color:var(--muted)">'+lens+' &middot; '+drive+'</span></span>'
      + (i === 0 ? '<span style="font-size:10.5px;font-weight:700;padding:2px 7px;border-radius:6px;background:rgba(34,197,94,.14);color:var(--accent);white-space:nowrap">Best swap</span>' : '')
      + '</label>';
  });
  h += '<label style="'+opt+'border:1px solid var(--border)"><input type="radio" name="dispatch-swap" value=""'+onPick('Just move it')+'>'
    + '<span style="flex:1">Just move it, no swap<br><span style="font-size:11.5px;color:var(--muted)">'+escHtml(toName)+' ends up with a '+dispatchFmtTotal(ideas[0].just.lens[ideas[0].ids[0]])+' day</span></span></label>';
  return h;
}
// While plans are on screen a move changes the plan being looked at (Jake
// 2026-12-10: moves used to be refused then, which read as "won't work"). Nothing
// is saved until Use Plan; the plan's card is marked as edited.
async function dispatchAssignJob(jobId, crewId, leg){
  crewId = crewId || '';
  var plan = _dispatchPreview ? dispatchChosenPlan() : null;
  var job = _dispatchJobsCache.find(function(j){return j.id===jobId;});
  var fromId = job ? (plan ? dispatchProposedCrewId(job) : ((leg === 'pickup' ? job.pickupCrewId : job.dropoffCrewId) || '')) : '';
  if(job && fromId === crewId){ _dispatchMenu = null; renderDispatch(); return; }
  if(job){
    var to = dispatchCrewById(crewId), from = dispatchCrewById(fromId);
    var legTxt = leg === 'pickup' ? 'pickup' : 'drop';
    var inPlan = plan ? ' in Plan '+plan.key : '';
    var title = !to ? 'Take this '+legTxt+' off '+escHtml(from ? from.name : '')+inPlan+'?'
              : !from ? 'Give this '+legTxt+' to '+escHtml(to.name)+inPlan+'?'
              : 'Move this '+legTxt+' to '+escHtml(to.name)+inPlan+'?';
    var ideas = dispatchSwapIdeas(job, fromId, crewId);
    var ok = await dispatchConfirm({title:title,
      sub:dispatchStopSub(job) + (plan ? '<br><b>Nothing saves until you press Use Plan '+plan.key+'.</b>' : ''),
      body:dispatchMoveSummaryHtml(job, fromId, crewId) + (to ? dispatchSwapIdeasHtml(ideas, to.name) : ''),
      ok: ideas.length ? 'Move and swap' : !to ? 'Take it off' : (from ? 'Move to ' : 'Give to ')+escHtml(to.name),
      cancel: from ? 'Keep it on '+escHtml(from.name) : 'Leave it'});
    if(!ok){ _dispatchMenu = null; renderDispatch(); return; }
    // The box keeps its contents after it closes, so the choice can be read here.
    var picked = document.querySelector('#dispatch-confirm input[name="dispatch-swap"]:checked');
    var swap = picked && picked.value !== '' ? ideas[+picked.value] : null;
    if(plan){
      _dispatchMenu = null;
      dispatchEditPlan(job, crewId, swap);
      return;
    }
    if(swap){
      _dispatchMenu = null;
      var s = swap.stop, sLeg = s._isPickup ? 'pickup' : 'dropoff';
      await dispatchApplyPlan([{jobId: job.id, leg: leg === 'pickup' ? 'pickup' : 'dropoff', crewId: crewId},
                               {jobId: s.id, leg: sLeg, crewId: swap.recv}]);
      if(leg === 'pickup') job.pickupCrewId = crewId; else job.dropoffCrewId = crewId;
      if(sLeg === 'pickup') s.pickupCrewId = swap.recv; else s.dropoffCrewId = swap.recv;
      toast('Moved, and '+(s.city || 'the other stop')+' went to '+escHtml(dispatchCrewById(swap.recv).name)+'. Undo puts both back.');
      renderDispatch();
      return;
    }
  }
  _dispatchMenu = null; // close any open Assign/Move menu on assignment
  var col = leg === 'pickup' ? 'pickup_crew_id' : 'dropoff_crew_id';
  var update = {}; update[col] = crewId || null;
  var local = job;
  if(local){
    if(leg === 'pickup') local.pickupCrewId = crewId || null;
    else local.dropoffCrewId = crewId || null;
    // Keep assigned_crew_ids in sync (union of per-leg) so the dashboard / job detail / leaderboard see the assignment.
    var u = [];
    if(local.dropoffCrewId) u.push(local.dropoffCrewId);
    if(local.pickupCrewId && u.indexOf(local.pickupCrewId) < 0) u.push(local.pickupCrewId);
    update.assigned_crew_ids = u;
    local.assignedCrewIds = u;
  }
  var r = await db.from('jobs').update(update).eq('job_id', jobId);
  if(r.error){ toast('Assign error: '+r.error.message); return; }
  if(typeof refreshDashJobs==='function') refreshDashJobs();
  if(typeof renderLiveJobs==='function') renderLiveJobs();
  renderDispatch();
}
// ─── Balancing: plan, apply, preview ───
// The planner is pure — it works out who would get what and writes nothing.
// Auto-assign and Replan put several plans on screen; one is saved only when a
// person picks it and presses Use (see "Plans to choose from").
var _dispatchPreview = null; // {date, mode, options:[{key,name,sub,plan,stats}], note, chosen, byJob:{jobId:{leg,crewId}}}

// What the plan proposes for a job — its real driver when the plan doesn't touch it.
function dispatchProposedCrewId(j){
  var pv = _dispatchPreview && _dispatchPreview.byJob[j.id];
  if(pv) return pv.crewId;
  return j._isPickup ? (j.pickupCrewId||'') : (j.dropoffCrewId||'');
}
// Appointment-aware balancing. Timed units place first (earliest appointment
// first), the rest longest-first (opt.order changes that order). Each unit tries
// every driver in `working` and lands where it causes no new missed appointments,
// then, past opt.cap minutes, only where no run would go over it, then by the goal:
//   'even' — the shortest run once it is on (runs come out about the same length)
//   'lean' — the fewest minutes added to the day, so stops chain onto whoever is
//            already nearby
//   'area' — the driver whose side of the yard the stop is on (dispatchPlanAreas)
//   'keep' — the driver already on the stop
// Colliding timed drops spread across drivers, and waiting for an appointment
// or for 10 AM counts against a lane like the real clock does.
var DISPATCH_DAY_MINS = 480;   // the 8-hour day every load bar measures against
// True when score a beats score b, comparing the first place they differ.
function dispatchKeyLess(a, b){
  for(var i = 0; i < a.length; i++){ if(a[i] !== b[i]) return a[i] < b[i]; }
  return false;
}
function dispatchPlanBalance(mode, goal, working, opt){
  opt = opt || {};
  if(!working.length) return {error:'Pick at least one driver first.'};
  function legAssigned(j){ return j._isPickup ? (j.pickupCrewId||'') : (j.dropoffCrewId||''); }
  var partner = dispatchFindSwaps(_dispatchJobsCache);
  var _stacks = dispatchFindStacks(_dispatchJobsCache, partner);
  Object.keys(_stacks).forEach(function(id){ partner[id] = _stacks[id]; });
  var seen = {};
  var units = [];
  _dispatchJobsCache.forEach(function(j){
    if(seen[j.id]) return;
    var pId = partner[j.id];
    var p = pId ? _dispatchJobsCache.find(function(jj){return jj.id===pId;}) : null;
    var us = p ? [j, p] : [j];
    us.forEach(function(x){ seen[x.id] = true; });
    var appts = us.map(dispatchApptOf).filter(function(t){ return t != null; });
    units.push({jobs: us,
                total: us.reduce(function(s,x){ return s+(x._estMinutes||0); },0),
                appt: appts.length ? Math.min.apply(null, appts) : null,
                needsBig: us.some(dispatchNeedsBigTruck)});
  });
  var lanes = {}; working.forEach(function(id){ lanes[id] = []; });
  var unitsToAssign;
  if(mode === 'all'){
    unitsToAssign = units;
  } else {
    // Fill only: keep existing assignments — they seed each lane's simulated day
    _dispatchJobsCache.forEach(function(j){ var c = legAssigned(j); if(c && lanes[c]) lanes[c].push(j); });
    unitsToAssign = units.filter(function(u){ return u.jobs.every(function(j){ return !legAssigned(j); }); });
    if(!unitsToAssign.length) return {error:'All jobs are already assigned — nothing to fill.'};
  }
  // Runs no longer share a start, so they are compared on length, never on the
  // clock: a driver anchored to an early promise would otherwise look free all
  // afternoon simply for having left first.
  var base = {};
  working.forEach(function(id){ base[id] = dispatchSimulateLane(lanes[id]); });
  function runLength(sim){ return sim.endMins - sim.startMins; }
  unitsToAssign.sort(function(a,b){
    if(a.appt != null || b.appt != null){
      if(a.appt == null) return 1;
      if(b.appt == null) return -1;
      return a.appt - b.appt;
    }
    return b.total - a.total;
  });
  if(opt.order != null) unitsToAssign = dispatchReorderUnits(unitsToAssign, opt.order);
  var area = goal === 'area' ? dispatchPlanAreas(unitsToAssign, working, mode === 'all' ? null : lanes) : null;
  var assignments = [], flagged = [];
  var bigId = dispatchBigTruckDriverId();
  var bigWorking = !!bigId && working.indexOf(bigId) >= 0;
  function give(u, id){
    var sim = dispatchSimulateLane(lanes[id].concat(u.jobs));
    lanes[id] = lanes[id].concat(u.jobs);
    base[id] = sim;
    u.jobs.forEach(function(j){
      assignments.push({jobId: j.id, crewId: id, leg: j._isPickup ? 'pickup' : 'dropoff'});
    });
  }
  unitsToAssign.forEach(function(u){
    // A loaded 4 or 7 yard can only leave on the big truck, so those pickups are
    // Kevin's whether or not it balances the day. When he isn't out, leave the stop
    // unassigned and visible rather than quietly routing it to a truck that can't
    // lift it — but never overwrite a driver a person picked on purpose.
    if(u.needsBig){
      if(bigWorking){ give(u, bigId); return; }
      var stuck = u.jobs.filter(dispatchNeedsBigTruck);
      if(!stuck.some(function(j){ return legAssigned(j); })) stuck.forEach(function(j){ flagged.push(j); });
      // Only the pickup is blocked. Anything paired with it — the fresh bin going
      // out, say — can still be run by someone else today, so split the unit rather
      // than stranding the half that is perfectly doable. The leftover leg keeps the
      // paired estimate, which is a shade optimistic once it travels alone.
      var rest = u.jobs.filter(function(j){ return !dispatchNeedsBigTruck(j); });
      if(!rest.length) return;
      u = {jobs: rest, appt: u.appt,
           total: rest.reduce(function(s,x){ return s+(x._estMinutes||0); }, 0)};
    }
    var best = null, bestKey = null;
    working.forEach(function(id){
      var sim = dispatchSimulateLane(lanes[id].concat(u.jobs));
      var len = runLength(sim);
      var miss = sim.misses - base[id].misses;
      var over = opt.cap != null && len > opt.cap ? 1 : 0;
      var home = goal === 'area' ? area.of[u.jobs[0].id] : goal === 'keep' ? legAssigned(u.jobs[0]) : '';
      var key = goal === 'lean' ? [miss, over, len - runLength(base[id])]
              : goal === 'area' || goal === 'keep' ? [miss, over, home && home !== id ? 1 : 0, len]
              : [miss, len];
      if(best === null || dispatchKeyLess(key, bestKey)){ best = id; bestKey = key; }
    });
    give(u, best);
  });
  return {assignments: assignments, working: working, flagged: flagged, areaNames: area ? area.names : null};
}
// Same promised-time units first; the rest in another order, so the even key
// settles on another split. 'short' = shortest first, 'angle' = round the yard,
// a number = a fixed shuffle (the same every time, so a plan never changes under you).
function dispatchReorderUnits(units, order){
  var timed = units.filter(function(u){ return u.appt != null; });
  var rest = units.filter(function(u){ return u.appt == null; });
  if(order === 'short') rest.sort(function(a,b){ return a.total - b.total; });
  else if(order === 'angle') rest.sort(function(a,b){ var x = dispatchUnitAngle(a), y = dispatchUnitAngle(b); return (x == null ? 999 : x) - (y == null ? 999 : y); });
  else {
    var seed = order * 7919;
    for(var i = rest.length - 1; i > 0; i--){
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      var k = seed % (i + 1), t = rest[i]; rest[i] = rest[k]; rest[k] = t;
    }
  }
  return timed.concat(rest);
}
// Direction of a stop from the yard in degrees: 0 east, 90 north. null without a coordinate.
function dispatchUnitAngle(u){
  for(var i = 0; i < u.jobs.length; i++){
    var c = dispatchJobCoord(u.jobs[i]);
    if(c) return (Math.atan2(c.lat - YARD_LATLNG.lat, (c.lng - YARD_LATLNG.lng) * Math.cos(YARD_LATLNG.lat * Math.PI / 180)) * 180 / Math.PI + 360) % 360;
  }
  return null;
}
function dispatchCompass(a){ return ['east','north-east','north','north-west','west','south-west','south','south-east'][Math.round(a / 45) % 8]; }
function dispatchMeanAngle(list){
  if(!list.length) return null;
  var x = 0, y = 0;
  list.forEach(function(a){ x += Math.cos(a * Math.PI / 180); y += Math.sin(a * Math.PI / 180); });
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
function dispatchAngleGap(a, b){ var d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; }
// The 'area' plan: cuts the stops round the yard into one slice per driver, each
// about the same minutes, starting at the widest empty gap so no cluster is split.
// A driver who already holds stops (fill mode), and Kevin with the big-truck stops,
// gets the slice nearest those. Returns {of: {jobId: driverId}, names: {driverId: 'north'}}.
function dispatchPlanAreas(units, working, seeded){
  var pts = units.map(function(u){ return {u: u, a: dispatchUnitAngle(u)}; })
                 .filter(function(x){ return x.a != null; })
                 .sort(function(p, q){ return p.a - q.a; });
  var out = {of: {}, names: {}};
  if(!pts.length) return out;
  var gi = 0, gw = -1;
  pts.forEach(function(p, i){
    var nx = pts[(i + 1) % pts.length];
    var gap = pts.length === 1 ? 360 : (nx.a - p.a + 360) % 360;
    if(gap > gw){ gw = gap; gi = (i + 1) % pts.length; }
  });
  pts = pts.slice(gi).concat(pts.slice(0, gi));
  var K = working.length, total = 0;
  pts.forEach(function(p){ total += p.u.total; });
  var per = total / K, cum = 0, sectors = [];
  for(var k = 0; k < K; k++) sectors.push([]);
  pts.forEach(function(p){
    sectors[Math.min(K - 1, Math.floor((cum + p.u.total / 2) / per))].push(p);
    cum += p.u.total;
  });
  var sMean = sectors.map(function(sec){ return dispatchMeanAngle(sec.map(function(p){ return p.a; })); });
  var bigId = dispatchBigTruckDriverId();
  var home = {};
  working.forEach(function(id){
    var angs = [];
    if(seeded) seeded[id].forEach(function(j){ var a = dispatchUnitAngle({jobs: [j]}); if(a != null) angs.push(a); });
    if(id === bigId) pts.forEach(function(p){ if(p.u.needsBig) angs.push(p.a); });
    home[id] = dispatchMeanAngle(angs);
  });
  var pairs = [];
  working.forEach(function(id){
    sectors.forEach(function(sec, k){ if(home[id] != null && sMean[k] != null) pairs.push({id: id, k: k, d: dispatchAngleGap(home[id], sMean[k])}); });
  });
  pairs.sort(function(p, q){ return p.d - q.d; });
  var byDriver = {}, taken = {};
  pairs.forEach(function(p){ if(byDriver[p.id] == null && !taken[p.k]){ byDriver[p.id] = p.k; taken[p.k] = true; } });
  var free = sectors.map(function(_, k){ return k; }).filter(function(k){ return !taken[k]; });
  working.forEach(function(id){ if(byDriver[id] == null) byDriver[id] = free.shift(); });
  working.forEach(function(id){
    var k = byDriver[id];
    if(k == null || !sectors[k].length) return;
    out.names[id] = dispatchCompass(sMean[k]);
    sectors[k].forEach(function(p){ p.u.jobs.forEach(function(j){ out.of[j.id] = id; }); });
  });
  return out;
}
// Writes a plan to the database. Per-job aggregated update covers swap pairs that touch both legs.
async function dispatchApplyPlan(assignments){
  var perJob = {};
  assignments.forEach(function(a){
    if(!perJob[a.jobId]) perJob[a.jobId] = {};
    perJob[a.jobId][a.leg === 'pickup' ? 'pickup_crew_id' : 'dropoff_crew_id'] = a.crewId || null;
  });
  for(var jid in perJob){
    var u2 = perJob[jid];
    var local = _dispatchJobsCache.find(function(j){return String(j.id)===String(jid);});
    var dropC = (u2.dropoff_crew_id !== undefined) ? u2.dropoff_crew_id : (local ? local.dropoffCrewId : null);
    var pickC = (u2.pickup_crew_id  !== undefined) ? u2.pickup_crew_id  : (local ? local.pickupCrewId  : null);
    var union = [];
    if(dropC) union.push(dropC);
    if(pickC && union.indexOf(pickC) < 0) union.push(pickC);
    u2.assigned_crew_ids = union;
    await db.from('jobs').update(u2).eq('job_id', jid);
  }
  if(typeof refreshDashJobs==='function') refreshDashJobs();
  if(typeof renderLiveJobs==='function') renderLiveJobs();
}
// ─── Undo the last driver change ───
// Every driver change is written to the job history by the database itself (the
// log_job_changes trigger, migration 20260904_log_crew_assignments), so a plan that
// landed wrong is reverted from the log instead of rebuilt from GPS. "Last change"
// is one action: the newest driver row on this day's bin jobs, plus the rows the same
// person wrote just before it, each within DISPATCH_UNDO_GAP_MS of the next. A plan
// or a swap is several single-job writes a fraction of a second apart, so they go
// back together; a move made 25 seconds later is its own action (Jake 2026-12-10:
// a two-minute window had undone an earlier move along with the last one).
// The undo is itself logged, so it can be undone again.
var DISPATCH_UNDO_GAP_MS = 5*1000;
var DISPATCH_DRIVER_FIELDS = {'Drop-off Driver':'dropoff_crew_id', 'Pickup Driver':'pickup_crew_id'};
async function dispatchUndoLastChange(){
  if(_dispatchPreview){ toast('Use or throw away the plans on screen first.'); return; }
  var ids = _dispatchJobsCache.map(function(j){ return j.id; });
  if(!ids.length){ toast('Nothing on this day to undo.'); return; }
  var r = await db.from('job_changes').select('job_id,field_name,old_value,changed_by,changed_at')
    .in('job_id', ids).in('field_name', Object.keys(DISPATCH_DRIVER_FIELDS))
    .order('changed_at', {ascending:false}).limit(400);
  if(r.error){ toast('Could not read the job history: '+r.error.message, 'error'); return; }
  var rows = r.data || [];
  if(!rows.length){ toast('No driver changes in the history for this day yet.'); return; }
  var newest = rows[0];
  var batch = [newest];
  for(var b = 1; b < rows.length; b++){
    var prev = batch[batch.length - 1];
    if(rows[b].changed_by !== newest.changed_by) break;
    if(new Date(prev.changed_at).getTime() - new Date(rows[b].changed_at).getTime() > DISPATCH_UNDO_GAP_MS) break;
    batch.push(rows[b]);
  }
  // Oldest first, first write wins: if a leg moved A -> B -> C inside the batch it goes back to A.
  var perJob = {}, lines = [];
  batch.slice().reverse().forEach(function(c){
    var col = DISPATCH_DRIVER_FIELDS[c.field_name];
    if(!perJob[c.job_id]) perJob[c.job_id] = {};
    if(col in perJob[c.job_id]) return;
    perJob[c.job_id][col] = c.old_value;
    var j = _dispatchJobsCache.find(function(x){ return String(x.id) === String(c.job_id); });
    lines.push('<div style="display:flex;align-items:center;gap:8px;padding:4px 0;font-size:12.5px;border-bottom:1px dashed var(--border)">'+(j ? dispatchSizeTag(j) : '')
      + '<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+(j ? escHtml(j.name||j.city||'') : '#'+c.job_id)+' &middot; '+(col === 'pickup_crew_id' ? 'pickup' : 'drop')+'</span>'
      + '<span style="font-size:11px;color:var(--muted);white-space:nowrap">back to <b style="color:var(--text)">'+(c.old_value ? escHtml(c.old_value) : 'unassigned')+'</b></span></div>');
  });
  // The log holds names; the job holds ids. teamRoster is the whole roster, removed
  // people included, so a driver who has since left still maps back.
  var idByName = {};
  teamRoster.forEach(function(c){ idByName[c.name] = c.id; });
  var legs = 0, jobIds = Object.keys(perJob);
  for(var i = 0; i < jobIds.length; i++){
    var u = perJob[jobIds[i]];
    for(var col in u){
      legs++;
      if(u[col] === null){ continue; }
      if(!idByName[u[col]]){ toast('Cannot undo: "'+u[col]+'" is not on the roster.', 'error'); return; }
      u[col] = idByName[u[col]];
    }
  }
  var when = new Date(newest.changed_at).toLocaleTimeString('en-CA', {hour:'numeric', minute:'2-digit'});
  var who = (newest.changed_by || 'system').split('@')[0];
  var ok = await dispatchConfirm({title:'Undo '+escHtml(who)+"'s change from "+when+'?',
    sub: legs+' leg'+(legs===1?'':'s')+' on '+jobIds.length+' job'+(jobIds.length===1?'':'s')+' go back to the driver they had before.',
    body: lines.join(''), ok:'Undo it', cancel:'Leave it'});
  if(!ok) return;
  // Only the two leg columns are written; the database keeps assigned_crew_ids in
  // step (sync_bin_assigned_crew_ids) and logs the change (log_job_changes).
  for(var k = 0; k < jobIds.length; k++){
    var w = await db.from('jobs').update(perJob[jobIds[k]]).eq('job_id', jobIds[k]);
    if(w.error){ toast('Undo stopped at job '+jobIds[k]+': '+w.error.message, 'error'); break; }
  }
  if(typeof refreshDashJobs==='function') refreshDashJobs();
  if(typeof renderLiveJobs==='function') renderLiveJobs();
  renderDispatch();
  toast('Put '+legs+' leg'+(legs===1?'':'s')+' back.');
}
// ─── Even-day plans to choose from (Jake, 2026-12-10) ───
// "Make like at least 3 even day options, and then we can pick." Make plans builds
// 3 to 5 even days at once and puts them side by side, Plan A (the most even) drawn
// in. No plan misses a promised time Plan A makes or strands more Kevin-only bins.
// First choice are plans whose longest run, and gap between longest and shortest
// run, are each within DISPATCH_EVEN_SLACK of Plan A's, each even in its own way
// (the recipes below). When too few are, the next most even different plans fill
// the count; every card shows its own gap. A plan that comes out the same as one
// already on screen is never shown twice, so a quiet day can have fewer different
// plans than were asked for; the banner says so.
var DISPATCH_EVEN_SLACK = 30;
var DISPATCH_PLAN_RECIPES = [
  {goal:'even', tag:'Most even',          sub:'runs closest in length'},
  {goal:'lean', tag:'Least driving',      sub:'fewest truck hours, still even'},
  {goal:'area', tag:'By area',            sub:'each driver keeps to one side'},
  {goal:'keep', tag:'Fewest changes',     sub:'keeps today’s drivers where it can', wholeDay:true},
  {goal:'even', order:'short', tag:'Another even split', sub:'as even, other stops swapped'},
  {goal:'even', order:'angle', tag:'Another even split', sub:'as even, other stops swapped'},
  {goal:'even', order:1, tag:'Another even split', sub:'as even, other stops swapped'},
  {goal:'even', order:2, tag:'Another even split', sub:'as even, other stops swapped'},
  {goal:'even', order:3, tag:'Another even split', sub:'as even, other stops swapped'},
  {goal:'even', order:4, tag:'Another even split', sub:'as even, other stops swapped'},
  {goal:'even', order:5, tag:'Another even split', sub:'as even, other stops swapped'},
  {goal:'even', order:6, tag:'Another even split', sub:'as even, other stops swapped'},
  {goal:'even', order:7, tag:'Another even split', sub:'as even, other stops swapped'},
  {goal:'even', order:8, tag:'Another even split', sub:'as even, other stops swapped'}
];
// Who each leg goes to under a plan: its real driver when the plan leaves it alone.
function dispatchPlanProposed(plan){
  var proposed = {};
  plan.assignments.forEach(function(a){ proposed[String(a.jobId)] = a.crewId || ''; });
  var out = {};
  _dispatchJobsCache.forEach(function(j){
    var cur = (j._isPickup ? j.pickupCrewId : j.dropoffCrewId) || '';
    out[String(j.id)] = proposed.hasOwnProperty(String(j.id)) ? proposed[String(j.id)] : cur;
  });
  return out;
}
function dispatchPlanStats(plan){
  var prop = dispatchPlanProposed(plan);
  var by = {}, moved = 0;
  _dispatchJobsCache.forEach(function(j){
    var cur = (j._isPickup ? j.pickupCrewId : j.dropoffCrewId) || '';
    var n = prop[String(j.id)];
    if(n !== cur) moved++;
    if(n) (by[n] = by[n] || []).push(j);
  });
  var s = {trucks: 0, longest: 0, shortest: null, total: 0, doneBy: 0, misses: 0, earlyPicks: 0, moved: moved, lanes: []};
  (plan.working || Object.keys(by)).forEach(function(id){
    if(!by[id]) return;
    var sim = dispatchSimulateLane(by[id]), len = sim.endMins - sim.startMins;
    s.trucks++; s.total += len; s.longest = Math.max(s.longest, len);
    s.shortest = s.shortest == null ? len : Math.min(s.shortest, len);
    s.doneBy = Math.max(s.doneBy, sim.endMins);
    s.misses += sim.misses; s.earlyPicks += sim.earlyPicks;
    s.lanes.push({id: id, len: len, stops: by[id].length});
  });
  return s;
}
// Builds every recipe, makes the most even result Plan A (the plain even recipe is
// not always it: a different order can come out more even), then adds the others in
// recipe order, each only if it is still even next to Plan A and not a copy.
function dispatchPlanOptions(mode, count){
  var working = dispatchGetWorkingIds();
  var cands = [];
  for(var i = 0; i < DISPATCH_PLAN_RECIPES.length; i++){
    var r = DISPATCH_PLAN_RECIPES[i];
    if(r.wholeDay && mode !== 'all') continue;
    var plan = dispatchPlanBalance(mode, r.goal, working, {order: r.order});
    if(plan.error) return {error: plan.error};
    cands.push({r: r, plan: plan, stats: dispatchPlanStats(plan)});
  }
  function evenKey(c){ return [c.stats.misses, c.plan.flagged.length, c.stats.longest, c.stats.longest - c.stats.shortest, c.stats.total]; }
  var best = cands[0];
  cands.forEach(function(c){ if(dispatchKeyLess(evenKey(c), evenKey(best))) best = c; });
  // The recipes with a goal of their own are built again with the cap from Plan A, so
  // they stay even while they chase driving, areas or keeping drivers.
  var cap = best.stats.longest + DISPATCH_EVEN_SLACK;
  var maxGap = (best.stats.longest - best.stats.shortest) + DISPATCH_EVEN_SLACK;
  cands.forEach(function(c){
    if(c === best || c.r.goal === 'even') return;
    c.plan = dispatchPlanBalance(mode, c.r.goal, working, {cap: cap, order: c.r.order});
    c.stats = dispatchPlanStats(c.plan);
  });
  // A rebuilt plan can come out more even still; Plan A is always the most even on screen.
  cands.forEach(function(c){ if(dispatchKeyLess(evenKey(c), evenKey(best))) best = c; });
  cap = best.stats.longest + DISPATCH_EVEN_SLACK;
  maxGap = (best.stats.longest - best.stats.shortest) + DISPATCH_EVEN_SLACK;
  function fair(c){ return c.stats.misses <= best.stats.misses && c.plan.flagged.length <= best.plan.flagged.length; }
  function close(c){ return c.stats.longest <= cap && c.stats.longest - c.stats.shortest <= maxGap; }
  var rest = cands.filter(function(c){ return c !== best && fair(c); });
  // Close ones with a strength of their own first, so even 3 plans show some variety.
  var order = [best].concat(rest.filter(function(c){ return close(c) && c.r.goal !== 'even'; }),
    rest.filter(function(c){ return close(c) && c.r.goal === 'even'; }),
    rest.filter(function(c){ return !close(c); }).sort(function(a, b){ return dispatchKeyLess(evenKey(a), evenKey(b)) ? -1 : 1; }));
  var opts = [], seen = {}, firstProp = null;
  order.forEach(function(c){
    if(opts.length >= count) return;
    var st = c.stats;
    var prop = dispatchPlanProposed(c.plan);
    var print = Object.keys(prop).sort().map(function(k){ return k+'='+prop[k]; }).join('|');
    if(seen[print]) return;
    seen[print] = true;
    if(!firstProp) firstProp = prop;
    st.differ = Object.keys(prop).filter(function(k){ return prop[k] !== firstProp[k]; }).length;
    var tag = c === best ? DISPATCH_PLAN_RECIPES[0].tag : c.r.goal === 'even' ? 'Another even split' : c.r.tag;
    var sub = c === best ? DISPATCH_PLAN_RECIPES[0].sub
            : c.r.goal === 'even' ? (close(c) ? 'as even, other stops swapped' : 'a little less even, other stops')
            : c.r.sub + (close(c) ? '' : ', a little less even');
    opts.push({key: String.fromCharCode(65 + opts.length), tag: tag, sub: sub, plan: c.plan, stats: st});
  });
  var note = opts.length < count
    ? 'Only '+opts.length+' different even day'+(opts.length===1?'':'s')+' fit today'+(mode === 'fill' ? ' with what is already set by hand. Try Whole day for more.' : '.')
    : '';
  return {options: opts, note: note};
}
function dispatchPlanCount(){
  var n = parseInt(localStorage.getItem('dispatch_plan_count'), 10);
  return n >= 3 && n <= 5 ? n : 3;
}
// Make plans: the stops with no driver yet when there are any, otherwise the whole day.
function dispatchMakePlans(){
  if(_dispatchPreview){ toast('Use or throw away the plans on screen first.'); return; }
  var anyOpen = _dispatchJobsCache.some(function(j){ return !(j._isPickup ? j.pickupCrewId : j.dropoffCrewId); });
  dispatchBuildPlans(anyOpen ? 'fill' : 'all', dispatchPlanCount());
}
function dispatchBuildPlans(mode, count){
  var r = dispatchPlanOptions(mode, count);
  if(r.error){ toast(r.error); return false; }
  _dispatchPreview = {date:_dispatchDate, mode:mode, count:count, options:r.options, note:r.note, chosen:null, byJob:{}};
  dispatchChoosePlan('A');
  return true;
}
function dispatchPlansSetCount(n){
  localStorage.setItem('dispatch_plan_count', String(n));
  var p = _dispatchPreview;
  if(p && p.count !== n) dispatchRebuildPlans(p.mode, n);
}
function dispatchPlansSetMode(mode){
  var p = _dispatchPreview;
  if(p && p.mode !== mode) dispatchRebuildPlans(mode, p.count);
}
function dispatchRebuildPlans(mode, count){
  var old = _dispatchPreview;
  _dispatchPreview = null;
  if(!dispatchBuildPlans(mode, count)){ _dispatchPreview = old; renderDispatch(); }
}
function dispatchChosenPlan(){
  var p = _dispatchPreview;
  return p.options.find(function(o){ return o.key === p.chosen; });
}
function dispatchChoosePlan(key){
  var p = _dispatchPreview;
  if(!p) return;
  p.chosen = key;
  var o = dispatchChosenPlan(), byJob = {};
  o.plan.assignments.forEach(function(a){ byJob[a.jobId] = {leg:a.leg, crewId:a.crewId || ''}; });
  p.byJob = byJob;
  if(o.plan.flagged.length) toast(dispatchBigTruckNote(o.plan.flagged).trim());
  renderDispatch();
}
// A hand move made while a plan is on screen: it goes into that plan only.
function dispatchEditPlan(job, crewId, swap){
  var p = _dispatchPreview, o = dispatchChosenPlan();
  function setLeg(j, id){
    var leg = j._isPickup ? 'pickup' : 'dropoff';
    o.plan.assignments = o.plan.assignments.filter(function(a){ return !(String(a.jobId) === String(j.id) && a.leg === leg); });
    o.plan.assignments.push({jobId: j.id, crewId: id || null, leg: leg});
    o.plan.flagged = o.plan.flagged.filter(function(f){ return f !== j; });
  }
  setLeg(job, crewId);
  if(swap) setLeg(swap.stop, swap.recv);
  o.edited = true;
  var firstProp = dispatchPlanProposed(p.options[0].plan);
  p.options.forEach(function(x){
    x.stats = dispatchPlanStats(x.plan);
    var prop = dispatchPlanProposed(x.plan);
    x.stats.differ = Object.keys(prop).filter(function(k){ return prop[k] !== firstProp[k]; }).length;
  });
  var byJob = {};
  o.plan.assignments.forEach(function(a){ byJob[a.jobId] = {leg:a.leg, crewId:a.crewId || ''}; });
  p.byJob = byJob;
  toast('Plan '+o.key+' changed'+(swap ? ', with the swap' : '')+'. Nothing is saved until you press Use Plan '+o.key+'.');
  renderDispatch();
}
async function dispatchApplyPreview(){
  var p = _dispatchPreview;
  if(!p) return;
  var o = dispatchChosenPlan(), list = dispatchPlanListHtml(o.plan.assignments);
  var ok = await dispatchConfirm({title:'Use Plan '+o.key+' ('+o.tag+')?',
    sub: list.moved+' stop'+(list.moved===1?'':'s')+' change hands. Undo puts them back.',
    body: list.html, ok:'Use Plan '+o.key, cancel:'Not yet'});
  if(!ok) return;
  _dispatchPreview = null;
  await dispatchApplyPlan(o.plan.assignments);
  toast('Using Plan '+o.key+': '+list.moved+' stop'+(list.moved===1?'':'s')+' changed hands.'+dispatchBigTruckNote(o.plan.flagged));
  renderDispatch();
}
function dispatchDiscardPreview(){
  _dispatchPreview = null;
  renderDispatch();
}
// Spells out any 4/7 yard pickups the balancer deliberately refused to place, so a
// short assignment count never reads as "nothing left to do".
function dispatchBigTruckNote(flagged){
  if(!flagged || !flagged.length) return '';
  return ' '+flagged.length+' pickup'+(flagged.length>1?'s':'')+' left for you — only '+
         DISPATCH_BIG_TRUCK_DRIVER+' can haul a 4 or 7 yard away, and he is not working today.';
}
function dispatchChipHtml(onclick, label, on){
  return '<button onclick="'+onclick+'" aria-pressed="'+on+'" style="font-family:inherit;font-size:12px;font-weight:700;cursor:pointer;padding:5px 11px;border-radius:8px;'
    + (on ? 'background:rgba(34,197,94,.12);border:2px solid var(--accent);color:var(--accent)' : 'background:var(--surface2);border:1px solid var(--border);color:var(--text)')+'">'+label+'</button>';
}
// One card per plan; clicking one draws it on the board.
function dispatchPlanCardsHtml(){
  var p = _dispatchPreview;
  return '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;margin-top:10px">' + p.options.map(function(o){
    var s = o.stats, on = o.key === p.chosen;
    var areas = o.plan.areaNames || {};
    var rows = s.lanes.map(function(l){
      var c = dispatchCrewById(l.id), col = c ? (c.color || crewAvatarColor(c.id)) : '#868e96';
      return '<div style="display:flex;align-items:center;gap:6px;font-size:11.5px">'
        + '<span style="width:52px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+(c ? escHtml(c.name) : '?')+'</span>'
        + '<span style="flex:1;height:7px;border-radius:4px;background:var(--border);overflow:hidden"><span style="display:block;height:100%;width:'+Math.min(100, Math.round(l.len / DISPATCH_DAY_MINS * 100))+'%;background:'+col+'"></span></span>'
        + '<span style="font-family:ui-monospace,monospace;font-size:11px;min-width:34px;text-align:right">'+dispatchFmtTotal(l.len)+'</span>'
        + (areas[l.id] ? '<span style="font-size:10.5px;color:var(--muted);min-width:34px">'+areas[l.id]+'</span>' : '')+'</div>';
    }).join('');
    return '<button onclick="dispatchChoosePlan(\''+o.key+'\')" aria-pressed="'+on+'" style="text-align:left;cursor:pointer;font-family:inherit;color:var(--text);background:'+(on?'rgba(34,197,94,.10)':'var(--surface2)')+';border:'+(on?'2px solid var(--accent)':'1px solid var(--border)')+';border-radius:12px;padding:'+(on?'9px 11px':'10px 12px')+'">'
      + '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><span style="font-size:14px;font-weight:800">Plan '+o.key+'</span>'
      + '<span style="font-size:10.5px;font-weight:700;padding:1px 7px;border-radius:6px;background:rgba(34,197,94,.14);color:var(--accent)">'+o.tag+'</span>'
      + (o.edited ? '<span style="font-size:10.5px;font-weight:700;padding:1px 7px;border-radius:6px;background:#f59e0b1f;color:#d97706">edited by you</span>' : '')
      + (on ? '<span style="font-size:10.5px;color:var(--accent);margin-left:auto">&#10003; showing</span>' : '')+'</div>'
      + '<div style="font-size:11px;color:var(--muted);margin:2px 0 7px">'+o.sub+'</div>'
      + '<div style="display:flex;flex-direction:column;gap:4px">'+rows+'</div>'
      + '<div style="font-size:11.5px;line-height:1.55;border-top:1px solid var(--border);margin-top:8px;padding-top:6px">'
      + 'Runs within '+dispatchFmtTotal(s.longest - (s.shortest || 0))+' &middot; done by '+dispatchFmtClock(s.doneBy)
      + '<br>'+dispatchFmtTotal(s.total)+' of truck time in all'
      + '<br><span style="color:'+(s.misses?'var(--bad)':'var(--muted)')+';font-weight:'+(s.misses?800:500)+'">'+(s.misses?'&#9888; misses '+s.misses+' promised time'+(s.misses===1?'':'s'):'Every promised time made')+'</span>'
      + (s.earlyPicks?'<br><span style="color:#d97706;font-weight:700">'+s.earlyPicks+' early pickup'+(s.earlyPicks===1?'':'s')+' (far town)</span>':'')
      + '<br><span style="color:var(--muted)">'+(o.key === 'A' ? s.moved+' stop'+(s.moved===1?'':'s')+' change hands' : s.differ+' stop'+(s.differ===1?'':'s')+' differ from Plan A')+'</span></div></button>';
  }).join('') + '</div>' + (p.note ? '<div style="font-size:11.5px;color:var(--muted);margin-top:6px">'+p.note+'</div>' : '');
}
// Shown while plans are up: how many, which stops, the plans, then use one or throw
// them away. `compact` (the map's side column) leaves out the stop-by-stop list.
function dispatchPreviewBannerHtml(compact){
  var p = _dispatchPreview;
  if(!p) return '';
  var lbl = 'font-size:11px;color:var(--muted);font-weight:700;margin-right:2px';
  var h = '<div style="background:var(--surface);color:var(--text);border:1px solid var(--border);border-left:4px solid #f59e0b;border-radius:14px;padding:13px 16px;'+(compact?'':'margin-bottom:14px;')+'box-shadow:0 8px 24px rgba(26,26,46,.10)">';
  h += '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">';
  h += '<div style="line-height:1.25;flex:1;min-width:180px"><div style="font-size:14px;font-weight:800;letter-spacing:-.2px">'+p.options.length+' even-day plan'+(p.options.length===1?'':'s')+' &mdash; nothing saved yet</div>';
  h += '<div style="font-size:11.5px;color:var(--muted)">Click a plan to see it'+(compact ? ' on the map, then Play the day.' : '. Every stop that would change hands is listed below.')+'</div></div>';
  h += '<div style="display:inline-flex;gap:8px">';
  h += '<button onclick="dispatchDiscardPreview()" style="background:var(--surface2);border:1px solid var(--border);color:var(--text);padding:8px 15px;border-radius:10px;font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit">Throw away</button>';
  h += '<button onclick="dispatchApplyPreview()" style="background:var(--accent);border:0;color:#fff;padding:8px 16px;border-radius:10px;font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit">Use Plan '+p.chosen+'</button>';
  h += '</div></div>';
  h += '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:10px">';
  h += '<span style="'+lbl+'">How many?</span>';
  [3,4,5].forEach(function(n){ h += dispatchChipHtml('dispatchPlansSetCount('+n+')', String(n), p.count === n); });
  h += '<span style="'+lbl+';margin-left:10px">Which stops?</span>';
  h += dispatchChipHtml("dispatchPlansSetMode('fill')", 'Only ones with no driver', p.mode === 'fill');
  h += dispatchChipHtml("dispatchPlansSetMode('all')", 'Whole day', p.mode === 'all');
  h += '</div>';
  h += dispatchPlanCardsHtml();
  if(!compact) h += dispatchPlanListHtml(dispatchChosenPlan().plan.assignments).html;
  h += '</div>';
  return h;
}
function dispatchOnDragStart(ev, jobId, leg){
  ev.dataTransfer.setData('text/plain', JSON.stringify({jobId:jobId, leg:leg}));
  ev.currentTarget.style.opacity = '0.4';
}
function dispatchOnDragEnd(ev){ ev.currentTarget.style.opacity = '1'; }
function dispatchOnDragOver(ev){ ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; }
function dispatchOnDrop(ev, crewId){
  ev.preventDefault();
  var raw = ev.dataTransfer.getData('text/plain');
  if(!raw) return;
  try {
    var data = JSON.parse(raw);
    if(data && data.jobId) dispatchAssignJob(data.jobId, crewId, data.leg);
  } catch(e){ console.error('drop parse error:', e); }
}
var _dispatchMenu = null; // open Assign/Move menu key (jobId:leg) — only one at a time
function dispatchToggleCardMenu(key){
  _dispatchMenu = (_dispatchMenu === key) ? null : key;
  renderDispatch();
}
// Tappable stop card: PICKUP/DROP pill, 🔁 combo ribbon, ~Nm, customer, and an
// Assign/Move ▾ menu whose options call the existing dispatchAssignJob. Drag-to-assign
// is preserved as a bonus.
function dispatchRenderCard(j, step){
  var isPickup = !!j._isPickup;
  var leg = isPickup ? 'pickup' : 'dropoff';
  var legLabel = isPickup ? 'PICKUP' : 'DROP';
  var legBg = isPickup ? '#0d6efd' : '#eab308';
  var comboCol = j._comboColor || 'var(--accent)';
  var working = dispatchGetWorkingIds();
  var assigned = isPickup ? (j.pickupCrewId||'') : (j.dropoffCrewId||'');
  var key = j.id + ':' + leg;
  var menuOpen = (_dispatchMenu === key);
  var opts = '';
  working.forEach(function(id){
    var c = crewMembers.find(function(cm){return cm.id===id;}); if(!c) return;
    var col = c.color || crewAvatarColor(c.id);
    opts += '<button onclick="event.stopPropagation();dispatchAssignJob(\''+j.id+'\',\''+id+'\',\''+leg+'\')" style="display:flex;width:100%;align-items:center;gap:8px;min-height:42px;padding:0 13px;border:none;border-bottom:1px solid var(--border);background:var(--surface);color:var(--text);font-size:13px;'+(assigned===id?'font-weight:800;':'font-weight:600;')+'cursor:pointer;font-family:inherit;text-align:left"><span style="width:9px;height:9px;border-radius:50%;flex:none;background:'+col+'"></span>'+escHtml(c.name)+(assigned===id?' ✓':'')+'</button>';
  });
  if(assigned) opts += '<button onclick="event.stopPropagation();dispatchAssignJob(\''+j.id+'\',\'\',\''+leg+'\')" style="display:block;width:100%;min-height:40px;padding:0 13px;border:none;background:var(--surface);font-size:13px;color:var(--muted);cursor:pointer;font-family:inherit;text-align:left">↩ Unassign</button>';
  if(!opts) opts = '<div style="padding:12px 13px;font-size:12px;color:var(--muted)">No drivers working — toggle one above.</div>';
  var menu = menuOpen ? '<div style="position:absolute;left:10px;right:10px;z-index:6;background:var(--surface);border:1px solid var(--border);border-radius:10px;box-shadow:0 12px 28px rgba(0,0,0,.18);overflow:hidden;margin-top:5px">'+opts+'</div>' : '';
  // The left edge and the faint wash say WHOSE stop this is — that's what stops the
  // board reading as one block of green. Until someone owns it, the leg colour holds
  // the edge instead. Crew colours are always hex, so the alpha suffix is safe here
  // (never append alpha to a var(--...) colour — it silently produces no colour).
  var owner = assigned ? crewMembers.find(function(cm){ return cm.id===assigned; }) : null;
  var ownerCol = owner ? (owner.color || crewAvatarColor(owner.id)) : null;
  var stripe = ownerCol || legBg;
  var cardBg = ownerCol ? ownerCol+'12' : 'var(--surface)';
  var sizeCol = binSizeColor(j.binSize), sizeTxt = binSizeLabel(j.binSize);
  var appt = dispatchApptOf(j);
  // A 4 or 7 yard can only be hauled away on the big truck. Say so on any such
  // pickup that isn't on Kevin — unassigned, or deliberately moved to someone else.
  var bigWarn = dispatchNeedsBigTruck(j) && assigned !== dispatchBigTruckDriverId();
  var clockTxt = step
    ? '<div style="display:inline-block;font-size:12px;font-weight:800;color:#15803d;background:rgba(34,197,94,.13);border-radius:6px;padding:3px 8px;margin-bottom:8px">'
        +dispatchFmtClock(step.start)+' &ndash; '+dispatchFmtClock(step.end)+'</div>'
    : '';
  return '<div draggable="true" ondragstart="dispatchOnDragStart(event,\''+j.id+'\',\''+leg+'\')" ondragend="dispatchOnDragEnd(event)" style="position:relative;background:'+cardBg+';border:1px solid var(--border);border-left:5px solid '+stripe+';border-radius:12px;padding:13px 14px;margin-bottom:10px;box-shadow:0 1px 3px rgba(0,0,0,.05);cursor:grab">'
    +'<div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-bottom:9px">'
      +'<span style="font-size:10.5px;font-weight:800;color:#fff;background:'+legBg+';padding:3px 9px;border-radius:5px;letter-spacing:.4px">'+legLabel+'</span>'
      +(sizeTxt?'<span title="Bin size" style="font-size:11px;font-weight:800;color:#fff;background:'+sizeCol+';padding:3px 9px;border-radius:5px">'+sizeTxt+'</span>':'')
      +(j._partnerId?(String(j._kind).indexOf('stack')===0
        ?'<span title="Two far 14-yard drops on one trip — regular bin rides inside the low-wide" style="font-size:10.5px;font-weight:700;color:#7c3aed;background:rgba(124,58,237,.12);padding:3px 8px;border-radius:5px">📦 Double stack</span>'
        :'<span title="Swap-out — pickup and drop at the same address, one visit" style="font-size:10.5px;font-weight:700;color:#15803d;background:rgba(34,197,94,.12);padding:3px 8px;border-radius:5px;border-left:3px solid '+comboCol+'">🔗 Swap-out</span>'):'')
      +'<span style="margin-left:auto;font-size:13px;font-weight:800;color:var(--text);background:var(--surface2);border:1px solid var(--border);border-radius:6px;padding:3px 9px;white-space:nowrap">'
        +(j._cityUnknown?'<span title="Town not in the drive-time list — using a 20 min guess" style="color:#d97706">&#9888; </span>':'')+j._estMinutes+' min</span>'
    +'</div>'
    +(appt!=null?'<div style="display:flex;align-items:center;gap:6px;font-size:13px;font-weight:800;color:#fff;background:#be123c;border-radius:7px;padding:5px 10px;margin-bottom:9px">&#9200; '+(isPickup ? 'Must be picked up by ' : 'Must be dropped at ')+ft(dispatchApptTxt(j))+'</div>':'')
    +(step && step.earlyPickup?'<div title="Pickups wait for 10 AM, except in towns 45+ minutes out" style="font-size:11.5px;font-weight:700;color:#92400e;background:#f59e0b22;border:1px solid #f59e0b66;border-radius:7px;padding:5px 9px;margin-bottom:9px">Early pickup, before 10 AM &mdash; far town</div>':'')
    +(bigWarn?'<div style="font-size:11.5px;font-weight:700;color:#92400e;background:#f59e0b22;border:1px solid #f59e0b66;border-radius:7px;padding:5px 9px;margin-bottom:9px">&#9888; '+DISPATCH_BIG_TRUCK_DRIVER+' only &mdash; a loaded '+sizeTxt+' needs the big truck</div>':'')
    +clockTxt
    +'<div style="font-size:15px;font-weight:700;color:var(--text);line-height:1.3">'+escHtml(j.name||'—')+'</div>'
    +'<div style="font-size:13px;color:var(--text);margin-top:3px;line-height:1.35">'+(j.address?escHtml(j.address):'&mdash;')+'</div>'
    +'<div style="font-size:12.5px;color:var(--muted);margin-top:1px;margin-bottom:11px">'+escHtml(j.city||'')+' <span style="opacity:.6">&middot; #'+j.id+'</span></div>'
    +'<button onclick="event.stopPropagation();dispatchToggleCardMenu(\''+key+'\')" style="width:100%;min-height:42px;border:1px solid var(--border);background:var(--surface2);color:var(--text);border-radius:9px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit">'+(assigned?'Move &#9662;':'👤 Assign &#9662;')+'</button>'
    +menu
  +'</div>';
}
// Google Maps directions URL through every stop in a lane, in dispatch order.
// Origin is omitted so Maps starts from the driver's current location; the last
// stop is the destination and the rest become ordered waypoints.
function dispatchMapsRouteUrl(orderedJobs){
  var stops = (orderedJobs||[]).map(function(j){ return ((j.address||'')+(j.city?', '+j.city:'')).trim(); }).filter(function(a){return a;});
  if(!stops.length) return null;
  var dest = encodeURIComponent(stops[stops.length-1]);
  var url = 'https://www.google.com/maps/dir/?api=1&destination='+dest+'&travelmode=driving';
  var way = stops.slice(0,-1);
  // Google caps the free directions URL at 9 waypoints (+ destination = 10 stops)
  if(way.length > 9) way = way.slice(0, 9);
  if(way.length) url += '&waypoints='+way.map(encodeURIComponent).join('%7C');
  return url;
}

async function renderDispatch(){
  var host = document.getElementById('view-dispatch');
  if(!host) return;
  if(!Object.keys(_dispatchCityTimes).length) await dispatchLoadCityTimes();
  if(!_dispatchDate) _dispatchDate = todayStr();
  var workingIds = dispatchGetWorkingIds();
  var todayJobs = await dispatchLoadJobs(_dispatchDate);
  _dispatchJobsCache = todayJobs;
  _dispatchGeofences = await dispatchLoadGeofences(todayJobs.map(function(j){return j.id;}));
  _dispatchVisits = await dispatchLoadVisits(_dispatchDate);
  _dispatchChosen = await dispatchLoadChosenDrivers(todayJobs.map(function(j){return j.id;}));
  todayJobs.forEach(function(j){
    j._isPickup = (j.binPickup === _dispatchDate);
    j._isDelivery = (j.binDropoff === _dispatchDate && !j._isPickup);
    var g = _dispatchGeofences[j.id];
    if(g){
      if(g.lat != null && g.lng != null){ j._lat = g.lat; j._lng = g.lng; }
    }
  });
  await dispatchLoadTravelMatrix(todayJobs);
  // Any driver who already has a stop assigned for this date is, by definition, working
  // today — auto-toggle them on (and persist) so the toggle row, lanes, and the assign
  // menu all show them without the user having to click them on manually.
  (function(){
    var changed = false;
    todayJobs.forEach(function(j){
      var c = j._isPickup ? j.pickupCrewId : j.dropoffCrewId;
      if(c && workingIds.indexOf(c) < 0){ workingIds.push(c); changed = true; }
    });
    if(changed) dispatchSetWorkingIds(workingIds);
  })();
  var swapPartner = dispatchFindSwaps(todayJobs);
  var stackPartner = dispatchFindStacks(todayJobs, swapPartner);
  todayJobs.forEach(function(j){
    var kind, partnerId = null;
    if(swapPartner[j.id]){
      partnerId = swapPartner[j.id];
      var sp = todayJobs.find(function(x){return x.id===partnerId;});
      // Same address = a swap-out: one visit, not an out-and-back pair.
      var onsite = !!(sp && dispatchJobAddrStr(j) && dispatchJobAddrStr(j) === dispatchJobAddrStr(sp));
      kind = j._isPickup ? (onsite?'swap-pickup-onsite':'swap-pickup') : (onsite?'swap-delivery-onsite':'swap-delivery');
    } else if(stackPartner[j.id]){
      partnerId = stackPartner[j.id];
      var st = todayJobs.find(function(x){return x.id===partnerId;});
      // The nearer drop unloads first; tie-break by id so both members agree.
      var jm = dispatchJobMins(j), sm = st ? dispatchJobMins(st) : jm;
      var first = jm < sm || (jm === sm && String(j.id) < String(st ? st.id : ''));
      kind = first ? 'stack-first' : 'stack-second';
    } else {
      kind = j._isPickup ? 'standalone-pickup' : 'standalone-delivery';
    }
    j._kind = kind;
    j._partnerId = partnerId;
    j._cityUnknown = !dispatchJobCoord(j) && !dispatchCityKnown(j.city);   // no coordinate AND no town row: the 20-min guess
    j._estMinutes = dispatchEstimateMinutes(j);
  });
  // Give each combo pair a shared color so the two linked cards are obvious.
  // All hex, never var(--accent) — these get an alpha suffix appended downstream,
  // and a CSS variable with hex tacked on the end resolves to no colour at all.
  var comboPalette = ['#16a34a','#0ea5e9','#a855f7','#f97316','#ec4899','#14b8a6','#eab308'];
  var _ci = 0, _seenPair = {};
  todayJobs.forEach(function(j){
    if(j._partnerId && !_seenPair[j.id]){
      var col = comboPalette[_ci++ % comboPalette.length];
      j._comboColor = col;
      var p = todayJobs.find(function(x){return x.id===j._partnerId;});
      if(p) p._comboColor = col;
      _seenPair[j.id] = true; _seenPair[j._partnerId] = true;
    }
  });
  // A preview never touches the loaded jobs — the board keeps showing what's really
  // assigned, and the plan is drawn beside it as a ghost column to compare against.
  if(_dispatchPreview && _dispatchPreview.date !== _dispatchDate) _dispatchPreview = null;
  var laneSet = {};
  workingIds.forEach(function(id){ laneSet[id] = true; });
  todayJobs.forEach(function(j){ var c = j._isPickup ? j.pickupCrewId : j.dropoffCrewId; if(c) laneSet[c]=true; });
  var laneIds = Object.keys(laneSet);
  var byLane = {}; laneIds.forEach(function(id){ byLane[id]=[]; });
  var unassigned = [];
  todayJobs.forEach(function(j){
    var c = j._isPickup ? j.pickupCrewId : j.dropoffCrewId;
    if(c && byLane[c]) byLane[c].push(j); else unassigned.push(j);
  });
  var totalMins = todayJobs.reduce(function(s,j){return s+(j._estMinutes||0);},0);
  var swapPairs = Object.keys(swapPartner).length / 2;
  var stackPairs = Object.keys(stackPartner).length / 2;
  var _vm = dispatchGetViewMode();
  if(_vm === 'map'){
    // Kelly's map board lives in app-dispatch-map.js; it writes through dispatchAssignJob like every view.
    // While plans are up it draws the chosen one, so a plan can be played before it is used.
    var mapLanes = {}, mapWaiting = [];
    laneIds.forEach(function(id){ mapLanes[id] = []; });
    todayJobs.forEach(function(j){ var c = dispatchProposedCrewId(j); if(c && mapLanes[c]) mapLanes[c].push(j); else mapWaiting.push(j); });
    DispatchMap.render(host, {date: _dispatchDate, jobs: todayJobs, laneIds: laneIds, byLane: mapLanes, unassigned: mapWaiting, planning: !!_dispatchPreview});
    dispatchFillMissingCoords();
    return;
  }
  var html = '<div class="page-header">';
  html += '<div><div class="page-title page-title-sm">Dispatch &mdash; '+fd(_dispatchDate)+'</div>';
  html += '<div class="page-sub" data-tour="dispatch-summary">'+todayJobs.length+' bin jobs &middot; est '+dispatchFmtTotal(totalMins)+(swapPairs?' &middot; '+swapPairs+' swap-out'+(swapPairs>1?'s':''):'')+(stackPairs?' &middot; '+stackPairs+' double stack'+(stackPairs>1?'s':'')+' suggested':'')+'</div></div>';
  html += '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">';
  // Connected date stepper
  html += '<div style="display:inline-flex;align-items:center;background:var(--surface);border:1px solid var(--border);border-radius:10px;overflow:hidden">';
  html += '<button onclick="dispatchShiftDate(-1)" title="Previous day" style="background:transparent;border:0;padding:8px 14px;color:var(--text);cursor:pointer;font-size:18px;line-height:1;border-right:1px solid var(--border);font-family:inherit">&lsaquo;</button>';
  html += '<input type="date" value="'+_dispatchDate+'" onchange="_dispatchDate=this.value;renderDispatch()" style="background:transparent;border:0;color:var(--text);padding:8px 14px;font-family:inherit;font-size:13px;font-weight:600;cursor:pointer;min-width:140px;text-align:center">';
  html += '<button onclick="dispatchShiftDate(1)" title="Next day" style="background:transparent;border:0;padding:8px 14px;color:var(--text);cursor:pointer;font-size:18px;line-height:1;border-left:1px solid var(--border);font-family:inherit">&rsaquo;</button>';
  html += '</div>';
  // Today button (always shown)
  html += '<button onclick="_dispatchDate=null;renderDispatch()" style="background:transparent;border:1px solid var(--border);color:var(--text);padding:8px 14px;border-radius:10px;font-family:inherit;font-size:13px;font-weight:600;cursor:pointer">Today</button>';
  // Map / List view toggle
  html += '<div style="display:inline-flex;background:var(--surface);border:1px solid var(--border);border-radius:10px;overflow:hidden">';
  html += '<button onclick="dispatchSetViewMode(\'map\')" style="border:0;border-right:1px solid var(--border);padding:8px 14px;font-family:inherit;font-size:13px;font-weight:600;cursor:pointer;background:transparent;color:var(--text)">Map</button>';
  html += '<button onclick="dispatchSetViewMode(\'list\')" style="border:0;padding:8px 14px;font-family:inherit;font-size:13px;font-weight:600;cursor:pointer;background:'+(_vm==='list'?'#1a1a2e':'transparent')+';color:'+(_vm==='list'?'#fff':'var(--text)')+'">List</button>';
  html += '</div>';
  // Balance routes (primary action, icon, pushed to right via margin-left:auto)
  html += '<div style="display:inline-flex;gap:8px;margin-left:auto">';
  html += dispatchBtnHtml("dispatchMakePlans()", 'Make plans', 'at least 3 even days to pick from', 'go', null, false, 'data-tour="dispatch-fill" title="Makes 3 to 5 even-day plans and shows them side by side. Choose how many, and whether to plan only the stops with no driver or the whole day. Nothing saves until you pick one and press Use."');
  html += dispatchBtnHtml("dispatchUndoLastChange()", 'Undo', 'last change, by anyone', '', null, false, 'title="Puts the drivers for this day back to how they were before the most recent change, whoever made it. Works from the job history, so it can be undone again."');
  html += '</div>';
  html += '</div></div>';
  html += dispatchPreviewBannerHtml();
  html += dispatchMismatchBannerHtml();
  // Numbered steps + P/D legend
  html += '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px;font-size:12px;color:var(--muted)">';
  html += '<span style="background:var(--surface2);border:1px solid var(--border);border-radius:999px;padding:3px 10px"><strong style="color:var(--text)">1.</strong> Pick a date</span>';
  html += '<span style="color:var(--border)">&rsaquo;</span>';
  html += '<span style="background:var(--surface2);border:1px solid var(--border);border-radius:999px;padding:3px 10px"><strong style="color:var(--text)">2.</strong> Pick who&rsquo;s working</span>';
  html += '<span style="color:var(--border)">&rsaquo;</span>';
  html += '<span style="background:var(--surface2);border:1px solid var(--border);border-radius:999px;padding:3px 10px"><strong style="color:var(--text)">3.</strong> Assign each stop</span>';
  html += '<span style="margin-left:6px"><span style="display:inline-flex;width:16px;height:16px;border-radius:4px;background:rgba(13,110,253,.18);color:#0d6efd;font-size:10px;font-weight:700;align-items:center;justify-content:center;vertical-align:-3px">P</span> = pickup &nbsp; <span style="display:inline-flex;width:16px;height:16px;border-radius:4px;background:rgba(234,179,8,.18);color:#eab308;font-size:10px;font-weight:700;align-items:center;justify-content:center;vertical-align:-3px">D</span> = delivery &nbsp;&middot;&nbsp; times are rough estimates</span>';
  html += '</div>';
  html += '<div data-tour="dispatch-combo-info" style="background:rgba(34,197,94,.08);border:1px solid rgba(34,197,94,.3);border-radius:10px;padding:10px 14px;margin-bottom:14px;display:flex;align-items:flex-start;gap:10px">';
  html += '<div style="flex-shrink:0;width:22px;height:22px;border-radius:50%;background:var(--accent);color:#fff;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;font-family:Georgia,serif">i</div>';
  html += '<div style="font-size:13px;line-height:1.5;color:var(--text)">';
  html += '<strong>Times run stop to stop, the way the truck drives:</strong> a pickup goes to the dump and the emptied bin straight on to the next drop; the truck only comes back to the yard for a bin it does not have. Each stop shows the clock it gets in its driver\'s run, so the same stop costs less after a nearby one. Roads by the free OSRM router; a stop it cannot place uses the town table.';
  html += '<span style="display:inline-block;font-size:10px;font-weight:700;color:var(--accent);background:rgba(34,197,94,.15);border:1px solid rgba(34,197,94,.3);padding:1px 6px;border-radius:4px;margin:0 6px;vertical-align:1px">SWAP-OUT</span>';
  html += '<strong>= pickup and drop at the same address, one visit.</strong>';
  html += '<span style="display:inline-block;font-size:10px;font-weight:700;color:#7c3aed;background:rgba(124,58,237,.12);border:1px solid rgba(124,58,237,.3);padding:1px 6px;border-radius:4px;margin:0 6px;vertical-align:1px">DOUBLE STACK</span>';
  html += '<strong>= two far 14-yard drops ride out together</strong> &mdash; the regular bin nests inside a low-wide, so one trip delivers both. Suggested when two 14s land near each other roughly 20+ min out.';
  html += '</div></div>';
  html += '<div data-tour="dispatch-working" style="background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:12px 14px;margin-bottom:14px">';
  html += '<div style="font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:1px;margin-bottom:8px">Working today &mdash; click to toggle</div>';
  html += '<div style="display:flex;flex-wrap:wrap;gap:8px">';
  if(!crewMembers.length){
    html += '<div style="font-size:13px;color:var(--muted);font-style:italic">No crew members yet.</div>';
  } else {
    crewMembers.forEach(function(c){
      var on = workingIds.indexOf(c.id) >= 0;
      var color = c.color || crewAvatarColor(c.id);
      var bg = on ? color+'22' : 'var(--surface)';
      var fg = on ? color : 'var(--text)';
      // Flag crew who are booked off / partly booked on the dispatch date
      var cst = (typeof crewStatusForDate==='function') ? crewStatusForDate(c.id, _dispatchDate) : {state:'free',label:''};
      var lbl = (cst.label||'').replace(/"/g,'&quot;');
      var offTag = cst.state==='off' ? ' <span style="font-size:11px" title="Booked off '+fd(_dispatchDate)+': '+lbl+'">🚫</span>'
                 : cst.state==='partial' ? ' <span style="font-size:11px" title="Partly booked '+fd(_dispatchDate)+': '+lbl+'">⏱</span>' : '';
      html += '<button onclick="dispatchToggleWorking(\''+c.id+'\')" title="'+(cst.state!=='free'?lbl:'Available')+'" style="border:1px solid '+color+';background:'+bg+';color:'+fg+';padding:6px 12px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit">'+(on?'&#10003; ':'')+escHtml(c.name)+offTag+'</button>';
    });
  }
  html += '</div></div>';
  html += '<div data-tour="dispatch-unassigned" ondragover="dispatchOnDragOver(event)" ondrop="dispatchOnDrop(event, null)" style="background:var(--surface2);border:1px dashed var(--border);border-radius:10px;padding:10px 12px;margin-bottom:14px;min-height:60px">';
  html += '<div style="font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:1px;margin-bottom:8px">Unassigned ('+unassigned.length+')</div>';
  if(!unassigned.length){
    html += '<div style="font-size:13px;color:var(--muted);font-style:italic">No unassigned jobs. Drag a card here to unassign.</div>';
  } else {
    html += '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:10px">';
    dispatchGroupCombos(unassigned).forEach(function(j){ html += dispatchRenderCard(j); });
    html += '</div>';
  }
  html += '</div>';
  if(laneIds.length){
    html += '<div data-tour="dispatch-lanes" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px">';
    laneIds.forEach(function(id){
      var crew = crewMembers.find(function(c){return c.id===id;});
      if(!crew) return;
      var laneJobs = byLane[id] || [];
      var color = crew.color || crewAvatarColor(crew.id);
      var sim = laneJobs.length ? dispatchSimulateLane(laneJobs) : null;
      var routeUrl = sim ? dispatchMapsRouteUrl(sim.ordered) : null;
      var spanMins = sim ? (sim.endMins - sim.startMins) : 0;
      var _pct = Math.min(Math.round(spanMins/480*100),100);
      var _barCol = _pct<60?'var(--accent)':(_pct<90?'#f59e0b':'var(--bad)');
      var _noteCol = _pct>=90?'var(--bad)':(_pct>=60?'#c2410c':'#15803d');
      // A finish time is only claimed when a promised drop anchors the clock;
      // otherwise the honest figure is how long the run takes, whenever it starts.
      var _note = !laneJobs.length ? 'Empty &mdash; add stops'
        : sim.anchored ? (_pct+'% of an 8-hr day &middot; leave by '+dispatchFmtClock(sim.startMins)+' &middot; done ~'+dispatchFmtClock(sim.endMins))
        : (_pct+'% of an 8-hr day &middot; '+dispatchFmtTotal(spanMins)+' from the moment they roll');
      html += '<div ondragover="dispatchOnDragOver(event)" ondrop="dispatchOnDrop(event, \''+id+'\')" style="background:var(--surface);border:1px solid var(--border);border-radius:13px;overflow:hidden;min-height:120px">';
      // lane header: avatar + name/count + load bar
      html += '<div style="padding:12px 13px;border-bottom:1px solid var(--border)">';
      html += '<div style="display:flex;align-items:center;gap:10px;margin-bottom:9px">';
      html += (typeof teamAvatar==='function') ? teamAvatar(crew.name, color, 34)
        : '<div style="width:34px;height:34px;border-radius:50%;background:'+color+';color:#fff;font-weight:700;font-size:14px;display:flex;align-items:center;justify-content:center;flex:none">'+(crew.name||'?').trim().charAt(0).toUpperCase()+'</div>';
      html += '<div style="flex:1;min-width:0"><div style="font-weight:700;font-size:14.5px;color:var(--text)">'+escHtml(crew.name)+'</div><div style="font-size:11px;color:var(--muted)">'+laneJobs.length+' stop'+(laneJobs.length===1?'':'s')+'</div></div>';
      html += '<span style="font-size:13px;font-weight:700;color:'+_noteCol+';white-space:nowrap">'+dispatchFmtTotal(spanMins)+'</span>';
      html += '</div>';
      html += '<div style="height:8px;border-radius:5px;background:var(--surface2);overflow:hidden;margin-bottom:5px"><div style="height:100%;width:'+_pct+'%;background:'+_barCol+';border-radius:5px"></div></div>';
      html += '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap"><span style="font-size:11px;font-weight:600;color:'+_noteCol+'">'+_note+'</span><span style="display:inline-flex;align-items:center;gap:8px">';
      html += '<span title="'+(sim && sim.anchored ? 'The latest they can leave and still make every promised drop' : 'Nothing is promised on this run, so the clock beside each stop is measured from a nominal 8am start')+'" style="font-size:10px;color:var(--muted)">'+(sim && sim.anchored ? 'Leave by '+dispatchFmtClock(sim.startMins) : 'No promised times') + '</span>';
      if(routeUrl) html += '<a href="'+routeUrl+'" target="_blank" rel="noopener" title="Open this driver\'s stops in order in Google Maps" style="font-size:11px;font-weight:600;color:#0d6efd;background:rgba(13,110,253,.08);border:1px solid rgba(13,110,253,.35);border-radius:6px;padding:3px 8px;white-space:nowrap;text-decoration:none;display:inline-flex;align-items:center;gap:4px">'+lineIcon('directions',13)+' Maps</a>';
      html += '</span></div>';
      html += '</div>';
      // lane body: stops
      html += '<div style="padding:11px">';
      if(!laneJobs.length){
        html += '<div style="font-size:12.5px;color:var(--muted);text-align:center;padding:16px;font-style:italic">No stops yet &mdash; assign one above.</div>';
      } else {
        var warns = sim.warnings;
        var _unkSeen = {};
        laneJobs.forEach(function(uj){
          var uKey = _dispatchCityNorm(uj.city) || '?';
          if(uj._cityUnknown && !_unkSeen[uKey]){ _unkSeen[uKey] = true; warns.push('&ldquo;'+escHtml(uj.city||'?')+'&rdquo; not in the town list &mdash; times use a 20m guess'); }
        });
        sim.steps.forEach(function(s){ html += dispatchRenderCard(s.job, s); });
        if(warns.length){
          html += '<div style="margin-top:6px;font-size:11px;color:#d97706;background:#f59e0b18;border:1px solid #f59e0b55;border-radius:6px;padding:4px 8px;line-height:1.4">&#9888; '+warns.join('; ')+'</div>';
        }
      }
      html += '</div>';
      html += '</div>';
    });
    html += '</div>';
  } else {
    html += '<div style="text-align:center;padding:30px;color:var(--muted);font-size:14px">Pick at least one driver above to start dispatching.</div>';
  }
  host.innerHTML = html;
  dispatchFillMissingCoords();
}

// ─── Which view: Map or List ───
// The Canvas view was taken out 2026-12-10 (Jake): the Map does what it did, plus Play the day.
// A computer still saved on Canvas simply opens on the default again.
function dispatchGetViewMode(){
  var saved = localStorage.getItem('dispatch_view');
  if(saved === 'list' || saved === 'map') return saved;
  // Nothing chosen yet: a computer opens on the Map (Jake, 2026-11-09: the board is
  // for Kelly, who plans by looking). A phone opens on the List view. Once someone
  // picks a view it is theirs either way.
  return isMobileView() ? 'list' : 'map';
}
function dispatchSetViewMode(m){
  localStorage.setItem('dispatch_view', m);
  renderDispatch();
}

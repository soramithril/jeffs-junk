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
// Material Delivery (2026-12-18): the truck loads at CARR Landscape Depot and dumps the
// material at the customer's. NOT MEASURED YET: these two are starting figures until
// the first deliveries give real ones from the trucks' GPS.
var DISPATCH_CARR_LOAD_MINS     = 15;  // waiting and loading at CARR
var DISPATCH_MATERIAL_DUMP_MINS = 10;  // tipping the material where the customer wants it
// CARR's spot comes from the geocoder like any address (CARR_DEPOT in app-material.js).
function dispatchCarrCoord(){ return geoCache[CARR_DEPOT.address] || null; }
var _dispatchMatrix = {key:'', idx:{}, dur:null};
function _dispatchPtKey(p){ return p.lat.toFixed(5)+','+p.lng.toFixed(5); }
function dispatchPoint(x){
  if(x === 'yard') return YARD_LATLNG;
  if(x === 'dump') return DUMP_LATLNG;
  if(x === 'carr') return dispatchCarrCoord();
  return dispatchJobCoord(x);
}
// One request for the whole day. Reloaded only when the set of points changes
// (a geocode landing, a job added), never per render.
async function dispatchLoadTravelMatrix(jobsList){
  var pts = [YARD_LATLNG, DUMP_LATLNG], seen = {};
  if(dispatchCarrCoord() && jobsList.some(function(j){ return j._isMaterial; })) pts.push(dispatchCarrCoord());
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
  if(x === 'carr') return dispatchCityMins('Barrie');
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
  if(job._isMaterial) return dispatchTravel('yard', 'carr') + DISPATCH_CARR_LOAD_MINS + dispatchTravel('carr', job) + dispatchHandleMins(job);
  var out = dispatchTravel('yard', job) + dispatchHandleMins(job);
  if(job._isPickup) out += dispatchTravel(job, 'dump') + DISPATCH_DUMP_MINS;
  return out;
}
// One leg from the truck's current state: the trips it makes first (the dump, the
// yard) and the drive and the handling at the stop. A truck carries ONE bin (Jake,
// 2026-12-17): after a pickup it goes to the dump, and the emptied bin then either
// goes straight to the next drop (same size) or back to the yard.
//   full bin on board   -> the dump first, which leaves an empty bin on the truck
//   empty bin on board  -> a drop of that size takes it straight there; any other
//                          drop swaps it at the yard; a pickup leaves it at the yard
//                          first, because the truck cannot hook a second bin
//   no bin on board     -> a pickup is a straight hop; a drop needs a bin from the yard
// The one exception to "one bin": a double stack. `two` is true on the FIRST drop of a
// stack whose second drop comes right after it on the same truck. Both 14s ride out
// together, one inside the other, so that drop needs ONE yard stop (unless the day
// starts at the yard) for two bins, and the truck leaves it still carrying an empty
// 14 — which is what takes the second drop straight there.
// st = {at: 'yard' | 'dump' | job, bin: null | {size, full}, prev: job | null}.
// Returns {trips: [{place, drive, stay, what}], drive, toSite, atSite}; `what` is
// 'dump', 'leave' (empty bin off at the yard), 'swap' or 'load' (a bin for the drop),
// or 'stack' (two 14s for a double stack).
function dispatchHandleMins(j){ return j._isMaterial ? DISPATCH_MATERIAL_DUMP_MINS : j._isPickup ? DISPATCH_PICKUP_HANDLE_MINS : DISPATCH_DROP_HANDLE_MINS; }
function dispatchLegMins(st, j, two){
  var trips = [], at = st.at, bin = st.bin, size = String(j.binSize || '');
  function go(place, stay, what){ trips.push({place: place, drive: dispatchTravel(at, place), stay: stay, what: what}); at = place; }
  if(bin && bin.full){ go('dump', DISPATCH_DUMP_MINS, 'dump'); bin = {size: bin.size, full: false}; }
  if(j._isMaterial){
    // A material delivery: CARR tips it loose into an empty bin of ours, any size
    // (Jake, 2026-12-18). The bin rides home with the truck; a customer who wants to
    // keep one books a Bin Rental.
    if(!bin && at !== 'yard') go('yard', DISPATCH_DROP_HANDLE_MINS, 'load');
    go('carr', DISPATCH_CARR_LOAD_MINS, 'carr');
  } else if(j._isPickup){
    if(bin) go('yard', DISPATCH_DROP_HANDLE_MINS, 'leave');
  } else if(two){
    if(bin || at !== 'yard') go('yard', DISPATCH_DROP_HANDLE_MINS, 'stack');
  } else {
    if(bin && bin.size !== size) go('yard', DISPATCH_DROP_HANDLE_MINS, 'swap');
    else if(!bin && at !== 'yard') go('yard', DISPATCH_DROP_HANDLE_MINS, 'load');
  }
  var drive = dispatchTravel(at, j);
  var pre = trips.reduce(function(s, t){ return s + t.drive + t.stay; }, 0);
  return {trips: trips, drive: drive, toSite: pre + drive, atSite: dispatchHandleMins(j)};
}
// st is the state the leg started from: after a material delivery the truck still has
// the empty bin it went to CARR with ('' size when it took one from the yard, any size).
function dispatchAfterLeg(j, two, st){
  var size = String(j.binSize || '');
  return {at: j, bin: j._isMaterial ? {size: st.bin ? st.bin.size : '', full: false} : j._isPickup ? {size: size, full: true} : two ? {size: size, full: false} : null, prev: j};
}
// The way home: a full bin is tipped at the dump first.
function dispatchHomeLeg(st){
  var trips = [], at = st.at;
  if(st.bin && st.bin.full){ trips.push({place: 'dump', drive: dispatchTravel(at, 'dump'), stay: DISPATCH_DUMP_MINS, what: 'dump'}); at = 'dump'; }
  var drive = dispatchTravel(at, 'yard');
  return {trips: trips, drive: drive, mins: trips.reduce(function(s, t){ return s + t.drive + t.stay; }, 0) + drive};
}
// Words for a trip row in a driver's stop list.
function dispatchTripText(tr){
  if(tr.what === 'dump') return 'Dump: tip the bin';
  if(tr.what === 'leave') return 'Yard: leave the empty bin';
  if(tr.what === 'carr') return 'CARR: load the material';
  if(tr.what === 'stack') return 'Yard: load two 14 yd bins, one inside the other';
  var size = parseInt(tr.forSize, 10), bin = isNaN(size) ? 'an empty bin' : 'a '+size+' yd';
  return tr.what === 'swap' ? 'Yard: swap it for '+bin : 'Yard: load '+bin;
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
// fresh bin arriving on the truck that takes the full one away.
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
// A pair: a drop and a pickup close together go on ONE truck, which drops the fresh
// bin, hooks the full one nearby and heads for the dump. Within DISPATCH_PAIR_MAX_KM,
// or the same town when a stop has no coordinate yet (the geocode cache is per
// computer, so without this two people could see the day paired differently).
// Nearest first. This rule was taken out on 2026-09-05 on the idea that timing each
// stop from the one before would group them anyway; it only does once they are on
// the same driver, so the planner split them (Midland, 2026-12-16: the drop went to
// Kevin and the pickup 1 km away to Neil). `taken` holds stops already in a swap-out.
// A double stack (`stacks`, found before this) may take ONE pickup: after its second
// drop the truck is empty, so the pickup beside it follows on the same truck and the
// three stops travel as one unit. Whichever stack drop the pickup is nearest becomes
// the stack's second drop (dispatchMarkPartners).
var DISPATCH_PAIR_MAX_KM = 15;
function dispatchFindPairs(jobsList, taken, stacks){
  var cand = [];
  jobsList.filter(function(j){ return j._isPickup && !taken[j.id]; }).forEach(function(p){
    var pc = dispatchJobCoord(p), pTown = dispatchCityResolve(p.city);
    jobsList.filter(function(j){ return j._isDelivery && !taken[j.id]; }).forEach(function(d){
      var dist = dispatchHaversineKm(pc, dispatchJobCoord(d));
      if(dist <= DISPATCH_PAIR_MAX_KM) cand.push({p: p.id, d: d.id, dist: dist});
      else if(dist === Infinity && pTown && pTown === dispatchCityResolve(d.city)) cand.push({p: p.id, d: d.id, dist: 5});
    });
  });
  cand.sort(function(a, b){ return a.dist - b.dist; });
  var partner = {}, used = {};
  cand.forEach(function(c){
    if(used[c.p] || used[c.d]) return;
    partner[c.p] = c.d; partner[c.d] = c.p;
    used[c.p] = true; used[c.d] = true;
    if(stacks[c.d] != null) used[stacks[c.d]] = true;   // one pickup per stack
  });
  return partner;
}
// Every stop's partner for the day, set on the jobs:
//   _kind      'swap-delivery-onsite' / 'swap-pickup-onsite', 'stack-first' / 'stack-second',
//              'pair-drop' / 'pair-pickup', 'standalone-delivery' / 'standalone-pickup'
//   _partnerId the one stop it is tied to (a stack's second drop points at its first;
//              a pickup that follows a stack points at the stack's second drop)
//   _unitIds   every stop that travels with it, itself included, in driving order:
//              [drop, pickup], [first, second] or [first, second, pickup]
// Swap-outs first, then double stacks (Jake 2026-12-17: two 14s going out far-ish
// near each other are one trip, and that beats pairing either with a pickup), then
// drop + pickup pairs, where a stack may still take one pickup.
function dispatchMarkPartners(jobsList){
  var swaps = dispatchFindSwaps(jobsList);
  var stacks = dispatchFindStacks(jobsList, swaps);
  var pairs = dispatchFindPairs(jobsList, swaps, stacks);
  var byId = {};
  jobsList.forEach(function(j){ byId[j.id] = j; });
  // A stack's first drop: the other one is second when it has the pickup, else the
  // nearer drop unloads first; tie-break by id so both members agree.
  function stackFirst(a){
    var b = stacks[a];
    if(pairs[a] != null) return b;
    if(pairs[b] != null) return a;
    var am = dispatchJobMins(byId[a]), bm = dispatchJobMins(byId[b]);
    return (am < bm || (am === bm && String(a) < String(b))) ? a : b;
  }
  function unitOf(j){
    if(swaps[j.id] != null) return j._isPickup ? [swaps[j.id], j.id] : [j.id, swaps[j.id]];
    var d = j._isPickup ? pairs[j.id] : j.id;
    if(d != null && stacks[d] != null){
      var first = stackFirst(d), second = stacks[first];
      return pairs[second] != null ? [first, second, pairs[second]] : [first, second];
    }
    if(pairs[j.id] != null) return j._isPickup ? [pairs[j.id], j.id] : [j.id, pairs[j.id]];
    return [j.id];
  }
  jobsList.forEach(function(j){
    var kind, partnerId = null;
    if(swaps[j.id] != null){ partnerId = swaps[j.id]; kind = j._isPickup ? 'swap-pickup-onsite' : 'swap-delivery-onsite'; }
    else if(stacks[j.id] != null){ partnerId = stacks[j.id]; kind = stackFirst(j.id) === j.id ? 'stack-first' : 'stack-second'; }
    else if(pairs[j.id] != null){ partnerId = pairs[j.id]; kind = j._isPickup ? 'pair-pickup' : 'pair-drop'; }
    else kind = j._isMaterial ? 'material' : j._isPickup ? 'standalone-pickup' : 'standalone-delivery';
    j._kind = kind;
    j._partnerId = partnerId;
    j._unitIds = unitOf(j);
  });
  return {swaps: Object.keys(swaps).length / 2, pairs: Object.keys(pairs).length / 2, stacks: Object.keys(stacks).length / 2};
}
// The stops that travel with j (itself included), in driving order, from the day's jobs.
function dispatchUnitOf(j){
  if(!j._unitIds) throw new Error('dispatchUnitOf: job '+j.id+' has not been through dispatchMarkPartners');
  return j._unitIds.map(function(id){
    var x = _dispatchJobsCache.find(function(y){ return y.id === id; });
    if(!x) throw new Error('dispatchUnitOf: job '+id+' is not on this day');
    return x;
  });
}
// Far towns that more than one truck goes to: [{town, ids}]. Barrie and the towns
// next to it are left out, where two trucks are normal. byCrew = {crewId: [jobs]}.
var DISPATCH_SPLIT_TOWN_MINS = 20;
function dispatchSplitTowns(byCrew){
  var towns = {};
  Object.keys(byCrew).forEach(function(id){
    byCrew[id].forEach(function(j){
      if(dispatchJobMins(j) < DISPATCH_SPLIT_TOWN_MINS) return;
      var t = dispatchCityResolve(j.city) || String(j.city || '').trim();
      if(!t) return;
      (towns[t] = towns[t] || {})[id] = true;
    });
  });
  return Object.keys(towns).filter(function(t){ return Object.keys(towns[t]).length > 1; })
    .map(function(t){ return {town: t, ids: Object.keys(towns[t])}; });
}
function dispatchSplitText(s){
  var names = s.ids.map(function(id){ var c = dispatchCrewById(id); return c ? c.name : '?'; });
  return (names.length === 2 ? 'Two' : names.length === 3 ? 'Three' : names.length)+' trucks go to '+s.town+' ('+names.join(', ')+')';
}
// Double stacking: only 14-yard bins stack (a regular rides inside a low-wide),
// and it only pays off on far runs — Jake's rule of thumb is ~20-30+ minutes out,
// Orillia being the classic case. Two far 14-yard deliveries near each other
// (same resolved town, or within DISPATCH_STACK_MAX_KM when we have coordinates)
// get matched as one trip. Runs right after swap-outs, BEFORE drop + pickup pairs
// (Jake 2026-12-17: on Dec 16 the second Orillia 14 was paired with a Hawkestone
// pickup and the two Orillia drops went out on two trips). Greedy nearest-first.
// The office's own word wins: a stack set or broken by hand (dispatchSetStack) is
// honoured before any of the rules below.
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
function dispatchStackable(j, taken){ return !!j._isDelivery && !taken[j.id] && parseInt(j.binSize,10) === 14; }
function dispatchFindStacks(jobsList, taken){
  var ds = jobsList.filter(function(j){ return dispatchStackable(j, taken); });
  var said = dispatchStackOverrides();
  var cand = [];
  for(var i=0;i<ds.length;i++){
    for(var k=i+1;k<ds.length;k++){
      var a = ds[i], b = ds[k];
      var hand = said[dispatchStackKey(a.id, b.id)];
      if(hand === false) continue;
      if(hand === true){ cand.push({a:a.id, b:b.id, dist:-1}); continue; }   // by hand: first, whatever the distance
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
// ─── Stack or unstack two 14s by hand ───
// The office knows things the rules cannot (which bins nest, a customer who wants the
// bin early). Per day, on this computer: {"idA|idB": true (stack) or false (never)}.
function dispatchStackKey(aId, bId){ return [String(aId), String(bId)].sort().join('|'); }
function dispatchStackOverrides(){
  if(!_dispatchDate) return {};
  return JSON.parse(localStorage.getItem('dispatch_stacks_'+_dispatchDate) || '{}');
}
// true / false when a person set it, null when the rules decide.
function dispatchStackOverride(aId, bId){
  var v = dispatchStackOverrides()[dispatchStackKey(aId, bId)];
  return v === undefined ? null : v;
}
// Can these two ride out as a stack at all? Two 14 yd drops, neither in a swap-out.
function dispatchCanStack(a, b){
  if(a === b) return false;
  var taken = {};
  [a, b].forEach(function(j){ if(String(j._kind).indexOf('swap') === 0) taken[j.id] = true; });
  return dispatchStackable(a, taken) && dispatchStackable(b, taken);
}
// on = true: stack them; false: never stack them; null: back to the rules. Redraws the day.
function dispatchSetStack(aId, bId, on){
  if(_dispatchPreview){ toast('Use or cancel the plan on screen first.'); return; }
  function get(id){
    var j = _dispatchJobsCache.find(function(x){ return String(x.id) === String(id); });
    if(!j) throw new Error('dispatchSetStack: job '+id+' is not on this day');
    return j;
  }
  var a = get(aId), b = get(bId);
  if(on === true && !dispatchCanStack(a, b)) throw new Error('dispatchSetStack: '+aId+' and '+bId+' are not two 14 yd drops');
  var all = dispatchStackOverrides(), key = dispatchStackKey(a.id, b.id);
  if(on === null) delete all[key]; else all[key] = !!on;
  localStorage.setItem('dispatch_stacks_'+_dispatchDate, JSON.stringify(all));
  renderDispatch();
}
// A promised time on either leg: the drop-off time on a drop, the pickup time on a
// pickup. Both mean "there by then" (Jake, 2026-12-10). Minutes after midnight, or null.
function dispatchApptOf(j){ return dispatchParseClock(dispatchApptTxt(j)); }
function dispatchApptTxt(j){ return j._isMaterial ? j.junkTime : j._isPickup ? j.binPickupTime : j.binDropoffTime; }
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
    // The members of j's unit that are on this truck, in driving order (see dispatchMarkPartners).
    if(!j._unitIds) throw new Error('dispatchSimulateLane: job '+j.id+' has not been through dispatchMarkPartners');
    var members = j._unitIds.map(function(id){ return byId[id]; }).filter(function(m){ return m && !claimed[m.id]; });
    members.forEach(function(m){ claimed[m.id] = true; });
    var appts = members.map(dispatchApptOf).filter(function(t){ return t != null; });
    // Both halves of a stack on this truck: its first drop takes both bins out.
    var two = members.length > 1 && members[0]._kind === 'stack-first' && members[1]._kind === 'stack-second';
    units.push({members: members, two: two, appt: appts.length ? Math.min.apply(null, appts) : null});
  });
  var timed = units.filter(function(u){ return u.appt != null; }).sort(function(a,b){ return a.appt - b.appt; });
  for(var i=1;i<timed.length;i++){
    if(timed[i].appt === timed[i-1].appt){
      var dup = timed[i].members.filter(function(m){ return dispatchApptOf(m) === timed[i].appt; })[0];
      if(dup) warnings.push('Two promised times at '+ft(dispatchApptTxt(dup)));
    }
  }
  var flex = units.filter(function(u){ return u.appt == null; });
  var st = {at:'yard', bin:null, prev:null}, clock = start, early = 0, misses = 0, earlyPicks = 0, steps = [], ordered = [];
  // Minutes spent waiting for 10 AM if this stop is reached at `arrive`.
  function waitFor(m, arrive){
    var nb = dispatchPickupNotBefore(m);
    return (nb != null && arrive < nb) ? nb - arrive : 0;
  }
  // What a unit would take from a state, without moving. Returns the end state too.
  function tryUnit(u, from, at){
    var s = from, t = at;
    u.members.forEach(function(m, i){ var two = u.two && i === 0, leg = dispatchLegMins(s, m, two); t += leg.toSite; t += waitFor(m, t) + leg.atSite; s = dispatchAfterLeg(m, two, s); });
    return {clock: t, state: s};
  }
  function place(u){
    u.members.forEach(function(m, i){
      var two = u.two && i === 0, leg = dispatchLegMins(st, m, two);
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
      steps.push({job: m, start: clock, arrive: arrive, end: end, mins: end - clock, earlyPickup: earlyPickup,
                  drive: leg.drive, trips: dispatchTimeTrips(leg.trips, clock, m)});
      ordered.push(m);
      clock = end; st = dispatchAfterLeg(m, two, st);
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
    if(t && (best < 0 || bestAfter.clock + dispatchLegMins(bestAfter.state, t.members[0], t.two).toSite > t.appt)){
      place(timed.shift());
    } else {
      place(flex.splice(best, 1)[0]);
    }
  }
  var home = dispatchHomeLeg(st);
  var homeTrips = dispatchTimeTrips(home.trips, clock, null);
  var endMins = clock + home.mins;
  return {ordered: ordered, steps: steps, warnings: warnings, startMins: start, endMins: endMins,
          anchored: anchored, earlyMins: early, misses: misses, earlyPicks: earlyPicks,
          homeTrips: homeTrips, timeline: dispatchTimeline(start, steps, homeTrips, endMins, home.drive)};
}
// Clock times for a leg's trips, leaving `from`. `forJob` is the stop they lead to.
function dispatchTimeTrips(trips, from, forJob){
  var t = from;
  return trips.map(function(tr){
    var arrive = t + tr.drive;
    t = arrive + tr.stay;
    return {place: tr.place, what: tr.what, forSize: forJob ? forJob.binSize : null, arrive: arrive, leave: t};
  });
}
// Where the truck is through the day, in order: [{place, arrive, leave}], place being
// 'yard', 'dump' or a job. A wait (for 10 AM) is spent where the truck last was.
// The map draws the run and plays the day from this.
function dispatchTimeline(start, steps, homeTrips, endMins, homeDrive){
  var tl = [{place: 'yard', arrive: start, leave: start}];
  function hold(until){ var last = tl[tl.length - 1]; if(until > last.leave) last.leave = until; }
  steps.forEach(function(s){
    s.trips.forEach(function(tr){ tl.push({place: tr.place, arrive: tr.arrive, leave: tr.leave}); });
    hold(s.arrive - s.drive);
    tl.push({place: s.job, arrive: s.arrive, leave: s.end});
  });
  homeTrips.forEach(function(tr){ tl.push({place: tr.place, arrive: tr.arrive, leave: tr.leave}); });
  hold(endMins - homeDrive);
  tl.push({place: 'yard', arrive: endMins, leave: endMins});
  return tl;
}
async function dispatchLoadJobs(dateISO){
  var r = await Promise.all([
    db.from('jobs').select('*').eq('service','Bin Rental').neq('status','Cancelled')
      .or('bin_dropoff.eq.'+dateISO+',bin_pickup.eq.'+dateISO),
    // Material deliveries keep their day in junk_date; a maybe has no day yet.
    db.from('jobs').select('*').eq('service','Material Delivery').neq('status','Cancelled').neq('status','Maybe').eq('junk_date', dateISO)
  ]);
  var bad = r.find(function(x){ return x.error; });
  if(bad){ console.error('Dispatch jobs error:', bad.error); return []; }
  return r[0].data.concat(r[1].data).map(function(row){ var j = dbToJob(row); j.folderSheets = row.folder_sheets || {}; return j; });
}
// ─── Sheets in the drivers' folders (Jake, 2026-12-10) ───
// The office prints a sheet for every stop and puts it in that driver's folder. Each
// stop on the List has a worded button to say so. jobs.folder_sheets remembers, per
// leg, whose folder the sheet went into and for which day; a leg counts as filed only
// while both still match, so a stop that moves driver or day after filing turns orange
// and says where its sheet is. jobToDb never writes this column, so saving a job keeps it.
function dispatchFolderLeg(j){ return j._isPickup ? 'pickup' : 'drop'; }
function dispatchFolderState(j, crewId){
  var f = (j.folderSheets || {})[dispatchFolderLeg(j)];
  if(!f) return {state: 'todo'};
  if(f.crew === crewId && f.date === _dispatchDate) return {state: 'filed'};
  return {state: 'moved', crew: f.crew, date: f.date};
}
async function dispatchToggleFolder(jobId, leg){
  if(_dispatchPreview){ toast('Use or cancel the plan on screen first.'); return; }
  var j = _dispatchJobsCache.find(function(x){ return x.id === jobId && dispatchFolderLeg(x) === leg; });
  if(!j) throw new Error('dispatchToggleFolder: job '+jobId+' is not on this day');
  var crewId = j._isPickup ? j.pickupCrewId : j.dropoffCrewId;
  if(!crewId) throw new Error('dispatchToggleFolder: job '+jobId+' has no driver');
  var next = Object.assign({}, j.folderSheets);
  if(dispatchFolderState(j, crewId).state === 'filed') delete next[leg];
  else next[leg] = {crew: crewId, date: _dispatchDate};
  var r = await db.from('jobs').update({folder_sheets: next}).eq('job_id', jobId);
  if(r.error){ console.error('Folder tick not saved:', r.error); toast('Could not save the folder tick. Try again.'); return; }
  j.folderSheets = next;
  renderDispatch();
}
function dispatchFolderBtnHtml(j, crewId){
  var c = dispatchCrewById(crewId);
  if(!c) return '';
  var leg = dispatchFolderLeg(j), st = dispatchFolderState(j, crewId);
  var who = escHtml(c.name)+'&rsquo;s';
  var look, box, txt, tip;
  if(st.state === 'filed'){
    look = 'border:1px solid #16a34a;background:rgba(22,163,74,.08);color:#15803d;';
    box = '<span style="width:13px;height:13px;border-radius:3px;background:#16a34a;color:#fff;font-size:9px;display:inline-flex;align-items:center;justify-content:center">&#10003;</span>';
    txt = '&#128193; In '+who+' folder'; tip = 'The sheet is in '+who+' folder. Click to untick.';
  } else if(st.state === 'moved'){
    var was = dispatchCrewById(st.crew), wasWho = was ? escHtml(was.name)+'&rsquo;s' : 'another';
    look = 'border:1px solid #f59e0b;background:#fdf1dc;color:#854d0e;';
    box = '<span style="width:13px;height:13px;border-radius:3px;border:1.5px solid currentColor;font-size:9px;font-weight:800;display:inline-flex;align-items:center;justify-content:center">!</span>';
    txt = st.crew === crewId ? '&#128193; Filed for '+escHtml(fd(st.date))+': check it'
                             : '&#128193; Move from '+wasWho+' to '+who+' folder';
    tip = st.crew === crewId ? 'The sheet was filed for '+escHtml(fd(st.date))+', but this stop is now on this day. Click once the right sheet is in '+who+' folder.'
                             : 'The sheet is in '+wasWho+' folder, but this stop is on '+escHtml(c.name)+' now. Click once you have moved it to '+who+' folder.';
  } else {
    look = 'border:1px dashed var(--border);background:var(--surface);color:var(--muted);';
    box = '<span style="width:13px;height:13px;border-radius:3px;border:1.5px solid currentColor;display:inline-flex"></span>';
    txt = '&#128193; Not in folder yet'; tip = 'Click once the printed sheet is in '+who+' folder.';
  }
  return '<button onclick="event.stopPropagation();dispatchToggleFolder(\''+j.id+'\',\''+leg+'\')" title="'+tip+'" style="display:inline-flex;align-items:center;gap:5px;white-space:nowrap;font-size:11.5px;font-weight:600;border-radius:7px;padding:2px 8px;cursor:pointer;font-family:inherit;'+look+'">'+box+'<span>'+txt+'</span></button>';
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
  if(!dispatchCarrCoord() && _dispatchJobsCache.some(function(j){ return j._isMaterial; })) queue.push(CARR_DEPOT.address);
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
  if(_dispatchPreview){ _dispatchPreview = null; toast('The plan was cancelled: who is working changed.'); }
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
  if(j.service === 'Material Delivery') return 'dropoff';   // one visit, driver in the drop-off slot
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
// ─── The check box ───
// Using a plan, undo, and a move that has a swap to offer ask here first. Jake
// (2026-09-04) wanted every change double-checked; since 2026-12-17 a single move
// saves at once, because its menu already shows what it does to each driver's day
// and Rachel was clicking through a box on every move. Resolves true on the green button.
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
    ov.innerHTML = '<div style="width:'+(o.wide ? 540 : 470)+'px;max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);overflow:auto;background:var(--surface);color:var(--text);border-radius:16px;box-shadow:0 30px 60px rgba(0,0,0,.45);font-family:inherit">'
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
    // Choice rows: plain buttons, so the app's form styles (labels in capitals, inputs
    // full width) cannot touch them. One is pressed at a time; data-ok names the green button.
    var choices = ov.querySelectorAll('[data-choice]');
    choices.forEach(function(b){ b.onclick = function(){
      choices.forEach(function(x){ dispatchChoiceLook(x, x === b); });
      if(b.getAttribute('data-ok')) ov.querySelector('button[data-x="1"]').textContent = b.getAttribute('data-ok');
    }; });
    ov.onclick = function(e){ if(e.target === ov) done(false); };
    document.addEventListener('keydown', onKey);
    ov.classList.add('open');
    ov.querySelector('button[data-x="1"]').focus();
  });
}
function dispatchChoiceLook(b, on){
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
  b.style.border = on ? '2px solid var(--accent)' : '1px solid var(--border)';
  b.style.background = on ? 'rgba(34,197,94,.10)' : 'var(--surface)';
  b.style.padding = on ? '6px 9px' : '7px 10px';
  b.querySelector('[data-dot]').style.border = on ? '5px solid var(--accent)' : '2px solid var(--muted)';
}
// Which choice row is pressed in the box that just closed (its contents stay until the next one).
function dispatchPickedChoice(){
  var b = document.querySelector('#dispatch-confirm [data-choice][aria-pressed="true"]');
  return b ? b.getAttribute('data-choice') : null;
}
function dispatchCrewById(id){ return id ? crewMembers.find(function(c){ return c.id === id; }) : null; }
function dispatchCrewDot(c){
  var col = c ? (c.color || crewAvatarColor(c.id)) : '#868e96';
  return '<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:'+col+';vertical-align:-1px;margin-right:6px"></span>';
}
function dispatchStopLabel(j){ return escHtml(j.name || j.city || ('#'+j.id))+' &middot; '+escHtml(j.city || '—')+' &middot; '+(j._isMaterial ? 'delivery' : j._isPickup ? 'pickup' : 'drop'); }
function dispatchSizeTag(j){
  if(j._isMaterial) return '<span title="'+escHtml(materialSummary(j))+'" style="display:inline-block;min-width:34px;text-align:center;font-size:13px;color:#fff;background:#b45309;border-radius:4px;padding:1px 5px">&#9968;&#65039;</span>';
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
// Both drivers' days before and after one stop changes hands, one small cell each.
// toId '' = back to the waiting list. Over 8 hours shows red.
function dispatchMoveSummaryHtml(job, fromId, toId){
  function others(id){ return _dispatchJobsCache.filter(function(x){ return x !== job && dispatchProposedCrewId(x) === id; }); }
  var warns = [];
  function cell(id, gains){
    var c = dispatchCrewById(id), h = '<div style="border:1px solid var(--border);border-radius:10px;padding:7px 10px;font-size:12.5px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">';
    if(!c){
      var pool = _dispatchJobsCache.filter(function(x){ return x !== job && !dispatchProposedCrewId(x); }).length;
      return h+'Waiting <span style="color:var(--muted)">'+(gains ? pool : pool+1)+' &rarr;</span> <b>'+(gains ? pool+1 : pool)+'</b></div>';
    }
    var o = others(id);
    var before = dispatchLoadOf(id, gains ? o : o.concat([job]));
    var after  = dispatchLoadOf(id, gains ? o.concat([job]) : o);
    if(gains && after.misses > before.misses) warns.push(escHtml(c.name)+' would miss a promised time with this on the run.');
    return h+dispatchCrewDot(c)+escHtml(c.name)+' <span style="color:var(--muted)">'+dispatchFmtTotal(before.mins)+' &rarr;</span> '
      + '<b style="color:'+(after.mins > DISPATCH_DAY_MINS ? 'var(--bad)' : 'var(--text)')+'">'+dispatchFmtTotal(after.mins)+'</b></div>';
  }
  var h = '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">'+cell(fromId, false)+cell(toId, true)+'</div>';
  if(toId && dispatchNeedsBigTruck(job) && toId !== dispatchBigTruckDriverId()) warns.push(DISPATCH_BIG_TRUCK_DRIVER+' only &mdash; a loaded '+binSizeLabel(job.binSize)+' needs the big truck.');
  warns.forEach(function(w){ h += '<div style="margin-top:8px;font-size:12px;background:#f59e0b1a;border:1px solid #f59e0b66;color:#92400e;border-radius:8px;padding:6px 10px">&#9888; '+w+'</div>'; });
  return h;
}
// One line for a stop in the box: "Collingwood drop".
function dispatchStopName(j){ return escHtml(j.city || j.name || '#'+j.id)+' '+(j._isMaterial ? 'delivery' : j._isPickup ? 'pickup' : 'drop'); }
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
    if(s === job || cur(s) !== toId || s._partnerId) return;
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
  function row(val, okLabel, on, left, right, tag){
    return '<button type="button" data-choice="'+val+'" data-ok="'+okLabel+'" aria-pressed="'+on+'" style="display:flex;align-items:center;gap:8px;width:100%;margin-top:6px;border-radius:9px;cursor:pointer;font-family:inherit;font-size:12.5px;color:var(--text);text-align:left;'
      + (on ? 'border:2px solid var(--accent);background:rgba(34,197,94,.10);padding:6px 9px' : 'border:1px solid var(--border);background:var(--surface);padding:7px 10px')+'">'
      + '<span data-dot style="width:14px;height:14px;border-radius:50%;flex:none;box-sizing:border-box;border:'+(on ? '5px solid var(--accent)' : '2px solid var(--muted)')+'"></span>'
      + left + '<span style="margin-left:auto;font-size:11.5px;color:var(--muted);white-space:nowrap">'+right+'</span>'+(tag || '')+'</button>';
  }
  var h = '<div style="margin-top:12px;font-size:13px;font-weight:800">Give one of '+escHtml(toName)+'&rsquo;s back?</div>';
  ideas.forEach(function(d, i){
    var r = dispatchCrewById(d.recv), s = d.stop;
    var lens = d.ids.map(function(id){ var c = dispatchCrewById(id); return (c ? escHtml(c.name) : '?')+' '+dispatchFmtTotal(d.after.lens[id]); }).join(' &middot; ');
    var diff = d.after.total - d.just.total;
    if(diff < -2) lens += ' &middot; '+dispatchFmtTotal(-diff)+' less driving';
    else if(diff > 2) lens += ' &middot; '+dispatchFmtTotal(diff)+' more driving';
    h += row(String(i), 'Move and swap', i === 0,
      dispatchSizeTag(s)+'<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+dispatchStopName(s)+' &rarr; '+(r ? escHtml(r.name) : '?')+'</span>', lens,
      i === 0 ? '<span style="font-size:10.5px;font-weight:700;padding:1px 6px;border-radius:6px;background:rgba(34,197,94,.14);color:var(--accent)">Best</span>' : '');
  });
  h += row('', 'Just move it', false, '<span>No swap, just move it</span>', escHtml(toName)+' '+dispatchFmtTotal(ideas[0].just.lens[ideas[0].ids[0]]), '');
  return h;
}
// What giving a stop to each working driver would do to their day, for the stop's
// menu: [{id, has, before, after, missMore, big}]. `has` is the driver it is on now.
// `partners` (an array, or null) move with it: see dispatchMovePartner.
function dispatchMoveOptions(job, partners){
  var moving = [job].concat(partners || []);
  var fromId = dispatchProposedCrewId(job) || '';
  function others(id){ return _dispatchJobsCache.filter(function(x){ return moving.indexOf(x) < 0 && dispatchProposedCrewId(x) === id; }); }
  return dispatchGetWorkingIds().filter(function(id){ return dispatchCrewById(id); }).map(function(id){
    var o = others(id), has = id === fromId;
    var before = dispatchLoadOf(id, has ? o.concat(moving) : o), after = dispatchLoadOf(id, o.concat(moving));
    return {id: id, has: has, before: before, after: after, missMore: after.misses > before.misses,
            big: moving.some(dispatchNeedsBigTruck) && id !== dispatchBigTruckDriverId()};
  });
}
// The stops that go with a stop (its swap-out, pair, double stack, or a stack and the
// pickup after it) move with it while they are on the same driver, so a hand move does
// not split them by accident. An array of the others (1 or 2 stops), or null when none.
function dispatchMovePartner(job){
  var own = dispatchProposedCrewId(job);
  var ps = dispatchUnitOf(job).filter(function(x){ return x !== job && dispatchProposedCrewId(x) === own; });
  return ps.length ? ps : null;
}
// Gives a stop (one leg of a job) to a driver, or back to "Needs a driver" with crewId ''.
// The stop's menu already shows what the move does to each driver's day, so the move
// saves at once (Jake 2026-12-17: a box on every move was clicked through unread).
// It asks first only when swapping one of the new driver's stops back would make the
// day shorter: that is a real choice. Undo my last change puts any move back.
// While plans are on screen a move changes the plan being looked at (Jake
// 2026-12-10); nothing is saved until Use Plan. `partners` (an array, or null) move too.
async function dispatchAssignJob(jobId, crewId, leg, partners){
  crewId = crewId || '';
  var plan = _dispatchPreview ? dispatchChosenPlan() : null;
  var job = _dispatchJobsCache.find(function(j){return String(j.id)===String(jobId);});
  if(!job) throw new Error('dispatchAssignJob: job '+jobId+' is not on this day');
  leg = job._isPickup ? 'pickup' : 'dropoff';
  var fromId = plan ? dispatchProposedCrewId(job) : ((leg === 'pickup' ? job.pickupCrewId : job.dropoffCrewId) || '');
  if(fromId === crewId) return;
  var to = dispatchCrewById(crewId), from = dispatchCrewById(fromId);
  // Swap ideas are worked out for one stop moving, so a stop moving with its partner gets none.
  var ideas = partners ? [] : dispatchSwapIdeas(job, fromId, crewId);
  var swap = null;
  if(ideas.length){
    var appt = dispatchApptTxt(job);
    var ok = await dispatchConfirm({title:'Give the '+dispatchStopName(job)+' to '+escHtml(to.name)+(plan ? ' in Plan '+plan.key : '')+'?',
      wide:true,
      sub: '#'+job.id+' &middot; '+escHtml(job.name || '—')+' &middot; '+binSizeLabel(job.binSize)
        + (appt ? ' &middot; <b style="color:var(--bad)">'+(job._isPickup ? 'picked up' : 'there')+' by '+dispatchFmtClock(dispatchParseClock(appt))+'</b>' : '')
        + '<br>Handing one of '+escHtml(to.name)+'&rsquo;s stops to someone else would make the day shorter.',
      body: dispatchMoveSummaryHtml(job, fromId, crewId) + dispatchSwapIdeasHtml(ideas, to.name),
      ok: 'Move and swap', cancel: from ? 'Keep it on '+escHtml(from.name) : 'Leave it'});
    if(!ok){ renderDispatch(); return; }
    // The box keeps its contents after it closes, so the choice can be read here.
    var picked = dispatchPickedChoice();
    swap = picked ? ideas[+picked] : null;
  }
  if(plan){ dispatchEditPlan(job, crewId, swap, partners); return; }
  var writes = [{jobId: job.id, leg: leg, crewId: crewId}];
  (partners || []).forEach(function(p){ writes.push({jobId: p.id, leg: p._isPickup ? 'pickup' : 'dropoff', crewId: crewId}); });
  if(swap) writes.push({jobId: swap.stop.id, leg: swap.stop._isPickup ? 'pickup' : 'dropoff', crewId: swap.recv});
  await dispatchApplyPlan(writes);
  writes.forEach(function(w){
    var j = _dispatchJobsCache.find(function(x){ return String(x.id) === String(w.jobId); });
    if(w.leg === 'pickup') j.pickupCrewId = w.crewId || null; else j.dropoffCrewId = w.crewId || null;
  });
  var withTxt = !partners ? '' : partners.length === 1 ? ' and its '+(partners[0]._isPickup ? 'pickup' : 'drop') : ' and the '+partners.length+' stops that go with it';
  toast((job.city || job.name || '#'+job.id)+' '+(job._isPickup ? 'pickup' : 'drop')+withTxt
    + (to ? ' → '+to.name : (partners ? ' are' : ' is')+' waiting for a driver again')
    + (swap ? ', and '+(swap.stop.city || 'the other stop')+' → '+dispatchCrewById(swap.recv).name : '')+'. Undo my last change puts it back.');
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
  // Partners (swap-out, pair, double stack, a stack and its pickup) travel as one unit, so they land on one truck.
  var seen = {};
  var units = [];
  _dispatchJobsCache.forEach(function(j){
    if(seen[j.id]) return;
    var us = dispatchUnitOf(j);
    us.forEach(function(x){ seen[x.id] = true; });
    var appts = us.map(dispatchApptOf).filter(function(t){ return t != null; });
    units.push({jobs: us,
                total: us.reduce(function(s,x){ return s+(x._estMinutes||0); },0),
                appt: appts.length ? Math.min.apply(null, appts) : null,
                needsBig: us.some(dispatchNeedsBigTruck)});
  });
  var lanes = {}; working.forEach(function(id){ lanes[id] = []; });
  var unitsToAssign, assignments = [];
  if(mode === 'all'){
    unitsToAssign = units;
  } else {
    // Fill only: keep existing assignments — they seed each lane's simulated day
    _dispatchJobsCache.forEach(function(j){ var c = legAssigned(j); if(c && lanes[c]) lanes[c].push(j); });
    unitsToAssign = units.filter(function(u){ return u.jobs.every(function(j){ return !legAssigned(j); }); });
    // Half of a unit already set by hand: the open half follows it onto the same truck.
    units.forEach(function(u){
      var set = u.jobs.filter(legAssigned), open = u.jobs.filter(function(j){ return !legAssigned(j); });
      if(!set.length || !open.length) return;
      var id = legAssigned(set[0]);
      if(!lanes[id]) return;
      open.forEach(function(j){
        if(dispatchNeedsBigTruck(j) && id !== dispatchBigTruckDriverId()) return;
        lanes[id].push(j);
        assignments.push({jobId: j.id, crewId: id, leg: j._isPickup ? 'pickup' : 'dropoff'});
      });
    });
    if(!unitsToAssign.length && !assignments.length) return {error:'All jobs are already assigned — nothing to fill.'};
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
  var flagged = [];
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
    var w = await db.from('jobs').update(u2).eq('job_id', jid);
    if(w.error){ toast('Driver not saved on job '+jid+': '+w.error.message, 'error'); throw new Error('dispatchApplyPlan: '+w.error.message); }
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
// Only YOUR last change (Jake 2026-12-17): with Rachel and Kelly both on the board,
// Undo could take back the other one's work. The log names the person by the part of
// their sign-in before the @, so that is what is matched.
var DISPATCH_UNDO_GAP_MS = 5*1000;
var DISPATCH_DRIVER_FIELDS = {'Drop-off Driver':'dropoff_crew_id', 'Pickup Driver':'pickup_crew_id'};
async function dispatchUndoLastChange(){
  if(_dispatchPreview){ toast('Use or cancel the plan on screen first.'); return; }
  var ids = _dispatchJobsCache.map(function(j){ return j.id; });
  if(!ids.length){ toast('Nothing on this day to undo.'); return; }
  if(!currentUser || !currentUser.email) throw new Error('dispatchUndoLastChange: nobody is signed in');
  // The job history names people the way the app does (their username, else the part of
  // the sign-in before the @). The email prefix alone never matched, so Undo found nothing.
  var me = currentUser.displayName;
  var r = await db.from('job_changes').select('job_id,field_name,old_value,changed_by,changed_at')
    .in('job_id', ids).in('field_name', Object.keys(DISPATCH_DRIVER_FIELDS)).eq('changed_by', me)
    .order('changed_at', {ascending:false}).limit(400);
  if(r.error){ toast('Could not read the job history: '+r.error.message, 'error'); return; }
  var rows = r.data || [];
  if(!rows.length){ toast('You have not changed a driver on this day.'); return; }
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
  var ok = await dispatchConfirm({title:'Undo your change from '+when+'?',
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
  s.splits = dispatchSplitTowns(by);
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
  // A rebuilt plan can come out more even still.
  cands.forEach(function(c){ if(dispatchKeyLess(evenKey(c), evenKey(best))) best = c; });
  cap = best.stats.longest + DISPATCH_EVEN_SLACK;
  maxGap = (best.stats.longest - best.stats.shortest) + DISPATCH_EVEN_SLACK;
  function fair(c){ return c.stats.misses <= best.stats.misses && c.plan.flagged.length <= best.plan.flagged.length; }
  function close(c){ return c.stats.longest <= cap && c.stats.longest - c.stats.shortest <= maxGap; }
  // Plan A is the most even plan, unless one about as even sends fewer trucks to the
  // same far town (Jake 2026-12-17, after Midland went to two trucks on Dec 16).
  cands.forEach(function(c){
    if(c === best || !fair(c) || !close(c)) return;
    if(dispatchKeyLess([c.stats.splits.length].concat(evenKey(c)), [best.stats.splits.length].concat(evenKey(best)))) best = c;
  });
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
    var tag = c === best ? 'Suggested' : c.r.goal === 'even' ? 'Another even split' : c.r.tag;
    var sub = c === best ? (st.splits.length ? 'the most even day' : 'the most even day, each far town on one truck')
            : c.r.goal === 'even' ? (close(c) ? 'as even, other stops swapped' : 'a little less even, other stops')
            : c.r.sub + (close(c) ? '' : ', a little less even');
    opts.push({key: String.fromCharCode(65 + opts.length), tag: tag, sub: sub, plan: c.plan, stats: st});
  });
  var note = opts.length < count
    ? 'Only '+opts.length+' different even day'+(opts.length===1?'':'s')+' fit today'+(mode === 'fill' ? ' with what is already set by hand. Try "The whole day again" under More choices.' : '.')
    : '';
  return {options: opts, note: note};
}
// Suggest a plan shows the suggested plan and one other (Jake 2026-12-17: the 3-to-5
// plan screen was too many choices for someone who plans once a week). More can be
// asked for under "More choices".
function dispatchPlanCount(){
  var n = parseInt(localStorage.getItem('dispatch_plan_count2'), 10);
  return n >= 2 && n <= 5 ? n : 2;
}
// Suggest a plan: the stops with no driver yet when there are any, otherwise the whole day.
function dispatchMakePlans(){
  if(_dispatchPreview){ toast('Use or cancel the plan on screen first.'); return; }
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
  localStorage.setItem('dispatch_plan_count2', String(n));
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
function dispatchEditPlan(job, crewId, swap, partners){
  var p = _dispatchPreview, o = dispatchChosenPlan();
  function setLeg(j, id){
    var leg = j._isPickup ? 'pickup' : 'dropoff';
    o.plan.assignments = o.plan.assignments.filter(function(a){ return !(String(a.jobId) === String(j.id) && a.leg === leg); });
    o.plan.assignments.push({jobId: j.id, crewId: id || null, leg: leg});
    o.plan.flagged = o.plan.flagged.filter(function(f){ return f !== j; });
  }
  setLeg(job, crewId);
  (partners || []).forEach(function(p){ setLeg(p, crewId); });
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
  return '<button class="dp-chip'+(on?' on':'')+'" onclick="'+onclick+'" aria-pressed="'+on+'">'+label+'</button>';
}
// One card per plan; clicking one draws it on the board. Plain words only: each
// driver's stops and hours, the longest day, promised times, and any far town that
// two trucks would go to. Styled by app-dispatch-map.js (the dp- classes).
function dispatchPlanCardsHtml(){
  var p = _dispatchPreview;
  return '<div class="dp-cards">' + p.options.map(function(o){
    var s = o.stats, on = o.key === p.chosen;
    var areas = o.plan.areaNames || {};
    var rows = s.lanes.map(function(l){
      var c = dispatchCrewById(l.id), col = c ? (c.color || crewAvatarColor(c.id)) : '#868e96';
      return '<div class="dp-row"><span class="dp-nm"><b>'+(c ? escHtml(c.name) : '?')+'</b> '+l.stops+' stop'+(l.stops===1?'':'s')+'</span>'
        + '<span class="dp-bar"><i style="width:'+Math.min(100, Math.round(l.len / DISPATCH_DAY_MINS * 100))+'%;background:'+col+'"></i></span>'
        + '<span class="dp-len">'+dispatchFmtTotal(l.len)+'</span>'
        + (areas[l.id] ? '<span class="dp-area">'+areas[l.id]+'</span>' : '')+'</div>';
    }).join('');
    var lines = ['Longest day '+dispatchFmtTotal(s.longest)+', shortest '+dispatchFmtTotal(s.shortest || 0)];
    lines.push(s.misses ? '<span class="dp-bad">&#9888; Misses '+s.misses+' promised time'+(s.misses===1?'':'s')+'</span>'
                        : '<span class="dp-mut">Every promised time made</span>');
    s.splits.forEach(function(sp){ lines.push('<span class="dp-warn">&#9888; '+escHtml(dispatchSplitText(sp))+'</span>'); });
    if(s.earlyPicks) lines.push('<span class="dp-warn">'+s.earlyPicks+' pickup'+(s.earlyPicks===1?'':'s')+' before 10 AM (far town)</span>');
    lines.push('<span class="dp-mut">'+(o.key === 'A' ? s.moved+' stop'+(s.moved===1?'':'s')+' get a new driver' : s.differ+' stop'+(s.differ===1?'':'s')+' different from Plan A')+'</span>');
    return '<button class="dp-card'+(on ? ' on' : '')+'" onclick="dispatchChoosePlan(\''+o.key+'\')" aria-pressed="'+on+'">'
      + '<div class="dp-ch"><b>Plan '+o.key+'</b><span class="dp-tag">'+o.tag+'</span>'
      + (o.edited ? '<span class="dp-tag me">changed by you</span>' : '')
      + (on ? '<span class="dp-on">&#10003; on the board</span>' : '')+'</div>'
      + '<div class="dp-sub">'+o.sub+'</div>'
      + rows
      + '<div class="dp-lines">'+lines.join('<br>')+'</div></button>';
  }).join('') + '</div>' + (p.note ? '<div class="dp-note">'+p.note+'</div>' : '');
}
var _dispatchPlanMore = false;   // "More choices" open under the plans
// Shown while plans are up: the plans, then use one or cancel. How many plans and
// which stops sit under "More choices".
function dispatchPreviewBannerHtml(){
  var p = _dispatchPreview;
  if(!p) return '';
  var h = '<div class="dp-banner"><div class="dp-head">';
  h += '<div class="dp-title"><b>Suggested plan &mdash; nothing saved yet</b>';
  h += '<small>'+(p.mode === 'fill' ? 'For the stops with no driver. ' : 'For the whole day. ')+'The map and the board show the plan you click. Moving a stop changes the plan.</small></div>';
  h += '<div class="dp-btns"><button class="dp-cancel" onclick="dispatchDiscardPreview()">Cancel</button>';
  h += '<button class="dp-use" onclick="dispatchApplyPreview()">Use Plan '+p.chosen+'</button></div></div>';
  h += dispatchPlanCardsHtml();
  h += '<button class="dp-more" onclick="_dispatchPlanMore=!_dispatchPlanMore;renderDispatch()">'+(_dispatchPlanMore ? '&#9662;' : '&#9656;')+' More choices</button>';
  if(_dispatchPlanMore){
    h += '<div class="dp-morebox"><span class="dp-lbl">Plans to compare</span>';
    [2,3,4,5].forEach(function(n){ h += dispatchChipHtml('dispatchPlansSetCount('+n+')', String(n), p.count === n); });
    h += '<span class="dp-lbl">Plan</span>';
    h += dispatchChipHtml("dispatchPlansSetMode('fill')", 'Only stops with no driver', p.mode === 'fill');
    h += dispatchChipHtml("dispatchPlansSetMode('all')", 'The whole day again', p.mode === 'all');
    h += '</div>';
  }
  return h + '</div>';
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
  await needTool('dispatch');
  if(!Object.keys(_dispatchCityTimes).length) await dispatchLoadCityTimes();
  if(!_dispatchDate) _dispatchDate = todayStr();
  var workingIds = dispatchGetWorkingIds();
  var todayJobs = await dispatchLoadJobs(_dispatchDate);
  _dispatchJobsCache = todayJobs;
  _dispatchGeofences = await dispatchLoadGeofences(todayJobs.map(function(j){return j.id;}));
  _dispatchVisits = await dispatchLoadVisits(_dispatchDate);
  _dispatchChosen = await dispatchLoadChosenDrivers(todayJobs.map(function(j){return j.id;}));
  todayJobs.forEach(function(j){
    // A material delivery is one stop driven by its drop-off driver; it never pairs,
    // stacks or swaps with a bin (both flags false keeps it out of all three).
    j._isMaterial = j.service === 'Material Delivery';
    j._isPickup = !j._isMaterial && (j.binPickup === _dispatchDate);
    j._isDelivery = !j._isMaterial && (j.binDropoff === _dispatchDate && !j._isPickup);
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
  var partners = dispatchMarkPartners(todayJobs);
  todayJobs.forEach(function(j){
    j._cityUnknown = !dispatchJobCoord(j) && !dispatchCityKnown(j.city);   // no coordinate AND no town row: the 20-min guess
    j._estMinutes = dispatchEstimateMinutes(j);
  });
  // A preview never touches the loaded jobs: what is drawn follows the plan on screen,
  // and nothing is written until Use Plan.
  if(_dispatchPreview && _dispatchPreview.date !== _dispatchDate) _dispatchPreview = null;
  var laneSet = {};
  workingIds.forEach(function(id){ laneSet[id] = true; });
  todayJobs.forEach(function(j){ var c = j._isPickup ? j.pickupCrewId : j.dropoffCrewId; if(c) laneSet[c]=true; });
  var laneIds = Object.keys(laneSet).filter(function(id){ return dispatchCrewById(id); });
  // One page (Jake 2026-12-17): the map and every driver's stop list side by side,
  // drawn by app-dispatch-map.js. While plans are up it shows the chosen plan.
  var byLane = {}, waiting = [];
  laneIds.forEach(function(id){ byLane[id] = []; });
  todayJobs.forEach(function(j){ var c = dispatchProposedCrewId(j); if(c && byLane[c]) byLane[c].push(j); else waiting.push(j); });
  DispatchMap.render(host, {date: _dispatchDate, jobs: todayJobs, laneIds: laneIds, workingIds: workingIds, byLane: byLane,
    unassigned: waiting, planning: !!_dispatchPreview, partners: partners});
  dispatchFillMissingCoords();
}

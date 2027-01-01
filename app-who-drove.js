// ── WHO DROVE? (Jake, 2026-12-31) ────────────────────────────────────────────
// Kevin was off and the Hino 2016 did his three bins and Neil's two, but every job still
// said Kevin and Neil. The GPS knows which TRUCK went to each stop, never which PERSON, so
// it only asks: one press on a name puts that driver on every bin stop the truck did that
// day. The GPS never changes a job by itself.
//
// Asked when the driver on a job doesn't fit the truck that went there: the truck is
// normally somebody else's, or the driver normally drives another truck. "Normally" is
// read off the last 45 days of stops (nobody types in who has which truck). A truck and a
// driver with no usual partner are left alone.
//
// Today's stops are asked about from 3 PM, the last few days' any time, never on a Monday
// before 2 PM. The answer is kept in vehicle_assignments, so nobody is asked twice. A stop
// made after the answer asks again.
(function(){
  'use strict';

  var HISTORY_DAYS = 45, LOOK_BACK = 4, MIN_STAY = 3 * 60000;
  var USUAL_STOPS = 5;                 // this many stops, and over half, makes it "their" truck
  var CHECK_MS = 15 * 60000, SNOOZE_MS = 60 * 60000;
  var _usual = null, _checkedAt = 0, _asking = false;

  function snoozeKey(){ return 'jjWhoDrove:' + currentUser.id; }

  // Every bin drop or pickup a truck really stopped at since `from`.
  async function stopsSince(from){
    var r = await db.from('geofence_visits').select('device_id,job_id,entered_at,exited_at,inside')
      .gte('entered_at', new Date(from + 'T00:00:00').toISOString()).order('entered_at');
    if(r.error) throw new Error('Who drove: truck visits failed to load: ' + r.error.message);
    var visits = r.data.filter(function(v){
      return v.inside || (v.exited_at && new Date(v.exited_at) - new Date(v.entered_at) >= MIN_STAY);
    });
    if(!visits.length) return [];
    var ids = visits.map(function(v){ return v.job_id; }).filter(function(id, i, all){ return all.indexOf(id) === i; });
    var q = await db.from('jobs').select('job_id,name,status,bin_dropoff,bin_pickup,dropoff_crew_id,pickup_crew_id')
      .eq('service', 'Bin Rental').in('job_id', ids);
    if(q.error) throw new Error('Who drove: jobs failed to load: ' + q.error.message);
    var byId = {};
    q.data.forEach(function(j){ byId[j.job_id] = j; });
    return visits.map(function(v){
      var j = byId[v.job_id], day = ymdLocal(new Date(v.entered_at));
      if(!j || j.status === 'Cancelled') return null;
      var leg = j.bin_dropoff === day ? 'drop' : j.bin_pickup === day ? 'pick' : '';
      if(!leg) return null;             // the truck was there on some other day
      return {dev: v.device_id, day: day, at: v.entered_at, leg: leg, id: j.job_id, name: j.name,
              who: (leg === 'drop' ? j.dropoff_crew_id : j.pickup_crew_id) || ''};
    }).filter(Boolean);
  }

  // The one partner that has most of the stops: whose truck it is, or which truck is theirs.
  function usualOf(stops, by, other){
    var n = {}, out = {};
    stops.forEach(function(s){ if(s[by] && s[other]){ var t = n[s[by]] = n[s[by]] || {}; t[s[other]] = (t[s[other]] || 0) + 1; } });
    Object.keys(n).forEach(function(k){
      var all = 0, best = '';
      Object.keys(n[k]).forEach(function(x){ all += n[k][x]; if(!best || n[k][x] > n[k][best]) best = x; });
      if(n[k][best] >= USUAL_STOPS && n[k][best] > all / 2) out[k] = best;
    });
    return out;
  }
  async function loadUsual(today){
    if(_usual && _usual.day === today) return _usual;
    var past = (await stopsSince(_jjbPlus(today, -HISTORY_DAYS))).filter(function(s){ return s.day < _jjbPlus(today, -LOOK_BACK); });
    var count = {};
    past.forEach(function(s){ if(s.who) count[s.who] = (count[s.who] || 0) + 1; });
    _usual = {day: today, driver: usualOf(past, 'dev', 'who'), truck: usualOf(past, 'who', 'dev'),
              people: Object.keys(count).sort(function(a, b){ return count[b] - count[a]; })};
    return _usual;
  }

  function doesntFit(s, u){
    if(!s.who) return true;
    return !!(u.driver[s.dev] && u.driver[s.dev] !== s.who) || !!(u.truck[s.who] && u.truck[s.who] !== s.dev);
  }

  // The oldest truck and day still waiting for an answer, or null.
  async function nextQuestion(){
    var today = todayStr(), from = _jjbPlus(today, -LOOK_BACK), u = await loadUsual(today);
    var res = await Promise.all([
      stopsSince(from),
      db.from('vehicles').select('vid,name,geotab_device_id').not('geotab_device_id', 'is', null),
      db.from('vehicle_assignments').select('vid,crew_member_id,assignment_date,created_at').gte('assignment_date', from).order('created_at')
    ]);
    [res[1], res[2]].forEach(function(r){ if(r.error) throw new Error('Who drove: ' + r.error.message); });
    var stops = res[0], groups = {};
    stops.forEach(function(s){ var k = s.day + '|' + s.dev; (groups[k] = groups[k] || []).push(s); });
    var truckOf = {}, answer = {};
    res[1].data.forEach(function(v){ truckOf[v.geotab_device_id] = v; });
    res[2].data.forEach(function(a){ answer[a.assignment_date + '|' + a.vid] = a; });   // latest wins
    var keys = Object.keys(groups).sort();
    for(var i = 0; i < keys.length; i++){
      var g = groups[keys[i]], day = g[0].day, truck = truckOf[g[0].dev];
      if(!truck || (day === today && new Date().getHours() < 15)) continue;
      var a = answer[day + '|' + truck.vid];
      var odd = g.filter(function(s){
        if(!doesntFit(s, u)) return false;
        if(a && (s.who === a.crew_member_id || new Date(s.at) <= new Date(a.created_at))) return false;
        // The driver's own truck was there that day too: that was them, the other only passed by.
        return !stops.some(function(x){ return x.id === s.id && x.day === day && x.dev === u.truck[s.who]; });
      });
      if(odd.length) return {day: day, truck: truck, stops: g, odd: odd, all: stops, usual: u, truckOf: truckOf};
    }
    return null;
  }

  function nameOf(id){ var c = crewMembers.find(function(x){ return x.id === id; }); return c ? c.name : ''; }
  function clock(iso){ return new Date(iso).toLocaleTimeString('en-US', {hour:'numeric', minute:'2-digit'}); }

  async function ask(q){
    var today = todayStr(), u = q.usual;
    var when = q.day === today ? 'today' : 'on ' + new Date(q.day + 'T12:00:00').toLocaleDateString('en-US', {weekday:'long', month:'short', day:'numeric'});
    var n = q.stops.length, mine = {};
    q.stops.forEach(function(s){ mine[s.who] = (mine[s.who] || 0) + 1; });
    var on = Object.keys(mine).filter(Boolean);
    var face = function(id, size){ return teamAvatar(nameOf(id), crewAvatarColor(id), size); };
    var count = function(x){ return x + (x === 1 ? ' stop' : ' stops'); };
    var odd = q.odd.map(function(s){ return s.who; }).filter(Boolean)[0], own = odd && u.truck[odd];
    // One line on why it asks.
    var why = !on.length ? 'Nobody is down as the driver yet.'
      : !odd ? 'Some of these jobs have no driver yet.'
      : on.length > 1 ? 'One truck did every stop, so it was probably one driver.'
      : own && own !== q.truck.geotab_device_id && !q.all.some(function(s){ return s.day === q.day && s.dev === own; })
        ? nameOf(odd) + ' usually drives the ' + q.truckOf[own].name + ', and it made no bin stops ' + when + '.'
      : own && own !== q.truck.geotab_device_id ? nameOf(odd) + ' usually drives the ' + q.truckOf[own].name + '.'
      : 'The ' + q.truck.name + ' is usually ' + nameOf(u.driver[q.truck.geotab_device_id]) + '\'s truck.';
    var html = '<div class="wd-two"><section><h3>The jobs say</h3>'
      + (on.map(function(id){ return '<div class="wd-who">' + face(id, 40) + '<span>' + escHtml(nameOf(id)) + '</span><span>' + count(mine[id]) + '</span></div>'; }).join('')
        || '<div class="wd-who">No driver</div>')
      + '</section><section><h3>The truck\'s GPS says</h3><div class="wd-who">' + mascotHTML('truck-r', 46) + '<span>' + escHtml(q.truck.name) + '</span><span>'
      + (n > 1 ? 'all ' : '') + count(n) + '</span></div></section></div>'
      + '<p class="wd-why">' + escHtml(why) + '</p>'
      + '<ul class="wd-stops">' + q.stops.map(function(s){ return '<li><b>' + clock(s.at) + '</b>' + escHtml(s.name || '') + '</li>'; }).join('') + '</ul>'
      + '<div class="wd-do">Press the person who was driving<small>Their name goes on ' + (n === 1 ? 'this job' : n === 2 ? 'both jobs' : 'all ' + n + ' jobs') + '.</small></div>';
    var first = u.driver[q.truck.geotab_device_id];
    var people = [first].concat(u.people, on).filter(function(id, i, all){ return id && nameOf(id) && all.indexOf(id) === i; });
    var who = await jjAsk({guy: 'truck-r', title: 'Who drove the ' + q.truck.name + ' ' + when + '?', html: html,
      buttons: people.map(function(id){ return {html: face(id, 38), t: nameOf(id), v: id, cls: 'go'}; }).concat([{t: 'Someone else', v: 'other'}])});
    if(who === 'other') who = await jjAsk({guy: 'truck-r', title: 'Who drove the ' + q.truck.name + ' ' + when + '?',
      buttons: crewMembers.filter(function(c){ return c.active !== false && people.indexOf(c.id) < 0; }).map(function(c){ return {html: face(c.id, 34), t: c.name, v: c.id}; })});
    if(!who){ localStorage.setItem(snoozeKey(), String(Date.now() + SNOOZE_MS)); return; }
    await save(q, who);
  }

  async function save(q, who){
    var changed = 0;
    for(var i = 0; i < q.stops.length; i++){
      var s = q.stops[i], key = s.leg === 'drop' ? 'dropoffCrewId' : 'pickupCrewId', f = {};
      if(s.who === who) continue;
      f[key] = who;
      var r = await patchJob(s.id, f);
      if(r.error) return;               // patchJob said so; no answer is kept, so it asks again
      var j = jobs.find(function(x){ return x.id === s.id; });
      if(j) j[key] = who;
      changed++;
    }
    var a = await db.from('vehicle_assignments').upsert(
      {vid: q.truck.vid, crew_member_id: who, assignment_date: q.day, created_at: new Date().toISOString()},
      {onConflict: 'vid,crew_member_id,assignment_date'});
    if(a.error) throw new Error('Who drove: the answer did not save: ' + a.error.message);
    toast(changed ? nameOf(who) + ' is now on ' + changed + (changed === 1 ? ' job.' : ' jobs.') : 'Got it, ' + nameOf(who) + ' did those.');
    refresh();
    _checkedAt = 0;                     // there may be another truck waiting
  }

  function due(){
    if(!currentUser || currentRole === 'viewer' || window.JJPhoneMode || _asking || Date.now() - _checkedAt < CHECK_MS) return false;
    if(_jjbBlocked() || document.querySelector('.modal-overlay.open')) return false;
    if(localStorage.getItem(_jjbSeenKey()) !== todayStr()) return false;    // the morning brief goes first
    var now = new Date();
    if(now.getDay() === 1 && now.getHours() < FG_MONDAY_HOUR) return false;
    return Date.now() >= Number(localStorage.getItem(snoozeKey()) || 0);
  }
  async function tick(){
    if(!due()) return;
    _asking = true;
    try {
      _checkedAt = Date.now();
      var q = await nextQuestion();
      if(q && !_jjbBlocked() && !document.querySelector('.modal-overlay.open')) await ask(q);
    } finally { _asking = false; }
  }
  window.WhoDrove = {tick: tick, next: nextQuestion, ask: ask};
  setInterval(function(){ tick().catch(function(e){ console.error('who-drove:', e); }); }, 60000);
})();

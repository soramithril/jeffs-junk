// ── MORNING BRIEF — one glance (v780) ────────────────────────────────────────
// First dashboard visit of the day, per person, opens one small pop-up: a hello, one
// line, and at most THREE big tiles (Jake, 2026-11-30: the list was "way too long too
// many clicks... they don't like reading"). A tile is a picture, a number and three or
// four words. One tap closes the brief and opens the screen where that job is done.
// More than three wait behind "+N more". The footer is the day's counts and Looks good.
// A tile turns to a green Done when its jobs get handled, from anywhere in the app:
// the tiles are rebuilt from the data, never from clicks here.
//
// Each person gets their own tiles (Jake, 2026-10-23):
//  - Rachel starts at 3 pm and "always forgets to email the confirmations": emails,
//    bins back from today's pickups, bin numbers, and calls for tomorrow's pickups.
//  - Barbara: quotes waiting on an answer, and crew who are off but on a job today.
//  - Everyone else (Kelly, Jake…): stops with no driver, bins stuck on cancelled or
//    undropped jobs, emails, bin numbers, quotes, and bins out a week or more with no
//    pickup date (Jake, 2026-11-16: "Kelly always forgets bins are out").
//
// "Done" is remembered per person per day in localStorage (jjBrief2:<name>:<date>): the
// tiles that had something in them today. When every one is done the brief opens once
// more by itself to say all clear. Before this it was a reminder list with a link per
// line (v706-v779), and before that one question at a time (v473-v705).
// The pop-up shell (#morning-brief-modal, #mb-card, #mb-body) is in index.html; the old
// greeting pane and vibe layers inside it are hidden by app-brief.css.

var _jjbWait = null;      // retry timer while a booking form is in the way
var _jjbTimer = null;     // auto-close, only when there is nothing on the list
var _jjbGo = {};          // tile key -> the screen it opens

var JJB_LEG_COLS = 'job_id,name,city,service,status,date,bin_dropoff,bin_pickup,fb_date,junk_date,dropoff_crew_id,pickup_crew_id,assigned_crew_ids,bin_instatus,bin_bid,bin_size,confirmed,bin_will_call,bin_live_load';
var JJB_OTHER_SERVICES = ['Junk Removal', 'Furniture Pickup', 'Furniture Delivery'];
var JJB_NODATE_DAYS = 7;  // a bin with no pickup date comes up once it has been out this long

function _jjbName(){ return (currentUser && currentUser.displayName) ? currentUser.displayName : ''; }
function _jjbWho(){
  var first = _jjbName().trim().split(' ')[0].toLowerCase();
  if(first === 'rachel') return 'rachel';
  if(first === 'barbara' || first === 'barb') return 'barbara';
  return 'office';
}
function _jjbSeenKey(){ return 'jjBriefDay:' + _jjbName(); }
function _jjbStoreKey(){ return 'jjBrief2:' + _jjbName() + ':' + todayStr(); }
function _jjbLoad(){
  var raw = localStorage.getItem(_jjbStoreKey());
  return raw ? JSON.parse(raw) : { order: [], lines: {}, clear: false };
}
function _jjbSave(st){ localStorage.setItem(_jjbStoreKey(), JSON.stringify(st)); }
function _jjbPlus(dateStr, n){ var d = new Date(dateStr + 'T12:00:00'); d.setDate(d.getDate() + n); return ymdLocal(d); }
function _jjbOtherDate(j){
  return (j.service === 'Furniture Pickup' || j.service === 'Furniture Delivery') ? (j.fb_date || j.date) : (j.junk_date || j.date);
}
function _jjbS(n, one, many){ return n === 1 ? one : many; }

// Every stop on the given days: bin drops, bin pickups, and junk/furniture jobs.
// Shared with the "tomorrow fully dispatched" convoy below.
async function jjbStops(days){
  var list = days.join(',');
  var res = await Promise.all([
    db.from('jobs').select(JJB_LEG_COLS).eq('service', 'Bin Rental').in('bin_dropoff', days).neq('status', 'Cancelled'),
    db.from('jobs').select(JJB_LEG_COLS).eq('service', 'Bin Rental').in('bin_pickup', days).neq('status', 'Cancelled'),
    db.from('jobs').select(JJB_LEG_COLS).in('service', JJB_OTHER_SERVICES).neq('status', 'Cancelled')
      .or('date.in.(' + list + '),junk_date.in.(' + list + '),fb_date.in.(' + list + ')')
  ]);
  res.forEach(function(r){ if(r.error) throw new Error('Morning brief: day query failed: ' + r.error.message); });
  var stops = [];
  res[0].data.forEach(function(j){ stops.push({ leg: 'drop', day: j.bin_dropoff, j: j, driver: j.dropoff_crew_id }); });
  // A live load is one truck visit, shown on the drop side only.
  res[1].data.forEach(function(j){ if(!j.bin_live_load) stops.push({ leg: 'pick', day: j.bin_pickup, j: j, driver: j.pickup_crew_id }); });
  res[2].data.forEach(function(j){
    var d = _jjbOtherDate(j);
    if(days.indexOf(d) >= 0) stops.push({ leg: 'other', day: d, j: j, driver: (j.assigned_crew_ids || []).length ? 'crew' : null });
  });
  return stops;
}

async function _jjbGather(){
  var today = todayStr(), tomorrow = _jjbPlus(today, 1);
  var stopsP = jjbStops([today, tomorrow]);
  // Bins stranded by a cancelled job: cancelling hides a job from every list, so a bin
  // still marked dropped on one has nothing else chasing it (bin 20-07 sat seven weeks).
  var strandedP = db.from('jobs').select('job_id,name,address,city,bin_bid,bin_pickup')
    .eq('service', 'Bin Rental').eq('status', 'Cancelled').eq('bin_instatus', 'dropped')
    .not('bin_bid', 'is', null).neq('bin_bid', '');
  // A bin number put on ahead of the day, or a dropped job whose date moved: the day came
  // and nobody marked it out, so the bin still shows in the yard. Yesterday and back
  // (a bin due out this afternoon hasn't gone yet), thirty-day floor.
  var undroppedP = db.from('jobs').select('job_id,name,city,bin_bid,bin_dropoff,bin_instatus')
    .eq('service', 'Bin Rental').neq('status', 'Cancelled').not('bin_bid', 'is', null).neq('bin_bid', '')
    .lte('bin_dropoff', _jjbPlus(today, -1)).gte('bin_dropoff', _jjbPlus(today, -30));
  // Bins out with no pickup date: nothing ever makes them due, so they get forgotten
  // (on 2026-11-16, 16 of the 35 bins out had no date). Will-calls are left out (Jake,
  // 2026-12-01): there the customer rings in when the bin is ready.
  var noDateP = db.from('jobs').select('job_id,bin_dropoff,date')
    .eq('service', 'Bin Rental').eq('bin_instatus', 'dropped').neq('status', 'Cancelled').is('bin_pickup', null)
    .not('bin_will_call', 'is', true);
  await _loadUnassignedBinAlertJobs(true);
  var res = await Promise.all([stopsP, strandedP, undroppedP, qfDueQuotes(), noDateP]);
  [res[1], res[2], res[4]].forEach(function(r){ if(r.error) throw new Error('Morning brief: bin query failed: ' + r.error.message); });

  var stops = res[0];
  var todayStops = stops.filter(function(s){ return s.day === today; });
  var tomorrowStops = stops.filter(function(s){ return s.day === tomorrow; });
  var awayIds = {};
  // Away = booked off all day (the same booking-off the driver picker warns about). A
  // part-day booking isn't "away".
  crewMembers.forEach(function(c){ if(crewStatusForDate(c.id, today).state === 'off') awayIds[c.id] = 1; });
  return {
    today: today,
    todayStops: todayStops,
    noDriver: todayStops.filter(function(s){ return !s.driver && !(s.leg === 'pick' && s.j.bin_instatus === 'pickedup'); }),
    backToday: todayStops.filter(function(s){ return s.leg === 'pick' && s.j.bin_instatus === 'dropped'; }),
    calls: tomorrowStops.filter(function(s){
      return !s.j.confirmed && (s.leg === 'pick' || s.j.service === 'Furniture Pickup' || s.j.service === 'Furniture Delivery');
    }),
    crewClash: todayStops.filter(function(s){
      return s.leg === 'other' && (s.j.assigned_crew_ids || []).some(function(id){ return awayIds[id]; });
    }),
    stranded: res[1].data,
    undropped: res[2].data.filter(function(r){ return !r.bin_instatus; }),
    emails: needsEmailJobs().slice().sort(function(a, b){ return _needsEmailDate(a) < _needsEmailDate(b) ? -1 : 1; }),
    binNum: _getUnassignedBinJobs(),
    quotes: res[3],
    noDate: res[4].data.filter(function(j){ return binDaysOut(j.bin_dropoff || j.date) >= JJB_NODATE_DAYS; })
  };
}

// The lines for this person, built fresh from the data every time. ids = what is still
// outstanding on that line; a line with no ids left is done. A line is a tile: a picture,
// the number, three or four words, and the one screen it opens.
var JJB_LVL = { bad: 0, warn: 1, info: 2 };
var JJB_SHOW = 3;
function _jjbLines(d, who){
  var L = [], office = who === 'office', barb = who === 'barbara', rach = who === 'rachel';
  function line(key, em, lvl, ids, one, many, go){
    L.push({ key: key, em: em, lvl: lvl, ids: ids, label: _jjbS(ids.length, one, many), go: go });
  }
  if(office){
    line('nodriver', '🚛', 'warn', d.noDriver.map(function(s){ return s.leg + ':' + s.j.job_id; }),
      'stop needs a driver', 'stops need a driver', function(){ go('dispatch'); });
    line('stranded', '🚫', 'bad', d.stranded.map(function(j){ return j.job_id; }),
      'bin on a cancelled job', 'bins on cancelled jobs', function(){ openDetail(d.stranded[0].job_id); });
    line('undropped', '📦', 'bad', d.undropped.map(function(j){ return j.job_id; }),
      'bin not marked dropped', 'bins not marked dropped', function(){ openDetail(d.undropped[0].job_id); });
  }
  if(office || rach){
    line('emails', '✉️', 'warn', d.emails.map(function(j){ return j.id; }),
      'email to send', 'emails to send', function(){ jumpTo('dash-needs-you'); });
  }
  if(rach){
    line('backtoday', '↩️', 'warn', d.backToday.map(function(s){ return s.j.job_id; }),
      'bin to check in', 'bins to check in', function(){ jumpTo('card-today-jobs'); });
  }
  if(office || rach){
    line('binnum', '🔢', 'warn', d.binNum.map(function(j){ return j.id; }),
      'bin needs a number', 'bins need a number', function(){ openAssignBinPicker(d.binNum[0].id); });
  }
  if(office){
    line('nodate', '⏳', 'warn', d.noDate.map(function(j){ return j.job_id; }),
      'bin out, no pickup date', 'bins out, no pickup date', function(){ jumpTo('sec-binsout'); });
  }
  if(office || barb){
    line('quotes', '💬', 'warn', d.quotes.map(function(x){ return x.job_id; }),
      'quote to chase', 'quotes to chase', function(){ go('junkquotes'); });
  }
  if(barb){
    line('crewclash', '🙅', 'info', d.crewClash.map(function(s){ return s.j.job_id; }),
      'job with crew off', 'jobs with crew off', function(){ jumpTo('card-today-jobs'); });
  }
  if(rach){
    line('calls', '📞', 'info', d.calls.map(function(s){ return s.j.job_id; }),
      'pickup call', 'pickup calls', function(){ jumpTo('sec-binsout'); });
  }
  return L;
}

// Merges today's lines into the remembered list. Returns the tiles to paint: what is
// still open first, the most urgent and the biggest leading, then what got done today.
function _jjbMerge(lines, st){
  var cur = {};
  lines.forEach(function(l){
    cur[l.key] = l;
    _jjbGo[l.key] = l.go;
    if(!l.ids.length) return;
    var s = st.lines[l.key];
    if(!s){ s = st.lines[l.key] = { ids: [] }; st.order.push(l.key); }
    l.ids.forEach(function(id){ if(s.ids.indexOf(id) < 0) s.ids.push(id); });
    s.label = l.label; s.em = l.em; s.lvl = l.lvl;   // last words with something in it
  });
  var rows = st.order.map(function(key){
    var s = st.lines[key], l = cur[key], n = l ? l.ids.length : 0;
    return { key: key, open: n > 0, n: n, label: s.label, em: s.em, lvl: s.lvl };
  });
  return rows.filter(function(r){ return r.open; }).sort(function(a, b){ return JJB_LVL[a.lvl] - JJB_LVL[b.lvl] || b.n - a.n; })
    .concat(rows.filter(function(r){ return !r.open; }));
}

function _jjbHello(){
  var h = new Date().getHours();
  return (h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : 'Evening') + ', ' + escHtml(_jjbName().trim().split(' ')[0]);
}

// Three tiles at most. Any others wait behind "+N more", which shows them in the same grid.
function _jjbTilesHtml(rows){
  var extra = rows.length - JJB_SHOW;
  return rows.map(function(r, i){
    var more = i >= JJB_SHOW ? ' jjb-extra' : '', at = ' style="--i:' + Math.min(i, JJB_SHOW) + '"';
    if(!r.open) return '<div class="jjb-tile jjb-ok' + more + '"' + at + '><span class="jjb-em">✅</span><b>Done</b><span>' + escHtml(r.label) + '</span></div>';
    return '<button type="button" class="jjb-tile' + (i === 0 ? ' jjb-hot' : '') + more + '"' + at + ' onclick="jjbFollow(\'' + r.key + '\')">'
      + '<span class="jjb-em">' + r.em + '</span><b>' + r.n + '</b><span>' + escHtml(r.label) + '</span></button>';
  }).join('')
    + (extra > 0 ? '<button type="button" class="jjb-tile jjb-more" style="--i:' + JJB_SHOW + '" onclick="this.parentNode.classList.add(\'jjb-all\')"><b>+' + extra + '</b><span>more</span></button>' : '');
}

function _jjbPaint(d, rows){
  var left = rows.filter(function(r){ return r.open; }).length;
  var sub = !rows.length ? 'Nothing waiting. Have a good one.'
    : !left ? 'All clear. Have a good one.'
    : left + _jjbS(left, ' thing', ' things') + ' today.' + (left > 1 ? ' Biggest first.' : '');
  function count(leg){ return d.todayStops.filter(function(s){ return s.leg === leg; }).length; }
  var drops = count('drop'), picks = count('pick');
  document.getElementById('mb-body').innerHTML = '<div class="jjb-gm">'
    + '<h3>' + _jjbHello() + '</h3><div class="jjb-gsub">' + sub + '</div>'
    + '<div class="jjb-tiles">' + _jjbTilesHtml(rows) + '</div>'
    + '<div class="jjb-foot"><span>Today: ' + drops + _jjbS(drops, ' drop', ' drops') + ' · ' + picks + _jjbS(picks, ' pickup', ' pickups') + ' · ' + count('other') + ' junk</span>'
    + '<button type="button" onclick="closeBrief()">Looks good</button></div></div>';
}

function _jjbBlocked(){
  var view = document.querySelector('.view.active');
  if(!view || view.id !== 'view-dashboard') return 'away';
  // Never on top of the booking form — Jake: "sometimes they need to book asap".
  if(document.getElementById('job-modal').classList.contains('open')) return 'busy';
  return '';
}

async function maybeShowMorningBrief(force){
  if(!currentUser) return;
  var b = _jjbBlocked();
  if(b === 'away') return;
  if(b === 'busy'){
    clearTimeout(_jjbWait);
    _jjbWait = setTimeout(function(){ maybeShowMorningBrief(force); }, 4000);
    return;
  }
  var st = _jjbLoad();
  var seen = localStorage.getItem(_jjbSeenKey()) === todayStr();
  // Already seen today: only look again if something on the list is still open, and only
  // open the pop-up again for the moment it all comes clear.
  if(seen && !force && (st.clear || !st.order.length)) return;
  var d = await _jjbGather();
  var rows = _jjbMerge(_jjbLines(d, _jjbWho()), st);
  var allDone = rows.length && rows.every(function(r){ return !r.open; });
  if(allDone && !st.clear){ st.clear = true; force = true; }
  _jjbSave(st);
  if(seen && !force) return;
  if(_jjbBlocked()) return;                 // walked off or started a booking while the data loaded
  _jjbPaint(d, rows);
  document.getElementById('morning-brief-modal').classList.add('open');
  clearTimeout(_jjbTimer);
  if(!rows.length) _jjbTimer = setTimeout(closeBrief, 10000);
}

function reopenMorningBrief(){ maybeShowMorningBrief(true); }

// A link: close the brief (the day counts as read) and open the screen where the job is done.
function jjbFollow(key){
  var fn = _jjbGo[key];
  if(!fn) throw new Error('Morning brief: no link for ' + key);
  closeBrief(true);
  // Closing a pop-up walks the browser's Back entry off on the next frame (armModalBack
  // in app.js), and that stops a scroll already under way: the tiles that scroll the
  // dashboard closed the brief and went nowhere. So the screen opens the frame after.
  requestAnimationFrame(function(){ requestAnimationFrame(fn); });
}

// Every way out of the brief comes through here: the ✕, the backdrop, Got it, Escape,
// the timer, and a link. instant skips the 420ms farewell (in front of another screen
// it reads as lag).
function closeBrief(instant){
  var overlay = document.getElementById('morning-brief-modal');
  if(!overlay.classList.contains('open')) return;
  localStorage.setItem(_jjbSeenKey(), todayStr());
  clearTimeout(_jjbTimer);
  if(instant === true){ closeM('morning-brief-modal'); return; }
  var card = document.getElementById('mb-card');
  card.style.animation = 'jjCardOut .42s cubic-bezier(.55,0,.85,.3) both';
  setTimeout(function(){
    card.style.animation = '';
    closeM('morning-brief-modal');
  }, 420);
}

// ── Tomorrow fully dispatched ──
// Called right after someone gives a stop a driver. When that leaves no stop tomorrow
// without one, the convoy rolls across the screen once (per browser, per day). Checked
// against the database, not this tab's copy, so it can't fire early.
async function jjbCelebrateIfTomorrowDispatched(){
  if(!window.JJFun) return;
  var tomorrow = _jjbPlus(todayStr(), 1);
  if(localStorage.getItem('jjConvoy') === tomorrow) return;
  var stops = await jjbStops([tomorrow]);
  if(!stops.length || stops.some(function(s){ return !s.driver; })) return;
  localStorage.setItem('jjConvoy', tomorrow);
  var drivers = {};
  stops.forEach(function(s){
    var ids = s.leg === 'other' ? (s.j.assigned_crew_ids || []) : [s.driver];
    ids.forEach(function(id){ drivers[id] = 1; });
  });
  var ids = Object.keys(drivers);
  JJFun.convoy('Tomorrow\'s all set · ' + stops.length + ' stop' + _jjbS(stops.length, '', 's') + ' · ' + ids.length + ' driver' + _jjbS(ids.length, '', 's'),
    ids.slice(0, 6).map(function(id){ return crewAvatarColor(id); }));
}

/* Closed days (Jake, 2026-12-14). "No bookings December 24, 25 and January 1, and can we
   choose the dates in the app." December 31 is drop-offs only.

   The office keeps the list itself: All Jobs → Closed Days. A day is one of two kinds:
     closed  nothing is booked that day
     drops   bin drop-offs only: no pickups, swap-outs, live loads, junk or furniture
   The list is the closed_days table. Extra Jobs are Jeff White Group's own work and are
   never stopped.

   The booking form says so in red as soon as the date is picked. Saving a job onto one of
   these days asks first, everywhere a date can be set; "Book it anyway" is there because
   Jake makes exceptions. The rental length buttons step over these days by themselves.

   closedDays is read again before every question, so a day added on one computer counts
   on all of them without a refresh. */

var closedDays = {};   // 'YYYY-MM-DD' -> {kind:'closed'|'drops', note}, today onward

async function refreshClosedDays(){
  var r = await db.from('closed_days').select('day,kind,note').gte('day', todayStr()).order('day');
  if(r.error) throw new Error('could not load the closed days (' + r.error.message + ')');
  var map = {};
  r.data.forEach(function(row){ map[row.day] = {kind:row.kind, note:row.note}; });
  closedDays = map;
}

// ── Wording ───────────────────────────────────────────────────────────────────
function _cdLong(iso){ return new Date(iso+'T12:00:00').toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'}); }
function _cdShort(iso){ return new Date(iso+'T12:00:00').toLocaleDateString('en-US',{month:'long',day:'numeric'}); }
// "December 31 is drop-offs only" / "We're closed December 25", around either date wording.
function _cdSays(iso, label){ return closedDays[iso].kind==='drops' ? label + ' is drop-offs only' : 'We\'re closed ' + label; }
function _cdNote(iso){ return closedDays[iso].note ? ' (' + closedDays[iso].note + ')' : ''; }

// ── What a job does on which day ──────────────────────────────────────────────
// d = {drop, pick} for a bin, {day} for everything else.
function closedDayLegs(svc, d){
  if(svc==='Extra Jobs') return [];
  var legs = svc==='Bin Rental'
    ? [{day:d.drop, what:'drop-off'}, {day:d.pick, what:'pickup'}]
    : [{day:d.day, what:svc.toLowerCase()}];
  return legs.filter(function(l){ return l.day; });
}
function _cdStopped(l){
  var c = closedDays[l.day];
  return !!c && !(c.kind==='drops' && l.what==='drop-off');
}

// Asks when any of these legs lands on a closed day. True = go ahead. before = the legs the
// job already had: a date that was let through once isn't asked about on every later edit.
async function closedDayOk(legs, before){
  try { await refreshClosedDays(); }
  catch(ex){
    console.error(ex);
    toast('⚠ Nothing was saved: ' + ex.message + '. Check the internet and try again.', 'error');
    return false;
  }
  var bad = legs.filter(_cdStopped).filter(function(l){
    return !(before||[]).some(function(b){ return b.day===l.day && b.what===l.what; });
  });
  if(!bad.length) return true;
  return askClosedDay(bad, 'Pick another day', 'Book it anyway');
}

var _closedDayResolver = null;
function resolveClosedDay(go){
  document.getElementById('closed-day-modal').classList.remove('open');
  var r = _closedDayResolver;
  _closedDayResolver = null;
  r(go);
}
function askClosedDay(bad, back, go){
  var days = bad.map(function(l){ return l.day; }).filter(function(d,i,a){ return a.indexOf(d)===i; });
  document.getElementById('closed-day-title').textContent = days.length===1
    ? _cdSays(days[0], _cdShort(days[0]))
    : 'Check these dates';
  document.getElementById('closed-day-lines').innerHTML = bad.map(function(l){
    return '<div>The <b>' + escHtml(l.what) + '</b> is on <b>' + _cdLong(l.day) + '</b>' + escHtml(_cdNote(l.day)) + '. '
      + (closedDays[l.day].kind==='drops' ? 'We only drop bins off that day.' : 'We\'re closed that day.') + '</div>';
  }).join('');
  document.getElementById('closed-day-back').textContent = back;
  document.getElementById('closed-day-go').textContent = go;
  return new Promise(function(resolve){
    _closedDayResolver = resolve;
    var m = document.getElementById('closed-day-modal');
    document.body.appendChild(m);   // last in the page: Escape and Back act on the last open pop-up
    m.classList.add('open');
  });
}

// A pickup the app works out itself (rental length buttons, +1 day) never lands on a closed
// or drop-offs only day: it moves to the next weekday that is open.
function skipClosedPickup(iso){
  if(!closedDays[iso]) return iso;
  var d = new Date(iso+'T12:00:00'), next;
  do {
    d.setDate(d.getDate()+1);
    next = d.toISOString().split('T')[0];
  } while(closedDays[next] || d.getDay()===0 || d.getDay()===6);
  return next;
}

// ── The note on the booking form ──────────────────────────────────────────────
function _cdNoteHtml(l){
  var stopped = _cdStopped(l);
  return '<div class="cd-note' + (stopped?' cd-stop':'') + '"><b>' + _cdSays(l.day, _cdLong(l.day)) + escHtml(_cdNote(l.day)) + '</b><span>'
    + (!stopped ? 'This is a drop-off, so it\'s fine.'
       : closedDays[l.day].kind==='drops' ? 'No pickups, swap-outs, live loads, junk or furniture that day. Tell the customer and pick another day.'
       : 'Nothing is booked that day. Tell the customer and pick another day.')
    + '</span></div>';
}
// The length button would have put the pickup on a closed day, so it sits later than expected.
function _cdMovedHtml(drop, pick){
  if(!window._binPresetDays || !drop) return '';
  var plain = _binPickupPlain(drop, window._binPresetDays);
  if(!closedDays[plain] || pick!==skipClosedPickup(plain)) return '';
  return '<div class="cd-note"><b>Pickup moved to ' + _cdLong(pick) + '</b><span>' + _cdSays(plain, _cdShort(plain)) + '.</span></div>';
}
function renderClosedNotes(){
  var v = function(id){ return document.getElementById(id).value; };
  var svc = v('f-svc');
  // One note a day: a live load is dropped and picked up on the same one, and the stop wins.
  var notes = function(legs){
    var byDay = {};
    legs.forEach(function(l){ if(closedDays[l.day] && (!byDay[l.day] || _cdStopped(l))) byDay[l.day] = l; });
    return Object.keys(byDay).sort().map(function(d){ return _cdNoteHtml(byDay[d]); }).join('');
  };
  document.getElementById('cd-note-bin').innerHTML = svc!=='Bin Rental' ? ''
    : notes(closedDayLegs(svc, {drop:v('f-bdrop'), pick:v('f-bpick')})) + _cdMovedHtml(v('f-bdrop'), v('f-bpick'));
  var isFurn = svc==='Furniture Pickup' || svc==='Furniture Delivery';
  document.getElementById('cd-note-junk').innerHTML = svc==='Junk Removal' || svc==='Junk Quote' ? notes(closedDayLegs(svc, {day:v('f-junk-date')})) : '';
  document.getElementById('cd-note-fb').innerHTML = isFurn ? notes(closedDayLegs(svc, {day:v('f-fb-date')})) : '';
}
(function(){
  // After the form's own handlers, which work out the pickup date from the same events.
  ['f-bdrop','f-bpick','f-liveload','f-junk-date','f-fb-date'].forEach(function(id){
    document.getElementById(id).addEventListener('change', renderClosedNotes);
  });
  document.getElementById('f-bwillcall-btn').addEventListener('click', renderClosedNotes);
  var modal = document.getElementById('job-modal');
  var wasOpen = false;
  new MutationObserver(function(){
    var open = modal.classList.contains('open');
    if(open && !wasOpen){
      renderClosedNotes();
      refreshClosedDays().then(renderClosedNotes);
    }
    wasOpen = open;
  }).observe(modal, {attributes:true, attributeFilter:['class']});
})();

// ── The list itself: All Jobs → Closed Days ───────────────────────────────────
var _cdKind = 'closed';
function setClosedKind(kind){
  _cdKind = kind;
  document.querySelectorAll('#closed-days-modal .cd-kind').forEach(function(b){
    b.classList.toggle('on', b.dataset.kind===kind);
    b.setAttribute('aria-pressed', b.dataset.kind===kind);
  });
}
async function openClosedDays(){
  document.getElementById('cd-day').value = '';
  document.getElementById('cd-day').min = todayStr();
  document.getElementById('cd-why').value = '';
  _cdErr('');
  setClosedKind('closed');
  document.getElementById('cd-list').innerHTML = '<div class="cd-empty">Loading…</div>';
  openM('closed-days-modal');
  await renderClosedDays();
}
function _cdErr(msg){ document.getElementById('cd-err').textContent = msg; }

// Jobs already sitting on the listed days that the day no longer allows, so they get moved.
async function _cdBooked(days){
  var list = '(' + days.join(',') + ')';
  var r = await db.from('jobs').select('job_id,service,name,bin_dropoff,bin_pickup,junk_date,fb_date').neq('status','Cancelled')
    .or(['bin_dropoff','bin_pickup','junk_date','fb_date'].map(function(c){ return c + '.in.' + list; }).join(','));
  if(r.error) throw new Error('could not check what is booked (' + r.error.message + ')');
  var by = {};
  r.data.forEach(function(j){
    var isFurn = j.service==='Furniture Pickup' || j.service==='Furniture Delivery';
    closedDayLegs(j.service, {drop:j.bin_dropoff, pick:j.bin_pickup, day:isFurn ? j.fb_date : j.junk_date})
      .filter(_cdStopped).forEach(function(l){ (by[l.day] = by[l.day]||[]).push({id:j.job_id, name:j.name, what:l.what}); });
  });
  return by;
}
async function renderClosedDays(){
  var box = document.getElementById('cd-list');
  try {
    await refreshClosedDays();
    var days = Object.keys(closedDays).sort();
    if(!days.length){ box.innerHTML = '<div class="cd-empty">No closed days coming up.</div>'; return; }
    var booked = await _cdBooked(days);
    box.innerHTML = days.map(function(d){
      var c = closedDays[d];
      return '<div class="cd-row"><div class="cd-row-main">'
          + '<div class="cd-row-day">' + new Date(d+'T12:00:00').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric'}) + '</div>'
          + '<span class="cd-badge cd-' + c.kind + '">' + (c.kind==='drops'?'Drop-offs only':'Closed') + '</span>'
          + '<span class="cd-row-why">' + escHtml(c.note) + '</span>'
          + '<button type="button" class="btn btn-ghost btn-sm" onclick="removeClosedDay(\'' + d + '\')">Remove</button></div>'
        + (booked[d] ? '<div class="cd-row-booked">Already booked, needs moving: ' + booked[d].map(function(b){
            return '<a href="#" onclick="closeM(\'closed-days-modal\');openDetail(\'' + b.id + '\');return false">' + escHtml(b.id + ' ' + (b.name||'') + ', ' + b.what) + '</a>';
          }).join(' · ') + '</div>' : '')
      + '</div>';
    }).join('');
  } catch(ex){
    console.error(ex);
    box.innerHTML = '<div class="cd-empty">⚠ ' + escHtml(ex.message) + '</div>';
  }
}
async function addClosedDay(){
  if(!mGuard()) return;
  var day = document.getElementById('cd-day').value;
  if(!day) return _cdErr('Pick a date first.');
  if(day < todayStr()) return _cdErr('That day has already passed.');
  _cdErr('');
  var r = await db.from('closed_days').insert({day:day, kind:_cdKind, note:document.getElementById('cd-why').value.trim(),
    created_by:currentUser.displayName || ''});
  if(r.error) return _cdErr(r.error.code==='23505'
    ? _cdShort(day) + ' is already on the list. Remove it first to change it.'
    : 'Could not add it: ' + r.error.message);
  document.getElementById('cd-day').value = '';
  document.getElementById('cd-why').value = '';
  toast(_cdShort(day) + ' added.');
  await renderClosedDays();
}
async function removeClosedDay(day){
  if(!mGuard()) return;
  var r = await db.from('closed_days').delete().eq('day', day).select();
  if(r.error || !r.data.length) return _cdErr('Could not remove ' + _cdShort(day) + (r.error ? ': ' + r.error.message : '. It may already be gone, or your sign-in can\'t change the list.'));
  _cdErr('');
  toast(_cdShort(day) + ' is open again.');
  await renderClosedDays();
}

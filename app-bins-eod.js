// ── BINS STILL WITHOUT A NUMBER, 3:30 PM (Jake, 2026-12-18) ─────────────────
// "Should we get notifications near the end of the day for these bins have yet to be
// assigned?" On weekdays from 3:30 PM, before the 4:15 desk check, one card in the
// bottom-right lists every bin rental dropped off today or in the last 30 days that
// still has no bin picked (bin_bid empty). Live loads never get a bin and are left out,
// the same as the bin banner in app.js. It shows only when there are some.
//
// "Pick bin" opens the bin picker for that job. "Remind me later" puts the card away
// for an hour; the ✕ puts it away until tomorrow. Never over the job form, the
// morning brief or another pop-up: it waits and asks again a minute later.
// The same people who get the "bins need a number" line in the morning brief see it
// (everyone but Barbara, _jjbWho in app-brief.js).
(function(){
  'use strict';

  var HOUR = 15, MIN = 30;          // from 3:30 PM, local time
  var SNOOZE_MS = 60 * 60 * 1000;   // "Remind me later"
  var _rows = [];

  function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
  function key(){ return 'jjBinsEod:' + currentUser.id; }
  // {day:'YYYY-MM-DD', closed:true} or {day, until:ms}
  function state(){
    var s = JSON.parse(localStorage.getItem(key()) || '{}');
    return s.day === todayStr() ? s : {};
  }
  function save(s){ s.day = todayStr(); localStorage.setItem(key(), JSON.stringify(s)); }

  function due(){
    var now = new Date(), d = now.getDay();
    if(d === 0 || d === 6) return false;                          // Monday to Friday
    if(now.getHours() * 60 + now.getMinutes() < HOUR * 60 + MIN) return false;
    if(_jjbWho() === 'barbara') return false;
    var s = state();
    if(s.closed) return false;
    if(s.until && Date.now() < s.until) return false;
    return true;
  }
  // Anything else on screen wins: the booking form, the brief, any open pop-up.
  // So does Monday's reminder card, which sits in the same corner and counts these bins too.
  function busy(){ return !!document.querySelector('.modal-overlay.open, #fg-monday'); }

  async function load(){
    var today = todayStr();
    var f = new Date(today + 'T12:00:00'); f.setDate(f.getDate() - 30);
    var r = await db.from('jobs').select(JOB_LIST_COLS)
      .eq('service', 'Bin Rental')
      .neq('status', 'Cancelled')
      .neq('bin_instatus', 'pickedup')
      .is('bin_bid', null)
      .gte('bin_dropoff', ymdLocal(f))
      .lte('bin_dropoff', today)
      .order('bin_dropoff');
    if(r.error) throw r.error;
    // The bin picker reads the job from jobs[], so each one goes in there too.
    return r.data.filter(function(row){ return !row.bin_live_load; }).map(function(row){
      var j = dbToJob(row);
      var i = jobs.findIndex(function(x){ return x.id === j.id; });
      if(i >= 0) jobs[i] = j; else jobs.push(j);
      return j;
    });
  }

  function when(iso){
    var t = todayStr();
    if(iso === t) return 'today';
    var y = new Date(t + 'T12:00:00'); y.setDate(y.getDate() - 1);
    return iso === ymdLocal(y) ? 'yesterday' : fd(iso);
  }
  function size(j){ return String(j.binSize || '').replace(/\s*yard.*/i, '') || '?'; }

  function paint(){
    var el = document.getElementById('bins-eod');
    if(!el){
      el = document.createElement('div');
      el.id = 'bins-eod';
      el.className = 'bins-eod';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    var n = _rows.length;
    el.innerHTML =
      '<div class="bins-eod-top"><img src="assets/mascots/bin.webp" alt="">'
      + '<div><h4>' + n + (n === 1 ? ' bin needs a number' : ' bins need a number') + '</h4>'
      + '<p>' + (n === 1 ? 'It\'s' : 'They\'re') + ' dropped off, but nobody picked which bin went out.</p></div>'
      + '<button type="button" class="bins-eod-x" onclick="BinsEod.close()" aria-label="Close until tomorrow">&#x2715;</button></div>'
      + '<div class="bins-eod-list">' + _rows.map(function(j){
          var who = (j.names && j.names.length) ? j.names.join(' & ') : (j.name || '');
          var addr = (j.address || '').split(',')[0] + (j.city ? ', ' + j.city : '');
          return '<div class="bins-eod-row"><div class="bins-eod-sz">' + esc(size(j)) + '<small>yd</small></div>'
            + '<div class="bins-eod-txt"><b>' + esc(who) + '</b><span>' + esc(addr) + ' · ' + when(j.binDropoff) + '</span></div>'
            + '<button type="button" class="bins-eod-go" onclick="BinsEod.pick(\'' + esc(j.id) + '\')">Pick bin</button></div>';
        }).join('') + '</div>'
      + '<div class="bins-eod-foot"><button type="button" onclick="BinsEod.later()">Remind me later</button></div>';
  }
  function hide(){ var el = document.getElementById('bins-eod'); if(el) el.remove(); }

  async function tick(){
    if(!currentUser || !due() || busy()){ hide(); return; }
    _rows = await load();
    if(!_rows.length || busy()){ hide(); return; }   // busy: a pop-up opened while the list loaded
    paint();
  }

  window.BinsEod = {
    // The card goes away while the picker is open; the next tick brings it back with
    // whatever is still missing a bin.
    pick: function(id){ hide(); openAssignBinPicker(id); },
    later: function(){ save({until: Date.now() + SNOOZE_MS}); hide(); },
    close: function(){ save({closed: true}); hide(); }
  };
  setInterval(function(){ tick().catch(function(e){ console.error('bins-eod:', e); }); }, 60000);
})();

// ── WHEN CAN WE DO IT? (Jake, 2026-12-30) ──────────────────────────────────
// Works out how a quoted job fits each day, for the end of a quote visit (quotes.html).
// Only sums, no screen and no database, so the rules are all in one place:
//   - a junk day is full at 8 hours in total (Jake's rule, app-busy-day.js);
//   - weekends are left out, and closed / drop-offs only days can't be picked;
//   - a start time fits when the job and the drive fit between the timed jobs around it;
//   - a job with no time or no length can't be placed, so that day says to check with
//     the office. Never a guess.
// It plans for ONE crew. A second crew is the office's call.
// Drives come from the Dispatch town table (minutes from the yard). Between two towns it
// counts by way of the yard, the longest it should be, so a gap is never oversold.
var QuoteDays = (function(){
  'use strict';
  var FULL = 480, OPEN = 480, CLOSE = 1020, STEP = 30;   // 8 h a day, 8:00 to 5:00, half hours
  var SAME_TOWN = 10;

  function norm(s){ return String(s || '').toLowerCase().replace(/[–—]/g, '-').replace(/\s+(township|twp\.?)$/, '').replace(/\s+/g, ' ').trim(); }
  // null = a town the table doesn't have.
  function drive(a, b, towns){
    if(norm(a) && norm(a) === norm(b)) return SAME_TOWN;
    var x = towns[norm(a)], y = towns[norm(b)];
    return x == null || y == null ? null : x + y;
  }
  function startOf(t){ var m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }

  // jobs: [{time, mins, city, asked}]. me: {mins, city}. closed: undefined | 'closed' | 'drops'.
  // Returns {state, booked, jobs, starts, why}. state: closed | drops | open | good | tight | full | check.
  function plan(jobs, me, closed, towns){
    if(closed) return {state: closed, booked: 0, jobs: [], starts: [], why: ''};
    var list = jobs.map(function(j){
      return {start: startOf(j.time), mins: j.mins || null, city: j.city, asked: j.asked, drive: drive(j.city, me.city, towns)};
    }).sort(function(a, b){ return (a.start == null ? 9999 : a.start) - (b.start == null ? 9999 : b.start); });
    var booked = list.reduce(function(n, j){ return n + (j.mins || 0); }, 0);
    var out = {state: '', booked: booked, jobs: list, starts: [], why: ''};
    if(booked && booked + me.mins > FULL){ out.state = 'full'; return out; }
    var noLength = list.filter(function(j){ return !j.mins; }).length;
    var noTime = list.filter(function(j){ return j.start == null; }).length;
    var noTown = list.filter(function(j){ return j.drive == null; }).length;
    if(noLength || noTime || noTown){
      out.state = 'check';
      out.why = noLength ? plural(noLength) + ' with no length yet' : noTime ? plural(noTime) + ' with no set time' : 'Drive time not known';
      return out;
    }
    for(var s = OPEN; s + me.mins <= CLOSE; s += STEP){
      if(list.every(function(j){ return s >= j.start + j.mins + j.drive || s + me.mins + j.drive <= j.start; })) out.starts.push(s);
    }
    if(!out.starts.length){ out.state = 'check'; out.why = 'No gap long enough for one crew'; return out; }
    out.state = !list.length && me.mins < FULL ? 'open' : out.starts.length < 3 || booked + me.mins === FULL || me.mins >= FULL ? 'tight' : 'good';
    return out;
  }
  function plural(n){ return n + ' job' + (n === 1 ? '' : 's'); }
  return {plan: plan, norm: norm, FULL: FULL};
})();

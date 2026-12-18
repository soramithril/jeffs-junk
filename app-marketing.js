/* Marketing (Jake for Sam, 2026-12-17; redesigned the same day). Customer lists as a CSV
   for Mailchimp. Admin → Marketing. Sam sets up Mailchimp herself; this only makes the file.

   A list is: when they booked (a month grid, one row per year, shaded by how busy each
   month was: tap a start and an end month, or pick any months in any years), what kind
   of customer, how many times they have booked (suggestions or an exact span), and which
   columns go in the file. The cards along the top fill those in for the common lists:
   Win-back, This season, the same month over the last two years, and Regulars. There is
   no cap on how many, how far back, or how often.

   Always left out: no email address, and anyone marked "Do not email" on their customer
   file. Blacklisted people are left out unless Sam ticks "Export blacklisted people",
   which asks first in a big red pop-up.

   Every export is logged (marketing_export_runs + marketing_exports, written together by
   record_marketing_export): when, who, the settings, and who was in it. One going to
   Mailchimp marks everyone in it as sent, so the page shows "Sent before" and can leave
   them out next time. A records copy is logged too but marks nobody.

   The animations play whatever the computer's reduce-motion setting says (Jake,
   2026-12-17). Tables and functions: supabase/migrations/20261217_marketing_*.sql. */

var _mk = null;     // what the page was drawn from, loaded once per visit
var _mkSet = null;  // the current settings
var _mkSeq = 0;     // the latest recount; an older one finishing late is ignored

var MK_FIELDS = [
  {k:'email', label:'Email'},
  {k:'name',  label:'Name'},
  {k:'phone', label:'Phone'},
  {k:'last',  label:'Last booking date'}
];
var MK_ICON = {
  homeowner: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/></svg>',
  contractor:'<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4 20 10"/><path d="M11.5 6.5 17.5 12.5 14 16 8 10z"/><path d="M8 10 3 21"/></svg>',
  business:  '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9 5 3h14l2 6"/><path d="M3 9h18v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z"/><path d="M5 13v8h14v-8"/><path d="M10 21v-5h4v5"/></svg>'
};
var MK_TYPES = [
  {k:'homeowner',  label:'Homeowners',  one:'Homeowner'},
  {k:'contractor', label:'Contractors', one:'Contractor'},
  {k:'business',   label:'Businesses',  one:'Business'}
];
var MK_FREQ = [
  {k:'any',  label:'Any',     lo:0, hi:null},
  {k:'once', label:'Once',    lo:1, hi:1},
  {k:'some', label:'2 to 4',  lo:2, hi:4},
  {k:'lots', label:'5 or more', lo:5, hi:null}
];
var MK_PRESETS = [
  {k:'1y',  label:'Last year', months:12},
  {k:'2y',  label:'2 years',   months:24},
  {k:'5y',  label:'5 years',   months:60},
  {k:'all', label:'All time',  months:null}
];
var MK_STRIP_TOP = 10;   // the number strip runs 1..10, and 10 means "10 or more"
var MK_MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
var MK_MONTH = ['January','February','March','April','May','June','July','August','September','October','November','December'];

// ── Months ───────────────────────────────────────────────────────────────────
// A month is its 'YYYY-MM' key; keys sort in date order as plain strings.
function _mkKey(y, m0){ return y + '-' + (m0 < 9 ? '0' : '') + (m0 + 1); }
function _mkNow(){ var d = new Date(); return _mkKey(d.getFullYear(), d.getMonth()); }
function _mkAdd(key, n){
  var y = +key.slice(0,4), m = +key.slice(5) - 1 + n;
  return _mkKey(y + Math.floor(m/12), ((m % 12) + 12) % 12);
}
function _mkMonthName(key){ return MK_MON[+key.slice(5) - 1] + ' ' + key.slice(0,4); }
function _mkLastDay(key){ var d = new Date(+key.slice(0,4), +key.slice(5), 0); return ymdLocal(d); }
function _mkLastN(n){ var out = [], now = _mkNow(); for(var i = n-1; i >= 0; i--) out.push(_mkAdd(now, -i)); return out; }
// Picked months as runs of back-to-back months: [{from:'2025-01', to:'2025-12'}, ...]
function _mkRuns(months){
  var sorted = months.slice().sort(), runs = [];
  sorted.forEach(function(k){
    var last = runs[runs.length-1];
    if(last && _mkAdd(last.to, 1) === k) last.to = k; else runs.push({from:k, to:k});
  });
  return runs;
}
function _mkNice(iso){
  return new Date(iso+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
}
function _mkWinbackCutoff(){ var d = new Date(); d.setFullYear(d.getFullYear()-1); return ymdLocal(d); }

function _mkDefaults(){
  return {
    list:'Custom', preset:'1y', months:_mkLastN(12), mode:'range', anchor:null, winback:false,
    types:{homeowner:true, contractor:true, business:true},
    lo:0, hi:null, stripAnchor:null,
    onlyNew:false, blacklisted:false,
    fields:{email:true, name:true, phone:false, last:false},
    forMailchimp:true, showPeople:false
  };
}

// ── Loading ──────────────────────────────────────────────────────────────────
async function _mkLoadClients(){
  var COLS = 'cid,name,email,emails,phone,blacklisted,do_not_email,customer_type';
  var rc = await db.from('clients').select('cid', {count:'exact', head:true});
  if(rc.error) throw new Error('could not count the customers (' + rc.error.message + ')');
  var PAGE = 1000, reqs = [];
  for(var i = 0; i < Math.max(Math.ceil(rc.count/PAGE), 1); i++){
    reqs.push(db.from('clients').select(COLS).order('cid').range(i*PAGE, (i+1)*PAGE-1));
  }
  var rows = [];
  (await Promise.all(reqs)).forEach(function(r){
    if(r.error) throw new Error('could not load the customers (' + r.error.message + ')');
    rows = rows.concat(r.data);
  });
  // A short read would quietly leave people out of a list Sam trusts to be complete.
  if(rows.length !== rc.count) throw new Error('loaded ' + rows.length + ' of ' + rc.count + ' customers');
  return rows;
}
async function _mkRpc(name, args, what){
  var r = await db.rpc(name, args);
  if(r.error) throw new Error('could not load ' + what + ' (' + r.error.message + ')');
  return r.data;
}
async function _mkLoadRuns(){
  var r = await db.from('marketing_export_runs').select('*').order('made_at', {ascending:false});
  if(r.error) throw new Error('could not load the export history (' + r.error.message + ')');
  return r.data;
}

async function renderMarketing(){
  var box = document.getElementById('marketing-page');
  if(!_mkSet) _mkSet = _mkDefaults();
  box.innerHTML = '<div class="mk"><div class="mk-loading"><span class="mk-spin"></span>Loading every customer…</div></div>';
  try {
    var got = await Promise.all([
      _mkLoadClients(),
      _mkRpc('client_job_stats', {}, 'the booking counts'),
      _mkRpc('marketing_sent_before', {}, 'who was sent before'),
      _mkRpc('jobs_per_month', {}, 'the bookings per month'),
      _mkLoadRuns()
    ]);
    _mk = {clients:got[0], stats:got[1], sent:got[2], perMonth:got[3], runs:got[4], windows:{}, result:null, shown:0};
    _mkLayout();
    await mkRecount();
  } catch(ex){
    _mkFail(ex);
  }
}
function _mkFail(ex){
  console.error(ex);
  document.getElementById('marketing-page').innerHTML = '<div class="mk"><div class="mk-error">⚠ Nothing was loaded: '
    + escHtml(ex.message) + '. Check the internet and open Marketing again.</div></div>';
}

// Who booked inside the picked months: one lookup per run of back-to-back months, added up.
async function _mkWindowMap(){
  var s = _mkSet;
  if(!s.months) return null;
  if(!s.months.length) return {};
  var runs = _mkRuns(s.months);
  var maps = await Promise.all(runs.map(function(r){
    var key = r.from + '|' + r.to;
    if(_mk.windows[key]) return _mk.windows[key];
    return _mkRpc('client_jobs_between', {p_from:r.from + '-01', p_to:_mkLastDay(r.to)}, 'who booked in those months')
      .then(function(m){ _mk.windows[key] = m; return m; });
  }));
  var out = {};
  maps.forEach(function(m){
    Object.keys(m).forEach(function(cid){
      var o = out[cid], v = m[cid];
      out[cid] = o ? {n:o.n + v.n, last:o.last > v.last ? o.last : v.last} : {n:v.n, last:v.last};
    });
  });
  return out;
}

// ── Who is in the list ───────────────────────────────────────────────────────
function _mkEmail(c){
  var e = String((c.emails && c.emails[0]) || c.email || '').trim();
  return e.indexOf('@') > 0 ? e : '';
}
function _mkBuild(inWindow){
  var s = _mkSet, cutoff = _mkWinbackCutoff();
  var out = {people:[], noEmail:0, optedOut:0, blacklisted:0, sentBefore:0, passed:[0,0,0,0,0,0,0,0]};
  var pass = out.passed;   // how many are still in after each step, for the narrowing bars
  _mk.clients.forEach(function(c){
    var st = _mk.stats[c.cid];
    var total = st ? st.total : 0;
    pass[0]++;
    if(inWindow && !inWindow[c.cid]) return;
    if(s.winback && !(st && st.lastDate && st.lastDate < cutoff)) return;
    pass[1]++;
    if(!s.types[c.customer_type]) return;
    pass[2]++;
    if(total < s.lo || (s.hi !== null && total > s.hi)) return;
    pass[3]++;
    var email = _mkEmail(c);
    if(!email){ out.noEmail++; return; }
    pass[4]++;
    if(c.do_not_email){ out.optedOut++; return; }
    pass[5]++;
    if(c.blacklisted && !s.blacklisted){ out.blacklisted++; return; }
    pass[6]++;
    var sent = _mk.sent[c.cid] || null;
    if(sent && s.onlyNew){ out.sentBefore++; return; }
    pass[7]++;
    out.people.push({c:c, email:email, last:st ? st.lastDate : null, sent:sent});
  });
  // Longest since they booked first; never booked last.
  out.people.sort(function(a,b){ return (a.last||'9999').localeCompare(b.last||'9999'); });
  return out;
}

// ── Words ────────────────────────────────────────────────────────────────────
function _mkWhenWords(s){
  var w;
  if(!s.months) w = 'Any time: everyone on the customer list';
  else if(!s.months.length) w = s.mode==='range' && s.anchor ? 'Now tap the last month' : 'Pick at least one month';
  else {
    var runs = _mkRuns(s.months).map(function(r){
      return r.from===r.to ? _mkMonthName(r.from) : _mkMonthName(r.from) + ' to ' + _mkMonthName(r.to);
    });
    w = 'Booked in ' + (runs.length > 1 ? runs.slice(0,-1).join(', ') + ' or ' + runs[runs.length-1] : runs[0]);
  }
  if(s.winback) w += ', and not since ' + _mkNice(_mkWinbackCutoff());
  return w;
}
function _mkFreqWords(lo, hi){
  if(lo===0 && hi===null) return 'Any number of times, even never';
  if(hi===null) return lo + ' or more times';
  if(lo===hi) return lo===1 ? 'Exactly once' : 'Exactly ' + lo + ' times';
  return 'Between ' + lo + ' and ' + hi + ' times';
}

// ── The page ─────────────────────────────────────────────────────────────────
// Drawn once per visit; after that each part repaints itself, so the entrance
// animations don't replay on every tap.
function _mkLayout(){
  var monthName = MK_MONTH[new Date().getMonth()];
  var lastYear = new Date().getFullYear() - 1;
  var quick = [
    {k:'winback', title:'Win-back', sub:'No booking in a year or more',
      icon:'<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'},
    {k:'season', title:'This season', sub:'Booked in ' + monthName + ' ' + lastYear,
      icon:'<path d="M12 2v20M4.9 4.9l14.2 14.2M2 12h20M4.9 19.1 19.1 4.9"/>'},
    {k:'twoyears', title:'Last 2 ' + monthName + 's', sub:monthName + ' ' + lastYear + ' and ' + monthName + ' ' + (lastYear-1),
      icon:'<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/><path d="M9 15l2 2 4-4"/>'},
    {k:'regulars', title:'Regulars', sub:'Booked 5 or more times',
      icon:'<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.5 2.9 1-6.1L3.2 9.5l6.1-.9z"/>'}
  ];
  document.getElementById('marketing-page').innerHTML = '<div class="mk">'
    + '<header class="mk-hero mk-in" style="--d:0">'
      + '<div class="mk-hero-text"><small>Marketing · your list for Mailchimp</small><b id="mk-count">0</b><span id="mk-count-label">people in this list</span></div>'
      + '<div class="mk-faces" id="mk-faces" aria-hidden="true"></div>'
      + '<button type="button" class="mk-clear" onclick="mkClear()"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M4 4v4h4"/></svg>Clear all</button>'
    + '</header>'
    + '<div class="mk-section-title mk-in" style="--d:1">Quick lists <span>Tap one to start from it, then change anything below</span></div>'
    + '<div class="mk-quick">' + quick.map(function(q, i){
        return '<button type="button" class="mk-quick-card mk-in" style="--d:' + (i+1) + '" data-quick="' + q.k + '" onclick="mkQuick(\'' + q.k + '\')">'
          + '<span class="mk-quick-ico"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + q.icon + '</svg></span>'
          + '<b>' + q.title + '</b><span class="mk-quick-sub">' + escHtml(q.sub) + '</span>'
          + '<span class="mk-quick-use">Use this list <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span></button>';
      }).join('') + '</div>'
    + '<div class="mk-main">'
      + '<div class="mk-left">'
      + '<section class="mk-card mk-when mk-in" style="--d:5">'
        + '<div class="mk-card-head"><h2>When did they book?</h2>'
          + '<div class="mk-seg" role="group" aria-label="How to pick months">'
            + '<button type="button" data-mode="range" onclick="mkMode(\'range\')">From → to</button>'
            + '<button type="button" data-mode="pick" onclick="mkMode(\'pick\')">Pick months</button></div></div>'
        + '<div class="mk-chips" id="mk-presets"></div>'
        + '<div class="mk-grid" id="mk-grid"></div>'
        + '<div class="mk-readback" id="mk-when-words"></div>'
        + '<div class="mk-legend"><span>Quieter</span><i class="h1"></i><i class="h2"></i><i class="h3"></i><i class="h4"></i><span>Busier</span>'
          + '<span class="mk-legend-pick"><i class="pk"></i> Picked</span></div>'
      + '</section>'
      + '<section class="mk-card mk-funnel mk-in" style="--d:6"><h2>How the list narrows</h2><div id="mk-funnel"></div></section>'
      + '</div>'
      + '<div class="mk-side">'
        + '<section class="mk-card mk-in" style="--d:6"><h2>What kind of customer?</h2><div class="mk-types" id="mk-types"></div></section>'
        + '<section class="mk-card mk-in" style="--d:7"><h2>How many times have they booked?</h2>'
          + '<div class="mk-chips" id="mk-freq-chips"></div>'
          + '<div class="mk-strip" id="mk-strip"></div>'
          + '<div class="mk-readback" id="mk-freq-words"></div></section>'
        + '<section class="mk-card mk-in" style="--d:8"><h2>Columns in the file</h2><div class="mk-chips" id="mk-fields"></div>'
          + '<p class="mk-note" id="mk-fields-note"></p></section>'
        + '<section class="mk-card mk-in" style="--d:9"><h2>Leave out</h2>'
          + '<label class="mk-switch"><input type="checkbox" id="mk-onlynew" onchange="mkOnlyNew(this.checked)"><i></i><span><b>People already sent to Mailchimp</b><small>Only new people</small></span></label>'
          + '<label class="mk-switch mk-switch-bad"><input type="checkbox" id="mk-bl" onchange="mkBlacklisted(this)"><i></i><span><b>Export blacklisted people</b><small>Left out unless this is on</small></span></label>'
          + '<p class="mk-note">Always left out: anyone with no email address, and anyone marked <b>Do not email</b> on their customer file.</p>'
        + '</section>'
      + '</div>'
    + '</div>'
    + '<div class="mk-bar mk-in" style="--d:10" id="mk-bar"></div>'
    + '<section class="mk-card mk-people mk-in" style="--d:11" id="mk-people"></section>'
    + '<section class="mk-card mk-history mk-in" style="--d:12" id="mk-history"></section>'
  + '</div>';
  _mkPaintAll();
}

function _mkPaintAll(){
  _mkPaintWhen(); _mkPaintTypes(); _mkPaintFreq(); _mkPaintFields(); _mkPaintSwitches(); _mkPaintQuick(); _mkPaintHistory();
}
function _mkPaintQuick(){
  document.querySelectorAll('#marketing-page .mk-quick-card').forEach(function(b){
    b.classList.toggle('on', _mkSet.list === b.querySelector('b').textContent);
  });
}

function _mkPaintWhen(){
  var s = _mkSet;
  document.querySelectorAll('#marketing-page .mk-seg button').forEach(function(b){
    b.classList.toggle('on', b.dataset.mode === s.mode);
  });
  document.getElementById('mk-presets').innerHTML = MK_PRESETS.map(function(p){
    return '<button type="button" class="mk-chip' + (s.preset===p.k?' on':'') + '" onclick="mkPreset(\'' + p.k + '\')">' + p.label + '</button>';
  }).join('');

  var grid = document.getElementById('mk-grid');
  var first = !grid.children.length;
  var counts = _mk.perMonth, now = _mkNow();
  var years = Object.keys(counts).map(function(k){ return +k.slice(0,4); });
  var y0 = Math.min.apply(null, years), y1 = +now.slice(0,4);
  var max = 0;
  Object.keys(counts).forEach(function(k){ if(k <= now && counts[k] > max) max = counts[k]; });
  var picked = {};
  (s.months || []).forEach(function(k){ picked[k] = true; });
  var html = '<span></span>' + MK_MON.map(function(m){ return '<span class="mk-grid-mon">' + m.charAt(0) + '</span>'; }).join('');
  var i = 0;
  for(var y = y1; y >= y0; y--){
    html += '<button type="button" class="mk-grid-year" onclick="mkYear(' + y + ')" title="All of ' + y + '">' + y + '</button>';
    for(var m = 0; m < 12; m++){
      var k = _mkKey(y, m), n = counts[k] || 0;
      if(k > now){ html += '<span class="mk-cell mk-cell-future"></span>'; continue; }
      var lvl = !n ? 0 : Math.min(4, 1 + Math.floor(4 * n / (max + 1)));
      html += '<button type="button" class="mk-cell h' + lvl + (!s.months || picked[k] ? ' pk' : '') + (s.anchor===k ? ' anchor' : '')
        + (first ? ' mk-cell-in' : '') + '" style="--i:' + (i++) + '" onclick="mkCell(\'' + k + '\')" title="'
        + _mkMonthName(k) + ': ' + n.toLocaleString() + ' bookings"></button>';
    }
  }
  grid.innerHTML = html;
  document.getElementById('mk-when-words').textContent = _mkWhenWords(s);
}

function _mkPaintTypes(){
  document.getElementById('mk-types').innerHTML = MK_TYPES.map(function(t){
    var on = _mkSet.types[t.k];
    return '<button type="button" class="mk-type' + (on?' on':'') + '" aria-pressed="' + on + '" onclick="mkType(\'' + t.k + '\', this)">'
      + MK_ICON[t.k] + '<span>' + t.label + '</span><i class="mk-tick"></i></button>';
  }).join('');
}

function _mkPaintFreq(){
  var s = _mkSet;
  document.getElementById('mk-freq-chips').innerHTML = MK_FREQ.map(function(f){
    var on = s.lo===f.lo && s.hi===f.hi && s.stripAnchor===null;
    return '<button type="button" class="mk-chip' + (on?' on':'') + '" onclick="mkFreq(\'' + f.k + '\')">' + f.label + '</button>';
  }).join('');
  var strip = '';
  for(var n = 1; n <= MK_STRIP_TOP; n++){
    var inside = s.lo > 0 && n >= s.lo && (s.hi===null ? true : n <= s.hi);
    if(s.lo > MK_STRIP_TOP) inside = n===MK_STRIP_TOP;
    var ends = inside && (n===Math.min(s.lo, MK_STRIP_TOP) || n===(s.hi===null ? MK_STRIP_TOP : s.hi));
    strip += '<button type="button" class="mk-num' + (inside?' in':'') + (ends?' end':'') + (s.stripAnchor===n?' anchor':'')
      + '" onclick="mkStrip(' + n + ')">' + n + (n===MK_STRIP_TOP ? '+' : '') + '</button>';
  }
  document.getElementById('mk-strip').innerHTML = strip;
  document.getElementById('mk-freq-words').textContent = s.stripAnchor!==null
    ? 'Now tap the highest number, or the same one again for exactly ' + s.stripAnchor
    : _mkFreqWords(s.lo, s.hi);
}

function _mkPaintFields(){
  document.getElementById('mk-fields').innerHTML = MK_FIELDS.map(function(f){
    var on = _mkSet.fields[f.k];
    return '<button type="button" class="mk-chip mk-chip-check' + (on?' on':'') + '" onclick="mkField(\'' + f.k + '\')"><i></i>' + f.label + '</button>';
  }).join('');
  document.getElementById('mk-fields-note').textContent = _mkSet.fields.name ? 'Name comes out as First Name and Last Name, the way Mailchimp reads it.' : '';
}
function _mkPaintSwitches(){
  document.getElementById('mk-onlynew').checked = _mkSet.onlyNew;
  document.getElementById('mk-bl').checked = _mkSet.blacklisted;
}

// The count in the header rolls from where it was to where it is now.
function _mkRoll(n){
  var el = document.getElementById('mk-count');
  var from = _mk.shown, t0 = performance.now();
  _mk.shown = n;
  el.classList.remove('mk-bump'); void el.offsetWidth; el.classList.add('mk-bump');
  (function step(now){
    var p = Math.min((now - t0) / 650, 1), e = 1 - Math.pow(1 - p, 3);
    el.textContent = Math.round(from + (n - from) * e).toLocaleString();
    if(p < 1) requestAnimationFrame(step);
  })(t0);
  document.getElementById('mk-count-label').textContent = (n===1 ? 'person' : 'people') + ' in this list';
}

function _mkPaintBar(res){
  var s = _mkSet, n = res.people.length;
  var fieldsOn = MK_FIELDS.filter(function(f){ return s.fields[f.k]; }).length;
  var sentCount = res.people.filter(function(p){ return p.sent; }).length;
  var leftOut = [];
  if(res.noEmail)     leftOut.push(res.noEmail.toLocaleString() + ' no email');
  if(res.optedOut)    leftOut.push(res.optedOut.toLocaleString() + ' Do not email');
  if(res.blacklisted) leftOut.push(res.blacklisted.toLocaleString() + ' blacklisted');
  if(res.sentBefore)  leftOut.push(res.sentBefore.toLocaleString() + ' already sent');
  var ready = n > 0 && fieldsOn > 0;
  var why = !fieldsOn ? 'Pick at least one column' : !n ? 'Nobody matches yet' : '';
  document.getElementById('mk-bar').innerHTML =
      '<div class="mk-bar-info">'
      + '<div class="mk-bar-n"><b>' + n.toLocaleString() + '</b> ' + (n===1?'person':'people')
        + (sentCount ? '<span class="mk-pill">' + (n-sentCount).toLocaleString() + ' new · ' + sentCount.toLocaleString() + ' sent before</span>' : '')
        + (s.blacklisted && res.people.some(function(p){ return p.c.blacklisted; }) ? '<span class="mk-pill mk-pill-bad">Blacklisted included</span>' : '') + '</div>'
      + (leftOut.length ? '<div class="mk-bar-left">Left out: ' + leftOut.join(' · ') + '</div>' : '')
    + '</div>'
    + '<div class="mk-seg mk-dest" role="group" aria-label="Where the file is going">'
      + '<button type="button" class="' + (s.forMailchimp?'on':'') + '" onclick="mkDest(true)" title="Marks everyone in it as sent">Going to Mailchimp</button>'
      + '<button type="button" class="' + (!s.forMailchimp?'on':'') + '" onclick="mkDest(false)" title="Logged, but nobody is marked as sent">Records copy</button></div>'
    + '<button type="button" class="mk-go" id="mk-go"' + (ready?'':' disabled') + ' onclick="mkExport()">'
      + '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>'
      + (ready ? 'Download CSV' : why) + '</button>';
}

function _mkPaintPeople(res){
  var s = _mkSet, n = res.people.length, SHOW = 50;
  var head = '<button type="button" class="mk-people-toggle" onclick="mkPeople()" aria-expanded="' + s.showPeople + '">'
    + '<span>See who\'s in it</span><small>' + (n ? 'Longest since they booked first' : 'Nobody yet') + '</small><i class="mk-chev"></i></button>';
  if(!s.showPeople || !n){ document.getElementById('mk-people').innerHTML = head; return; }
  var one = {}; MK_TYPES.forEach(function(t){ one[t.k] = t.one; });
  var rows = res.people.slice(0, SHOW).map(function(p, i){
    return '<tr style="--r:' + i + '"><td><b>' + escHtml(p.c.name) + '</b>' + (p.c.blacklisted ? ' <span class="mk-tag mk-tag-bl">Blacklisted</span>' : '') + '</td>'
      + '<td>' + escHtml(p.email) + '</td><td>' + one[p.c.customer_type] + '</td>'
      + '<td>' + (p.last ? _mkNice(p.last) : 'Never booked') + '</td>'
      + '<td>' + (p.sent ? '<span class="mk-tag">Sent ' + _mkNice(p.sent) + '</span>' : '<span class="mk-new">New</span>') + '</td></tr>';
  }).join('');
  document.getElementById('mk-people').innerHTML = head
    + '<table class="mk-table"><thead><tr><th>Name</th><th>Email</th><th>Type</th><th>Last booking</th><th>Mailchimp</th></tr></thead><tbody>' + rows + '</tbody></table>'
    + (n > SHOW ? '<p class="mk-note">Showing the first ' + SHOW + ' of ' + n.toLocaleString() + '. The file has everyone.</p>' : '');
}

function _mkFilterWords(f){
  var bits = [f.months ? _mkWhenWords({months:f.months.reduce(function(a, r){
    for(var k = r.from; k <= r.to; k = _mkAdd(k, 1)) a.push(k);
    return a;
  }, []), winback:false}).replace(/^Booked in /, '') : 'Any time'];
  if(f.winback) bits.push('no booking since ' + _mkNice(f.winbackBefore));
  var t = MK_TYPES.filter(function(x){ return f.types.indexOf(x.k) !== -1; }).map(function(x){ return x.label; });
  if(t.length < MK_TYPES.length) bits.push(t.join(', '));
  if(!(f.lo===0 && f.hi===null)) bits.push(_mkFreqWords(f.lo, f.hi).toLowerCase());
  if(f.onlyNew) bits.push('new people only');
  if(f.blacklisted) bits.push('blacklisted included');
  return bits.join(' · ');
}
function _mkPaintHistory(){
  var rows = _mk.runs.map(function(r, i){
    var when = new Date(r.made_at);
    return '<tr><td>' + when.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}) + '<small>' + when.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}) + '</small></td>'
      + '<td>' + escHtml(r.made_by) + '</td>'
      + '<td><b>' + escHtml(r.list) + '</b><small>' + escHtml(_mkFilterWords(r.filters)) + '</small></td>'
      + '<td>' + r.people.toLocaleString() + '</td>'
      + '<td>' + (r.for_mailchimp ? '<span class="mk-tag mk-tag-mc">Mailchimp</span>' : '<span class="mk-tag mk-tag-rec">Records copy</span>') + '</td>'
      + '<td><button type="button" class="mk-chip" onclick="mkWhoWasIn(' + i + ')">Who was in it</button></td></tr>';
  }).join('');
  document.getElementById('mk-history').innerHTML = '<h2>Export history</h2>'
    + (rows ? '<table class="mk-table"><thead><tr><th>When</th><th>By</th><th>List</th><th>People</th><th>Went to</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>'
      : '<p class="mk-note">No exports yet. Every download shows up here, with who was in it.</p>');
}

// Up to 24 initials of people in the list, popping in and out as it changes.
var MK_FACE_COLOURS = ['#86efac','#bbf7d0','#fdba74','#fed7aa','#d9f99d','#a7f3d0'];
function _mkPaintFaces(res){
  var box = document.getElementById('mk-faces');
  if(!box.children.length){
    var html = '';
    for(var i = 0; i < 24; i++) html += '<i style="--f:' + i + ';background:' + MK_FACE_COLOURS[i % MK_FACE_COLOURS.length] + '"></i>';
    box.innerHTML = html;
  }
  Array.prototype.forEach.call(box.children, function(el, i){
    var p = res.people[i];
    if(p){
      var bits = String(p.c.name||'').trim().split(/\s+/);
      el.textContent = ((bits[0]||'?').charAt(0) + (bits.length > 1 ? bits[bits.length-1].charAt(0) : '')).toUpperCase();
    }
    el.classList.toggle('on', !!p);
  });
}

// Every step that takes people out, with how many are still in after it.
function _mkPaintFunnel(res){
  var s = _mkSet, p = res.passed;
  var steps = [
    {t:'Every customer', n:p[0]},
    {t:s.winback ? 'Booked then, and not in the last year' : 'Booked in those months', n:p[1]},
    {t:'Right kind of customer', n:p[2]},
    {t:'Booked the right number of times', n:p[3]},
    {t:'Has an email address', n:p[4]},
    {t:'Not marked Do not email', n:p[5]}
  ];
  if(!s.blacklisted) steps.push({t:'Not blacklisted', n:p[6]});
  if(s.onlyNew) steps.push({t:'Not sent to Mailchimp before', n:p[7]});
  var top = Math.max(p[0], 1);
  var box = document.getElementById('mk-funnel');
  var old = {};
  Array.prototype.forEach.call(box.querySelectorAll('.mk-fn-bar'), function(b){ old[b.dataset.t] = b.style.width; });
  box.innerHTML = steps.map(function(st, i){
    var w = st.n ? Math.max(1.5, 100 * st.n / top) : 0;
    var gone = i ? steps[i-1].n - st.n : 0;
    return '<div class="mk-fn-row' + (i === steps.length - 1 ? ' last' : '') + '"><span class="mk-fn-label">' + st.t + '</span>'
      + '<span class="mk-fn-track"><span class="mk-fn-bar" data-t="' + st.t + '" data-w="' + w + '" style="width:' + (old[st.t] || '0%') + ';transition-delay:' + (i*70) + 'ms"></span></span>'
      + '<span class="mk-fn-n"><b>' + st.n.toLocaleString() + '</b>' + (gone ? '<small>−' + gone.toLocaleString() + '</small>' : '') + '</span></div>';
  }).join('');
  requestAnimationFrame(function(){ requestAnimationFrame(function(){
    Array.prototype.forEach.call(box.querySelectorAll('.mk-fn-bar'), function(b){ b.style.width = b.dataset.w + '%'; });
  }); });
}

// The envelope that flies off the download button.
function _mkFlyEnvelope(){
  var go = document.getElementById('mk-go');
  var env = document.createElement('span');
  env.className = 'mk-env';
  env.innerHTML = '<svg viewBox="0 0 24 24" width="30" height="30" fill="#fff" stroke="#ea580c" stroke-width="1.8" stroke-linejoin="round"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="m3 6.5 9 6.5 9-6.5" fill="none"/></svg>';
  // Pinned to the screen, not the bar: the bar redraws straight after the download.
  var r = go.getBoundingClientRect();
  env.style.left = (r.left + r.width/2 - 15) + 'px';
  env.style.top = (r.top - 6) + 'px';
  document.body.appendChild(env);
  env.addEventListener('animationend', function(){ env.remove(); });
}

// ── Recount ──────────────────────────────────────────────────────────────────
async function mkRecount(){
  var seq = ++_mkSeq, inWindow;
  try { inWindow = await _mkWindowMap(); }
  catch(ex){ _mkFail(ex); return; }
  if(seq !== _mkSeq) return;
  _mk.result = _mkBuild(inWindow);
  _mkRoll(_mk.result.people.length);
  _mkPaintFaces(_mk.result);
  _mkPaintFunnel(_mk.result);
  _mkPaintBar(_mk.result);
  _mkPaintPeople(_mk.result);
}
// Any change by hand makes it Sam's own list rather than one of the cards.
function _mkChanged(){ _mkSet.list = 'Custom'; _mkPaintQuick(); mkRecount(); }

// ── Settings ─────────────────────────────────────────────────────────────────
function mkPreset(k){
  var p = MK_PRESETS.filter(function(x){ return x.k===k; })[0];
  _mkSet.preset = k; _mkSet.mode = 'range'; _mkSet.anchor = null;
  _mkSet.months = p.months ? _mkLastN(p.months) : null;
  _mkPaintWhen(); _mkChanged();
}
function mkMode(mode){
  var s = _mkSet;
  s.mode = mode; s.anchor = null;
  if(!s.months) s.months = [];   // "All time" has nothing to add to or take from
  s.preset = null;
  _mkPaintWhen(); _mkChanged();
}
function mkCell(k){
  var s = _mkSet;
  s.preset = null;
  if(!s.months) s.months = [];
  if(s.mode==='pick'){
    var i = s.months.indexOf(k);
    if(i === -1) s.months.push(k); else s.months.splice(i, 1);
  } else if(!s.anchor){
    s.anchor = k; s.months = [k];
  } else {
    var a = s.anchor < k ? s.anchor : k, b = s.anchor < k ? k : s.anchor;
    s.months = [];
    for(var x = a; x <= b; x = _mkAdd(x, 1)) s.months.push(x);
    s.anchor = null;
  }
  _mkPaintWhen(); _mkChanged();
}
// A year label picks that whole year (up to this month), or in Pick months adds or removes it.
function mkYear(y){
  var s = _mkSet, now = _mkNow(), year = [];
  for(var m = 0; m < 12; m++){ var k = _mkKey(y, m); if(k <= now) year.push(k); }
  s.preset = null; s.anchor = null;
  if(s.mode==='pick'){
    if(!s.months) s.months = [];
    var all = year.every(function(k){ return s.months.indexOf(k) !== -1; });
    s.months = all ? s.months.filter(function(k){ return year.indexOf(k) === -1; })
                   : s.months.concat(year.filter(function(k){ return s.months.indexOf(k) === -1; }));
  } else s.months = year;
  _mkPaintWhen(); _mkChanged();
}
function mkType(k, btn){
  _mkSet.types[k] = !_mkSet.types[k];
  _mkPaintTypes();
  _mkChanged();
}
function mkFreq(k){
  var f = MK_FREQ.filter(function(x){ return x.k===k; })[0];
  _mkSet.lo = f.lo; _mkSet.hi = f.hi; _mkSet.stripAnchor = null;
  _mkPaintFreq(); _mkChanged();
}
// The number strip works like the month grid: tap the lowest, then the highest.
function mkStrip(n){
  var s = _mkSet, top = function(v){ return v===MK_STRIP_TOP ? null : v; };
  if(s.stripAnchor===null){
    s.stripAnchor = n; s.lo = n; s.hi = top(n);
  } else {
    var a = Math.min(s.stripAnchor, n), b = Math.max(s.stripAnchor, n);
    s.lo = a; s.hi = top(b); s.stripAnchor = null;
  }
  _mkPaintFreq(); _mkChanged();
}
function mkField(k){ _mkSet.fields[k] = !_mkSet.fields[k]; _mkPaintFields(); _mkPaintBar(_mk.result); }
function mkOnlyNew(on){ _mkSet.onlyNew = on; _mkChanged(); }
function mkDest(mailchimp){ _mkSet.forMailchimp = mailchimp; _mkPaintBar(_mk.result); }
function mkPeople(){ _mkSet.showPeople = !_mkSet.showPeople; _mkPaintPeople(_mk.result); }
function mkClear(){
  var keepPeople = _mkSet.showPeople;
  _mkSet = _mkDefaults(); _mkSet.showPeople = keepPeople;
  _mkPaintAll(); mkRecount();
}
function mkQuick(which){
  var s = _mkDefaults(), now = _mkNow();
  s.fields = _mkSet.fields; s.forMailchimp = _mkSet.forMailchimp; s.onlyNew = _mkSet.onlyNew; s.showPeople = _mkSet.showPeople;
  s.preset = null;
  if(which==='winback'){ s.list = 'Win-back'; s.months = null; s.preset = 'all'; s.winback = true; s.lo = 1; }
  if(which==='season'){ s.list = 'This season'; s.months = [_mkAdd(now, -12)]; }
  if(which==='twoyears'){ s.list = 'Last 2 ' + MK_MONTH[+now.slice(5)-1] + 's'; s.mode = 'pick'; s.months = [_mkAdd(now, -24), _mkAdd(now, -12)]; }
  if(which==='regulars'){ s.list = 'Regulars'; s.months = null; s.preset = 'all'; s.lo = 5; }
  _mkSet = s;
  _mkPaintAll(); mkRecount();
}

// Turning on "Export blacklisted people" asks first. Turning it off doesn't.
function mkBlacklisted(box){
  if(!box.checked){ _mkSet.blacklisted = false; _mkChanged(); return; }
  box.checked = false;
  openM('mk-bl-modal');
}
function mkBlacklistedAnswer(yes){
  closeM('mk-bl-modal');
  if(!yes) return;
  _mkSet.blacklisted = true;
  _mkPaintSwitches(); _mkChanged();
}

// ── Export ───────────────────────────────────────────────────────────────────
function _mkBatchId(){
  var d = new Date(), p = function(n){ return (n<10?'0':'') + n; };
  return ymdLocal(d) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}
function _mkSplitName(name){
  var parts = String(name||'').trim().split(/\s+/);
  return [parts[0]||'', parts.slice(1).join(' ')];
}
function _mkRows(people, fields){
  var head = [];
  fields.forEach(function(k){
    if(k==='email') head.push('Email Address');
    if(k==='name')  head.push('First Name', 'Last Name');
    if(k==='phone') head.push('Phone Number');
    if(k==='last')  head.push('Last Booking');
  });
  var rows = [head];
  people.forEach(function(p){
    var row = [];
    fields.forEach(function(k){
      if(k==='email') row.push(p.email);
      if(k==='name')  row.push.apply(row, _mkSplitName(p.c.name));
      if(k==='phone') row.push(p.c.phone || '');
      if(k==='last')  row.push(p.last || '');
    });
    rows.push(row);
  });
  return rows;
}

async function mkExport(){
  var s = _mkSet, res = _mk.result;
  var fields = MK_FIELDS.filter(function(f){ return s.fields[f.k]; }).map(function(f){ return f.k; });
  var run = {
    batch: _mkBatchId(),
    made_by: currentUser.displayName,
    list: s.list,
    filters: {
      months: s.months ? _mkRuns(s.months) : null,
      winback: s.winback, winbackBefore: s.winback ? _mkWinbackCutoff() : null,
      types: MK_TYPES.filter(function(t){ return s.types[t.k]; }).map(function(t){ return t.k; }),
      lo: s.lo, hi: s.hi,
      onlyNew: s.onlyNew, blacklisted: s.blacklisted
    },
    fields: fields,
    people: res.people.length,
    for_mailchimp: s.forMailchimp
  };
  var btn = document.getElementById('mk-go');
  btn.disabled = true;
  btn.textContent = 'Recording ' + run.people.toLocaleString() + ' people…';
  // Logged first, downloaded second: a file must never go out that the history doesn't know about.
  var r = await db.rpc('record_marketing_export', {
    p_run: run,
    p_people: res.people.map(function(p){ return {cid:p.c.cid, email:p.email}; })
  });
  if(r.error){
    console.error(r.error);
    toast('⚠ Nothing was downloaded: the export could not be logged (' + r.error.message + ').', 'error');
    _mkPaintBar(res);
    return;
  }
  var slug = s.list.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  downloadCsv(_mkRows(res.people, fields), 'jeffs-junk-' + slug + '-' + run.batch + '.csv');
  _mkFlyEnvelope();
  toast('Downloaded ' + run.people.toLocaleString() + (s.forMailchimp ? ' people, marked as sent to Mailchimp.' : ' people as a records copy.'));
  if(s.forMailchimp){
    var today = todayStr();
    res.people.forEach(function(p){ _mk.sent[p.c.cid] = today; });
  }
  _mk.runs = await _mkLoadRuns();
  _mkPaintHistory();
  var top = document.querySelector('#mk-history tbody tr');
  if(top) top.classList.add('mk-fresh');
  await mkRecount();
}

// The people one export held, as logged then: customer number, name now, email it went to.
async function mkWhoWasIn(i){
  var run = _mk.runs[i];
  var all = [], PAGE = 1000;
  for(var from = 0; ; from += PAGE){
    var r = await db.from('marketing_exports').select('cid,email').eq('batch', run.batch).order('id').range(from, from + PAGE - 1);
    if(r.error){ toast('⚠ Could not load who was in it: ' + r.error.message, 'error'); return; }
    all = all.concat(r.data);
    if(r.data.length < PAGE) break;
  }
  var byCid = {};
  _mk.clients.forEach(function(c){ byCid[c.cid] = c; });
  var rows = [['Customer #', 'Name', 'Email Address']];
  all.forEach(function(e){ rows.push([e.cid, byCid[e.cid] ? byCid[e.cid].name : '(customer since removed)', e.email]); });
  downloadCsv(rows, 'export-' + run.batch + '-who.csv');
}

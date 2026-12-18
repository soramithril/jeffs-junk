/* Marketing (Jake for Sam, 2026-12-17). Customer lists as a CSV for Mailchimp.
   Admin → Marketing. Sam sets up Mailchimp herself; this only makes the file.

   A list is: who booked when (last year, 2 or 5 years, all time, or her own dates), what
   kind of customer (homeowner, contractor, business), how often they have booked, and
   which columns go in the file. Two lists are one tap: Win-back (no booking in a year or
   more) and Seasonal (booked around this time last year). There is no cap on how many,
   how far back, or how often.

   Always left out: no email address, and anyone marked "Do not email" on their customer
   file. Blacklisted people are left out unless Sam ticks "Export blacklisted people",
   which asks first in a big red pop-up.

   Every export is logged (marketing_export_runs + marketing_exports, written together by
   record_marketing_export): when, who, the settings, and who was in it. One going to
   Mailchimp marks everyone in it as sent, so the page shows "Sent before" and can leave
   them out next time. A records copy is logged too but marks nobody.

   Tables, columns and functions: supabase/migrations/20261217_marketing_export.sql. */

var _mk = null;   // what the page was drawn from, loaded once per visit
var _mkSet = null; // the current settings

var MK_SEASON_DAYS = 14;  // "around this time last year" = two weeks either side
var MK_FIELDS = [
  {k:'email', label:'Email'},
  {k:'name',  label:'Name'},
  {k:'phone', label:'Phone'},
  {k:'last',  label:'Last booking date'}
];
var MK_TYPES = [
  {k:'homeowner',  label:'Homeowners',  one:'Homeowner'},
  {k:'contractor', label:'Contractors', one:'Contractor'},
  {k:'business',   label:'Businesses',  one:'Business'}
];
var MK_FREQ = [
  {k:'once', label:'Once',            test:function(n){ return n===1; }},
  {k:'some', label:'2 to 4 times',    test:function(n){ return n>=2 && n<=4; }},
  {k:'lots', label:'5 or more times', test:function(n){ return n>=5; }}
];
var MK_RANGES = [
  {k:'1y', label:'Last year', years:1},
  {k:'2y', label:'2 years',   years:2},
  {k:'5y', label:'5 years',   years:5},
  {k:'all', label:'All time'},
  {k:'custom', label:'Custom dates'}
];

// ── Dates ────────────────────────────────────────────────────────────────────
function _mkShift(days, years){
  var d = new Date();
  d.setFullYear(d.getFullYear() - (years||0));
  d.setDate(d.getDate() + (days||0));
  return ymdLocal(d);
}
function _mkNice(iso){
  return new Date(iso+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
}
function _mkSeason(){ return {from:_mkShift(-MK_SEASON_DAYS, 1), to:_mkShift(MK_SEASON_DAYS, 1)}; }
function _mkWinbackCutoff(){ return _mkShift(0, 1); }

// The booking dates the current range covers; null = all time.
function _mkWindow(){
  var s = _mkSet;
  if(s.range==='all') return null;
  if(s.range==='custom') return {from:s.from, to:s.to};
  if(s.range==='season') return _mkSeason();
  var r = MK_RANGES.filter(function(x){ return x.k===s.range; })[0];
  return {from:_mkShift(0, r.years), to:todayStr()};
}

function _mkDefaults(){
  return {
    list:'Custom', range:'1y', from:'', to:'', winback:false,
    types:{homeowner:true, contractor:true, business:true},
    freq:{once:true, some:true, lots:true},
    onlyNew:false, blacklisted:false,
    fields:{email:true, name:true, phone:false, last:false},
    forMailchimp:true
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
  box.innerHTML = '<div class="mk-wrap"><div class="mk-loading">Loading every customer…</div></div>';
  try {
    var got = await Promise.all([
      _mkLoadClients(),
      _mkRpc('client_job_stats', {}, 'the booking counts'),
      _mkRpc('marketing_sent_before', {}, 'who was sent before'),
      _mkLoadRuns()
    ]);
    _mk = {clients:got[0], stats:got[1], sent:got[2], runs:got[3], windowKey:null, inWindow:null};
    await _mkDraw();
  } catch(ex){
    console.error(ex);
    box.innerHTML = '<div class="mk-wrap"><div class="mk-error">⚠ Nothing was loaded: ' + escHtml(ex.message) + '. Check the internet and open Marketing again.</div></div>';
  }
}

// Who booked inside the current dates, fetched again only when the dates change.
async function _mkWindowMap(){
  var w = _mkWindow();
  if(!w) return null;
  if(!w.from || !w.to) return {};   // custom dates not picked yet: nobody
  var key = w.from + '|' + w.to;
  if(_mk.windowKey !== key){
    _mk.inWindow = await _mkRpc('client_jobs_between', {p_from:w.from, p_to:w.to}, 'who booked in those dates');
    _mk.windowKey = key;
  }
  return _mk.inWindow;
}

// ── Who is in the list ───────────────────────────────────────────────────────
function _mkEmail(c){
  var e = (c.emails && c.emails[0]) || c.email || '';
  e = String(e).trim();
  return e.indexOf('@') > 0 ? e : '';
}
function _mkBuild(inWindow){
  var s = _mkSet, cutoff = _mkWinbackCutoff();
  var out = {people:[], noEmail:0, optedOut:0, blacklisted:0, sentBefore:0};
  _mk.clients.forEach(function(c){
    var st = _mk.stats[c.cid];
    var total = st ? st.total : 0;
    if(inWindow && !inWindow[c.cid]) return;
    if(s.winback && !(st && st.lastDate && st.lastDate < cutoff)) return;
    if(!s.types[c.customer_type]) return;
    if(total > 0 && !MK_FREQ.some(function(f){ return s.freq[f.k] && f.test(total); })) return;
    if(total === 0 && !(s.freq.once && s.freq.some && s.freq.lots)) return;   // never booked: only when frequency isn't narrowed
    var email = _mkEmail(c);
    if(!email){ out.noEmail++; return; }
    if(c.do_not_email){ out.optedOut++; return; }
    if(c.blacklisted && !s.blacklisted){ out.blacklisted++; return; }
    var sent = _mk.sent[c.cid] || null;
    if(sent && s.onlyNew){ out.sentBefore++; return; }
    out.people.push({c:c, email:email, last:st ? st.lastDate : null, sent:sent});
  });
  // Longest since they booked first; never booked last.
  out.people.sort(function(a,b){ return (a.last||'9999').localeCompare(b.last||'9999'); });
  return out;
}

// ── Drawing ──────────────────────────────────────────────────────────────────
function _mkChip(group, k, label, on){
  return '<button type="button" class="mk-chip' + (on?' on':'') + '" aria-pressed="' + on + '" onclick="mkToggle(\'' + group + '\',\'' + k + '\')">' + escHtml(label) + '</button>';
}
function _mkCheck(id, on, label, sub, onchange){
  return '<label class="mk-check"><input type="checkbox" id="' + id + '"' + (on?' checked':'') + ' onchange="' + onchange + '">'
    + '<span><b>' + label + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</span></label>';
}

async function _mkDraw(){
  var box = document.getElementById('marketing-page');
  var s = _mkSet;
  var inWindow;
  try { inWindow = await _mkWindowMap(); }
  catch(ex){
    console.error(ex);
    box.innerHTML = '<div class="mk-wrap"><div class="mk-error">⚠ ' + escHtml(ex.message) + '. Check the internet and open Marketing again.</div></div>';
    return;
  }
  var res = _mkBuild(inWindow);
  _mk.result = res;
  var season = _mkSeason();

  var rangeChips = MK_RANGES.map(function(r){ return _mkChip('range', r.k, r.label, s.range===r.k); }).join('')
    + (s.range==='season' ? _mkChip('range', 'season', 'Around this time last year', true) : '');
  var custom = s.range==='custom'
    ? '<div class="mk-dates"><label>From <input type="date" id="mk-from" value="' + s.from + '" onchange="mkDates()"></label>'
      + '<label>To <input type="date" id="mk-to" value="' + s.to + '" onchange="mkDates()"></label></div>'
    : '';
  var w = _mkWindow();
  var rangeSays = w ? 'Booked between ' + _mkNice(w.from) + ' and ' + _mkNice(w.to) + '.'
    : 'Everyone on the customer list, whenever they booked.';
  if(s.range==='custom' && !w.from) rangeSays = 'Pick both dates.';
  if(s.winback) rangeSays += ' Only people whose last booking was before ' + _mkNice(_mkWinbackCutoff()) + '.';

  var leftOut = [];
  if(res.noEmail)     leftOut.push(res.noEmail.toLocaleString() + ' with no email address');
  if(res.optedOut)    leftOut.push(res.optedOut.toLocaleString() + ' marked Do not email');
  if(res.blacklisted) leftOut.push(res.blacklisted.toLocaleString() + ' blacklisted');
  if(res.sentBefore)  leftOut.push(res.sentBefore.toLocaleString() + ' already sent to Mailchimp');

  var fieldsOn = MK_FIELDS.filter(function(f){ return s.fields[f.k]; });
  var n = res.people.length;
  var canGo = n > 0 && fieldsOn.length > 0 && !(s.range==='custom' && !(s.from && s.to));
  var sentCount = res.people.filter(function(p){ return p.sent; }).length;

  var preview = res.people.slice(0, 25).map(function(p){
    return '<tr><td>' + escHtml(p.c.name) + (p.c.blacklisted ? ' <span class="mk-tag mk-tag-bl">Blacklisted</span>' : '') + '</td>'
      + '<td>' + escHtml(p.email) + '</td>'
      + '<td>' + escHtml(MK_TYPES.filter(function(t){ return t.k===p.c.customer_type; })[0].one) + '</td>'
      + '<td>' + (p.last ? _mkNice(p.last) : 'Never booked') + '</td>'
      + '<td>' + (p.sent ? '<span class="mk-tag">Sent ' + _mkNice(p.sent) + '</span>' : '<span class="mk-new">New</span>') + '</td></tr>';
  }).join('');

  box.innerHTML = '<div class="mk-wrap">'
    + '<div class="mk-head"><h1>Marketing</h1><p>Customer lists for Mailchimp. Pick who, pick the columns, download the file.</p></div>'

    + '<div class="mk-quick">'
      + '<button type="button" class="mk-quick-btn' + (s.list==='Win-back'?' on':'') + '" onclick="mkQuick(\'winback\')"><b>Win-back list</b>'
        + '<span>Everyone who hasn\'t booked in a year or more</span></button>'
      + '<button type="button" class="mk-quick-btn' + (s.list==='Seasonal'?' on':'') + '" onclick="mkQuick(\'season\')"><b>Seasonal list</b>'
        + '<span>Everyone who booked ' + _mkNice(season.from) + ' to ' + _mkNice(season.to) + '</span></button>'
      + '<button type="button" class="mk-quick-reset" onclick="mkQuick(\'reset\')">Start over</button>'
    + '</div>'

    + '<div class="mk-grid"><div class="mk-settings">'
      + '<section><h2>When did they book?</h2><div class="mk-chips">' + rangeChips + '</div>' + custom
        + (s.winback ? '<div class="mk-chips">' + _mkChip('winback', 'off', 'Not booked in a year or more  ✕', true) + '</div>' : '')
        + '<p class="mk-says">' + escHtml(rangeSays) + '</p></section>'
      + '<section><h2>What kind of customer?</h2><div class="mk-chips">'
        + MK_TYPES.map(function(t){ return _mkChip('types', t.k, t.label, s.types[t.k]); }).join('') + '</div></section>'
      + '<section><h2>How often have they booked with us?</h2><div class="mk-chips">'
        + MK_FREQ.map(function(f){ return _mkChip('freq', f.k, f.label, s.freq[f.k]); }).join('') + '</div></section>'
      + '<section><h2>Columns in the file</h2><div class="mk-chips">'
        + MK_FIELDS.map(function(f){ return _mkChip('fields', f.k, f.label, s.fields[f.k]); }).join('') + '</div>'
        + (s.fields.name ? '<p class="mk-says">Name comes out as First Name and Last Name, the way Mailchimp reads it.</p>' : '') + '</section>'
      + '<section><h2>Leave out</h2>'
        + _mkCheck('mk-onlynew', s.onlyNew, 'People already sent to Mailchimp', 'Only new people', 'mkOnlyNew(this.checked)')
        + '<p class="mk-says">Always left out: anyone with no email address, and anyone marked <b>Do not email</b> on their customer file.</p>'
        + _mkCheck('mk-bl', s.blacklisted, 'Export blacklisted people', 'Left out unless this is ticked', 'mkBlacklisted(this)')
      + '</section>'
    + '</div>'

    + '<div class="mk-result">'
      + '<div class="mk-count"><b>' + n.toLocaleString() + '</b><span>' + (n===1?'person':'people') + ' in this list</span></div>'
      + (sentCount ? '<div class="mk-count-sub">' + sentCount.toLocaleString() + ' of them were sent to Mailchimp before, ' + (n-sentCount).toLocaleString() + ' are new.</div>' : '')
      + (leftOut.length ? '<div class="mk-left">Left out: ' + leftOut.join(' · ') + '</div>' : '')
      + (s.blacklisted && res.people.some(function(p){ return p.c.blacklisted; }) ? '<div class="mk-bl-on">Blacklisted people are in this list.</div>' : '')
      + '<div class="mk-dest">'
        + '<label><input type="radio" name="mk-dest"' + (s.forMailchimp?' checked':'') + ' onchange="mkDest(true)"><span><b>Going to Mailchimp</b><small>Marks everyone in it as sent</small></span></label>'
        + '<label><input type="radio" name="mk-dest"' + (!s.forMailchimp?' checked':'') + ' onchange="mkDest(false)"><span><b>Records copy</b><small>Logged, but nobody is marked as sent</small></span></label>'
      + '</div>'
      + '<button type="button" class="btn btn-primary mk-go" id="mk-go"' + (canGo?'':' disabled') + ' onclick="mkExport()">'
        + (fieldsOn.length ? 'Download CSV · ' + n.toLocaleString() + ' ' + (n===1?'person':'people') : 'Pick at least one column') + '</button>'
      + (n ? '<div class="mk-preview"><div class="mk-preview-h">' + (n > 25 ? 'First 25 of ' + n.toLocaleString() + ', longest since they booked first' : 'Everyone in the list') + '</div>'
        + '<table><thead><tr><th>Name</th><th>Email</th><th>Type</th><th>Last booking</th><th>Mailchimp</th></tr></thead><tbody>' + preview + '</tbody></table></div>'
        : '<div class="mk-empty">Nobody matches. Widen the dates or tick more boxes.</div>')
    + '</div></div>'

    + _mkHistoryHtml()
  + '</div>';
}

function _mkFilterWords(f){
  var r = MK_RANGES.filter(function(x){ return x.k===f.range; })[0];
  var bits = [f.range==='season' || f.range==='custom' ? _mkNice(f.from) + ' to ' + _mkNice(f.to) : r.label];
  if(f.winback) bits.push('no booking since ' + _mkNice(f.winbackBefore));
  var t = MK_TYPES.filter(function(x){ return f.types.indexOf(x.k) !== -1; }).map(function(x){ return x.label; });
  if(t.length < MK_TYPES.length) bits.push(t.join(', '));
  var q = MK_FREQ.filter(function(x){ return f.freq.indexOf(x.k) !== -1; }).map(function(x){ return x.label; });
  if(q.length < MK_FREQ.length) bits.push('booked ' + q.join(' or '));
  if(f.onlyNew) bits.push('new people only');
  if(f.blacklisted) bits.push('blacklisted included');
  return bits.join(' · ');
}
function _mkHistoryHtml(){
  var rows = _mk.runs.map(function(r, i){
    var when = new Date(r.made_at);
    return '<tr><td>' + when.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}) + '<small>' + when.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}) + '</small></td>'
      + '<td>' + escHtml(r.made_by) + '</td>'
      + '<td><b>' + escHtml(r.list) + '</b><small>' + escHtml(_mkFilterWords(r.filters)) + '</small></td>'
      + '<td>' + r.people.toLocaleString() + '</td>'
      + '<td>' + (r.for_mailchimp ? '<span class="mk-tag">Mailchimp</span>' : '<span class="mk-tag mk-tag-rec">Records copy</span>') + '</td>'
      + '<td><button type="button" class="btn btn-ghost btn-sm" onclick="mkWhoWasIn(' + i + ')">Who was in it</button></td></tr>';
  }).join('');
  return '<section class="mk-history"><h2>Export history</h2>'
    + (rows ? '<table><thead><tr><th>When</th><th>By</th><th>List</th><th>People</th><th>Went to</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>'
      : '<p class="mk-says">No exports yet.</p>')
    + '</section>';
}

// ── Settings ─────────────────────────────────────────────────────────────────
function mkToggle(group, k){
  var s = _mkSet;
  if(group==='range'){
    s.range = k;
    if(k==='custom' && !s.from){ s.from = _mkShift(0, 1); s.to = todayStr(); }
  }
  else if(group==='winback') s.winback = false;
  else s[group][k] = !s[group][k];
  s.list = 'Custom';
  _mkDraw();
}
function mkDates(){
  _mkSet.from = document.getElementById('mk-from').value;
  _mkSet.to = document.getElementById('mk-to').value;
  _mkSet.list = 'Custom';
  if(_mkSet.from && _mkSet.to && _mkSet.from > _mkSet.to){ toast('The From date is after the To date.', 'warn'); return; }
  _mkDraw();
}
function mkOnlyNew(on){ _mkSet.onlyNew = on; _mkDraw(); }
function mkDest(mailchimp){ _mkSet.forMailchimp = mailchimp; }
function mkQuick(which){
  var keep = {fields:_mkSet.fields, onlyNew:_mkSet.onlyNew, forMailchimp:_mkSet.forMailchimp};
  _mkSet = _mkDefaults();
  _mkSet.fields = keep.fields; _mkSet.forMailchimp = keep.forMailchimp;
  if(which==='winback'){ _mkSet.list = 'Win-back'; _mkSet.range = 'all'; _mkSet.winback = true; _mkSet.onlyNew = keep.onlyNew; }
  if(which==='season'){ var w = _mkSeason(); _mkSet.list = 'Seasonal'; _mkSet.range = 'season'; _mkSet.from = w.from; _mkSet.to = w.to; _mkSet.onlyNew = keep.onlyNew; }
  _mkDraw();
}

// Ticking "Export blacklisted people" asks first. Unticking doesn't.
function mkBlacklisted(box){
  if(!box.checked){ _mkSet.blacklisted = false; _mkDraw(); return; }
  box.checked = false;
  openM('mk-bl-modal');
}
function mkBlacklistedAnswer(yes){
  closeM('mk-bl-modal');
  if(!yes) return;
  _mkSet.blacklisted = true;
  _mkDraw();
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
  var w = _mkWindow();
  var run = {
    batch: _mkBatchId(),
    made_by: currentUser.displayName,
    list: s.list,
    filters: {
      range: s.range, from: w ? w.from : null, to: w ? w.to : null,
      winback: s.winback, winbackBefore: s.winback ? _mkWinbackCutoff() : null,
      types: MK_TYPES.filter(function(t){ return s.types[t.k]; }).map(function(t){ return t.k; }),
      freq: MK_FREQ.filter(function(f){ return s.freq[f.k]; }).map(function(f){ return f.k; }),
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
    _mkDraw();
    return;
  }
  var slug = s.list.toLowerCase().replace(/[^a-z]+/g, '-');
  downloadCsv(_mkRows(res.people, fields), 'jeffs-junk-' + slug + '-' + run.batch + '.csv');
  toast('Downloaded ' + run.people.toLocaleString() + (s.forMailchimp ? ' people, marked as sent to Mailchimp.' : ' people as a records copy.'));
  if(s.forMailchimp){
    var today = todayStr();
    res.people.forEach(function(p){ _mk.sent[p.c.cid] = today; });
  }
  _mk.runs = await _mkLoadRuns();
  _mkDraw();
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

/* "N things need an answer": the big reminder (Jake, 2026-12-28, rebuilt 2026-12-31). A 4 yard
   for Barbara White sat Postponed with no dates for five months and nobody was ever told.
   Four piles, side by side, and every thing in them has its own buttons:
     - Junk quotes nobody has closed. If a job was booked for that customer since, it asks
       whether that job is the quote.
     - Bins dropped off two or more work days ago with no bin number.
     - Postponed jobs, and any job with no date at all (those show on no other screen), two
       weeks after they went quiet. "Next week" and "Next month" write jobs.follow_up_date,
       and it stays off the list until that day.
     - Confirmation emails still to send (needsEmailJobs, the dashboard's own list).
   Tuesday to Friday it opens big, once a day per person, after the morning brief. Never on a
   Monday morning: from 2 PM a small card in the corner says how many are waiting. */
var FG_WORK_DAYS = 2, FG_NODATE_DAYS = 14, FG_MONDAY_HOUR = 14;
var _fg = {quotes: [], bins: [], nodate: [], emails: []};   // as last loaded

function _fgSeenKey(){ return 'jjForgotten:' + _jjbName(); }
function _fgSeen(){ localStorage.setItem(_fgSeenKey(), todayStr()); }
function _fgCount(){ return _fg.quotes.length + _fg.bins.length + _fg.nodate.length + _fg.emails.length; }

// Monday-to-Friday days after `from`, up to and including today.
function _fgWorkDays(from){
  var d = new Date(from + 'T12:00:00'), end = new Date(todayStr() + 'T12:00:00'), n = 0;
  for(d.setDate(d.getDate() + 1); d <= end; d.setDate(d.getDate() + 1)) if(d.getDay() % 6) n++;
  return n;
}

// Extra Jobs are undated on purpose. An active job with no date shows on no screen at all,
// so those are listed with the postponed ones.
async function _fgLoadNoDate(){
  var r = await db.from('jobs').select('job_id,name,service,city,bin_size,status,created_at,follow_up_date')
    .is('date', null).in('status', ['', 'Postponed']).neq('service', 'Extra Jobs');
  if(r.error) throw new Error('Reminder: jobs with no date failed to load: ' + r.error.message);
  if(!r.data.length) return [];
  var c = await db.from('job_changes').select('job_id,changed_at').eq('field_name', 'Status').eq('new_value', 'Postponed')
    .in('job_id', r.data.map(function(j){ return j.job_id; })).order('changed_at');
  if(c.error) throw new Error('Reminder: postponed dates failed to load: ' + c.error.message);
  var since = {};
  c.data.forEach(function(x){ since[x.job_id] = x.changed_at; });   // oldest first, so the latest wins
  var today = todayStr(), cutoff = _jjbPlus(today, -FG_NODATE_DAYS);
  return r.data.map(function(j){
    // Postponed before the change log began (April 2026): count from when it was entered.
    j.since = ymdLocal(new Date(j.status === 'Postponed' && since[j.job_id] || j.created_at));
    return j;
  }).filter(function(j){ return j.follow_up_date ? j.follow_up_date <= today : j.since <= cutoff; })
    .sort(function(a, b){ return a.since < b.since ? -1 : 1; });
}

async function _fgLoad(){
  var res = await Promise.all([qfOpenWithMatches(), _loadUnassignedBinAlertJobs(true), _fgLoadNoDate()]);
  _fg = {
    quotes: res[0],
    bins: _getUnassignedBinJobs().filter(function(j){ return _fgWorkDays(j.binDropoff) >= FG_WORK_DAYS; }),
    nodate: res[2],
    emails: needsEmailJobs().sort(function(a, b){ return _needsEmailDate(a) < _needsEmailDate(b) ? -1 : 1; })
  };
}

function _fgBusy(){ return _jjbBlocked() || !!document.querySelector('.modal-overlay.open'); }

async function maybeShowForgotten(){
  if(!currentUser || window.JJPhoneMode) return;
  await _startupData;                       // opening a job needs the client list
  var now = new Date(), today = todayStr(), day = now.getDay();
  if(day === 0 || day === 6 || (day === 1 && now.getHours() < FG_MONDAY_HOUR)) return;
  if(localStorage.getItem(_jjbSeenKey()) !== today) return;      // the morning brief goes first
  if(localStorage.getItem(_fgSeenKey()) === today || _fgBusy()) return;
  await _fgLoad();
  if(!_fgCount()){ _fgSeen(); return; }
  if(_fgBusy()) return;                     // something opened while the list loaded
  if(day === 1) _fgMondayCard(); else _fgPaint();
}
// Nothing else happens at 2 PM on a Monday to bring the card up, so look once a minute.
setInterval(function(){
  if(new Date().getDay() === 1 && !document.getElementById('fg-monday') && !document.getElementById('bins-eod'))
    maybeShowForgotten().catch(function(e){ console.error('reminder:', e); });
}, 60000);

// ── Monday: a small card in the corner, in nobody's way ──
function _fgMondayCard(){
  var s = function(n, one, many){ return n ? n + ' ' + (n === 1 ? one : many) : ''; }, n = _fgCount();
  var what = [s(_fg.quotes.length, 'quote', 'quotes'), s(_fg.bins.length, 'bin with no number', 'bins with no number'),
              s(_fg.nodate.length, 'postponed job', 'postponed jobs'), s(_fg.emails.length, 'email', 'emails')].filter(Boolean).join(', ');
  var el = document.createElement('div');
  el.id = 'fg-monday';
  el.setAttribute('role', 'status');
  el.innerHTML = '<div class="fg-mon-top">' + mascotHTML('sticker', 84) + '<h4>' + (n === 1 ? '1 thing is waiting' : n + ' things are waiting') + '</h4></div>'
    + '<p>' + what + '.</p><div class="fg-bs"><button type="button" class="go" onclick="fgMonday(true)">Do them now</button>'
    + '<button type="button" onclick="fgMonday(false)">Tomorrow is fine</button></div>';
  document.body.appendChild(el);
}
function fgMonday(open){
  document.getElementById('fg-monday').remove();
  _fgSeen();
  if(open) return openForgotten();
}

// The way in from the Monday card, and the way back from anything opened off this list.
async function openForgotten(){
  await _fgLoad();
  if(document.querySelector('.modal-overlay.open')) return;
  if(_fgCount()) _fgPaint();
}
// After a button did its work and the list is still up.
async function _fgRefresh(){
  if(!document.getElementById('forgotten-modal').classList.contains('open')) return;
  await _fgLoad();
  if(_fgCount()){ _fgPaint(); return; }
  closeM('forgotten-modal');
  toast('That was the last one. Everything has an answer.');
}

// ── The four piles ──
function _fgCard(id, name, line, buttons, booked){
  return '<div class="fg-card" data-id="' + escHtml(id) + '"><button type="button" class="fg-who" title="Open this one" onclick="fgOpen(\'' + id + '\')"><b>' + escHtml(name || '(no name)') + '</b>'
    + '<span' + (booked ? ' class="fg-booked"' : '') + '>' + escHtml(line) + '</span></button><div class="fg-bs">' + buttons + '</div></div>';
}
function _fgBtn(cls, text, call){ return '<button type="button" class="' + cls + '" onclick="' + call + '">' + text + '</button>'; }
function _fgPlace(what, city){ return [what, city].filter(Boolean).join(', '); }

function _fgQuoteCard(q){
  var id = q.job_id, c = function(fn, more){ return fn + '(\'' + id + '\'' + (more || '') + ')'; };
  if(q.match) return _fgCard(id, q.name, 'Looks booked: ' + qfJobWords(q.match),
    _fgBtn('go', 'Yes, that\'s it', c('fgLink', ',\'' + q.match.job_id + '\'')) + _fgBtn('', 'No, separate', c('fgSeparate', ',\'' + q.match.job_id + '\'')), true);
  var said = q.quote_note && q.quote_followed_up_at ? _qfShortDate(ymdLocal(new Date(q.quote_followed_up_at))) + ': ' + q.quote_note : '';
  var line = [q.city, 'Visited ' + _qfShortDate(_qfDay(q)), q.price ? 'Quoted $' + Number(q.price).toLocaleString('en-US') : '', said].filter(Boolean).join('. ');
  return _fgCard(id, q.name, line, _fgBtn('go', 'They said yes', c('fgYes')) + _fgBtn('no', 'They said no', c('fgNo')) + _fgBtn('wait', 'Ask next week', c('fgLater', ',7')));
}
function _fgBinCard(j){
  return _fgCard(j.id, j.name, _fgPlace(j.binSize, j.city) + '. Dropped ' + _qfShortDate(j.binDropoff), _fgBtn('go', 'Pick the bin number', 'fgAssign(\'' + j.id + '\')'));
}
function _fgNoDateCard(j){
  var id = j.job_id, c = function(fn, more){ return fn + '(\'' + id + '\'' + (more || '') + ')'; };
  var what = _fgPlace(j.service === 'Bin Rental' && j.bin_size ? j.bin_size + ' bin' : j.service, j.city);
  return _fgCard(id, j.name, what + (j.status === 'Postponed' ? '. Since ' + _qfShortDate(j.since) : '. Has no date, so it shows nowhere'),
    _fgBtn('go', 'Book it', c('fgBook')) + _fgBtn('no', 'Cancelled', c('fgCancel')) + _fgBtn('wait', 'Next week', c('fgLater', ',7')) + _fgBtn('wait', 'Next month', c('fgLater', ',30')));
}
function _fgEmailCard(j){
  var day = new Date(_needsEmailDate(j) + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'long', month: 'short', day: 'numeric'}), has = jobEmail(j);
  return _fgCard(j.id, j.name, _fgPlace(j.service, j.city) + '. ' + day + (has ? '' : '. No email address on file'),
    (has ? _fgBtn('go', 'Send the email', 'fgEmail(\'' + j.id + '\')') : _fgBtn('go', 'Add their email', 'fgAddEmail(\'' + j.id + '\')'))
    + _fgBtn('', 'Doesn\'t need one', 'fgNoEmail(\'' + j.id + '\')'));
}

function _fgPaint(){
  var n = _fgCount(), list = document.getElementById('fg-list');
  var kept = [].map.call(list.querySelectorAll('.fg-cards'), function(e){ return e.scrollTop; });
  var col = function(guy, title, ask, rows, card){
    return '<section class="fg-col"><header>' + mascotHTML(guy, 76) + '<div><h2>' + title + '</h2><p>' + ask + '</p></div>'
      + '<b class="fg-n' + (rows.length ? '' : ' none') + '">' + (rows.length || '✓') + '</b></header>'
      + '<div class="fg-cards">' + (rows.map(card).join('') || '<div class="fg-none">All done</div>') + '</div></section>';
  };
  document.getElementById('fg-title').textContent = n === 1 ? '1 thing needs an answer' : n + ' things need an answer';
  list.innerHTML = col('computer', 'Junk quotes', 'Did they go with us?', _fg.quotes, _fgQuoteCard)
    + col('bin', 'Bins with no number', 'Which bin did we drop?', _fg.bins, _fgBinCard)
    + col('junk', 'Postponed jobs', 'Are they ready now?', _fg.nodate, _fgNoDateCard)
    + col('envelope-run', 'Emails not sent', 'Confirm the booking', _fg.emails, _fgEmailCard);
  [].forEach.call(list.querySelectorAll('.fg-cards'), function(e, i){ e.scrollTop = kept[i] || 0; });
  _fgSeen();
  document.getElementById('forgotten-modal').classList.add('open');
}

// ── Leaving the list to do something, and coming back when it's finished ──
// The booking form, the email window and the rest can each lead to another window (save a
// booking and its job opens), so it waits until nothing has been open for two seconds. Going
// to another page drops it.
var _fgBackTimer = null;
function _fgLeave(open){
  if(!mGuard()) return;
  closeM('forgotten-modal');
  clearInterval(_fgBackTimer);
  var quiet = 0, started = false;
  open();
  _fgBackTimer = setInterval(function(){
    if(document.querySelector('.modal-overlay.open')){ started = true; quiet = 0; return; }
    if(++quiet < (started ? 4 : 20)) return;      // up to 10 seconds for the first window to load
    clearInterval(_fgBackTimer);
    if(!_jjbBlocked()) openForgotten();
  }, 500);
}
// Shows the press at once, then redraws the list with that one gone.
async function _fgDo(id, work){
  if(!mGuard()) return;
  var card = document.querySelector('.fg-card[data-id="' + id + '"]');
  card.classList.add('gone');
  try { await work(); }
  finally { await _fgRefresh(); }
}
// Cancel, reopen and the rest read the job out of memory, which holds only this week.
async function _fgHave(id){
  var r = await db.from('jobs').select('*').eq('job_id', id).single();
  if(r.error) throw new Error('Reminder: could not load job ' + id + ': ' + r.error.message);
  var j = dbToJob(r.data), i = jobs.findIndex(function(x){ return x.id === id; });
  if(i >= 0) jobs[i] = j; else jobs.push(j);
  return j;
}

function fgOpen(id){ openJobFromList(id, 'forgotten-modal', openForgotten, 'Things that need an answer'); }
function fgAssign(id){ assignBinFromList(id, 'forgotten-modal', openForgotten, 'Things that need an answer'); }

function fgLink(id, jobId){ return _fgDo(id, function(){ return qfLinkJob(id, jobId); }); }
function fgSeparate(id, jobId){ return _fgDo(id, function(){ return qfNotFromQuote(id, jobId); }); }
function fgNo(id){ return _fgDo(id, function(){ return qfLost(id); }); }
async function fgYes(id){
  var q = _fg.quotes.find(function(x){ return x.job_id === id; });
  var svc = await jjAsk({guy: 'computer', title: 'What did ' + (q.name || 'they') + ' go with?', html: '<p>The booking form opens with everything from the quote filled in.</p>',
    buttons: [{t: 'Junk removal', v: 'Junk Removal', cls: 'go'}, {t: 'Bin rental', v: 'Bin Rental', cls: 'go'}]});
  if(svc) _fgLeave(function(){ qfConvert(id, svc); });
}
function fgLater(id, days){
  return _fgDo(id, async function(){
    var day = _jjbPlus(todayStr(), days), r = await patchJob(id, {follow_up_date: day});
    if(r.error) return;                     // patchJob said so
    toast('Got it. It will ask again ' + fd(day) + '.');
    refreshQuoteNeedsYou();
  });
}
async function fgBook(id){ await _fgHave(id); _fgLeave(function(){ reopenPostponedJob(id); }); }
async function fgCancel(id){ await _fgHave(id); await cancelJob(id); await _fgRefresh(); }
function fgEmail(id){ _fgLeave(function(){ openEmailModal(id); }); }
function fgAddEmail(id){ _fgLeave(function(){ openEdit(id); }); }
function fgNoEmail(id){ return _fgDo(id, function(){ return markNoEmail(id); }); }

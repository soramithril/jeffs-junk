/* "Don't forget these": the big red reminder (Jake, 2026-12-28). A 4 yard for Barbara White
   sat Postponed with no dates for five months and nobody was ever told. Once a day per
   person, after the morning brief, this lists what has been sitting:
     - bins dropped off two or more work days ago with no bin number
     - jobs with no date at all, two weeks after they were postponed
   A postponed job can be put off here: "Follow up on" a date, or "Keep postponed", which
   asks again in three months. Both write jobs.follow_up_date, and the job stays off this
   list until that day. Nothing goes quiet for good, that is how the last one was lost. */
var FG_WORK_DAYS = 2, FG_NODATE_DAYS = 14, FG_KEEP_MONTHS = 3;
var _fgNoDate = [];   // the dateless jobs that are due, as last loaded

function _fgSeenKey(){ return 'jjForgotten:' + _jjbName(); }

// Monday-to-Friday days after `from`, up to and including today.
function _fgWorkDays(from){
  var d = new Date(from + 'T12:00:00'), end = new Date(todayStr() + 'T12:00:00'), n = 0;
  for(d.setDate(d.getDate() + 1); d <= end; d.setDate(d.getDate() + 1)) if(d.getDay() % 6) n++;
  return n;
}
function _fgBins(){
  return _getUnassignedBinJobs().filter(function(j){ return _fgWorkDays(j.binDropoff) >= FG_WORK_DAYS; });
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

async function maybeShowForgotten(){
  if(!currentUser || window.JJPhoneMode) return;
  await _startupData;                       // opening a job needs the client list
  var today = todayStr();
  if(localStorage.getItem(_jjbSeenKey()) !== today) return;      // the morning brief goes first
  if(localStorage.getItem(_fgSeenKey()) === today) return;
  await openForgotten();
}

// Also the way back from a job opened off this list.
async function openForgotten(){
  await _loadUnassignedBinAlertJobs(true);
  _fgNoDate = await _fgLoadNoDate();
  if(_jjbBlocked() || document.querySelector('.modal-overlay.open')) return;
  _fgPaint();
}

function _fgPaint(){
  var modal = document.getElementById('forgotten-modal'), bins = _fgBins();
  if(!bins.length && !_fgNoDate.length){ closeM('forgotten-modal'); return; }
  function row(id, name, what, age, buttons){
    return '<div class="fg-row"><button type="button" class="fg-who" onclick="fgOpen(\'' + id + '\')"><b>' + escHtml(name || '(no name)') + '</b><span>' + escHtml(what) + '</span></button>'
      + '<em>' + age + '</em><div class="fg-do">' + buttons + '</div></div>';
  }
  function join(list){ return list.filter(Boolean).join(', '); }
  var html = bins.map(function(j){
    return row(j.id, j.name, join([j.binSize, j.city]) + '. Dropped off, no bin number.', _fgWorkDays(j.binDropoff) + ' work days',
      '<button type="button" class="fg-go" onclick="fgAssign(\'' + j.id + '\')">Pick the bin</button>');
  }).concat(_fgNoDate.map(function(j){
    var what = join([j.service === 'Bin Rental' ? j.bin_size + ' bin' : j.service, j.city]);
    var open = '<button type="button" class="fg-go" onclick="fgOpen(\'' + j.job_id + '\')">Open job</button>';
    if(j.status !== 'Postponed') return row(j.job_id, j.name, what + '. Has no date, so it shows nowhere.', 'since ' + fd(j.since), open);
    return row(j.job_id, j.name, what + '. Postponed, no new date.', j.follow_up_date ? 'follow up now' : 'since ' + fd(j.since),
      open + '<button type="button" onclick="fgKeep(\'' + j.job_id + '\')" title="Asks again in 3 months">Keep postponed</button>'
      + '<label>Follow up on <input type="date" id="fg-date-' + j.job_id + '" min="' + _jjbPlus(todayStr(), 1) + '"></label>'
      + '<button type="button" onclick="fgFollowUp(\'' + j.job_id + '\')">Save date</button>');
  })).join('');
  document.getElementById('fg-list').innerHTML = html;
  localStorage.setItem(_fgSeenKey(), todayStr());
  modal.classList.add('open');
}

function fgOpen(id){ openJobFromList(id, 'forgotten-modal', openForgotten, "Don't forget these"); }
function fgAssign(id){ assignBinFromList(id, 'forgotten-modal', openForgotten, "Don't forget these"); }

function fgKeep(id){
  var d = new Date(todayStr() + 'T12:00:00');
  d.setMonth(d.getMonth() + FG_KEEP_MONTHS);
  return _fgSave(id, ymdLocal(d), 'Still postponed. It will ask again ');
}
function fgFollowUp(id){
  var v = document.getElementById('fg-date-' + id).value;
  if(!v || v <= todayStr()){ toast('Pick a day after today to follow up on.', 'error'); return; }
  return _fgSave(id, v, 'Got it. It will come back up ');
}
async function _fgSave(id, day, said){
  if(!mGuard()) return;
  var r = await db.from('jobs').update({ follow_up_date: day }).eq('job_id', id);
  if(r.error){ toast('⚠ Could not save the follow-up: ' + r.error.message, 'error'); return; }
  _fgNoDate = _fgNoDate.filter(function(j){ return j.job_id !== id; });
  toast(said + fd(day) + '.');
  _fgPaint();
}

// ── THE JOB PAGE'S BUTTONS (Jake, 2026-12-30: "E, same spot every time") ────
// openDetail (app.js) puts jobButtonsHtml in the right-hand column of every job:
//   1. the green box (#jb-own): what only this kind of job needs
//   2. "Same spot on every job": the same eight, in the same order, on every job
//   3. Careful: cancel and delete
//   4. a little guy saying what comes next (big screens only)
// A button that does not apply stays in its spot, greyed out, so nothing ever moves.
// Styles: app-job-page.css.

// A button: {i: icon, guy: little guy instead of the icon, t: words, on: onclick, cls, id, tip}.
// No `on` = greyed out.
function _jbBtn(b){
  return '<button type="button" class="jb-b' + (b.guy ? ' has-guy' : '') + (b.cls ? ' ' + b.cls : '') + '"' + (b.id ? ' id="' + b.id + '"' : '')
    + (b.on ? ' onclick="' + b.on + '"' : ' disabled') + (b.tip ? ' title="' + escHtml(b.tip) + '"' : '') + '>'
    + (b.guy ? mascotHTML(b.guy, 78) : '<i aria-hidden="true">' + b.i + '</i>') + '<span>' + b.t + '</span></button>';
}
function _jbCall(fn, id, more){ return fn + '(\'' + id + '\'' + (more || '') + ')'; }
// "Thu, Jan 7 at 9:00 AM", '' without a date.
function _jbWhen(date, time){
  if(!date) return '';
  return new Date(date + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'})
    + (!time ? '' : time === 'anytime' ? ', anytime' : ' at ' + ft(time));
}
function _jbDate(j){ return j.service === 'Furniture Pickup' || j.service === 'Furniture Delivery' ? [j.fbDate, j.fbTime] : [j.junkDate, j.junkTime]; }

function _jbOwnBin(j){
  var c = function(fn, more){ return _jbCall(fn, j.id, more); };
  var off = j.status === 'Cancelled', out = j.binInstatus === 'dropped', back = j.binInstatus === 'pickedup';
  return [
    out ? {guy: 'truck', t: 'Mark picked up', on: c('markBinPickedUp2'), cls: 'hot'}
      : back ? {i: '↩️', t: 'Not picked up yet', on: off ? '' : c('revertPickedUp'), cls: 'hot'}
      : {guy: 'truck', t: 'Mark dropped', on: off ? '' : c('markDropped'), cls: 'hot'},
    j.confirmed ? {guy: 'sticker', t: 'Pickup confirmed ✓', cls: 'done'} : {guy: 'sticker', t: 'Confirm pickup', on: c('markConfirmed'), cls: 'hot'},
    {i: '📅', t: j.binWillCall ? 'They called: set pickup' : 'Change pickup date', on: c('openBinPickup'), cls: 'hot'},
    {i: '🔄', t: 'Swap out', on: c('swapOutBin')},
    {i: '⏳', t: 'Extend pickup', on: c('openExtendPopup', ',event')},
    j.binWillCall ? {i: '☎️', t: 'Waiting on call: clear', on: c('toggleWillCall', ',event'), cls: 'lit'} : {i: '☎️', t: 'Mark waiting on call', on: c('toggleWillCall', ',event')},
    {i: '📍', t: 'Relocate', on: c('openRelocate')},
    {i: '↩️', t: 'Not dropped yet', on: out ? c('markNotDropped') : ''},
    j.binBid ? {i: '❌', t: 'Unassign bin', on: back || off ? '' : c('unassignBin')} : {i: '🔗', t: 'Link a bin', on: c('openLinkBinFromJob')}
  ];
}
// q = the quote's own row: quote_outcome (none = open, booked, lost) and quote_job_id.
function _jbOwnQuote(j, q){
  var c = function(fn, more){ return _jbCall(fn, j.id, more); }, off = j.status === 'Cancelled', open = !q.quote_outcome && !off;
  return [
    {guy: 'truck-r', t: 'Book junk removal', on: open ? c('qfConvert', ',\'Junk Removal\'') : '', cls: 'hot'},
    {guy: 'bin', t: 'Book a bin rental', on: open ? c('qfConvert', ',\'Bin Rental\'') : '', cls: 'hot'},
    q.quote_outcome === 'booked' && q.quote_job_id ? {i: '✅', t: 'Open job ' + escHtml(q.quote_job_id), on: _jbCall('openDetail', q.quote_job_id), cls: 'hot'}
      : {i: '✅', t: 'Already booked', on: open ? c('qfAsk', ',\'det\',\'booked\'') : '', cls: 'hot'},
    {i: '📞', t: 'Followed up', on: open ? c('qfAsk', ',\'det\',\'note\'') : ''},
    {i: '📅', t: 'Calendar invite', on: c('openQuoteInvite')},
    q.quote_outcome ? {i: '↩️', t: 'Reopen this quote', on: off ? '' : c('qfReopen'), cls: 'lit'} : {i: '✖️', t: 'Not going ahead', on: open ? c('qfLost') : ''}
  ];
}
function _jbOwnOther(j){
  var c = function(fn, more){ return _jbCall(fn, j.id, more); }, away = j.service === 'Furniture Delivery', first = null;
  if(j.service === 'Extra Jobs') first = j.completed
    ? {i: '✅', t: 'Completed' + (j.completedAt ? ' ' + _maybeDay(String(j.completedAt).slice(0, 10)) : '') + ': reopen', on: c('reopenLandscapeJob'), cls: 'hot'}
    : {guy: 'dirt', t: 'Mark completed', on: c('completeLandscapeJob'), cls: 'hot'};
  else if(j.service === 'Furniture Pickup' || away) first = j.confirmed
    ? {guy: 'couch', t: (away ? 'Drop-off' : 'Pickup') + ' confirmed ✓', cls: 'done'}
    : {guy: 'couch', t: away ? 'Confirm drop-off' : 'Confirm pickup', on: c('markConfirmed'), cls: 'hot'};
  var date = {i: '📅', t: 'Change the date', on: c('openEdit')}, go = {i: '📍', t: 'Directions', on: _jbAddr(j) ? c('jbDirections') : ''};
  if(j.service === 'Extra Jobs') return [first, {i: '👷', t: 'Crew sheet', on: j.completed ? '' : c('printCrewSheet')}, date, go];
  if(first) return [first, date, go];
  // Junk removals and material: the date is the main thing.
  date.cls = 'hot'; date.guy = j.service === 'Junk Removal' ? 'junk' : 'truck-r';
  if(j.service !== 'Junk Removal') return [date, go];
  return [date, go, {i: '♻️', t: 'Book next visit', on: j.recurring ? c('scheduleNextRecurringJob') : '', tip: j.recurring ? '' : 'Only for a junk removal that repeats'}];
}
function _jbAddr(j){ return ((j.address || '') + (j.city ? ', ' + j.city : '')).trim(); }
function jbDirections(id){ window.open(mapsDirUrl(_jbAddr(jobs.find(function(x){ return x.id === id; }))), '_blank', 'noopener'); }

// A maybe gets its yes and no in the green box: nothing to confirm, drop or pick up until the
// customer says yes (app-maybe.js).
function _jbOwnHtml(j, q){
  var name = {'Bin Rental': 'This bin', 'Junk Quote': 'This quote', 'Junk Removal': 'This junk removal', 'Extra Jobs': 'This extra job', 'Material Delivery': 'This delivery',
    'Furniture Pickup': 'This pickup', 'Furniture Delivery': 'This delivery'}[j.service] || 'This job';
  var d = _jbDate(j), kind = j.service === 'Bin Rental' ? 'bin' : j.service === 'Junk Quote' ? 'quote' : 'few', list, line;
  if(j.status === 'Maybe'){
    kind = 'few'; name = 'Waiting on customer';
    line = (j.wantedDate ? 'wants ' + _maybeDay(j.wantedDate) : 'no date yet') + ' · ' + _maybeWait(_maybeDays(j));
    list = [{i: '👍', t: 'Customer said yes', on: _jbCall('maybeSaidYes', j.id), cls: 'hot'}, {i: '👎', t: 'Customer said no', on: _jbCall('maybeSaidNo', j.id)}];
  } else if(kind === 'bin'){
    list = _jbOwnBin(j);
    line = 'Pickup: ' + (_jbWhen(j.binPickup, j.binPickupTime) || (j.binWillCall ? 'waiting on their call' : 'not set')) + (j.binDuration ? ' · ' + escHtml(j.binDuration) : '');
  } else if(kind === 'quote'){
    list = _jbOwnQuote(j, q);
    line = q.quote_outcome === 'booked' ? 'Booked' : q.quote_outcome === 'lost' ? 'Not going ahead' : _jbWhen(d[0], d[1]);
  } else { list = _jbOwnOther(j); line = _jbWhen(d[0], d[1]) || 'No date yet'; }
  if(j.status === 'Cancelled' || j.status === 'Postponed') line = j.status;
  return '<div class="jb-own ' + kind + ' n' + list.length + '" id="jb-own" data-jid="' + j.id + '"><h4>' + name + '<small>' + line + '</small></h4><div class="jb-g">' + list.map(_jbBtn).join('') + '</div>'
    + (j.status === 'Maybe' ? '<p>Not booked yet: they haven\'t said yes. No emails go out, it isn\'t on the schedule and it holds no bin.</p>' : '')
    + (kind === 'quote' ? '<div id="qf-det-' + j.id + '"></div>' : '') + '</div>';
}

// What to do next, said by a little guy: [guy, title, words].
function _jbNext(j, q){
  var d = _jbDate(j), when = _jbWhen(d[0], d[1]), gone = d[0] && d[0] < todayStr();
  if(j.status === 'Cancelled') return null;
  if(j.status === 'Maybe') return ['envelope-wave', 'Next: call them', 'They haven\'t said yes yet.' + (j.wantedDate ? ' They want ' + _maybeDay(j.wantedDate) + '.' : '')];
  if(j.status === 'Postponed') return ['sticker', 'On hold', 'Press Reopen when they are ready for a new date.'];
  if(j.service === 'Junk Quote'){
    if(q.quote_outcome === 'booked') return ['sticker', 'All booked!', 'This quote became ' + (q.quote_job_id ? 'job ' + escHtml(q.quote_job_id) : 'a job') + '.'];
    if(q.quote_outcome === 'lost') return null;
    if(!qvHas(q)) return ['computer', 'Next: the quote visit', when ? (gone ? 'It was ' : 'It is ') + when + '.' : 'No date yet.'];
    return ['envelope-wave', 'Next: call to confirm', q.quote_ask && q.quote_ask.date ? 'They asked for ' + qvAskText(q.quote_ask) + '.' : 'They have not picked a day yet.'];
  }
  if(j.service === 'Bin Rental'){
    var pick = 'Pickup is ' + (_jbWhen(j.binPickup, j.binPickupTime) || 'not set') + '.', drop = 'Drop-off is ' + (_jbWhen(j.binDropoff, j.binDropoffTime) || 'not set') + '.';
    if(j.binInstatus === 'pickedup') return ['bin', 'All done!', 'The bin is back.' + (j.reviewAskedAt ? '' : ' Happy customer? Ask for a review.')];
    if(j.binInstatus !== 'dropped') return j.binBid ? ['truck-r', 'Next: drop it off', drop] : ['bin', 'Next: pick a bin', drop];
    if(j.binWillCall) return ['bin', 'Waiting on their call', 'They phone us when the bin is ready.'];
    return j.confirmed ? ['truck', 'Next: pick it up', pick] : ['bin', 'Next: confirm the pickup', pick];
  }
  var guy = {'Junk Removal': 'junk', 'Extra Jobs': 'dirt', 'Material Delivery': 'truck-r'}[j.service] || 'couch';
  if(j.completed) return [guy, 'All done!', 'This job is marked completed.'];
  if(!when) return [guy, 'Next: pick a date', 'This job has no date yet.'];
  if(gone) return [guy, 'This was ' + when, j.service === 'Extra Jobs' ? 'Finished? Mark it completed.' : j.reviewAskedAt ? 'We already asked for a review.' : 'Happy customer? Ask for a review.'];
  if(guy === 'couch' && !j.confirmed) return [guy, 'Next: confirm it', (j.service === 'Furniture Delivery' ? 'Drop-off' : 'Pickup') + ' is ' + when + '.'];
  return [guy, 'Coming up', when + '.'];
}
function _jbTalkHtml(j, q){
  var n = _jbNext(j, q);
  return '<div class="jb-talk" id="jb-talk">' + (n ? mascotHTML(n[0], 130) + '<div><b>' + n[1] + '</b>' + n[2] + '</div>' : '') + '</div>';
}

function _jbSame(j){
  var c = function(fn, more){ return _jbCall(fn, j.id, more); }, maybe = j.status === 'Maybe';
  var print = {'Bin Rental': 'printBinRental', 'Junk Removal': 'printJunkRemoval', 'Junk Quote': 'printJunkQuote', 'Extra Jobs': 'printLandscaping', 'Material Delivery': 'printMaterialDelivery', 'Furniture Pickup': 'printFbPickup'}[j.service];
  var mail = j.service === 'Extra Jobs' || maybe ? {t: 'Email', tip: maybe ? 'Not booked yet' : 'Extra jobs send no emails'}
    : j.emailSent || j.emailConfirmed ? {t: 'Email sent ✓', on: c('openEmailModal'), cls: 'done', tip: 'Click to send it again'}
    : {t: 'Email not sent', on: c('openEmailModal'), cls: 'todo', tip: 'Click to send it now'};
  mail.i = '✉️';
  return [
    _jbBtn(mail), reviewBtnHtml(j), reviewTextBtnHtml(j),
    _jbBtn({i: '✏️', t: 'Edit job', on: c('openEdit')}),
    _jbBtn({i: '🖨️', t: 'Print form', on: print && !maybe ? c(print) : '', tip: print ? '' : 'This kind of job has no form'}),
    _jbBtn({i: '🔁', t: 'Change job type', on: maybe ? '' : c('changeJobType')}),
    _jbBtn(j.status === 'Postponed' ? {i: '▶️', t: 'Postponed: reopen', on: c('reopenPostponedJob'), cls: 'todo'} : {i: '⏸️', t: 'Postpone', on: maybe || j.status === 'Cancelled' ? '' : c('postponeJob')}),
    _jbBtn({i: '⚠️', t: 'Report damage', on: maybe ? '' : c('openDamageReport')})
  ].join('');
}

// row = the job as the database has it: the quote_ columns are not on j.
function jobButtonsHtml(j, row){
  return '<div class="det-actions jb">' + _jbOwnHtml(j, row)
    + '<div class="jb-same"><h4>Same spot on every job</h4><div class="jb-g">' + _jbSame(j) + '</div></div>'
    + '<div class="jb-bad"><h4>Careful</h4><div class="jb-g">'
      + _jbBtn({i: '🚫', t: 'Cancel job', on: j.status === 'Cancelled' ? '' : _jbCall('cancelJob', j.id)}) + _jbBtn({i: '🗑️', t: 'Delete', on: _jbCall('delJob', j.id)}) + '</div></div>'
    + _jbTalkHtml(j, row) + '</div>';
}
// A quote was booked, lost, followed up or reopened: only its green box and the little guy change.
function jobButtonsQuote(j, q){
  document.getElementById('jb-own').outerHTML = _jbOwnHtml(j, q);
  document.getElementById('jb-talk').outerHTML = _jbTalkHtml(j, q);
}
// Confirmed, or waiting on their call: redraw them if this job is the one on screen.
function jobButtonsRefresh(j){
  var el = document.getElementById('jb-own');
  if(el && el.dataset.jid === j.id) jobButtonsQuote(j, {});
}

// A quote's phone, address, email and the day they asked for, beside the customer's name.
function jobChipsHtml(j, row){
  var chip = function(i, small, big, cls){ return '<div class="' + (cls || '') + '"><i aria-hidden="true">' + i + '</i><span><small>' + small + '</small>' + big + '</span></div>'; };
  var p = (j.phones || [])[0], addr = _jbAddr(j), mail = (j.emails || [])[0];
  return chip('📞', 'Phone', escHtml((p ? p.num + (p.ext ? ' ext. ' + p.ext : '') : j.phone) || 'None on file'))
    + chip('📍', 'Address', addr ? escHtml(addr) + ' <a href="' + escHtml(mapsDirUrl(addr)) + '" target="_blank" rel="noopener">Directions</a>' : 'None on file')
    + chip('✉️', 'Email', mail ? '<a href="mailto:' + escHtml(mail) + '">' + escHtml(mail) + '</a>' : 'None on file')
    + (row.quote_ask ? chip('📅', 'They asked for', qvAskText(row.quote_ask), 'wantd') : '');
}

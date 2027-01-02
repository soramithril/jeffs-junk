// ── JUNK QUOTES: booked, follow-up, not going ahead ────────────────────────
// Kelly's ask (2026-10-16): see which Junk Quotes turned into jobs and which didn't,
// and chase the ones that didn't. Four jobs columns carry it — quote_outcome
// (booked | lost | null = still open), quote_job_id, quote_note, quote_followed_up_at.
// They are written ONLY here, through patchJob, and are deliberately left out of
// jobToDb: saving a quote in the booking form can never wipe them.
//
// Four places show it, all big on purpose (Jake: "big and clear so it's easily
// noticeable"):
//   - the Junk Quotes page (#jq-root): the year's tally and every quote, by outcome;
//   - the dashboard's Needs you card: ONLY quotes visited in the last QF_FRESH_DAYS
//     that are due a call (Jake, 2026-10-16 — the dashboard was getting full, and a
//     two-month-old quote is not a call anyone will make). renderNeedsYou in app.js
//     reads them from qfFreshQuotes();
//   - the Morning Brief (app-brief.js), one reminder line linking to the Junk Quotes page;
//   - the box at the top of a quote's Job details (#det-quote-box).
//
// "Due" (Kelly, 2026-10-16: remind us about quotes that are neither booked nor
// marked not going ahead): never followed up, or followed up QF_SNOOZE_DAYS ago or
// more. "Followed up" puts a quote to sleep for a few days, never away for good —
// only Booked or Not going ahead does that.
// Own queries, like Review follow-ups — the in-memory `jobs` array only holds this week.
//
// "Not going ahead" counts cancelled quotes too: a cancelled quote visit is a quote
// that didn't book. Two catch-ups on 2026-10-16 say so in their notes: 66 quotes booked
// by hand were matched to their job by address, and 25 open quotes over 60 days old
// were closed as "No answer".
var QF_START = '2026-01-01';   // the tally counts this year's quotes
var QF_FRESH_DAYS = 14;        // how far back the dashboard looks
var QF_SNOOZE_DAYS = 3;        // "Followed up" brings the quote back after this many days
var QF_COLS = 'job_id,name,status,date,junk_date,price,address,city,quote_outcome,quote_job_id,quote_note,quote_followed_up_at,follow_up_date,quote_separate,created_at,client_cid,quote_bins,quote_bins_max,quote_crew,quote_hours,quote_ask';
var _qfFresh = [];             // the dashboard's quote rows, filled by refreshQuoteNeedsYou
var _qfTab = 'open';           // Junk Quotes page: which outcome is listed

function _qfDay(row){ return row.junk_date || row.date || ''; }
function _qfLost(row){ return row.quote_outcome === 'lost' || row.status === 'Cancelled'; }
// Visited, and nobody has said how it went. A visit still to come isn't a follow-up yet.
function _qfOpen(row, today){ return !row.quote_outcome && row.status !== 'Cancelled' && _qfDay(row) && _qfDay(row) <= today; }
// Open, and nobody has called in the last QF_SNOOZE_DAYS.
function _qfDue(row, today){
  if(!_qfOpen(row, today)) return false;
  if(row.follow_up_date && row.follow_up_date > today) return false;   // "Ask next week" (app-forgotten.js)
  if(!row.quote_followed_up_at) return true;
  var back = new Date(row.quote_followed_up_at); back.setDate(back.getDate() + QF_SNOOZE_DAYS);
  return ymdLocal(back) <= today;
}
function _qfShortDate(ymd){
  return new Date(ymd + 'T12:00:00').toLocaleDateString('en-US', {month:'short', day:'numeric'});
}
function _qfAgo(day, today){
  var n = Math.round((new Date(today + 'T12:00:00') - new Date(day + 'T12:00:00')) / 86400000);
  return n === 0 ? 'today' : n === 1 ? '1 day ago' : n + ' days ago';
}
function _qfMeta(q, today){
  return ['Quote visit ' + _qfShortDate(_qfDay(q)) + ' · ' + _qfAgo(_qfDay(q), today),
          q.price ? '$' + q.price : '', [q.address, q.city].filter(Boolean).join(', ')]
    .filter(Boolean).map(escHtml).join(' · ');
}
function _qfChased(q){
  return q.quote_followed_up_at
    ? '<div style="font-size:14px;font-weight:700;color:#1d4ed8;margin-top:4px">📞 Followed up ' + _qfShortDate(q.quote_followed_up_at.slice(0, 10))
      + (q.quote_note ? ': ' + escHtml(q.quote_note) : '') + '</div>'
    : '';
}

// The day asked for at the end of the visit: what to confirm when you call.
function _qfAsk(q){
  return q.quote_ask
    ? '<div style="font-size:14px;font-weight:800;color:#6d28d9;margin-top:4px">📅 ' + (q.quote_ask.date ? 'Asked for ' + qvAskText(q.quote_ask) + '. Not booked yet.' : 'No date yet') + '</div>'
    : '';
}

async function _qfQuery(since){
  var r = await db.from('jobs').select(QF_COLS).eq('service', 'Junk Quote')
    .or('junk_date.gte.' + since + ',date.gte.' + since);
  if(r.error) throw new Error('Junk quotes query failed: ' + r.error.message);
  return (r.data || []).filter(function(q){ return _qfDay(q) >= since; });
}

// ── The due ones: Needs you and the morning brief both read this ──
async function qfDueQuotes(){
  var today = todayStr();
  var d = new Date(today + 'T12:00:00'); d.setDate(d.getDate() - QF_FRESH_DAYS);
  var rows = await _qfQuery(ymdLocal(d));
  return rows.filter(function(q){ return _qfDue(q, today); })
    .sort(function(a, b){ return _qfDay(a) < _qfDay(b) ? 1 : _qfDay(a) > _qfDay(b) ? -1 : 0; });
}
async function refreshQuoteNeedsYou(){
  _qfFresh = await qfDueQuotes();
  renderNeedsYou();
}
function qfFreshQuotes(){ return _qfFresh; }

// ── A quote and a job booked by hand (Jake, 2026-12-31) ──
// Carolyn's quote turned into a 20 yard bin, booked as a new job, and the quote kept asking
// to be followed up. So: a job booked after the quote, for the same customer or the same
// street address, might be that quote. It asks, it never links them by itself.
var QF_JOB_SERVICES = ['Junk Removal', 'Bin Rental', 'Furniture Pickup'];
function _qfStreet(a){ return String(a || '').split(',')[0].trim().toLowerCase(); }
function _qfSame(q, job){
  return (!!q.client_cid && q.client_cid === job.client_cid) || (!!_qfStreet(q.address) && _qfStreet(q.address) === _qfStreet(job.address));
}
// "20 yard bin, Dec 31"
function qfJobWords(job){
  var bin = job.service === 'Bin Rental', day = (bin ? job.bin_dropoff : job.junk_date || job.fb_date) || job.date;
  return (bin ? (job.bin_size ? job.bin_size + ' bin' : 'bin rental') : job.service.toLowerCase()) + (day ? ', ' + _qfShortDate(day) : '');
}
// Every open quote due an answer this year. q.match is the job that looks like it.
async function qfOpenWithMatches(){
  var today = todayStr(), rows = await _qfQuery(QF_START);
  var due = rows.filter(function(q){ return _qfDue(q, today); });
  if(!due.length) return [];
  var clean = function(s){ return s.replace(/["\\%*]/g, ''); };
  var or = due.filter(function(q){ return q.client_cid; }).map(function(q){ return 'client_cid.eq."' + clean(q.client_cid) + '"'; })
    .concat(due.filter(function(q){ return _qfStreet(q.address); }).map(function(q){ return 'address.ilike."' + clean(_qfStreet(q.address)) + '%"'; }));
  var found = [];
  if(or.length){
    var since = due.reduce(function(a, q){ return q.created_at < a ? q.created_at : a; }, due[0].created_at);
    var r = await db.from('jobs').select('job_id,service,status,created_at,client_cid,address,bin_size,bin_dropoff,junk_date,fb_date,date')
      .in('service', QF_JOB_SERVICES).gte('created_at', since).or(or.join(',')).order('created_at', {ascending: false});
    if(r.error) throw new Error('Quote matches failed to load: ' + r.error.message);
    var taken = rows.map(function(q){ return q.quote_job_id; });
    found = r.data.filter(function(j){ return j.status !== 'Cancelled' && j.status !== 'Maybe' && taken.indexOf(j.job_id) < 0; });
  }
  due.forEach(function(q){
    q.match = found.find(function(j){ return j.created_at > q.created_at && _qfSame(q, j) && (q.quote_separate || []).indexOf(j.job_id) < 0; });
  });
  return due.sort(function(a, b){
    if(!a.match !== !b.match) return a.match ? -1 : 1;
    return _qfDay(a) < _qfDay(b) ? 1 : _qfDay(a) > _qfDay(b) ? -1 : 0;
  });
}
// The quote became this job: photos and notes go over, and the quote is closed as booked.
async function qfLinkJob(id, jobId){
  var r = await db.from('jobs').select('job_id,service,photos,notes,est_duration_min').eq('job_id', jobId).single();
  if(r.error) throw new Error('Job lookup failed: ' + r.error.message);
  var copied = await _qfCarryToJob(id, r.data);
  await _qfPatch(id, {quote_outcome: 'booked', quote_job_id: jobId});
  toast('The quote is closed and linked to the job' + (copied ? '. Copied over: ' + copied + '.' : '.'));
}
async function qfNotFromQuote(id, jobId){
  var r = await db.from('jobs').select('quote_separate').eq('job_id', id).single();
  if(r.error) throw new Error('Could not load quote ' + id + ': ' + r.error.message);
  await _qfPatch(id, {quote_separate: (r.data.quote_separate || []).concat(jobId)});
  toast('Okay, that job is separate. The quote stays open.');
}
// The quote and the booking next to each other, line by line, and what is the same on both
// (Jake, 2026-12-31). Answers 'yes', 'no' or null.
function _qfPhones(j){ return (j.phones || []).map(function(p){ return p && p.num; }).concat(j.phone).filter(Boolean); }
function _qfEmails(j){ return (j.emails || []).filter(Boolean); }
function _qfNames(j){ return [j.name].concat(j.names || []).filter(Boolean); }
function _qfWhere(j){ return !j.address ? j.city || '' : !j.city || j.address.toLowerCase().indexOf(j.city.toLowerCase()) >= 0 ? j.address : j.address + ', ' + j.city; }
function _qfLines(q, job){
  var last10 = function(s){ return s.replace(/\D/g, '').slice(-10); }, low = function(s){ return s.trim().toLowerCase(); };
  // What both sides share goes first, so the two columns show the same number when there is one.
  var line = function(label, said, a, b, key){
    var keysB = b.map(key), keysA = a.map(key), both = a.filter(function(x){ return keysB.indexOf(key(x)) >= 0; })[0];
    var first = function(all, other){ return all.find(function(x){ return other.indexOf(key(x)) >= 0; }) || all[0] || ''; };
    return {label: label, said: said, q: first(a, keysB), j: first(b, keysA), same: a.length && b.length ? !!both : null};
  };
  var town = low(q.city || ''), town2 = low(job.city || '');
  return [
    line('Name', 'name', _qfNames(q), _qfNames(job), low),
    line('Phone', 'phone number', _qfPhones(q), _qfPhones(job), last10),
    line('Email', 'email', _qfEmails(q), _qfEmails(job), low),
    {label: 'Address', said: 'address', q: _qfWhere(q), j: _qfWhere(job),
     same: q.address && job.address ? _qfStreet(q.address) === _qfStreet(job.address) && (!town || !town2 || town === town2) : null}
  ];
}
function _qfAnd(a){ return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
async function qfAskMatch(id, jobId){
  var r = await db.from('jobs').select('*').in('job_id', [id, jobId]);
  if(r.error) throw new Error('Quote match failed to load: ' + r.error.message);
  var q = r.data.find(function(x){ return x.job_id === id; }), job = r.data.find(function(x){ return x.job_id === jobId; });
  if(!q || !job) throw new Error('Quote match: quote ' + id + ' or job ' + jobId + ' is missing');
  var lines = _qfLines(q, job), day = _qfDay(q), photos = q.photos || [];
  var same = lines.filter(function(l){ return l.same; }).map(function(l){ return l.said; });
  var other = lines.filter(function(l){ return l.same === false; }).map(function(l){ return l.said; });
  var cell = function(v){ return v ? escHtml(v) : '<i>None on file</i>'; };
  var row = function(l){
    return '<tr class="' + (l.same ? 'same' : l.same === false ? 'diff' : '') + '"><th>' + l.label + '</th><td>' + cell(l.q) + '</td><td>' + cell(l.j) + '</td>'
      + '<td class="qm-mark">' + (l.same ? '<b>✓ Same</b>' : l.same === false ? '<b>Different</b>' : '') + '</td></tr>';
  };
  var visit = [(day <= todayStr() ? 'Visited ' : 'Visit on ') + _qfShortDate(day), q.price ? 'quoted $' + Number(q.price).toLocaleString('en-US') : ''].filter(Boolean).join(', ');
  // A quote visit is always for junk removal. Booking something else is why it never got converted.
  var bin = job.service === 'Bin Rental', changed = job.service !== 'Junk Removal';
  var got = bin ? (job.bin_size ? job.bin_size + ' bin' : 'bin rental') : job.service.toLowerCase();
  var jobDay = (bin ? job.bin_dropoff : job.junk_date || job.fb_date) || job.date;
  var step = function(guy, small, big, sub){ return '<div>' + mascotHTML(guy, 64) + '<p><small>' + small + '</small><b>' + escHtml(big) + '</b><small>' + escHtml(sub) + '</small></p></div>'; };
  var html = '<div class="qm-story' + (changed ? ' changed' : '') + '">'
    + step('junk', 'The quote was for', 'Junk removal', visit)
    + '<span class="qm-then">' + (changed ? 'changed to' : 'then booked') + '</span>'
    + step(SVC_GUY[job.service], changed ? 'They booked this instead' : 'They booked', got.charAt(0).toUpperCase() + got.slice(1), jobDay ? (bin ? 'Drop-off ' : '') + _qfShortDate(jobDay) : 'No date yet') + '</div>'
    + '<div class="qm-verdict' + (same.length ? '' : ' none') + '">' + (same.length ? '✓ Same ' + _qfAnd(same) : 'Same customer file, but the details are different') + '</div>'
    + (other.length ? '<div class="qm-verdict warn">Different ' + _qfAnd(other) + '</div>' : '')
    + '<table class="qm"><thead><tr><td></td><th>The quote</th><th>The booking</th><td></td></tr></thead><tbody>'
    + lines.map(row).join('')
    + row({label: 'Notes', q: q.notes, j: job.notes, same: null})
    + '</tbody></table>'
    + (photos.length ? '<div class="qm-photos"><b>' + (photos.length === 1 ? '1 photo' : photos.length + ' photos') + ' on the quote</b>'
      + photos.slice(0, 6).map(function(u){ return '<img src="' + escHtml(_cloudinaryDeliveryUrl(u, {width: 200})) + '" alt="">'; }).join('') + '</div>' : '');
  var bring = [photos.length ? 'photos' : '', q.notes ? 'notes' : ''].filter(Boolean);
  return jjAsk({guy: 'computer', wide: true, title: 'Is this booking from ' + (q.name ? q.name + '\'s quote?' : 'this quote?'), html: html,
    buttons: [{t: bin ? 'Yes, they went with a bin' : 'Yes, same job', sub: 'Closes the quote' + (bring.length ? ' and copies its ' + _qfAnd(bring) + ' over' : ''), v: 'yes', cls: 'go'},
              {t: 'No, separate job', sub: 'The quote stays open', v: 'no'}]});
}
// saveJob, right after a new job was booked by hand.
async function qfAskNewJob(job){
  if(QF_JOB_SERVICES.indexOf(job.service) < 0) return;
  var mine = {client_cid: job.clientId, address: job.address};
  var rows = (await _qfQuery(QF_START)).filter(function(q){ return !q.quote_outcome && q.status !== 'Cancelled' && _qfSame(q, mine); })
    .sort(function(a, b){ return _qfDay(a) < _qfDay(b) ? 1 : -1; });
  if(!rows.length) return;
  var id = rows[0].job_id, v = await qfAskMatch(id, job.id);
  if(v === 'yes') await qfLinkJob(id, job.id);
  if(v === 'no') await qfNotFromQuote(id, job.id);
}

// One Needs you row — the email rows' shape, with the quote's own buttons.
function qfNeedsYouRowHtml(q){
  return '<div class="ny-row" data-nyk="' + q.job_id + ':quote" style="background:#fffdf5;border:1px solid var(--border);border-left:3px solid #f59e0b;border-radius:12px;padding:13px 16px;margin-bottom:7px">'
    + '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px">'
      + '<span style="flex:none;width:38px;height:38px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:18px;background:#fef3c7">📞</span>'
      + '<div style="flex:1 1 220px;min-width:0;cursor:pointer" onclick="openDetail(\'' + q.job_id + '\')">'
        + '<div style="font-size:15px;font-weight:700">' + escHtml(q.name || ('Quote ' + q.job_id)) + ' — follow up on the quote</div>'
        + '<div style="font-size:13px;color:var(--muted)">' + _qfMeta(q, todayStr()) + '</div>'
        + _qfAsk(q) + _qfChased(q)
      + '</div>'
      + '<div style="display:flex;flex-wrap:wrap;gap:8px">' + _qfButtons(q.job_id, 'card') + '</div>'
    + '</div>'
    + '<div id="qf-card-' + q.job_id + '"></div>'
  + '</div>';
}

// ── The Junk Quotes page ──
function qfTab(tab){ _qfTab = tab; renderJunkQuotesPage(); }

async function renderJunkQuotesPage(){
  var root = document.getElementById('jq-root');
  if(!root) throw new Error('renderJunkQuotesPage: #jq-root missing');
  var today = todayStr();
  var rows = await _qfQuery(QF_START);
  var lists = {
    open: rows.filter(function(q){ return _qfOpen(q, today); }).sort(function(a, b){
      // Never chased first, then newest visit first — a fresh quote is the one most worth a call.
      var fa = a.quote_followed_up_at ? 1 : 0, fb = b.quote_followed_up_at ? 1 : 0;
      if(fa !== fb) return fa - fb;
      return _qfDay(a) < _qfDay(b) ? 1 : _qfDay(a) > _qfDay(b) ? -1 : 0;
    }),
    booked: rows.filter(function(q){ return q.quote_outcome === 'booked'; }),
    lost: rows.filter(_qfLost)
  };
  ['booked', 'lost'].forEach(function(k){
    lists[k].sort(function(a, b){ return _qfDay(a) < _qfDay(b) ? 1 : _qfDay(a) > _qfDay(b) ? -1 : 0; });
  });

  // What the booked ones turned into, read off the job each one is linked to.
  var became = {}, ids = lists.booked.map(function(q){ return q.quote_job_id; }).filter(Boolean);
  if(ids.length){
    var bj = await db.from('jobs').select('job_id,service').in('job_id', ids);
    if(bj.error) throw new Error('Booked jobs failed to load: ' + bj.error.message);
    bj.data.forEach(function(j){ became[j.job_id] = j.service; });
  }
  var nBecame = function(svc){ return lists.booked.filter(function(q){ return became[q.quote_job_id] === svc; }).length; };
  var split = [[nBecame('Junk Removal'), 'junk removal'], [nBecame('Bin Rental'), 'turned into a bin'], [nBecame('Furniture Pickup'), 'furniture pickup']]
    .filter(function(x){ return x[0]; }).map(function(x){ return x.join(' '); }).join(' · ');

  var tile = function(key, label, fg, bg){
    var on = _qfTab === key;
    return '<button data-tile="' + key + '" onclick="qfTab(\'' + key + '\')" style="flex:1 1 95px;text-align:left;font-family:inherit;cursor:pointer;background:' + bg + ';border:3px solid ' + (on ? fg : 'transparent') + ';border-radius:14px;padding:14px 18px">'
      + '<div style="font-size:34px;font-weight:900;line-height:1;color:' + fg + '">' + lists[key].length + '</div>'
      + '<div style="font-size:14px;font-weight:800;color:' + fg + ';margin-top:6px">' + label + '</div>'
      + (key === 'booked' && split ? '<div style="font-size:13px;font-weight:600;color:' + fg + ';margin-top:3px">' + split + '</div>' : '') + '</button>';
  };
  var rowsHtml = lists[_qfTab].map(function(q){
    var right, extra = '';
    if(_qfTab === 'open'){
      right = _qfButtons(q.job_id, 'page');
      extra = _qfAsk(q) + _qfChased(q);
    } else if(_qfTab === 'booked'){
      right = q.quote_job_id ? '<button class="djj-btn green" onclick="openDetail(\'' + q.quote_job_id + '\')" style="font-size:14px;padding:10px 18px;border-radius:10px">Open job ' + escHtml(q.quote_job_id) + '</button>' : '';
      if(became[q.quote_job_id] === 'Bin Rental') extra = '<div style="font-size:14px;font-weight:800;color:#15803d;margin-top:4px">Turned into a bin</div>';
      if(q.quote_note) extra += '<div style="font-size:13px;color:var(--muted);margin-top:4px">' + escHtml(q.quote_note) + '</div>';
    } else {
      right = q.status === 'Cancelled' ? '<span style="font-size:13px;font-weight:700;color:var(--muted)">Quote cancelled</span>'
        : '<button onclick="qfReopen(\'' + q.job_id + '\')" style="font-family:inherit;font-size:14px;font-weight:800;padding:10px 16px;border-radius:10px;cursor:pointer;background:var(--surface);border:2px solid var(--border-strong);color:var(--muted)">Reopen</button>';
      if(q.quote_note) extra = '<div style="font-size:13px;color:var(--muted);margin-top:4px">' + escHtml(q.quote_note) + '</div>';
    }
    var edge = {open:'#f59e0b', booked:'#16a34a', lost:'#94a3b8'}[_qfTab];
    return '<div data-quote="' + q.job_id + '" style="background:var(--surface);border:1px solid var(--border);border-left:5px solid ' + edge + ';border-radius:12px;padding:14px 16px;margin-bottom:8px">'
      + '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px">'
        + '<div style="flex:1 1 260px;min-width:0;cursor:pointer" onclick="openDetail(\'' + q.job_id + '\')">'
          + '<div style="font-size:17px;font-weight:800"><span class="jq-name">' + escHtml(q.name || ('Quote ' + q.job_id)) + '</span></div>'
          + '<div style="font-size:13px;color:var(--muted);margin-top:2px">' + _qfMeta(q, today) + '</div>'
          + (qvHas(q) ? '<div style="font-size:14px;font-weight:800;color:#15803d;margin-top:4px">' + escHtml(qvShortLine(q)) + '</div>' : '')
          + extra
        + '</div>'
        + '<div style="display:flex;flex-wrap:wrap;gap:8px">' + right + '</div>'
      + '</div>'
      + '<div id="qf-page-' + q.job_id + '"></div>'
    + '</div>';
  }).join('');
  var empty = {open:'Every quote has been followed up. 👍', booked:'No booked quotes yet this year.', lost:'Nothing here.'}[_qfTab];

  root.innerHTML = '<div class="page-header"><div class="guy-hd">' + mascotHTML('computer', 66) + '<div>'
      + '<div class="page-title page-title-sm">Junk Quotes</div>'
      + '<div class="page-sub">This year\'s quote visits — which ones turned into jobs, and the ones still waiting on a call.</div>'
    + '</div></div></div>'
    + '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:16px">'
      + tile('open', '📞 Need a follow-up', '#b45309', '#fef3c7')
      + tile('booked', '✅ Booked', '#15803d', '#dcfce7')
      + tile('lost', '✕ Not going ahead', '#475569', '#f1f5f9')
    + '</div>'
    + (rowsHtml || '<div style="font-size:15px;font-weight:700;color:var(--muted);padding:12px 4px">' + empty + '</div>');
}

// The buttons on the dashboard row and the Junk Quotes page. The quote's own page has its
// own (_jbOwnQuote, app-job-page.js).
function _qfButtons(id, where){
  var ghost = 'font-family:inherit;font-size:14px;font-weight:800;padding:11px 16px;border-radius:10px;cursor:pointer;background:var(--surface);';
  return '<button class="djj-btn green" onclick="event.stopPropagation();qfConvert(\'' + id + '\',\'Junk Removal\')" style="font-size:15px;padding:12px 20px;border-radius:10px">⚡ Convert to job</button>'
    + '<button onclick="event.stopPropagation();qfAsk(\'' + id + '\',\'' + where + '\',\'booked\')" style="' + ghost + 'border:2px solid #16a34a;color:#15803d">✓ Already booked</button>'
    + '<button onclick="event.stopPropagation();qfAsk(\'' + id + '\',\'' + where + '\',\'note\')" style="' + ghost + 'border:2px solid #2563eb;color:#1d4ed8">📞 Followed up</button>'
    + '<button onclick="event.stopPropagation();qfLost(\'' + id + '\')" style="' + ghost + 'border:2px solid var(--border-strong);color:var(--muted)">✕ Not going ahead</button>';
}

// One small inline box under the buttons: a job number for "Already booked", a note
// for "Followed up".
function qfAsk(id, where, kind){
  var box = document.getElementById('qf-' + where + '-' + id);
  if(!box) throw new Error('qfAsk: no box for ' + where + ' ' + id);
  var ph = kind === 'booked' ? 'Job number it was booked as, e.g. 40156' : 'What happened? e.g. left a voicemail, wants it in spring';
  box.innerHTML = '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px">'
    + '<input id="qf-in-' + where + '-' + id + '" placeholder="' + ph + '" style="flex:1 1 260px;font-size:15px;padding:11px 13px;border:2px solid var(--border-strong);border-radius:10px;font-family:inherit" onkeydown="if(event.key===\'Enter\')qfSave(\'' + id + '\',\'' + where + '\',\'' + kind + '\')">'
    + '<button class="djj-btn green" onclick="qfSave(\'' + id + '\',\'' + where + '\',\'' + kind + '\')" style="font-size:14px;padding:11px 18px;border-radius:10px">Save</button>'
    + '<button onclick="document.getElementById(\'qf-' + where + '-' + id + '\').innerHTML=\'\'" style="font-family:inherit;font-size:14px;font-weight:700;padding:11px 14px;border-radius:10px;border:1.5px solid var(--border);background:var(--surface);color:var(--muted);cursor:pointer">Cancel</button>'
  + '</div>';
  document.getElementById('qf-in-' + where + '-' + id).focus();
}

async function qfSave(id, where, kind){
  var val = document.getElementById('qf-in-' + where + '-' + id).value.trim();
  if(!val){ toast(kind === 'booked' ? 'Type the job number first.' : 'Type a short note first.', 'error'); return; }
  if(kind === 'booked'){
    var r = await db.from('jobs').select('job_id,service,photos,notes,est_duration_min').eq('job_id', val).maybeSingle();
    if(r.error) throw new Error('Job lookup failed: ' + r.error.message);
    if(!r.data){ toast('There is no job ' + val + ' — check the number.', 'error'); return; }
    if(r.data.service === 'Junk Quote'){ toast(val + ' is another quote, not a job.', 'error'); return; }
    var copied = await _qfCarryToJob(id, r.data);
    await _qfPatch(id, {quote_outcome:'booked', quote_job_id:val});
    toast('✅ Quote ' + id + ' marked booked as job ' + val + (copied ? ' — ' + copied + ' copied over.' : '.'));
  } else {
    await _qfPatch(id, {quote_note:val, quote_followed_up_at:new Date().toISOString()});
    toast('📞 Follow-up saved.');
  }
}

async function qfLost(id){
  await _qfPatch(id, {quote_outcome:'lost'});
  toast('Quote ' + id + ' marked not going ahead. Open the quote to undo.');
}

async function qfReopen(id){
  await _qfPatch(id, {quote_outcome:null, quote_job_id:null});
  toast('Quote ' + id + ' is open again.');
}

// "Already booked" links a quote to a job someone made by hand, so the quote's photos
// and notes never reached it (Jake, 2026-10-27). Copy them on: photos the job lacks are
// added after its own, the notes go at the end under "From quote N:". Returns what was
// copied, in words, or '' when there was nothing to copy.
async function _qfCarryToJob(quoteId, job){
  var r = await db.from('jobs').select('photos,photo_kinds,notes,quote_hours').eq('job_id', quoteId).single();
  if(r.error) throw new Error('Could not load quote ' + quoteId + ': ' + r.error.message);
  var have = job.photos || [];
  var add = (r.data.photos || []).filter(function(p){ return have.indexOf(p) < 0; });
  var qNotes = (r.data.notes || '').trim();
  var tag = 'From quote ' + quoteId + ':';
  var fields = {}, said = [];
  if(add.length){
    fields.photos = have.concat(add);
    if(r.data.photo_kinds) fields.photo_kinds = r.data.photo_kinds;
    said.push(add.length + ' photo' + (add.length === 1 ? '' : 's'));
  }
  if(qNotes && (job.notes || '').indexOf(tag) < 0){
    fields.notes = (job.notes ? job.notes + '\n\n' : '') + tag + '\n' + qNotes;
    said.push('the notes');
  }
  // The phone quote's hours become the job's estimated time, unless the job has one. Not on
  // a bin rental: those are hours of loading junk, not of dropping a bin.
  if(job.service !== 'Bin Rental' && r.data.quote_hours != null && job.est_duration_min == null){
    fields.est_duration_min = Math.round(Number(r.data.quote_hours) * 60);
    said.push('the time estimate');
  }
  if(!said.length) return '';
  var w = await patchJob(job.job_id, fields);
  if(w.error) throw new Error('Could not copy quote ' + quoteId + ' onto job ' + job.job_id + ': ' + w.error.message);
  var local = jobs.find(function(j){ return j.id === job.job_id; });
  if(local){
    if(fields.photos) local.photos = fields.photos.slice();
    if(fields.photo_kinds) local.photoKinds = fields.photo_kinds;
    if(fields.notes) local.notes = fields.notes;
    if(fields.est_duration_min != null) local.estDurationMin = fields.est_duration_min;
  }
  return said.join(' and ');
}

// Called by saveJob once a job made with Convert to job has saved.
function quoteMarkBooked(quoteId, jobId){
  _qfPatch(quoteId, {quote_outcome:'booked', quote_job_id:jobId});
  _qfCopyPhotoKinds(quoteId, jobId);
}

// The form carries the quote's photos to the new job; this carries what is in each one.
async function _qfCopyPhotoKinds(quoteId, jobId){
  var r = await db.from('jobs').select('photo_kinds').eq('job_id', quoteId).single();
  if(r.error) throw new Error('Could not load quote ' + quoteId + ' photo kinds: ' + r.error.message);
  if(!r.data.photo_kinds) return;
  var w = await patchJob(jobId, {photo_kinds: r.data.photo_kinds});
  var local = jobs.find(function(j){ return j.id === jobId; });
  if(!w.error && local) local.photoKinds = r.data.photo_kinds;
}

// A quote that was just booked or lost leaves the list on the Junk Quotes page: its name
// flies to the box it now counts in, then the rows below close the gap.
async function _qfMoveOut(id, outcome){
  var root = document.getElementById('jq-root'), row = root.querySelector('[data-quote="' + id + '"]');
  if(!row) return renderJunkQuotesPage();
  var name = row.querySelector('.jq-name');
  var flown = JJTouches.fly(name, root.querySelector('[data-tile="' + outcome + '"]'), name.textContent);
  row.style.visibility = 'hidden';
  await flown;
  var was = {};
  root.querySelectorAll('[data-quote]').forEach(function(r){ was[r.dataset.quote] = r.getBoundingClientRect(); });
  await renderJunkQuotesPage();
  JJTouches.regroup([].filter.call(root.querySelectorAll('[data-quote]'), function(r){ return was[r.dataset.quote]; })
    .map(function(r){ return {el: r, was: was[r.dataset.quote]}; }));
}

// Every change redraws every place that shows quotes, wherever it was made.
async function _qfPatch(id, fields){
  var r = await patchJob(id, fields);
  if(r.error) return;            // patchJob already said so and put the screen back
  refreshQuoteNeedsYou();
  var page = document.getElementById('view-junkquotes');
  if(page && page.classList.contains('active')){
    if(fields.quote_outcome) _qfMoveOut(id, fields.quote_outcome); else renderJunkQuotesPage();
  }
  var box = document.getElementById('det-quote-box');
  if(box && box.dataset.qid === id) renderQuoteDetailBox(id);
}

// convertQuoteToJob reads the quote out of the in-memory `jobs` array, which only
// holds this week — a quote from last month has to be fetched in first.
// svc is what they booked: 'Junk Removal' or 'Bin Rental'.
async function qfConvert(id, svc){
  // Wait here, not only inside convertQuoteToJob: that one returns at once while clients
  // load and opens the form later, after the box and hours below had already been filled
  // and then cleared by newJob().
  if(!_afterStartup(qfConvert, arguments)) return;
  if(!jobs.some(function(j){ return j.id === id; })){
    var r = await db.from('jobs').select('*').eq('job_id', id).single();
    if(r.error) throw new Error('Could not load quote ' + id + ': ' + r.error.message);
    jobs.push(dbToJob(r.data));
  }
  convertQuoteToJob(id, svc);
  qvFormBox(id);
  // The phone quote's hours fill the new job's estimated time (the form keeps minutes
  // for Junk Removal). Crew, bins and the harder ticks stay on the quote and show on
  // the job through renderFromQuoteBox and the printed sheet.
  var v = await db.from('jobs').select('quote_hours,quote_ask').eq('job_id', id).single();
  if(v.error) throw new Error('Could not load quote ' + id + ' hours: ' + v.error.message);
  var bin = svc === 'Bin Rental';
  if(!bin && v.data.quote_hours != null) setEstDuration(Math.round(Number(v.data.quote_hours) * 60));
  // The day they asked for fills in too, unless it has gone by. The office can change it.
  // On a bin rental it is the drop-off day.
  var ask = v.data.quote_ask;
  if(ask && ask.date && ask.date >= todayStr()){
    var day = document.getElementById(bin ? 'f-bdrop' : 'f-junk-date');
    day.value = ask.date;
    if(bin) document.getElementById('f-bdrop-time').value = ask.time || ''; else _fillTimeField('f-junk-time', ask.time || '');
    day.dispatchEvent(new Event('change', {bubbles: true}));
  }
}

// The way back: a job that a quote was booked as names that quote at the top of its
// Job details, with a button to open it. Empty for every other job.
async function renderFromQuoteBox(jobId){
  var el = document.getElementById('det-fromquote-box');
  if(!el) return;
  var q = await qvForJob(jobId);
  var x = qvHas(q) ? await qvExtras(q.job_id) : null;
  if(document.getElementById('det-fromquote-box') !== el || el.dataset.jid !== jobId) return;   // another job opened meanwhile
  if(!q){ el.innerHTML = ''; return; }
  var qid = q.job_id;
  el.innerHTML = '<div style="display:flex;align-items:center;flex-wrap:wrap;gap:10px;background:#fffbeb;border:2px solid #f59e0b;border-radius:14px;padding:12px 16px;margin-bottom:14px">'
    + '<div style="flex:1 1 auto;font-size:15px;font-weight:800;color:#b45309">📋 Booked from quote ' + escHtml(qid) + '</div>'
    + '<button class="djj-btn" onclick="openDetail(\'' + escHtml(qid) + '\')" style="font-size:14px;padding:10px 18px;border-radius:10px;border:2px solid #f59e0b;background:var(--surface);color:#b45309;font-weight:800">Open quote ' + escHtml(qid) + '</button>'
  + '</div>'
  + (qvHas(q) ? qvBoxHtml(q, x, true) : '');
}

// The box at the top of a quote's Job details.
async function renderQuoteDetailBox(id){
  var el = document.getElementById('det-quote-box');
  if(!el) return;
  var r = await db.from('jobs').select(QF_COLS + ',quote_flags,quote_fb,quote_fb_items,quote_fb_estimate,quote_fb_guess,quote_visit_note,assigned_crew_ids,photos,photo_kinds').eq('job_id', id).single();
  if(r.error) throw new Error('Quote box query failed: ' + r.error.message);
  var q = r.data;
  var x = qvHas(q) ? await qvExtras(id) : null;
  if(document.getElementById('det-quote-box') !== el || el.dataset.qid !== id) return;   // another job opened meanwhile
  var top = document.getElementById('det-quote-top');
  jobButtonsQuote(jobs.find(function(j){ return j.id === id; }), q);   // the green box follows what the quote has become (app-job-page.js)
  var open = q.status !== 'Cancelled' && !q.quote_outcome;
  top.innerHTML = q.status === 'Cancelled' ? '' : qvHas(q) ? qvTopHtml(q, x) : open ? qvEmptyHtml() : '';
  el.innerHTML = (q.quote_note ? '<div class="detail-section"><div class="detail-section-title">📞 Last follow-up</div><p style="margin:0;font-size:15px">' + (q.quote_followed_up_at ? '<b>' + _qfShortDate(q.quote_followed_up_at.slice(0, 10)) + ':</b> ' : '') + escHtml(q.quote_note) + '</p></div>' : '')
    + (!open && qvHas(q) ? qvFoundHtml(q) : '');   // an open quote lists them beside their photos instead
  if(open) fbeOpen(q); else fbeClose();
}

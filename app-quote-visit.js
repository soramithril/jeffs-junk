// ── PHONE QUOTE ANSWERS ON THE DASHBOARD ───────────────────────────────────
// quotes.html (Jake, 2026-11-02) is where Jeff, Josh and Jake answer a quote visit
// on their phones. It writes onto the Junk Quote: photos and price in their usual
// columns, the rest in quote_bins, quote_crew, quote_hours, quote_flags, quote_fb.
// This file only READS those and shows them in three places:
//   - the box at the top of the quote's Job details, and a short line on the
//     Junk Quotes page (both drawn by app-quote-followup.js);
//   - the job the quote was booked as ("From the quote", app-quote-followup.js);
//   - the printed Junk Removal sheet: Quoted By, and a line beside Equipment
//     Needed (printJunkRemoval in app.js).
// The quote_* columns are left out of jobToDb on purpose, like the follow-up ones,
// so saving a quote in the booking form can never wipe them.

// The answers plus what the boxes need beside them. Callers add job_id/price/dates
// themselves where their own select lacks them (PostgREST must not see a column twice).
// Furniture Bank items added up by name: the same item in two photos is saved as two lines.
function _qvFbTotals(q){
  var n = {};
  (q.quote_fb_items || []).forEach(function(i){ n[i.name] = (n[i.name] || 0) + Number(i.qty); });
  return Object.keys(n).map(function(k){ return {name: k, qty: n[k]}; });
}
var QV_COLS = 'quote_bins,quote_bins_max,quote_crew,quote_hours,quote_flags,quote_fb,quote_fb_items,quote_fb_estimate,quote_visit_note,quote_ask,assigned_crew_ids,photos,photo_kinds';

// ── What is in each quote photo (Jake, 2026-12-30): junk, Furniture Bank, or both, picked
// when the photo is taken (quotes.html, jeff.html). jobs.photo_kinds maps a photo's URL to
// 'junk' | 'fb' | 'both'; a photo that is not in it has not been sorted.
var QV_KINDS = [['junk', 'Junk'], ['fb', 'Furniture Bank'], ['both', 'Both']];

function qvPhotosSorted(j){ return (j.photos || []).some(function(u){ return j.photoKinds[u]; }); }

// "4 junk, 2 Furniture Bank, 1 both", or '' when none are sorted.
function qvKindCounts(photos, kinds){
  return QV_KINDS.map(function(k){
    var n = photos.filter(function(u){ return kinds[u] === k[0]; }).length;
    return n ? n + ' ' + (k[0] === 'fb' ? k[1] : k[1].toLowerCase()) : '';
  }).filter(Boolean).join(', ');
}

// A quote's Photos section: one block a kind. thumbs is one piece of HTML a photo, in order.
function qvPhotoGroups(j, thumbs){
  var html = QV_KINDS.map(function(k){
    var mine = thumbs.filter(function(t, i){ return j.photoKinds[j.photos[i]] === k[0]; });
    return mine.length ? '<div class="photo-kind-head ' + k[0] + '">' + k[1] + ' (' + mine.length + ')</div><div class="photo-thumb-grid photo-kind-grid">' + mine.join('') + '</div>' : '';
  }).join('');
  var left = j.photos.filter(function(u){ return !j.photoKinds[u]; }).length;
  return html + (left ? '<div class="photo-kind-head">Not sorted (' + left + ')</div>' : '');
}
function qvUnsortedThumbs(j, thumbs){
  return thumbs.filter(function(t, i){ return !j.photoKinds[j.photos[i]]; }).join('');
}
function qvKindPicker(j, i){
  var now = j.photoKinds[j.photos[i]] || '';
  return '<select class="photo-kind-pick ' + now + '" aria-label="What is in this photo" onclick="event.stopPropagation()" onchange="qvSetKind(\'' + j.id + '\',' + i + ',this.value)">'
    + (now ? '' : '<option value="" selected>Sort…</option>')
    + QV_KINDS.map(function(k){ return '<option value="' + k[0] + '"' + (k[0] === now ? ' selected' : '') + '>' + k[1] + '</option>'; }).join('') + '</select>';
}
async function qvSetKind(jobId, i, kind){
  var url = jobs.find(function(x){ return x.id === jobId; }).photos[i];
  // Read it fresh: someone may be sorting the same quote on a phone.
  var cur = await db.from('jobs').select('photo_kinds').eq('job_id', jobId).single();
  if(cur.error){ toast('⚠ Not saved: ' + cur.error.message, 'error'); return; }
  var kinds = Object.assign({}, cur.data.photo_kinds);
  kinds[url] = kind;
  var r = await patchJob(jobId, {photo_kinds: kinds});
  if(r.error) return;   // patchJob already said so
  var j = jobs.find(function(x){ return x.id === jobId; });
  j.photoKinds = kinds;
  var section = document.getElementById('detail-photos-' + jobId);
  if(section) section.outerHTML = _renderJobPhotosDetail(j);
  fbePhotosChanged(j);
}

// The day the customer asked for at the end of the visit (quotes.html, jobs.quote_ask):
// {date, time}, date null = no date yet, nothing at all = not asked. A request, never a booking.
function qvAskText(a){
  if(!a) return '';
  if(!a.date) return 'No date yet';
  var d = new Date(a.date + 'T' + (a.time || '12:00') + ':00');
  return d.toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'})
    + (a.time ? ' at ' + d.toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'}) : ', no time yet');
}

function qvHas(q){ return !!q && q.quote_bins != null; }

// One number (¼ .. 1, 5 = "5+") or a range, quote_bins to quote_bins_max ("1–2").
function _qvOneBin(n){
  n = Number(n);
  if(n >= 5) return '5+';
  var w = Math.floor(n), f = n - w;
  return (w ? String(w) : '') + (f === 0.25 ? '¼' : f === 0.5 ? '½' : f === 0.75 ? '¾' : '');
}
function qvBinsNum(q){ return _qvOneBin(q.quote_bins) + (q.quote_bins_max != null ? '–' + _qvOneBin(q.quote_bins_max) : ''); }
function qvBinsWord(q){ return Number(q.quote_bins_max != null ? q.quote_bins_max : q.quote_bins) <= 1 ? 'bin' : 'bins'; }
function qvBins(q){ return qvBinsNum(q) + ' ' + qvBinsWord(q); }
function qvHours(h){ return String(Number(h)).replace(/\.0+$/, ''); }
function qvFb(q){ return {yes:'Yes', maybe:'Maybe', no:'No'}[q.quote_fb] || ''; }

// Who went: the crew on the quote (quotes.html puts the sender on an unassigned one).
function qvWho(q){
  return (q.assigned_crew_ids || []).map(function(id){
    var m = teamRoster.find(function(r){ return r.id === id; });
    return m ? m.name : '';
  }).filter(Boolean).join(', ');
}

// "2 bins · 3 guys · 4.5 h" — the Junk Quotes page row.
function qvShortLine(q){
  return qvBins(q) + ' · ' + q.quote_crew + ' guys · ' + qvHours(q.quote_hours) + ' h';
}

// Who sent the answers from the phone and when (from the job history), and the team's
// own prices (jeff.html, quote_visit_prices), which the desktop never showed before v850.
async function qvExtras(quoteId){
  var rr = await Promise.all([
    db.from('job_changes').select('changed_by,changed_at').eq('job_id', quoteId).eq('field_name', 'Quote: Bins').order('changed_at', {ascending: false}).limit(1),
    db.from('quote_visit_prices').select('quoter_name,price,price_high,note').eq('job_id', quoteId).order('created_at')
  ]);
  if(rr[0].error) throw new Error('Quote visit history for ' + quoteId + ' failed: ' + rr[0].error.message);
  if(rr[1].error) throw new Error('Team prices for ' + quoteId + ' failed: ' + rr[1].error.message);
  return {sent: rr[0].data[0] || null, team: rr[1].data};
}
function _qvMoney(n){ return '$' + Number(n).toLocaleString('en-CA', {maximumFractionDigits: 2}); }

// The quote visit box: a solid green band that says what it is and where it came from
// (Rachel could not find the old one, whose only title was a 12px "FROM JOSH'S VISIT";
// Jake, 2026-12-23). Drawn on the quote's Job details, on the job it was booked as, and at
// the top of the form when a quote is edited or turned into a job. x is qvExtras' answer;
// below is true where the job's photos section is on the same screen.
function qvBoxHtml(q, x, below){
  var edge = 'border:1px solid color-mix(in oklab,var(--surface) 70%,#16a34a)';
  var tile = function(big, small){
    return '<div style="background:var(--surface);' + edge + ';border-radius:12px;padding:10px 12px;min-width:0">'
      + '<div style="font-size:30px;font-weight:900;line-height:1">' + escHtml(big) + '</div>'
      + '<div style="font-size:13px;font-weight:700;color:var(--muted);margin-top:2px">' + escHtml(small) + '</div></div>';
  };
  var chip = function(t){ return '<span style="font-size:13px;font-weight:700;background:var(--surface);' + edge + ';border-radius:99px;padding:4px 10px">' + t + '</span>'; };
  var who = qvWho(q);
  var flags = (q.quote_flags || []).map(function(f){ return chip(escHtml(f)); }).join('');
  var fb = q.quote_fb === 'maybe'
    ? '<div style="background:#fff7ed;color:#9a3412;border-radius:10px;padding:9px 12px;font-size:14px;font-weight:700">Furniture Bank: maybe. Ask the customer when you call.</div>'
    : '<div style="font-size:14px;font-weight:700;color:' + (q.quote_fb === 'yes' ? '#6d28d9' : 'var(--muted)') + '">Furniture Bank: ' + qvFb(q) + '</div>';
  // The items the person at the quote confirmed on the phone.
  if((q.quote_fb_items || []).length) fb += '<div style="display:flex;flex-wrap:wrap;gap:6px">' + _qvFbTotals(q).map(function(i){ return chip('<b>' + Number(i.qty) + '</b> × ' + escHtml(i.name)); }).join('') + '</div>';
  var sent = x.sent
    ? 'Filled in on the phone' + (x.sent.changed_by ? ' by ' + escHtml(x.sent.changed_by) : '') + ' · '
      + new Date(x.sent.changed_at).toLocaleString('en-CA', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'})
    : 'Filled in on the phone at the customer\'s place';
  if(q.quote_fb_estimate) fb += '<div style="font-size:14px;font-weight:700">Furniture Bank price: ' + _qvMoney(q.quote_fb_estimate.price) + ' plus HST</div>';
  if(q.quote_ask) fb += '<div style="font-size:14px;font-weight:700">📅 Day they asked for: ' + qvAskText(q.quote_ask) + '</div>';
  var team = x.team.map(function(p){
    return chip('<b>' + escHtml(p.quoter_name) + '</b> ' + _qvMoney(p.price) + (p.price_high != null ? '–' + _qvMoney(p.price_high) : '')
      + (p.note ? ' <span style="font-weight:500;color:var(--muted)">' + escHtml(p.note) + '</span>' : ''));
  }).join('');
  var nPhotos = (q.photos || []).length, kindCounts = qvKindCounts(q.photos || [], q.photo_kinds || {});
  return '<div class="qv-box" style="border:2px solid #15803d;border-radius:16px;overflow:hidden;margin-bottom:14px;background:color-mix(in oklab,var(--surface) 93%,#16a34a)">'
    + '<div style="display:flex;align-items:center;gap:12px;background:#15803d;color:#fff;padding:12px 16px">'
      + '<span style="font-size:26px;line-height:1">📱</span>'
      + '<div style="flex:1;min-width:0"><div style="font-size:19px;font-weight:900">QUOTE VISIT: what ' + (who ? escHtml(who) : 'they') + ' found</div>'
      + '<div style="font-size:13px;font-weight:600;opacity:.92">' + sent + '</div></div></div>'
    + '<div style="padding:14px 16px;display:flex;flex-direction:column;gap:10px">'
      + '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px">'
        + tile(qvBinsNum(q), qvBinsWord(q))
        + tile(String(q.quote_crew), 'guys')
        + tile(qvHours(q.quote_hours), 'hours')
        + (q.price != null ? tile(_qvMoney(q.price), who ? who + '\'s price' : 'quoted') : '')
      + '</div>'
      + (flags ? '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center"><span style="font-size:13px;font-weight:700;color:var(--muted)">Makes it harder:</span>' + flags + '</div>' : '')
      + fb
      + (q.quote_visit_note ? '<div style="font-size:14px;line-height:1.45;white-space:pre-line;background:var(--surface);' + edge + ';border-radius:10px;padding:9px 12px"><b>' + (who ? escHtml(who) + '\'s notes' : 'Visit notes') + ':</b> ' + escHtml(q.quote_visit_note) + '</div>' : '')
      + (team ? '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center"><span style="font-size:13px;font-weight:700;color:var(--muted)">Team prices:</span>' + team + '</div>' : '')
      + (nPhotos ? '<div style="font-size:13px;font-weight:700;color:#15803d">📷 ' + nPhotos + ' photo' + (nPhotos === 1 ? '' : 's') + ' from the visit' + (below ? (nPhotos === 1 ? ' is' : ' are') + ' below, under Photos' : '') + (kindCounts ? ': ' + kindCounts : '') + '</div>' : '')
    + '</div></div>';
}

// The green banner across the top of a quote's own page (Jake's pick, 2026-12-30).
function qvTopHtml(q, x){
  var num = function(i, n, w){ return '<div class="qb-n"><i aria-hidden="true">' + i + '</i><div><b>' + escHtml(n) + '</b><span>' + w + '</span></div></div>'; };
  var fb = q.quote_fb_estimate, small = [fb ? 'plus HST' : '', q.quote_fb === 'maybe' ? 'ask when you call' : ''].filter(Boolean).join(' · ');
  return '<div class="qb"><div class="qb-r">'
    + '<div class="qb-ns">' + num('🗑️', qvBinsNum(q), qvBinsWord(q)) + num('👷', String(q.quote_crew), 'guys') + num('⏱️', qvHours(q.quote_hours), 'hours') + '</div>'
    + ((q.quote_flags || []).length ? '<div><h5>Makes it harder</h5><div class="qb-c">' + q.quote_flags.map(function(f){ return '<span>' + escHtml(f) + '</span>'; }).join('') + '</div></div>' : '')
    + (x.team.length ? '<div><h5>What the team would charge</h5><div class="qb-c">' + x.team.map(function(p){
        return '<span class="who">' + escHtml(p.quoter_name) + ' <b>' + _qvMoney(p.price) + (p.price_high != null ? '–' + _qvMoney(p.price_high) : '') + '</b>' + (p.note ? '<small>' + escHtml(p.note) + '</small>' : '') + '</span>'; }).join('') + '</div></div>' : '')
    + '<div class="qb-ps"><div class="qb-p junk"><div><span>Junk price</span><b>' + (q.price != null ? _qvMoney(q.price) : 'Not set') + '</b></div>'
      + (q.price != null || q.quote_outcome ? '' : '<button type="button" onclick="openEdit(\'' + q.job_id + '\')">Set the price</button>') + '</div>'
    + '<div class="qb-p fb"><div><span>Furniture Bank</span><b>' + (fb ? _qvMoney(fb.price) : qvFb(q) || 'Not asked') + '</b>' + (small ? '<small>' + small + '</small>' : '') + '</div></div>'
    + '</div></div><div class="qb-f">' + (q.quote_visit_note ? '<i aria-hidden="true">💬</i><p>' + escHtml(q.quote_visit_note) + '</p>' : '')
    + '<small>Visit done' + (x.sent ? (x.sent.changed_by ? ' by ' + escHtml(x.sent.changed_by) : '') + ', '
      + new Date(x.sent.changed_at).toLocaleString('en-US', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) : ' on the phone') + '</small></div></div>';
}
// What is going to Furniture Bank, once a quote is booked or not going ahead.
function qvFoundHtml(q){
  var items = _qvFbTotals(q);
  return items.length ? '<div class="detail-section"><div class="detail-section-title">Going to Furniture Bank</div><p style="margin:0;font-size:15px">' + items.map(function(i){ return Number(i.qty) + ' × ' + escHtml(i.name); }).join(', ') + '</p></div>' : '';
}

// Where the box will be, before anyone has done the visit on the phone.
function qvEmptyHtml(){
  return '<div class="qv-box" style="border:2px dashed var(--border-strong);border-radius:16px;padding:14px 16px;margin-bottom:14px;display:flex;align-items:center;gap:12px;color:var(--muted)">'
    + '<span style="font-size:24px;line-height:1;filter:grayscale(1)">📱</span>'
    + '<div><div style="font-size:15px;font-weight:800;color:var(--text-secondary)">QUOTE VISIT: not filled in yet</div>'
    + '<div style="font-size:13px">When the visit is done on the phone, the bins, guys, hours, price and notes show here.</div></div></div>';
}

// The quote's own row, with what the box and the printed form need.
async function qvOwn(quoteId){
  var r = await db.from('jobs').select('job_id,price,junk_date,date,status,' + QV_COLS).eq('job_id', quoteId).single();
  if(r.error) throw new Error('Could not load quote ' + quoteId + ': ' + r.error.message);
  return r.data;
}

// The same box at the top of the booking form: while a quote is being edited, and while
// one is being turned into a job. '' clears it (newJob, and every other job's edit).
async function qvFormBox(quoteId){
  var el = document.getElementById('f-quote-visit-box');
  el.dataset.qid = quoteId || '';
  el.innerHTML = '';
  if(!quoteId) return;
  var q = await qvOwn(quoteId);
  var x = qvHas(q) ? await qvExtras(quoteId) : null;
  if(el.dataset.qid !== quoteId) return;   // another job opened meanwhile
  el.innerHTML = qvHas(q) ? qvBoxHtml(q, x, false) : (q.status === 'Cancelled' ? '' : qvEmptyHtml());
}

// What the printed Junk Quote form gets: the whole visit at the top of its notes box. Its
// template is not the Junk Removal one, so nothing is placed by position. Plain WinAnsi text.
function qvQuoteNote(q){
  var l = qvSheetLines(q);
  return ['QUOTE VISIT' + (l.by ? ' - ' + l.by.replace('(quoted ', '(') : '') + ': ' + l.head,
          l.sub ? 'Harder / other: ' + l.sub : '',
          q.quote_visit_note ? 'Visit notes: ' + q.quote_visit_note.trim() : ''].filter(Boolean).join('\n');
}

// The quote a job was booked as, with its visit answers, or null.
async function qvForJob(jobId){
  var r = await db.from('jobs').select('job_id,price,junk_date,date,' + QV_COLS).eq('quote_job_id', jobId).eq('quote_outcome', 'booked').limit(1);
  if(r.error) throw new Error('Quote lookup for job ' + jobId + ' failed: ' + r.error.message);
  return r.data.length ? r.data[0] : null;
}

// What the printed Junk Removal sheet gets. Helvetica (pdf-lib) is WinAnsi only, so
// everything here is plain text; ¼ ½ ¾ and · are in WinAnsi.
function qvSheetLines(q){
  var when = q.junk_date || q.date;
  var who = qvWho(q);
  var sub = (q.quote_flags || []).slice();
  if(q.quote_fb === 'yes' || q.quote_fb === 'maybe') sub.push('Furniture Bank: ' + q.quote_fb);
  return {
    by: who ? who + (when ? '  (quoted ' + new Date(when + 'T12:00:00').toLocaleDateString('en-US', {month: 'short', day: 'numeric'}) + ')' : '') : '',
    head: (qvBins(q) + '  ·  ' + q.quote_crew + ' guys  ·  about ' + qvHours(q.quote_hours) + ' hours').toUpperCase(),
    sub: sub.join(', '),
    // Goes at the top of the sheet's notes box, ahead of the office's notes.
    note: q.quote_visit_note ? 'From the quote: ' + q.quote_visit_note.trim() : ''
  };
}

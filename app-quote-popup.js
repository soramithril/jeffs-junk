// ── "Quote's in" pop-up (Jake, 2026-12-10) ─────────────────────────────────
// When Jeff or Josh sends a quote from the phone page (quotes.html), every open
// dashboard gets a card in the corner: the junk little guy, the visit photos as a
// stack that fans out on hover, and Open quote / See photos / Later.
//
// The live jobs feed can't say what a row looked like BEFORE an update (jobs has
// row security, so the old copy holds only the job number). The job history can:
// the log_job_changes trigger writes a "Quote: Bins" row the moment the bins are
// first filled in. Exactly one such row, starting from empty, written in the last
// QP_FRESH_MS = the first send. A second send that changes the bins adds a row, one
// that doesn't adds nothing, and an office edit later finds an old row: all quiet.
// Silent on purpose: sounds are kept rare (a quote comes in several times a week).
var QP_FRESH_MS = 3 * 60000;
var QP_STACK = 3;   // photos drawn in the stack; the badge counts them all

(function(){
  var css = document.createElement('style');
  css.textContent =
    '#qp-wrap{position:fixed;right:18px;bottom:18px;z-index:460;display:flex;flex-direction:column;gap:14px;align-items:flex-end;pointer-events:none}'
    + '.qp-card{pointer-events:auto;position:relative;width:min(430px,calc(100vw - 80px));background:var(--surface);border:1.5px solid var(--border);border-radius:20px;box-shadow:0 18px 50px rgba(0,0,0,.25);padding:16px 16px 16px 74px;animation:jjPop 520ms cubic-bezier(.34,1.56,.64,1) both}'
    + '.qp-card .jj-mascot{position:absolute;left:-40px;bottom:-10px;pointer-events:none}'
    + '.qp-top{display:flex;align-items:center;gap:8px;margin-bottom:10px;font-size:13px;color:var(--muted)}'
    + '.qp-later{margin-left:auto;font-family:inherit;font-size:13px;font-weight:700;padding:4px 12px;border-radius:9px;border:1.5px solid var(--border);background:var(--surface);color:var(--muted);cursor:pointer}'
    + '.qp-mid{display:flex;gap:12px;align-items:center}'
    + '.qp-stack{position:relative;flex:none;width:150px;height:118px;cursor:pointer}'
    + '.qp-ph{position:absolute;left:18px;top:12px;width:112px;height:84px;border-radius:10px;border:3px solid #fff;box-shadow:0 4px 14px rgba(0,0,0,.22);object-fit:cover;background:var(--surface2);transition:transform .35s cubic-bezier(.34,1.56,.64,1)}'
    + '.qp-ph0{transform:rotate(-1deg);z-index:3}.qp-ph1{transform:rotate(6deg) translate(6px,2px);z-index:2}.qp-ph2{transform:rotate(-9deg) translate(-6px,4px);z-index:1}'
    + '.qp-stack:hover .qp-ph0{transform:translateY(-6px) scale(1.06)}'
    + '.qp-stack:hover .qp-ph1{transform:rotate(12deg) translate(58px,14px)}'
    + '.qp-stack:hover .qp-ph2{transform:rotate(-14deg) translate(-58px,14px)}'
    + '.qp-count{position:absolute;right:2px;bottom:2px;z-index:5;background:#1f2937;color:#fff;font-size:12px;font-weight:800;border-radius:999px;padding:2px 9px}'
    + '.qp-who{font-size:17px;font-weight:800;line-height:1.25}'
    + '.qp-meta{font-size:13px;color:var(--muted);line-height:1.5;margin-top:3px}'
    + '.qp-btns{display:flex;gap:8px;margin-top:12px}'
    + '.qp-btns button{flex:1;font-family:inherit;font-size:14px;font-weight:800;padding:9px 12px;border-radius:11px;cursor:pointer}';
  document.head.appendChild(css);
})();

db.channel('quote-popup')
  .on('postgres_changes', {event:'UPDATE', schema:'public', table:'jobs'}, function(payload){
    var q = payload.new;
    if(!currentUser || !q || q.service !== 'Junk Quote' || q.quote_bins == null) return;
    // The day the customer asked for is saved a moment after the quote itself.
    if(q.quote_ask){ _qpAsk(q); return; }
    _qpCheck(q).catch(function(e){ console.error('Quote pop-up:', e); });
  })
  .subscribe();

async function _qpCheck(q){
  var r = await db.from('job_changes').select('old_value,changed_at,changed_by')
    .eq('job_id', q.job_id).eq('field_name', 'Quote: Bins');
  if(r.error) throw new Error('job history read failed: ' + r.error.message);
  if(r.data.length !== 1) return;
  var first = r.data[0];
  if(first.old_value != null) return;
  if(Date.now() - new Date(first.changed_at).getTime() > QP_FRESH_MS) return;
  if(first.changed_by && first.changed_by === currentUser.displayName) return;   // you sent it
  if(document.getElementById('qp-' + q.job_id)) return;
  _qpShow(q, first.changed_by || 'Someone');
}

// "Jake asked to hold Tue, Jan 5 at 10:30 AM": once per ask, in place of the quote's card.
var _qpAsked = {};
function _qpAsk(q){
  var a = q.quote_ask, key = q.job_id + a.at;
  if(!a.date || _qpAsked[key] || a.by === currentUser.displayName || Date.now() - new Date(a.at).getTime() > QP_FRESH_MS) return;
  _qpAsked[key] = true;
  qpClose(q.job_id);
  _qpShow(q, a.by || 'Someone');
}

function _qpShow(q, who){
  var wrap = document.getElementById('qp-wrap');
  if(!wrap){ wrap = document.createElement('div'); wrap.id = 'qp-wrap'; document.body.appendChild(wrap); }
  var photos = q.photos || [];
  var id = escHtml(q.job_id);
  var stack = photos.length
    ? '<div class="qp-stack" onclick="qpPhotos(\'' + id + '\')" title="See the photos">'
        + photos.slice(0, QP_STACK).map(function(u, i){
            return '<img class="qp-ph qp-ph' + i + '" src="' + escHtml(_cloudinaryDeliveryUrl(u, {width:260})) + '" alt="" draggable="false">';
          }).join('')
        + '<span class="qp-count">' + photos.length + (photos.length === 1 ? ' photo' : ' photos') + '</span>'
      + '</div>'
    : '';
  var meta = [
    escHtml(q.name || ('Quote ' + q.job_id)),
    escHtml([q.address, q.city].filter(Boolean).join(', ')),
    [qvBins(q), q.quote_crew ? q.quote_crew + ' crew' : '', q.price ? '$' + q.price : ''].filter(Boolean).map(escHtml).join(' · ')
  ].filter(Boolean).join('<br>');
  var card = document.createElement('div');
  card.className = 'qp-card';
  card.id = 'qp-' + q.job_id;
  card._qpPhotos = photos;
  card.innerHTML = mascotHTML('junk', 110)
    + '<div class="qp-top"><span>📱 Phone quote · just now</span>'
      + '<button class="qp-later" onclick="qpClose(\'' + id + '\')">Later</button></div>'
    + '<div class="qp-mid">' + stack
      + '<div style="min-width:0"><div class="qp-who">' + escHtml(who) + (q.quote_ask && q.quote_ask.date ? ' asked to hold ' + qvAskText(q.quote_ask) : ' finished a quote') + '</div>'
      + '<div class="qp-meta">' + meta + '</div></div></div>'
    + '<div class="qp-btns">'
      + '<button class="btn-primary" style="border:none" onclick="qpOpen(\'' + id + '\')">Open quote</button>'
      + (photos.length ? '<button style="border:1.5px solid var(--border);background:var(--surface);color:var(--text)" onclick="qpPhotos(\'' + id + '\')">See photos</button>' : '')
    + '</div>';
  wrap.appendChild(card);
}

function qpClose(id){
  var card = document.getElementById('qp-' + id);
  if(card) card.remove();
}
function qpOpen(id){
  qpClose(id);
  openDetail(id);
}
// The job pop-up's own photo viewer, fed the quote's photos.
function qpPhotos(id){
  var card = document.getElementById('qp-' + id);
  if(!card) throw new Error('qpPhotos: no pop-up for quote ' + id);
  window._lightboxPhotos = card._qpPhotos;
  window._lightboxIdx = 0;
  _renderLightbox();
  document.getElementById('photo-lightbox-modal').classList.add('open');
}

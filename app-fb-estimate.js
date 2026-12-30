// ── FURNITURE BANK ESTIMATE ON A QUOTE (Jake, 2026-12-30) ───────────────────
// On an open Junk Quote's details: which furniture is going to Furniture Bank and what the
// customer pays for it, ready for the office to check, change and confirm.
//   - Items: the ones confirmed on the phone at the visit; when there are none, the AI's count
//     of the photos marked Furniture Bank or Both (furniturePhotoCount, app-drdcalc.js).
//   - Price: our price list, lifted to the town's minimum (furnitureCustomerPays) plus HST, the
//     same sums as the Furniture Quote page. The final price can be typed over.
// Nothing is saved until Confirm: quote_fb_items and quote_fb_estimate {price, by, at}.
//
// One quote at a time. _fbe = {id, city, photos, items:[{name, qty, fee?}], typed, state, from, estimate, skipped}
//   state: none | busy | error | edit | ok.   from: phone | ai | hand.
//   fee is only on items that are not on our price list; typed is the price typed over ours.
var _fbe = null;

function _fbePhotos(q){
  var kinds = q.photo_kinds || {};
  return (q.photos || []).filter(function(u){ return (kinds[u] === 'fb' || kinds[u] === 'both') && !_cloudinaryIsPdf(u); });
}
function _fbeListed(name){
  var n = name.toLowerCase();
  return DRD_ITEMS.find(function(it){ return it.name.toLowerCase() === n; });
}
// null = not on the price list and nobody has given it a price yet.
function _fbeFee(x){ var it = _fbeListed(x.name); return it ? it.fee : x.fee == null ? null : x.fee; }

function fbeSums(items, city){
  var total = 0, receipt = 0, missing = 0;
  items.forEach(function(x){
    var fee = _fbeFee(x), it = _fbeListed(x.name);
    if(fee == null) missing++; else total += fee * x.qty;
    if(it) receipt += it.val * x.qty;
  });
  var c = furnitureCustomerPays(total, city);
  return {total: total, receipt: receipt, missing: missing, pay: c.pay, note: c.note};
}

// Called by renderQuoteDetailBox each time it draws an open quote.
function fbeOpen(q){
  var photos = _fbePhotos(q), saved = q.quote_fb_items || [];
  if(q.quote_fb === 'no' && !photos.length && !saved.length){ _fbe = null; return; }
  if(q.quote_fb == null && !photos.length && !saved.length){ _fbe = null; return; }
  var same = _fbe && _fbe.id === q.job_id;
  if(same && (_fbe.state === 'busy' || _fbe.state === 'edit')){ _fbe.photos = photos; fbeRender(); return; }   // being worked on
  var tried = same && _fbe.state === 'error';
  _fbe = {id: q.job_id, city: q.city || '', photos: photos, items: saved.map(function(x){ return Object.assign({}, x); }),
    typed: null, state: q.quote_fb_estimate ? 'ok' : saved.length ? 'edit' : tried ? 'error' : 'none', from: 'phone', estimate: q.quote_fb_estimate, skipped: 0};
  fbeRender();
  if(_fbe.state === 'none' && photos.length && !same) fbeCount();
}

// Each quote's count is kept until the page is reloaded, so closing a quote and coming back
// picks the same one up, finished or not. again = the button: throw it out and look afresh.
var _fbeLooks = {};
async function fbeCount(again){
  var mine = _fbe, photos = mine.photos;
  mine.state = 'busy'; fbeRender();
  try {
    var key = photos.join(' ');
    if(again || !_fbeLooks[key]) _fbeLooks[key] = furniturePhotoCount(photos);
    var j = await _fbeLooks[key];
    mine.items = j.items.concat(j.other).map(function(x){ return {name: x.name, qty: x.qty}; });
    mine.skipped = photos.length - j.looked_at;
    mine.from = 'ai'; mine.typed = null; mine.state = 'edit';
  } catch(e){ console.error('Furniture Bank estimate: photo count failed:', e); mine.state = 'error'; }
  if(_fbe === mine) fbeRender();
}
// The office re-sorted a photo on the left: offer to look again, never by itself.
function fbePhotosChanged(j){
  if(!document.getElementById('det-fb-est')) return;
  if(_fbe && _fbe.id === j.id){ _fbe.photos = _fbePhotos({photos: j.photos, photo_kinds: j.photoKinds}); fbeRender(); }
  else renderQuoteDetailBox(j.id);
}

function fbeQty(i, d){
  var x = _fbe.items[i]; x.qty += d;
  if(x.qty < 1) _fbe.items.splice(i, 1);
  _fbe.typed = null; fbeRender();
}
function fbeRemove(i){ _fbe.items.splice(i, 1); _fbe.typed = null; fbeRender(); }
// Typing a price redraws only what is under it, never the box being typed in, so the next
// click (Confirm) always lands.
function fbeFee(i, v){ var n = parseFloat(v); _fbe.items[i].fee = isFinite(n) && n >= 0 ? n : null; _fbe.typed = null; document.getElementById('fbe-foot').innerHTML = _fbeFoot(); }
function fbeAdd(name){
  if(!name) return;
  if(name === '*'){ name = (prompt('What is it? (not on our price list)') || '').trim(); if(!name) return; }
  var had = _fbe.items.find(function(x){ return x.name.toLowerCase() === name.toLowerCase(); });
  if(had) had.qty++; else _fbe.items.push({name: name, qty: 1});
  if(_fbe.state !== 'edit'){ _fbe.state = 'edit'; _fbe.from = 'hand'; }
  _fbe.typed = null; fbeRender();
}
function fbeType(v){ var n = parseFloat(String(v).replace(/[$,\s]/g, '')); _fbe.typed = isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; document.getElementById('fbe-why').innerHTML = _fbeWhy(); document.getElementById('fbe-tax').innerHTML = _fbeTax(); }
function fbeChange(){ _fbe.typed = _fbe.estimate.price === fbeSums(_fbe.items, _fbe.city).pay ? null : _fbe.estimate.price; _fbe.state = 'edit'; _fbe.from = 'hand'; fbeRender(); }
async function fbeConfirm(){
  var f = _fbe, s = fbeSums(f.items, f.city);
  if(s.missing || !f.items.length) throw new Error('Furniture Bank estimate: confirmed with an item missing a price');
  var est = {price: f.typed == null ? s.pay : f.typed, by: currentUser.displayName, at: new Date().toISOString()};
  f.state = 'ok'; f.estimate = est;
  var r = await patchJob(f.id, {quote_fb_items: f.items, quote_fb_estimate: est});
  if(r.error){ f.state = 'edit'; if(_fbe === f) fbeRender(); return; }   // patchJob already said so
  toast('Furniture Bank estimate saved.');
  renderQuoteDetailBox(f.id);
}

// The price as it stands: confirmed, typed by hand, or worked out.
function _fbePrice(){ var f = _fbe; return f.state === 'ok' ? f.estimate.price : f.typed == null ? fbeSums(f.items, f.city).pay : f.typed; }
function _fbeWhy(){
  var s = fbeSums(_fbe.items, _fbe.city);
  return _fbePrice() === s.pay ? escHtml(s.note) : 'Set by hand. Our price list says ' + _qvMoney(s.pay) + '.';
}
function _fbeTax(){
  var p = _fbePrice(), s = fbeSums(_fbe.items, _fbe.city);
  return 'Plus HST $' + furnitureHst(p).toFixed(2) + ' = <b>$' + (p + furnitureHst(p)).toFixed(2) + '</b>. On top of the junk price.'
    + (s.receipt ? '<br>Tax receipt value about ' + _qvMoney(s.receipt) + '.' : '');
}
function _fbeFoot(){
  var f = _fbe, s = fbeSums(f.items, f.city), edit = f.state === 'edit', price = _fbePrice();
  if(!f.items.length || f.state === 'busy') return '';
  return '<div class="fbe-total"><div><b>Furniture Bank price</b><small id="fbe-why">' + _fbeWhy() + '</small></div>'
      + (edit ? '<label class="big">$<input type="text" inputmode="decimal" value="' + price + '" aria-label="Furniture Bank price" oninput="fbeType(this.value)"></label>' : '<span class="big">' + _qvMoney(price) + '</span>') + '</div>'
    + '<div class="fbe-tax" id="fbe-tax">' + _fbeTax() + '</div>'
    + (edit ? '<button type="button" class="fbe-ok" onclick="fbeConfirm()"' + (s.missing ? ' disabled' : '') + '>' + (s.missing ? 'Give every item a price first' : '✓ Confirm the estimate') + '</button>' : '');
}

function fbeRender(){
  var el = document.getElementById('det-fb-est'), f = _fbe;
  if(!el || !f) return;
  if(!Object.keys(ourPricesV2).length){ el.innerHTML = ''; throw new Error('Furniture Bank estimate: the price sheet is not loaded'); }
  var edit = f.state === 'edit';
  var nP = f.photos.length + ' photo' + (f.photos.length === 1 ? '' : 's');
  var sub = {
    none: f.photos.length ? '' : 'No photos are marked Furniture Bank yet. Mark them under Photos, or add the items here.',
    busy: '<div class="pu-row"><span class="pu-spin"></span><span>Looking at ' + nP + ' to see what is going. This can take up to a minute. You can close this quote and come back.</span></div>',
    error: 'Couldn\'t read the photos this time. Try again, or add the items here.',
    ok: f.state === 'ok' ? 'Confirmed by ' + escHtml(f.estimate.by) + ', ' + new Date(f.estimate.at).toLocaleDateString('en-US', {month: 'short', day: 'numeric'}) : '',
    edit: !f.items.length ? (f.from === 'ai' ? 'Nothing was spotted in the photos. Add the items here.' : 'Add the items here.')
      : f.from === 'ai' ? 'A guess from ' + nP + '. Check it, fix anything that is off, then confirm.' + (f.skipped > 0 ? ' It only looked at the first ' + (f.photos.length - f.skipped) + '.' : '')
      : f.from === 'phone' ? 'Picked on the phone at the visit. Check it, then confirm the price.' : 'Check it, then confirm.'
  }[f.state];
  var rows = f.items.map(function(x, i){
    var fee = _fbeFee(x), listed = _fbeListed(x.name);
    return '<div class="fbe-row"><b>' + escHtml(x.name) + (listed ? '' : '<small>Not on the price list</small>') + '</b>'
      + (edit ? '<button type="button" onclick="fbeQty(' + i + ',-1)" aria-label="One less">−</button><span class="n">' + x.qty + '</span><button type="button" onclick="fbeQty(' + i + ',1)" aria-label="One more">+</button>' : '<span class="n">× ' + x.qty + '</span>')
      + (edit && !listed ? '<label class="fee">$<input type="number" min="0" step="5" value="' + (fee == null ? '' : fee) + '" placeholder="each" aria-label="Price for one ' + escHtml(x.name) + '" oninput="fbeFee(' + i + ',this.value)"></label>'
          : '<span class="p">' + (fee == null ? '' : _qvMoney(fee * x.qty)) + '</span>')
      + (edit ? '<button type="button" class="x" onclick="fbeRemove(' + i + ')" aria-label="Remove ' + escHtml(x.name) + '">×</button>' : '') + '</div>';
  }).join('');
  var add = f.state === 'busy' || f.state === 'ok' ? '' : '<select class="fbe-add" aria-label="Add an item" onchange="fbeAdd(this.value)"><option value="">+ Add an item</option>'
    + DRD_ORDER.map(function(k){ var it = DRD_ITEMS[k]; return '<option value="' + escHtml(it.name) + '">' + escHtml(it.name) + ' ($' + it.fee + ')</option>'; }).join('')
    + '<option value="*">Something not on the list…</option></select>';
  var look = f.photos.length && f.state !== 'busy' && f.state !== 'ok' ? '<button type="button" class="fbe-link" onclick="fbeCount(true)">' + (f.state === 'error' ? 'Try again' : f.state === 'none' ? 'Work it out from ' + nP : 'Look at the photos again') + '</button>' : '';
  el.innerHTML = '<div class="detail-section fbe"><div class="detail-section-title">🛋 Furniture Bank estimate</div>'
    + (sub ? '<div class="fbe-sub">' + sub + '</div>' : '') + rows + add + '<div id="fbe-foot">' + _fbeFoot() + '</div>'
    + (f.state === 'ok' ? '<button type="button" class="fbe-link" onclick="fbeChange()">Change it</button>' : look) + '</div>';
}

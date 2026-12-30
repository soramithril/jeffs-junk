// ── FURNITURE BANK ESTIMATE ON A QUOTE (Jake, 2026-12-30) ───────────────────
// On an open Junk Quote's details: which furniture is going to Furniture Bank and what the
// customer pays for it, ready for the office to check, change and confirm.
//   - Items: the ones confirmed on the phone at the visit; when there are none, the AI's count
//     of the photos marked Furniture Bank or Both (furniturePhotoCount, app-drdcalc.js).
//   - Price: our price list, lifted to the town's minimum (furnitureCustomerPays) plus HST, the
//     same sums as the Furniture Quote page. The final price can be typed over.
// Items are listed photo by photo, each under the photo that shows it best, and ticked off one at a
// time; Confirm waits for every tick, so nothing is counted twice or missed (Jake, 2026-12-30).
// The AI's look is saved on the quote the first time (quote_fb_guess {items, looked, at}), so opening
// it again never spends another one: the free plan allows 20 a day. What the office picks is saved
// at Confirm: quote_fb_items and quote_fb_estimate {price, by, at}.
//
// _fbe = the quote on screen: {id, city, photos, kinds, items, typed, state, from, estimate, looked, key}
//   items: [{name, qty, ok, photos?, spots?, look?, fee?}]. ok = ticked. spots = where to draw its box:
//     [{url, box: [top, left, bottom, right]}], each 0 to 1000 across the photo. photos = the photos it shows in, best
//     first; none = added without a photo. fee is only on items that are not on our price list.
//   state: none | busy | error | edit | ok.   from: phone | ai | hand.   typed: the price typed over ours.
//   looked: the photos the AI looked at.   key: what was saved when it was opened.
// _fbes keeps each quote's until the page is reloaded, so closing one half done loses nothing.
var _fbe = null, _fbes = {};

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
  var photos = _fbePhotos(q), saved = q.quote_fb_items || [], key = JSON.stringify([saved, q.quote_fb_estimate]);
  if(q.quote_fb !== 'yes' && q.quote_fb !== 'maybe' && !photos.length && !saved.length){ fbeClose(); return; }
  var work = _fbes[q.job_id], guess = q.quote_fb_guess;
  if(guess && !photos.some(function(u){ return guess.looked.indexOf(u) >= 0; })) guess = null;   // it was of other photos
  if(!work || work.state === 'ok' || work.key !== key || (guess && (work.state === 'none' || work.state === 'error'))) work = _fbes[q.job_id] = {id: q.job_id, items: saved.map(function(x){ return Object.assign({}, x, {ok: true}); }),
    typed: null, state: q.quote_fb_estimate ? 'ok' : saved.length ? 'edit' : 'none', from: 'phone', estimate: q.quote_fb_estimate, looked: null, key: key};
  if(guess && work.state === 'none'){
    // Leave out what was only in photos that are not going to Furniture Bank any more.
    work.items = guess.items.filter(function(x){ return !x.photos.length || x.photos.some(function(u){ return photos.indexOf(u) >= 0; }); })
      .map(function(x){ return Object.assign({}, x, {ok: false}); });
    work.looked = guess.looked; work.from = 'ai'; work.state = 'edit';
  }
  _fbe = work; work.city = q.city || ''; work.photos = photos; work.kinds = q.photo_kinds || {};
  fbeRender();
  if(work.state === 'none' && photos.length) fbeCount();
}

// Nothing for Furniture Bank on this quote, or it is booked or not going ahead.
function fbeClose(){ _fbe = null; document.getElementById('det-fb-est').innerHTML = ''; document.getElementById('det-body').classList.remove('has-fbe'); }

async function fbeCount(){
  var mine = _fbe, photos = mine.photos;
  mine.state = 'busy'; fbeRender();
  try {
    var j = await furniturePhotoCount(photos);
    mine.items = j.items.concat(j.other).map(function(x){
      return {name: x.name, qty: x.qty, look: x.look, photos: x.photos.map(function(n){ return photos[n - 1]; }),
        spots: x.spots.map(function(s){ return {url: photos[s.photo - 1], box: s.box}; }), ok: false};
    });
    // Numbered on the photos and in the list, so keep them in photo order.
    mine.items.sort(function(a, b){ return photos.indexOf(a.photos[0]) - photos.indexOf(b.photos[0]); });
    mine.looked = photos.slice(0, j.looked_at);
    mine.from = 'ai'; mine.typed = null; mine.state = 'edit';
    _fbeSaveGuess(mine.id, {items: mine.items.map(function(x){ var y = Object.assign({}, x); delete y.ok; return y; }), looked: mine.looked, at: new Date().toISOString()});
  } catch(e){ console.error('Furniture Bank estimate: photo count failed:', e); mine.state = 'error'; }
  if(_fbe === mine) fbeRender();
}
// Straight to the database, not patchJob: nobody edited the quote.
async function _fbeSaveGuess(id, guess){
  var r = await db.from('jobs').update({quote_fb_guess: guess}).eq('job_id', id);
  if(r.error){ console.error('Furniture Bank estimate: guess not saved:', r.error); toast('⚠ The photo guess could not be saved on the quote.', 'error'); }
}
function fbeAgain(){
  if(_fbe.items.some(function(x){ return x.ok; }) && !confirm('This starts the list over and clears your ticks. Carry on?')) return;
  fbeCount();
}
// The office re-sorted a photo on the left: offer to look again, never by itself.
function fbePhotosChanged(j){
  if(!document.getElementById('det-fb-est')) return;
  if(_fbe && _fbe.id === j.id){ _fbe.photos = _fbePhotos({photos: j.photos, photo_kinds: j.photoKinds}); _fbe.kinds = j.photoKinds || {}; fbeRender(); }
  else renderQuoteDetailBox(j.id);
}

function fbeQty(i, d){
  var x = _fbe.items[i]; x.qty += d;
  if(x.qty < 1) _fbe.items.splice(i, 1);
  _fbe.typed = null; fbeRender();
}
function fbeTick(i){ _fbe.items[i].ok = !_fbe.items[i].ok; fbeRender(); }
function fbeRemove(i){ _fbe.items.splice(i, 1); _fbe.typed = null; fbeRender(); }
// Typing a price redraws only what is under it, never the box being typed in, so the next
// click (Confirm) always lands.
function fbeFee(i, v){ var n = parseFloat(v); _fbe.items[i].fee = isFinite(n) && n >= 0 ? n : null; _fbe.typed = null; document.getElementById('fbe-foot').innerHTML = _fbeFoot(); }
// n = which photo it is in; -1 = no photo. Adding it by hand counts as checking it.
function fbeAdd(name, n){
  if(!name) return;
  if(name === '*'){ name = (prompt('What is it? (not on our price list)') || '').trim(); if(!name) return; }
  var url = _fbe.photos[n];
  var had = _fbe.items.find(function(x){ return x.name.toLowerCase() === name.toLowerCase() && _fbeHome(x) === (url ? n : -1); });
  if(had) had.qty++; else _fbe.items.push({name: name, qty: 1, ok: true, photos: url ? [url] : []});
  if(_fbe.state !== 'edit'){ _fbe.state = 'edit'; _fbe.from = 'hand'; }
  _fbe.typed = null; fbeRender();
}
function fbeType(v){ var n = parseFloat(String(v).replace(/[$,\s]/g, '')); _fbe.typed = isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; document.getElementById('fbe-why').innerHTML = _fbeWhy(); document.getElementById('fbe-tax').innerHTML = _fbeTax(); }
function fbeChange(){ _fbe.typed = _fbe.estimate.price === fbeSums(_fbe.items, _fbe.city).pay ? null : _fbe.estimate.price; _fbe.state = 'edit'; _fbe.from = 'hand'; fbeRender(); }
async function fbeConfirm(){
  var f = _fbe, s = fbeSums(f.items, f.city);
  if(s.missing || _fbeLeft() || !f.items.length) throw new Error('Furniture Bank estimate: confirmed with an item not checked or missing a price');
  var est = {price: f.typed == null ? s.pay : f.typed, by: currentUser.displayName, at: new Date().toISOString()};
  f.state = 'ok'; f.estimate = est;
  var r = await patchJob(f.id, {quote_fb_items: f.items, quote_fb_estimate: est});
  if(r.error){ f.state = 'edit'; if(_fbe === f) fbeRender(); return; }   // patchJob already said so
  toast('Furniture Bank estimate saved.');
  renderQuoteDetailBox(f.id);
}

// Which photo an item is listed under (its place in f.photos), -1 = none.
function _fbeHome(x){
  var at = (x.photos || []).map(function(u){ return _fbe.photos.indexOf(u); }).filter(function(n){ return n >= 0; });
  return at.length ? at[0] : -1;
}
// The photo with a numbered box on each item: orange until it is ticked, then green. Once the
// estimate is confirmed each item has its own colour, on the photo and in the list.
var FBE_COLOURS = ['#b91c1c', '#1d4ed8', '#15803d', '#a21caf', '#b45309', '#0f766e', '#6d28d9', '#be185d', '#334155', '#4d7c0f'];
function _fbeColour(i){ return '--n:' + FBE_COLOURS[i % FBE_COLOURS.length]; }
function _fbePic(u, n){
  var boxes = _fbe.items.map(function(x, i){
    return (x.spots || []).filter(function(s){ return s.url === u; }).map(function(s){
      var b = s.box;
      return '<span class="fbe-box' + (x.ok ? ' ok' : '') + '" style="' + _fbeColour(i) + ';top:' + b[0] / 10 + '%;left:' + b[1] / 10 + '%;height:' + (b[2] - b[0]) / 10 + '%;width:' + (b[3] - b[1]) / 10 + '%">'
        + '<em' + (b[1] > 550 ? ' class="r"' : '') + '>' + (i + 1) + (_fbe.state === 'ok' ? '' : ' ' + escHtml(x.name)) + '</em></span>';
    }).join('');
  }).join('');
  return '<button type="button" class="fbe-pic" onclick="fbeZoom(' + n + ')" aria-label="Open photo ' + (n + 1) + '"><img src="' + _cloudinaryDeliveryUrl(u, {width: 1000}) + '" alt="" loading="lazy">' + boxes + '</button>';
}
// The confirmed price in words, to paste into an email to the customer.
function _fbeText(){
  var f = _fbe, p = f.estimate.price, n = {}, r = fbeSums(f.items, f.city).receipt;
  f.items.forEach(function(x){ n[x.name] = (n[x.name] || 0) + x.qty; });
  return 'Furniture Bank pickup\n\n' + Object.keys(n).map(function(k){ return n[k] + ' x ' + k; }).join('\n')
    + '\n\nPrice: $' + p.toFixed(2) + '\nHST: $' + furnitureHst(p).toFixed(2) + '\nTotal: $' + (p + furnitureHst(p)).toFixed(2)
    + (r ? '\n\nEstimated tax receipt value: $' + r.toFixed(2) : '');
}
async function fbeCopy(){ await navigator.clipboard.writeText(_fbeText()); toast('Copied. Paste it into your email.'); }
function _fbeLeft(){ return _fbe.items.filter(function(x){ return !x.ok; }).length; }
function fbeZoom(n){
  window._lightboxPhotos = _fbe.photos; window._lightboxIdx = n;
  _renderLightbox();
  document.getElementById('photo-lightbox-modal').classList.add('open');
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
  var f = _fbe, s = fbeSums(f.items, f.city), edit = f.state === 'edit', price = _fbePrice(), left = _fbeLeft();
  if(!f.items.length || f.state === 'busy') return '';
  return '<div class="fbe-total"><div><b>Furniture Bank price</b><small id="fbe-why">' + _fbeWhy() + '</small></div>'
      + (edit ? '<label class="big">$<input type="text" inputmode="decimal" value="' + price + '" aria-label="Furniture Bank price" oninput="fbeType(this.value)"></label>' : '<span class="big">' + _qvMoney(price) + '</span>') + '</div>'
    + '<div class="fbe-tax" id="fbe-tax">' + _fbeTax() + '</div>'
    + (edit ? '<button type="button" class="fbe-ok" onclick="fbeConfirm()"' + (left || s.missing ? ' disabled' : '') + '>' + (left ? 'Check off ' + left + ' more item' + (left === 1 ? '' : 's') : s.missing ? 'Give every item a price first' : '✓ Confirm the estimate') + '</button>' : '');
}

function fbeRender(){
  var el = document.getElementById('det-fb-est'), f = _fbe;
  if(!el || !f) return;
  if(!Object.keys(ourPricesV2).length){ el.innerHTML = ''; throw new Error('Furniture Bank estimate: the price sheet is not loaded'); }
  var edit = f.state === 'edit', j = jobs.find(function(x){ return x.id === f.id; });
  var nP = f.photos.length + ' photo' + (f.photos.length === 1 ? '' : 's');
  var sub = {
    none: f.photos.length ? '' : 'No photos are marked Furniture Bank yet. Mark them under Photos, or add the items here.',
    busy: '<div class="pu-row"><span class="pu-spin"></span><span>Looking at ' + nP + ' to see what is going. This can take up to a minute. You can close this quote and come back.</span></div>',
    error: 'Couldn\'t read the photos this time. Try again, or add the items here.',
    ok: f.state === 'ok' ? 'Confirmed by ' + escHtml(f.estimate.by) + ', ' + new Date(f.estimate.at).toLocaleDateString('en-US', {month: 'short', day: 'numeric'}) : '',
    edit: !f.items.length ? (f.from === 'ai' ? 'Nothing was spotted in the photos. Add the items here.' : 'Add the items here.')
      : f.from === 'ai' ? 'A guess from your photos. Tick each item once it is right, or fix it first.'
      : f.from === 'phone' ? 'Picked on the phone at the visit, so already ticked. Check the price, then confirm.' : 'Check it, then confirm.'
  }[f.state];
  function row(x, i){
    var fee = _fbeFee(x), listed = _fbeListed(x.name), home = _fbeHome(x);
    var also = (x.photos || []).map(function(u){ return f.photos.indexOf(u); }).filter(function(n){ return n >= 0 && n !== home; }).map(function(n){ return n + 1; });
    var small = [x.look ? escHtml(x.look) : '', listed ? '' : 'Not on the price list', also.length ? 'Also in photo ' + also.join(' and ') + ', counted once' : ''].filter(Boolean).join('<br>');
    return '<div class="fbe-row' + (x.ok ? ' ok' : '') + '" style="' + _fbeColour(i) + '">'
      + (edit ? '<button type="button" class="tick" role="checkbox" aria-checked="' + !!x.ok + '" aria-label="' + escHtml(x.name) + ' is right" onclick="fbeTick(' + i + ')">' + (x.ok ? '✓' : '') + '</button>' : '')
      + (byPhoto ? '<span class="num">' + (i + 1) + '</span>' : '') + '<b>' + escHtml(x.name) + (small ? '<small>' + small + '</small>' : '') + '</b>'
      + (edit ? '<button type="button" onclick="fbeQty(' + i + ',-1)" aria-label="One less">−</button><span class="n">' + x.qty + '</span><button type="button" onclick="fbeQty(' + i + ',1)" aria-label="One more">+</button>' : '<span class="n">× ' + x.qty + '</span>')
      + (edit && !listed ? '<label class="fee">$<input type="number" min="0" step="5" value="' + (fee == null ? '' : fee) + '" placeholder="each" aria-label="Price for one ' + escHtml(x.name) + '" oninput="fbeFee(' + i + ',this.value)"></label>'
          : '<span class="p">' + (fee == null ? '' : _qvMoney(fee * x.qty)) + '</span>')
      + (edit ? '<button type="button" class="x" onclick="fbeRemove(' + i + ')" aria-label="Remove ' + escHtml(x.name) + '">×</button>' : '') + '</div>';
  }
  function under(n){ return f.items.map(function(x, i){ return _fbeHome(x) === n ? row(x, i) : ''; }).join(''); }
  function adder(n, words){
    if(f.state === 'busy' || f.state === 'ok') return '';
    return '<select class="fbe-add" aria-label="' + words + '" onchange="fbeAdd(this.value,' + n + ')"><option value="">+ ' + words + '</option>'
      + DRD_ORDER.map(function(k){ var it = DRD_ITEMS[k]; return '<option value="' + escHtml(it.name) + '">' + escHtml(it.name) + ' ($' + it.fee + ')</option>'; }).join('')
      + '<option value="*">Something not on the list…</option></select>';
  }
  // Photo by photo, once any item is tied to a photo.
  var byPhoto = f.state !== 'busy' && (f.looked || f.items.some(function(x){ return _fbeHome(x) >= 0; }));
  var rows = f.state === 'busy' ? '' : !byPhoto ? under(-1) : f.photos.map(function(u, n){
    var here = f.items.filter(function(x){ return _fbeHome(x) === n; }), left = here.filter(function(x){ return !x.ok; }).length;
    var again = f.items.filter(function(x){ return _fbeHome(x) !== n && (x.photos || []).indexOf(u) >= 0; });
    var says = here.length ? (!edit ? '' : left ? left + ' to check' : '✓ All checked')
      : again.length ? 'Nothing new. Same ' + escHtml(again.map(function(x){ return x.name; }).join(', ')) + ' as photo ' + (_fbeHome(again[0]) + 1) + '.'
      : f.looked && f.looked.indexOf(u) < 0 ? 'Not looked at yet.' : 'No items from this photo.';
    return '<div class="fbe-ph' + (edit && here.length && !left ? ' ok' : '') + '"><div class="fbe-ph-h">'
      + '<div><b>Photo ' + (n + 1) + '</b>' + (f.kinds[u] === 'both' ? '<small>Has junk in it too. Remove anything that is not going.</small>' : '') + (says ? '<small class="says">' + says + '</small>' : '') + '</div>' + qvKindPicker(j, j.photos.indexOf(u)) + '</div><div class="fbe-ph-b">' + _fbePic(u, n)
      + '<div>' + under(n) + adder(n, 'Add from photo ' + (n + 1)) + '</div></div></div>';
  }).join('') + (f.items.some(function(x){ return _fbeHome(x) < 0; }) ? '<div class="fbe-ph"><b>Not from a photo</b>' + under(-1) + '</div>' : '');
  if(byPhoto) rows = '<div class="fbe-cards">' + rows + '</div>';
  // Its photos are beside their own lists, so the Photos section leaves them out (app-job-page.css).
  // A PDF can't be drawn on, so when one is marked Furniture Bank the Photos section keeps them all.
  document.getElementById('det-body').classList.toggle('has-fbe', !!byPhoto && f.photos.length > 0
    && f.photos.length === j.photos.filter(function(u){ return j.photoKinds[u] === 'fb' || j.photoKinds[u] === 'both'; }).length);
  var done = f.items.length - _fbeLeft();
  var count = edit && f.items.length ? '<div class="fbe-count"><b>' + done + ' of ' + f.items.length + ' checked</b><i><u style="width:' + Math.round(100 * done / f.items.length) + '%"></u></i></div>' : '';
  var add = adder(-1, byPhoto ? 'Add something not in a photo' : 'Add an item');
  var look = f.photos.length && f.state !== 'busy' && f.state !== 'ok' ? '<button type="button" class="fbe-link" onclick="fbeAgain()">' + (f.state === 'error' ? 'Try again' : f.state === 'none' ? 'Work it out from ' + nP : 'Look at the photos again') + '</button>' : '';
  el.innerHTML = '<div class="detail-section fbe' + (f.state === 'ok' ? ' done' : '') + '"><div class="detail-section-title">' + mascotHTML('couch', 56) + 'Furniture Bank estimate</div>'
    + (sub ? '<div class="fbe-sub">' + sub + '</div>' : '') + count + rows + add + '<div id="fbe-foot">' + _fbeFoot() + '</div>'
    + (f.state === 'ok' ? '<button type="button" class="fbe-ok" onclick="fbeCopy()">Copy for email</button><button type="button" class="fbe-link" onclick="fbeChange()">Change it</button>' : look) + '</div>';
}

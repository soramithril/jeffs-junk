// ── MATERIAL DELIVERY (Jake, 2026-12-18) ───────────────────────────────────
// Our truck picks the material up at CARR Landscape Depot (653 Dunlop St W, Barrie)
// and dumps it at the customer. The list below is CARR's whole delivery catalogue
// (checked 2026-12-18): loose material by the tonne or yard, or their 1-yard "Carr
// Caddy" bags, 1 to 4 at a time. No prices: money lives in QuickBooks.
// CARR delivers Monday to Friday, so a delivery date must be a weekday.
//
// Stored on the job: material_form ('loose'|'bags'), material_product, material_qty,
// dump_spot. Date and time live in junk_date / junk_time (the form's Job Schedule),
// the driver in dropoff_crew_id (Dispatch), same as a bin drop.

// Dispatch looks its position up from the address, like any stop.
var CARR_DEPOT = { name: 'CARR Landscape Depot', address: '653 Dunlop St W, Barrie, ON' };
var MATERIAL_LOOSE = [
  { group: 'Gravel & sand', unit: 'tonne', items: ['3/4 Clear Stone', '3/4 Crusher Run Limestone', 'Granular A Gravel', 'HPB (High Performance Bedding)', 'Limestone Screenings', 'Brick / Playground Sand'] },
  { group: 'River rock',    unit: 'tonne', items: ['1" Riverstone', '2-3" River Stone', '3-5" River Stone', 'Pea Stone'] },
  { group: 'Soil & mulch',  unit: 'yard',  items: ['Screened Topsoil', 'Triple Mix', 'Black Mulch', 'Brown Mulch', 'Cedar Mulch', 'Shredded Pine Mulch'] }
];
var MATERIAL_BAGS = ['Spring Start Up Bundle', 'Triple Mix', 'Screened Topsoil', 'Black Mulch', 'Brown Mulch', 'Shredded Pine Mulch',
  'Cedar Mulch', '1" to 3" Riverstone', '2" Riverstone', '4" to 6" Riverstone', 'Peastone', '3/4 Clear Stone', 'HPB', 'A-Gravel',
  'Limestone Screenings', 'Brick / Playground Sand'];
var MATERIAL_BAG_MAX = 4;

var _mat = { form: 'loose', product: '', qty: '', spot: '' };   // the form's state; redraws read from here

function _matEsc(s){ return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }

// 'tonne' / 'yard' for loose, 'bag' for bags. Throws on a product CARR doesn't sell
// loose: that would be a typo in the list above, not something to guess around.
function materialUnit(form, product){
  if(form === 'bags') return 'bag';
  var g = MATERIAL_LOOSE.find(function(x){ return x.items.indexOf(product) >= 0; });
  if(!g) throw new Error('materialUnit: not a loose CARR product: ' + product);
  return g.unit;
}
// "6 tonne · 3/4 Crusher Run Limestone" / "2 Caddy bags · Triple Mix". '' when unset.
function materialSummary(j){
  if(!j.materialProduct) return '';
  var q = j.materialQty ? Number(j.materialQty) : '';
  if(j.materialForm === 'bags') return (q ? q + (q === 1 ? ' Caddy bag' : ' Caddy bags') + ' · ' : 'Caddy bags · ') + j.materialProduct;
  var u = materialUnit('loose', j.materialProduct);
  return (q ? q + ' ' + u + (q === 1 ? '' : 's') + ' · ' : '') + j.materialProduct;
}

function _matPaint(){
  var wrap = document.getElementById('material-wrap');
  if(!wrap) throw new Error('_matPaint: #material-wrap missing');
  var loose = _mat.form === 'loose';
  function btn(p){ return '<button type="button" class="btn btn-ghost' + (p === _mat.product ? ' on' : '') + '" onclick="materialPick(this.dataset.p)" data-p="' + _matEsc(p) + '">' + _matEsc(p) + '</button>'; }
  var list = loose
    ? MATERIAL_LOOSE.map(function(g){ return '<div class="mat-grp">' + g.group + ' · ' + g.unit + '</div><div class="mat-pick">' + g.items.map(btn).join('') + '</div>'; }).join('')
    : '<div class="mat-grp">Bags · 1 yard each, up to ' + MATERIAL_BAG_MAX + '</div><div class="mat-pick">' + MATERIAL_BAGS.map(btn).join('') + '</div>';
  var keep = _mat.qty;
  var unit = !_mat.product ? '' : loose ? materialUnit('loose', _mat.product) + 's' : 'bags';
  var how = loose
    ? '<input id="f-mat-qty" type="number" min="0.5" step="0.5" placeholder="How many" value="' + _matEsc(keep) + '"><span class="mat-unit">' + unit + '</span>'
    : '<div class="mat-bags">' + [1, 2, 3, 4].map(function(n){
        return '<button type="button" class="btn btn-ghost' + (String(n) === keep ? ' on' : '') + '" onclick="materialBags(' + n + ')">' + n + '</button>';
      }).join('') + '</div><input id="f-mat-qty" type="hidden" value="' + _matEsc(keep) + '">';
  wrap.innerHTML = '<div class="job-form-subsection-label"><span style="font-size:14px">⛰️</span> Material from CARR</div>'
    + '<div class="mat-top"><div class="mat-seg"><button type="button" class="' + (loose ? 'on' : '') + '" onclick="materialSetForm(\'loose\')">Loose, dumped</button>'
    + '<button type="button" class="' + (loose ? '' : 'on') + '" onclick="materialSetForm(\'bags\')">Carr Caddy bags (1 yard each)</button></div>'
    + '<span class="mat-hint">' + (loose ? 'Gravel and rock by the tonne, soil and mulch by the yard' : 'CARR drops up to ' + MATERIAL_BAG_MAX + ' bags a trip') + '</span></div>'
    + list
    + '<div class="field-error-msg" id="err-f-mat-product">Pick what CARR is sending.</div>'
    + '<div class="mat-row"><div class="form-group"><label>How much <span class="req-mark">required</span></label><div class="mat-how">' + how + '</div>'
    + '<div class="field-error-msg" id="err-f-mat-qty">' + (loose ? 'How much is missing.' : 'Pick 1 to ' + MATERIAL_BAG_MAX + ' bags.') + '</div></div>'
    + '<div class="form-group"><label>Where to dump it</label><input id="f-dump-spot" type="text" placeholder="Driveway, left side by the garage" value="' + _matEsc(_mat.spot || '') + '"></div></div>';
}
// Typed values go into _mat before any redraw throws the inputs away.
function _matKeep(){
  var s = document.getElementById('f-dump-spot'); if(s) _mat.spot = s.value;
  var q = document.getElementById('f-mat-qty'); if(q) _mat.qty = q.value;
}
function materialSetForm(form){
  if(form !== 'loose' && form !== 'bags') throw new Error('materialSetForm: ' + form);
  if(form === _mat.form) return;
  _matKeep();
  _mat.form = form; _mat.product = ''; _mat.qty = '';
  _matPaint();
}
function materialPick(p){ _matKeep(); _mat.product = p; _matPaint(); if(typeof clearErr === 'function') clearErr('f-mat-product'); }
function materialBags(n){ _matKeep(); _mat.qty = String(n); _matPaint(); if(typeof clearErr === 'function') clearErr('f-mat-qty'); }

// Load a job into the form (or {} for a new one).
function materialFill(j){
  _mat = { form: j.materialForm || 'loose', product: j.materialProduct || '', qty: j.materialQty || '', spot: j.dumpSpot || '' };
  _matPaint();
}
// What saveJob stores.
function materialRead(){
  _matKeep();
  return { materialForm: _mat.form, materialProduct: _mat.product, materialQty: _mat.qty, dumpSpot: (_mat.spot || '').trim() };
}
// Problems that stop a save: [{id, msg}]. date is the delivery date ('YYYY-MM-DD').
function materialProblems(date){
  var m = materialRead(), out = [];
  if(!m.materialProduct) out.push({ id: 'f-mat-product', msg: 'Pick what CARR is sending.' });
  var q = Number(m.materialQty);
  if(!(q > 0)) out.push({ id: 'f-mat-qty', msg: 'Say how much material.' });
  else if(m.materialForm === 'bags' && (q > MATERIAL_BAG_MAX || q !== Math.round(q))) out.push({ id: 'f-mat-qty', msg: 'Caddy bags go 1 to ' + MATERIAL_BAG_MAX + ' at a time.' });
  if(date){
    var d = new Date(date + 'T12:00:00').getDay();
    if(d === 0 || d === 6) out.push({ id: 'f-junk-date', msg: 'CARR delivers Monday to Friday. Pick a weekday.' });
  }
  return out;
}

// ── The printed sheet ──────────────────────────────────────────────────────
// Same family as the bin rental and junk removal forms: a real PDF, letter size,
// black and white, Office copy then Driver copy in one file. Drawn with pdf-lib
// (already on the page for those forms). No prices, no job number.
async function printMaterialDelivery(jobId){
  var w = window.open('', '_blank');
  if(!w){ toast('⚠ Popup blocked — allow popups to print', 'error'); return; }
  var r = await db.from('jobs').select('*').eq('job_id', jobId).single();
  if(r.error || !r.data){ w.close(); toast('Job not found', 'error'); return; }
  var j = dbToJob(r.data);
  if(j.service !== 'Material Delivery') throw new Error('printMaterialDelivery: not a Material Delivery job');
  try {
    var pdf = await PDFLib.PDFDocument.create();
    var font = await pdf.embedFont(PDFLib.StandardFonts.Helvetica);
    var bold = await pdf.embedFont(PDFLib.StandardFonts.HelveticaBold);
    var logo = null;
    try { logo = await pdf.embedPng(await (await fetch('assets/jwg-logo.png')).arrayBuffer()); }
    catch(e){ console.error('material sheet: logo did not load', e); }
    var driver = j.dropoffCrewId && typeof dispatchCrewById === 'function' ? dispatchCrewById(j.dropoffCrewId) : null;
    ['OFFICE COPY', 'DRIVER COPY'].forEach(function(copy){ _matDrawSheet(pdf.addPage([612, 792]), font, bold, logo, j, copy, driver ? driver.name : ''); });
    var bytes = await pdf.save();
    w.location = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    toast('Both copies are in this one file (Office / Driver) - set your printer to 1 copy.');
  } catch(err){
    console.error('Material sheet error:', err);
    w.close();
    toast('Error making the sheet: ' + err.message);
  }
}
function _matDrawSheet(pg, font, bold, logo, j, copy, driverName){
  var H = 792, M = 40, W = 612, K = PDFLib.rgb(0, 0, 0), G = PDFLib.rgb(0.4, 0.4, 0.4), L = PDFLib.rgb(0.93, 0.93, 0.93);
  function t(s, x, y, size, f, c){ if(s) pg.drawText(String(s), { x: x, y: H - y, size: size || 10, font: f || font, color: c || K }); }
  function box(x, y, w, h, thick, fill){ pg.drawRectangle({ x: x, y: H - y - h, width: w, height: h, borderColor: K, borderWidth: thick || 1, color: fill }); }
  function line(x1, y, x2){ pg.drawLine({ start: { x: x1, y: H - y }, end: { x: x2, y: H - y }, thickness: 1, color: K }); }
  function wrap(s, size, maxW){
    var out = [], cur = '';
    String(s || '').split(/\s+/).forEach(function(word){
      var next = cur ? cur + ' ' + word : word;
      if(font.widthOfTextAtSize(next, size) > maxW && cur){ out.push(cur); cur = word; } else cur = next;
    });
    if(cur) out.push(cur);
    return out;
  }
  // Header: logo + name, copy name in a black block.
  box(M, 36, W - M * 2, 62, 2);
  if(logo) pg.drawImage(logo, { x: M + 12, y: H - 36 - 54, width: 46, height: 46 });
  t('JEFF WHITE GROUP', M + 68, 62, 18, bold);
  t('MATERIAL DELIVERY  ·  FROM CARR LANDSCAPE DEPOT', M + 68, 80, 9, font, G);
  pg.drawRectangle({ x: W - M - 132, y: H - 98, width: 132, height: 62, color: K });
  t(copy, W - M - 132 + (132 - bold.widthOfTextAtSize(copy, 13)) / 2, 72, 13, bold, PDFLib.rgb(1, 1, 1));

  // Facts strip: date, time, driver, form.
  var day = j.junkDate ? new Date(j.junkDate + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '';
  var time = !j.junkTime ? '' : j.junkTime === 'anytime' ? 'Any time' : ft(j.junkTime);
  var facts = [['DATE', day], ['TIME', time], ['DRIVER', driverName], ['HOW', j.materialForm === 'bags' ? 'Caddy bags' : 'Loose, dumped']];
  var fw = (W - M * 2) / 4;
  box(M, 112, W - M * 2, 46, 1.5);
  facts.forEach(function(f, i){
    if(i) pg.drawLine({ start: { x: M + fw * i, y: H - 112 }, end: { x: M + fw * i, y: H - 158 }, thickness: 1.5, color: K });
    t(f[0], M + fw * i + 10, 127, 8, bold, G);
    t(f[1], M + fw * i + 10, 148, 14, bold);
  });
  var sub = [j.poNumber ? 'PO # ' + j.poNumber : '', _bookedByText(j) ? 'Booked by ' + _bookedByText(j) : ''].filter(Boolean).join('      ');
  t(sub, M + 2, 172, 9, font, G);

  // The material: the biggest thing on the sheet.
  box(M, 182, W - M * 2, 84, 2);
  t('MATERIAL', M + 12, 198, 8, bold, G);
  var q = j.materialQty ? Number(j.materialQty) : '';
  var amount = j.materialForm === 'bags' ? (q ? q + (q === 1 ? ' BAG' : ' BAGS') : '') : (q ? q + ' ' + materialUnit('loose', j.materialProduct).toUpperCase() + (q === 1 ? '' : 'S') : '');
  t(amount, M + 12, 236, 30, bold);
  var aw = amount ? bold.widthOfTextAtSize(amount, 30) + 24 : 12;
  wrap(j.materialProduct, 20, W - M * 2 - aw - 16).slice(0, 2).forEach(function(l, i){ t(l, M + aw, 230 + i * 22, 20, bold); });
  t('Pick up at CARR Landscape Depot, 653 Dunlop St W, Barrie', M + 12, 258, 9.5, font);

  // Customer and dump site side by side.
  var cw = (W - M * 2 - 12) / 2, name = (j.names && j.names.length) ? j.names.join(', ') : (j.name || '');
  var phone = (j.phones && j.phones.length) ? j.phones.map(function(p){ return p.num + (p.ext ? ' ext.' + p.ext : ''); }).join(', ') : (j.phone || '');
  box(M, 280, cw, 92, 1.2);
  t('CUSTOMER', M + 10, 295, 8, bold, G);
  t(name, M + 10, 313, 13, bold);
  t(j.businessName, M + 10, 330, 10);
  t(phone, M + 10, j.businessName ? 346 : 330, 10);
  box(M + cw + 12, 280, cw, 92, 1.2);
  t('DELIVER TO', M + cw + 22, 295, 8, bold, G);
  t(j.address, M + cw + 22, 313, 13, bold);
  t(j.city, M + cw + 22, 330, 10);

  // Where to dump it: drawn big, the driver reads it in the truck.
  box(M, 386, W - M * 2, 70, 2, L);
  t('WHERE TO DUMP IT', M + 12, 402, 8, bold, G);
  wrap(j.dumpSpot || '', 15, W - M * 2 - 24).slice(0, 2).forEach(function(l, i){ t(l, M + 12, 424 + i * 19, 15, bold); });

  // Notes.
  t('NOTES', M, 478, 9, bold);
  line(M + 40, 475, W - M);
  var notes = [];
  String(j.notes || '').split(/\r?\n/).forEach(function(p){ notes = notes.concat(wrap(p, 11, W - M * 2)); });
  for(var n = 0; n < 5; n++){
    if(notes[n]) t(notes[n], M, 498 + n * 20, 11);
    else line(M, 502 + n * 20, W - M);
  }

  // Driver fills in: CARR ticket, times, sign-off.
  t('ON THE DAY', M, 610, 9, bold);
  line(M + 72, 607, W - M);
  var cols = [['CARR ticket #', 150], ['Loaded at', 100], ['Dumped at', 100], ['Back in yard', 100]];
  var x = M;
  cols.forEach(function(c){ t(c[0], x, 628, 9, font, G); line(x, 652, x + c[1]); x += c[1] + 16; });
  box(M, 670, W - M * 2, 70, 2);
  var cbs = ['Dumped where asked', 'Customer was home', 'Driveway left clean'];
  var cx = M + 12;
  cbs.forEach(function(c){ box(cx, 682, 11, 11, 1.5); t(c, cx + 17, 692, 10.5); cx += font.widthOfTextAtSize(c, 10.5) + 44; });
  t('Driver', M + 12, 712, 9, font, G); line(M + 12, 730, M + 200);
  t('Signature', M + 220, 712, 9, font, G); line(M + 220, 730, W - M - 12);
  t('Printed ' + new Date().toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), M, 758, 8, font, G);
}
window.printMaterialDelivery = printMaterialDelivery;

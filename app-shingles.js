// Shingles calculator (Jake, 2026-12-09).
//
// A roofer calls with a bundle count; shingles are sold by weight at the dump, so
// the 14 yard quote depends on how heavy the roof is. This pop-up, opened from the
// Pricing page, turns bundles into tonnes and then into the dump lines:
//
//   bundles (or squares x 3) x layers x lb per bundle  -> pounds -> tonnes
//   dump subtotal = tonnes x the town's dump fee per tonne (never under 1 tonne:
//                   the first tonne is in every 14 yard price)
//   tariff        = 15% of that subtotal (dumpTariff)
//   all-in        = (14 yard price + dump subtotal + tariff) + HST
//
// The numbers started on the website's Roofing bins mockup (Jeff, 2026-10-20: "we go
// by bundles", "average weight of a bundle is 80 pounds", "our truck can pick up
// 7 tonnes"). 3 bundles to a square and the 7 tonnes are still his to confirm.
//
// It reads prices and writes nothing.
//
// Depends on app.js: pvAllRows, _pvSel, pvPick, pvBookThis, closeM, openM, escHtml,
// _afterStartup. On furniture-pricing.js: dumpTariff, DUMP_TARIFF_RATE, HST_RATE.
(function(){
  'use strict';

  var LB_PER_TONNE = 2204.6;
  var BUNDLES_PER_SQUARE = 3;
  var TRUCK_TONNES = 7;
  var INCLUDED_TONNES = 1;
  var SIZE = '14 yard';
  var ID = 'shingle-calc-modal';

  var S = { unit:'b', layers:1 };

  function money(v){ return '$' + v.toFixed(2); }
  function num(id){
    var x = parseFloat(document.getElementById(id).value);
    return isFinite(x) && x > 0 ? x : 0;
  }

  // The whole sum, in one place. count is bundles or squares, per `unit`.
  function work(count, unit, layers, lbPerBundle, base, rate){
    var bundles = count * (unit === 's' ? BUNDLES_PER_SQUARE : 1) * layers;
    var lb = bundles * lbPerBundle;
    var tonnes = lb / LB_PER_TONNE;
    var billed = Math.max(tonnes, INCLUDED_TONNES);
    var dump = billed * rate;
    var tariff = dumpTariff(dump);
    var hst = (base + dump + tariff) * HST_RATE;
    var stdDump = INCLUDED_TONNES * rate;
    var standard = (base + stdDump + dumpTariff(stdDump)) * (1 + HST_RATE);
    var total = base + dump + tariff + hst;
    return { bundles:bundles, lb:lb, tonnes:tonnes, billed:billed, dump:dump, tariff:tariff,
             hst:hst, total:total, standard:standard, extra:total - standard,
             loads: tonnes > TRUCK_TONNES ? Math.ceil(tonnes / TRUCK_TONNES) : 1 };
  }

  function rows(){ return pvAllRows(); }
  function rowFor(town){
    var r = rows().find(function(x){ return x.town === town; });
    if(!r) throw new Error('Shingles calculator: no price row for ' + town);
    return r;
  }

  function modal(){
    var m = document.getElementById(ID);
    if(m) return m;
    m = document.createElement('div');
    m.id = ID;
    m.className = 'modal-overlay';
    m.onclick = function(e){ if(e.target === m) closeM(ID); };
    var lab = 'display:block;font-size:12px;font-weight:700;color:var(--muted);margin:14px 0 6px';
    var inp = 'width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border-strong);color:var(--text);'
            + 'padding:10px 12px;border-radius:8px;font-size:15px;font-family:inherit';
    m.innerHTML = '<div class="modal" style="width:780px;padding:22px 24px">'
      + '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px">'
        + '<div class="modal-title" style="font-size:22px">Shingles calculator</div>'
        + '<button class="btn btn-ghost btn-sm" onclick="closeM(\'' + ID + '\')">✕</button>'
      + '</div>'
      + '<div style="font-size:13px;color:var(--muted);margin-bottom:4px">With shingles it is all about weight. Count the bundles and this works out the tonnes and the dump cost.</div>'
      + '<div style="display:flex;flex-wrap:wrap;gap:24px">'
        + '<div style="flex:1 1 300px;min-width:0">'
          + '<label for="shc-town" style="' + lab + '">Town</label>'
          + '<select id="shc-town" style="' + inp + '" onchange="ShingleCalc.update()"></select>'
          + '<div style="' + lab + '">How do they count it?</div>'
          + '<div style="display:flex;gap:8px">'
            + '<button type="button" class="filter-chip" data-shc-unit="b" onclick="ShingleCalc.unit(\'b\')">Bundles</button>'
            + '<button type="button" class="filter-chip" data-shc-unit="s" onclick="ShingleCalc.unit(\'s\')">Squares</button>'
          + '</div>'
          + '<div style="display:flex;gap:12px">'
            + '<div style="flex:1"><label for="shc-n" id="shc-n-lab" style="' + lab + '">Bundles</label>'
              + '<input id="shc-n" type="number" min="0" step="1" inputmode="numeric" value="75" style="' + inp + '" oninput="ShingleCalc.update()"></div>'
            + '<div style="flex:1"><label for="shc-lb" style="' + lab + '">Weight of a bundle (lb)</label>'
              + '<input id="shc-lb" type="number" min="1" step="1" inputmode="numeric" value="80" style="' + inp + '" oninput="ShingleCalc.update()"></div>'
          + '</div>'
          + '<div style="' + lab + '">Layers coming off</div>'
          + '<div style="display:flex;gap:8px;flex-wrap:wrap">'
            + '<button type="button" class="filter-chip" data-shc-layers="1" onclick="ShingleCalc.layers(1)">One layer</button>'
            + '<button type="button" class="filter-chip" data-shc-layers="2" onclick="ShingleCalc.layers(2)">Two layers (double-shingled)</button>'
          + '</div>'
          + '<div class="pv-rail-note" style="margin-top:14px">80 lb is an average bundle. Heavier shingles weigh more, so change it if they know theirs. '
            + BUNDLES_PER_SQUARE + ' bundles to a square and the ' + TRUCK_TONNES + ' tonne truck limit are Jeff’s numbers, still to be confirmed.</div>'
        + '</div>'
        + '<div id="shc-out" style="flex:1 1 320px;min-width:0" aria-live="polite"></div>'
      + '</div></div>';
    document.body.appendChild(m);
    return m;
  }

  function line(label, value){
    return '<div class="pv-rail-line"><span class="lbl">' + label + '</span><span class="val">' + value + '</span></div>';
  }

  function update(){
    var m = modal();
    m.querySelectorAll('[data-shc-unit]').forEach(function(b){ b.classList.toggle('active', b.getAttribute('data-shc-unit') === S.unit); });
    m.querySelectorAll('[data-shc-layers]').forEach(function(b){ b.classList.toggle('active', +b.getAttribute('data-shc-layers') === S.layers); });
    document.getElementById('shc-n-lab').textContent = S.unit === 's' ? 'Squares' : 'Bundles';

    var out = document.getElementById('shc-out');
    var town = document.getElementById('shc-town').value;
    var r = rowFor(town);
    var base = parseFloat(r.bins[SIZE]) || 0, rate = r.tonne;
    if(!(base > 0) || !(rate > 0)){
      out.innerHTML = '<div class="pv-rail-note" style="font-size:13px;margin-top:14px">No 14 yard price or dump fee is set for '
        + escHtml(town) + ' yet. Open <b>Edit Our Prices</b> to add them.</div>';
      return;
    }
    var count = num('shc-n'), lbPer = num('shc-lb');
    if(!count || !lbPer){
      out.innerHTML = '<div class="pv-rail-note" style="font-size:13px;margin-top:14px">Enter the roof to see the weight and the price.</div>';
      return;
    }
    var w = work(count, S.unit, S.layers, lbPer, base, rate);
    var pct = w.tonnes / TRUCK_TONNES * 100;
    var over = w.loads > 1;
    var html = '<div class="pv-rail-h" style="margin-top:14px">Coming off the roof</div>'
      + '<div style="font-family:\'Bebas Neue\',Impact,sans-serif;font-size:34px;line-height:1.05;letter-spacing:.5px">'
        + Math.round(w.lb).toLocaleString('en-CA') + ' lb'
        + ' <span style="font-size:18px;color:var(--muted)">' + w.tonnes.toFixed(2) + ' tonnes</span></div>'
      + '<div style="margin:10px 0 4px;height:10px;border-radius:999px;background:var(--surface2);overflow:hidden">'
        + '<div style="height:100%;width:' + Math.min(pct, 100) + '%;background:' + (over ? 'var(--bad)' : 'var(--accent)') + '"></div></div>'
      + '<div style="font-size:12.5px;font-weight:700;color:' + (over ? 'var(--bad)' : 'var(--text)') + '">'
        + (over ? 'Over the ' + TRUCK_TONNES + ' tonnes the truck lifts: about ' + w.loads + ' loads'
                : Math.round(pct) + '% of the ' + TRUCK_TONNES + ' tonnes the truck lifts: one 14 yard bin') + '</div>';

    html += '<div style="margin-top:14px">'
      + line('14 yard bin · ' + escHtml(town), money(base))
      + line('+ Dump fee (' + w.billed.toFixed(2) + ' t × $' + rate + ')', money(w.dump))
      + line('+ Dump tariff (' + (DUMP_TARIFF_RATE * 100) + '% of dump fee)', money(w.tariff))
      + line('+ HST (' + (HST_RATE * 100) + '%)', money(w.hst))
      + '</div>'
      + '<div class="pv-rail-total"><div class="lbl">All-in with this roof</div><div class="val">' + money(w.total) + '</div></div>'
      + '<div class="pv-rail-note" style="font-size:12.5px">'
        + (w.extra > 0.005
            ? 'The standard 14 yard quote is ' + money(w.standard) + ' with one tonne in it. This roof adds <b>' + money(w.extra) + '</b>, tax in, for the weight over that tonne.'
            : 'Under one tonne, so this is the standard 14 yard quote: the first tonne is already in the price.')
      + '</div>';
    if(over) html += '<div class="pv-rail-note" style="font-size:12.5px;color:var(--bad)">This total has ONE bin in it. The roof needs about '
      + w.loads + ' loads, and each swap is another bin price on top.</div>';
    html += '<div class="pv-script"><span class="lbl">Read to customer</span>"For about ' + Math.round(w.bundles).toLocaleString('en-CA')
      + ' bundles that is roughly ' + w.tonnes.toFixed(1) + ' tonnes. The 14-yard bin in ' + escHtml(town) + ' comes to about <b>' + money(w.total)
      + '</b> all-in, with the dump weight, the ' + (DUMP_TARIFF_RATE * 100) + '% dump tariff and tax included. The dump bills on the real weight, so the final number can move a little."</div>'
      + '<div class="pv-rail-actions"><button class="btn btn-primary" onclick="ShingleCalc.book()">🚛 Book this bin</button></div>';
    out.innerHTML = html;
  }

  function open(){
    if(!_afterStartup(open, arguments)) return;
    var list = rows();
    if(!list.length) throw new Error('Shingles calculator: no price areas loaded');
    modal();
    var sel = document.getElementById('shc-town');
    var want = (_pvSel && _pvSel.town) || list[0].town;
    sel.innerHTML = list.map(function(r){
      return '<option value="' + escHtml(r.town) + '"' + (r.town === want ? ' selected' : '') + '>' + escHtml(r.town) + '</option>';
    }).join('');
    update();
    openM(ID);
  }

  // Straight into a new 14 yard booking for this town, the same door the Quote Builder uses.
  function book(){
    var r = rowFor(document.getElementById('shc-town').value);
    closeM(ID);
    pvPick(r.area, r.town, SIZE);
    pvBookThis();
  }

  window.ShingleCalc = {
    update: update,
    unit: function(u){ S.unit = u; update(); },
    layers: function(n){ S.layers = n; update(); },
    book: book,
    work: work
  };
  window.openShingleCalc = open;
})();

/* The booking form in the Dashboard's look (Jake, mockup 1 "Same as home" approved 2026-12-31).
   Every kind of job is ONE reused form (#job-modal) that app.js fills, shows and hides by id,
   so this dresses it once: real pieces are MOVED, never rebuilt, and nothing app.js reads is
   taken away. After that sync() only says again what the form already holds: the title, the
   sentence in the green card, which size is picked and which bin.
   The picked bin sits in the green card; its button opens the board (app-bin-board.js).
   Looks are in app-job-look.css under .jl. Phone mode keeps its own look. */
(function(){
  if(window.JJPhoneMode) return;
  var M = document.getElementById('job-modal');
  function $(s){ var e = M.querySelector(s); if(!e) throw new Error('app-job-look.js: ' + s + ' is missing from the booking form'); return e; }
  function val(id){ return document.getElementById(id).value; }
  function el(html){ var t = document.createElement('template'); t.innerHTML = html; return t.content.firstElementChild; }
  function put(node, text){ if(node.textContent !== text) node.textContent = text; }
  function day(s){ return new Date(s + 'T12:00:00').toLocaleDateString('en-CA', {weekday:'short', month:'short', day:'numeric'}); }

  // Van = the Furniture Bank truck, so only furniture gets it. A quote visit is a pickup truck.
  var PIC = {'Junk Removal':'trucks/l7', 'Junk Quote':'mascots/truck-r', 'Furniture Pickup':'trucks/van', 'Furniture Delivery':'trucks/van',
             'Extra Jobs':'trucks/l7', 'Material Delivery':'trucks/l7'};
  var WHAT = {'Junk Removal':'Junk removal', 'Junk Quote':'Quote visit', 'Furniture Pickup':'Furniture pickup', 'Furniture Delivery':'Furniture delivery', 'Extra Jobs':'Extra job'};

  // ── dress it, once ──
  M.classList.add('jl');
  var ttl = $('#modal-ttl'), picker = $('#f-svc-picker').parentElement, head = $('.modal-header');
  var m = new Date().getMonth(), art = m === 11 || m < 3 ? 'winter' : 'summer';      // December to March, like the town (app-town.js)
  var hero = el('<div class="hero"><div class="town">' + ['', '-2', '-3', '-3'].map(function(n, i){ return '<img alt=""' + (i % 2 ? ' class="m"' : '') + ' loading="lazy" src="assets/town/' + art + n + '.webp">'; }).join('') + '</div></div>');
  head.before(hero);
  hero.append(head, picker);
  picker.classList.add('svcs');
  var big = el('<div><div class="hero-date"></div><div class="jl-ttl"></div></div>');
  ttl.after(big);

  // the green card on a bin rental
  var sizes = $('.bsz-btn').parentElement.parentElement, block = sizes.parentElement;
  var stage = el('<div class="stage one"><div class="st-h"><div>Pick the bin</div><span class="line"></span></div></div>');
  $('#bin-extra > .job-form-subsection-label').replaceWith(stage);
  stage.appendChild(block);
  block.style.margin = '0';
  block.querySelector('label').remove();
  $('#bin-picker-arrow').parentElement.classList.add('jl-gone');
  sizes.classList.add('sizes');
  [].forEach.call(sizes.children, function(c){
    var btn = c.querySelector('.bsz-btn');
    btn.textContent = btn.dataset.sz;
    c.prepend(el('<img alt="" src="assets/bins/bin-' + parseInt(btn.dataset.sz, 10) + '.webp">'));
    c.addEventListener('click', function(e){ if(e.target !== btn) btn.click(); });     // the picture picks the size too
  });
  var mine = el('<div class="mine">' + JJBinBoard.photoHtml() + '<div><div class="yd-now"><b></b><span></span></div><button type="button"></button></div></div>');
  stage.appendChild(mine);
  mine.querySelector('button').onclick = JJBinBoard.form;

  // the green card on everything else
  var say = el('<div class="stage say" hidden><b></b><span></span><img alt=""></div>');
  $('#jf-addr-block').after(say);

  // The labels lose their emoji; the pictures do that job now. Ticks and crosses stay.
  function plain(){
    var w = document.createTreeWalker(M, NodeFilter.SHOW_TEXT), n;
    while((n = w.nextNode())){
      var t = n.data.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{23E9}-\u{23FA}]\uFE0F? ?/gu, function(c){ return /[\u2713\u2714\u2715\u2716]/.test(c) ? c : ''; });
      if(t !== n.data) n.data = t;
    }
  }

  // ── what the form holds, said again ──
  function title(svc){
    var t = ttl.textContent, s = svc ? svc.toLowerCase().replace('extra jobs', 'extra job') : 'job';
    return t === 'Edit Job' ? 'Edit ' + s : t === 'New Job' ? 'New ' + s : 'Quote to ' + s;       // the third one is "Convert Quote → New Job"
  }
  function when(d, t){ return d ? day(d) + (t ? t === 'anytime' ? ', anytime' : ' at ' + ft(t).replace(' AM', ' am').replace(' PM', ' pm') : '') : 'No date picked yet'; }
  function sync(){
    var svc = val('f-svc'), city = val('f-city').trim(), at = city ? ' in ' + city : '';
    put(big.firstChild, new Date().toLocaleDateString('en-CA', {weekday:'long', month:'long', day:'numeric'}));
    put(big.lastChild, title(svc));
    say.hidden = !PIC[svc];
    if(PIC[svc]){
      var what = svc === 'Material Delivery' ? (M.querySelector('.mat-pick .on') || {textContent:'Material'}).textContent : WHAT[svc];
      var k = /^Furniture/.test(svc) ? 'fb' : 'junk', src = 'assets/' + PIC[svc] + '.webp', img = say.querySelector('img');
      put(say.querySelector('b'), what + at);
      put(say.querySelector('span'), when(val('f-' + k + '-date'), val('f-' + k + '-time')));
      if(img.getAttribute('src') !== src) img.src = src;
    }
    if(svc === 'Bin Rental') bin(at);
    M.querySelectorAll('.time-chip').forEach(function(c){ c.classList.toggle('on', val(c.parentElement.id.replace('-chips', '')) === c.dataset.t); });
    plain();
  }
  function bin(at){
    var size = val('f-bsize'), drop = val('f-bdrop'), pick = val('f-bpick'), bid = getPickedBinBid(), b = bid && binItems.find(function(x){ return x.bid === bid; });
    put(stage.querySelector('.line'), (size || 'No size yet') + at + (drop ? ', ' + day(drop) : '') + (drop && pick ? ' to ' + day(pick) : ''));
    [].forEach.call(sizes.children, function(c){
      c.classList.toggle('sel', c.querySelector('.bsz-btn').dataset.sz === size);
      var left = c.querySelector('.bsz-avail-badge');
      left.classList.toggle('low', /^([0-2] left|Fully)/.test(left.textContent));
    });
    JJBinBoard.paint(mine.querySelector('.bigbin'), b ? b.size : size || '14 yard', b ? b.color : 'green', b ? b.num : (size || 'Bin').toUpperCase());
    put(mine.querySelector('b'), b ? 'Bin ' + b.num : 'No bin number yet');
    var line = mine.querySelector('.yd-now span'), wrong = b && size && b.size !== size;
    line.classList.toggle('w', !!wrong);
    put(line, wrong ? 'That one is a ' + b.size + '. Pick a ' + size + ' bin.' : b ? (b.color === 'black' ? 'Black' : 'Green') + ', ' + b.size + '.' : 'You can pick it now or later.');
    put(mine.querySelector('button'), b ? 'Change bin number' : 'Pick a bin number');
  }

  // app.js fills the form from a dozen places. Everything it does shows up as a class, a style
  // or new rows, so one look right after any of those keeps the cards right.
  var due = false;
  function soon(){
    if(due || !M.classList.contains('open')) return;
    due = true;
    setTimeout(function(){ due = false; sync(); }, 0);
  }
  new MutationObserver(soon).observe(M, {subtree:true, childList:true, attributes:true, attributeFilter:['class', 'style', 'data-bid']});
  M.addEventListener('input', soon);
  M.addEventListener('change', soon);
  plain();
})();

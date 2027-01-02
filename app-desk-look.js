/* The Dashboard in the phone app's look (Jake, mockup approved 2026-12-14, built 2026-12-17).
   A header with the town in it (app-town.js, 2026-12-27; it was drawn hills before), the
   jump buttons as big numbers, today's bin stops done, then the three columns on a sheet
   that rides up over the town.

   It is the three-column layout (app-layout.js) dressed differently: app-layout calls
   DeskLook.on() right after it builds the columns and DeskLook.off() before it takes them
   down. Like the columns, the real pieces are MOVED, never rebuilt: every render still
   finds its box by id. Each moved piece leaves a comment where it stood and goes back
   there on off(). All the looks are in app-desk-look.css, under #view-dashboard.dk.

   Motion follows phone-motion.js: Reduce Motion is obeyed on touch screens only, so a PC
   with Windows animations off (Jake's) still sees it. */
(function(){
  var view = document.getElementById('view-dashboard');
  if (!view) throw new Error('app-desk-look.js: #view-dashboard is missing');
  var STILL = matchMedia('(prefers-reduced-motion: reduce) and (pointer: coarse)').matches;
  var SOFT = 'cubic-bezier(.2,.85,.25,1)';
  var HELLO = { '':'Morning', noon:'Afternoon', eve:'Evening' };
  var hero = null, sheet = null, moved = [], watchers = [], timer = 0, opened = false, tip = null;

  function need(sel){
    var el = view.querySelector(sel);
    if (!el) throw new Error('app-desk-look.js: ' + sel + ' is missing from the dashboard');
    return el;
  }
  function el(html){ var d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; }
  function move(node, into){
    var mark = document.createComment('dk');
    node.parentNode.insertBefore(mark, node);
    moved.push([node, mark]);
    into.appendChild(node);
  }
  function go(node, frames, ms, delay, ease){
    if (STILL || !node) return;
    node.animate(frames, { duration:ms, delay:delay || 0, easing:ease || SOFT, fill:'backwards' });
  }

  // ── the greeting ──
  function sky(){ var h = new Date().getHours(); return h < 12 ? '' : h < 18 ? 'noon' : 'eve'; }
  // Time of day and the greeting; runs every minute while the look is on.
  function paint(){
    var k = sky();
    var raw = (document.getElementById('logged-in-username').textContent || '').trim();
    var nm = raw && raw !== '—' ? ', ' + raw.split(' ')[0] : '';
    hero.querySelector('.dk-hi h1').textContent = HELLO[k] + nm;
  }

  function onScroll(){
    if (!hero || !view.classList.contains('active')) return;
    hideNames();
    // The side columns stay in view while the long jobs list scrolls by.
    view.querySelectorAll('.jjl-left,.jjl-right').forEach(function(c){ c.style.top = Math.min(84, innerHeight - c.offsetHeight - 24) + 'px'; });
  }

  // ── the opening, once, at sign-in ──
  function opening(){
    opened = true;
    go(hero.querySelector('.dk-hi'), [{opacity:0,transform:'translateY(18px)'},{opacity:1,transform:'none'}], 700, 80);
    hero.querySelectorAll('.djj-seg').forEach(function(b, i){ go(b, [{opacity:0,transform:'translateY(18px)'},{opacity:1,transform:'none'}], 600, 180 + i*70); });
    go(sheet, [{transform:'translateY(260px)'},{transform:'none'}], 950, 100);
    view.querySelectorAll('#jjl-grid .jjl-col > *').forEach(function(c, i){ go(c, [{opacity:0,transform:'translateY(46px) scale(.98)'},{opacity:1,transform:'none'}], 650, 420 + i*70); });
    // The bins land a moment after sign-in, when their data does.
    once('#dash-bin-by-size', function(){
      view.querySelectorAll('.jj-bin>.bin-pic').forEach(function(b, i){
        go(b, [{opacity:0,transform:'translateY(-170px) rotate(-3deg)',easing:'cubic-bezier(.5,0,.9,.6)'},{opacity:1,transform:'none',offset:.55},{transform:'translateY(-13px)',offset:.74},{transform:'none',offset:.9},{transform:'none'}], 950, 300 + i*130, 'ease-out');
      });
    });
  }
  // Runs fn now if the box already has its content, else the first time it gets some.
  function once(sel, fn){
    var box = need(sel);
    if (box.children.length) return fn();
    var o = new MutationObserver(function(){ if (box.children.length){ o.disconnect(); fn(); } });
    o.observe(box, { childList:true });
    watchers.push(o);
  }
  // Worded buttons and headings carry no pictures: the app writes some with an emoji in
  // front ("📅 Schedule"), so it comes off the text after every render.
  var WORDED = '#dash-needs-you button,#dash-will-call-list button,#dash-bookings-title,#jb-booked-emails';
  var EMOJI = /(\p{Extended_Pictographic}|\uFE0F|\u200D)+\s*/gu;
  function plain(){
    view.querySelectorAll(WORDED).forEach(function(b){
      var w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT), t;
      while ((t = w.nextNode())){ var v = t.nodeValue.replace(EMOJI, ''); if (v !== t.nodeValue) t.nodeValue = v; }
    });
  }
  function watch(node, opts, fn){ var o = new MutationObserver(fn); o.observe(node, opts); watchers.push(o); }

  // ── "Need a bin", the first number: the rows on the day's card that have an Assign button ──
  function needRows(){
    return [].slice.call(view.querySelectorAll('#dash-today-jobs .tjr2')).filter(function(r){ return r.querySelector('.djj-btn.assign'); });
  }
  function countNeed(){
    var n = String(needRows().length), word = dashSelectedDate() === todayStr() ? 'Need a bin today' : 'Need a bin that day';
    var num = need('#jb-need'), w = need('#jb-need-word');
    if (num.textContent !== n) num.textContent = n;
    if (w.textContent !== word) w.textContent = word;
    if (tip) hideNames();
  }
  // Pointing at it lists who; a click goes straight to the first one's bin board.
  function showNames(){
    var rows = needRows();
    if (!rows.length || tip) return;
    tip = el('<div id="dk-need-tip" role="tooltip"></div>');
    rows.slice(0, 8).forEach(function(r){
      var d = document.createElement('div'), b = document.createElement('b'), t = r.querySelector('.tjr2-time');
      b.textContent = r.querySelector('.djj-name').textContent;
      d.appendChild(b);
      if (t && t.textContent.trim()) d.appendChild(document.createTextNode(' ' + t.textContent.trim()));
      tip.appendChild(d);
    });
    if (rows.length > 8) tip.appendChild(el('<div>and ' + (rows.length - 8) + ' more</div>'));
    view.appendChild(tip);
    var at = need('#jb-need-seg').getBoundingClientRect();
    tip.style.left = at.left + 'px';
    tip.style.top = (at.bottom + 10) + 'px';
  }
  function hideNames(){ if (tip){ tip.remove(); tip = null; } }
  function assignFirst(){
    hideNames();
    var rows = needRows();
    if (rows.length) rows[0].querySelector('.djj-btn.assign').click();
    else need('#card-today-jobs').scrollIntoView({ behavior:'smooth', block:'start' });
  }
  var needSeg = need('#jb-need-seg');
  needSeg.addEventListener('mouseenter', showNames);
  needSeg.addEventListener('focus', showNames);
  needSeg.addEventListener('mouseleave', hideNames);
  needSeg.addEventListener('blur', hideNames);

  function on(){
    if (hero) return;
    hero = el('<header id="dk-hero"><div class="dk-top"><div class="dk-hi"></div></div></header>');
    sheet = el('<div id="dk-sheet"></div>');
    var hi = hero.querySelector('.dk-hi'), top = hero.querySelector('.dk-top');
    move(need('#dash-strip-date'), hi);
    hi.appendChild(document.createElement('h1'));
    move(need('#dash-strip'), top);
    move(need('.djj-jumpbar'), hero);
    move(need('#dash-day-road'), hero);
    view.insertBefore(hero, view.firstChild);
    hero.after(sheet);
    // Everything else the page has goes on the sheet.
    [].slice.call(view.children).forEach(function(n){ if (n !== hero && n !== sheet) move(n, sheet); });
    view.classList.add('dk');
    if (window.JJTown) JJTown.open(hero);
    watch(document.getElementById('logged-in-username'), { childList:true, characterData:true, subtree:true }, function(){
      paint();
      if (!opened && document.body.classList.contains('signed-in')) requestAnimationFrame(opening);
    });
    watch(view, { childList:true, characterData:true, subtree:true }, plain);
    watch(need('#dash-today-jobs'), { childList:true, subtree:true }, countNeed);
    countNeed();
    paint();
    plain();
    timer = setInterval(paint, 60000);
  }

  function off(){
    if (!hero) return;
    watchers.forEach(function(o){ o.disconnect(); }); watchers = [];
    clearInterval(timer);
    hideNames();
    if (window.JJTown) JJTown.close();
    moved.reverse().forEach(function(m){ m[1].parentNode.replaceChild(m[0], m[1]); }); moved = [];
    hero.remove(); sheet.remove();
    hero = sheet = null;
    view.classList.remove('dk');
    view.querySelectorAll('.jjl-left,.jjl-right').forEach(function(c){ c.style.top = ''; });
  }

  document.addEventListener('scroll', onScroll, { capture:true, passive:true });
  window.DeskLook = { on:on, off:off, assignFirst:assignFirst };
})();

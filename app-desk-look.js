/* The Dashboard in the phone app's look (Jake, mockup approved 2026-12-14, built 2026-12-17).
   A sunrise header that follows the time of day, the truck on the day's road, the jump
   buttons as big numbers, then the three columns on a sheet that rides up over the hills.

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
  var TRUCK_W = 132;   // the truck's width on the road, app-desk-look.css .dday-truck
  var TABS = [['Today’s jobs','card-today-jobs'],['Needs you','dash-needs-you'],['Waiting on call','card-will-call'],['Bins out','sec-binsout'],['Entered','sec-bookings']];
  var HELLO = { '':'Morning', noon:'Afternoon', eve:'Evening' };
  var hero = null, sheet = null, dock = null, moved = [], watchers = [], timer = 0, opened = false;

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

  // ── the sky ──
  function sky(){ var h = new Date().getHours(); return h < 12 ? '' : h < 18 ? 'noon' : 'eve'; }
  function tree(x, y, s, c){
    return '<path d="M'+x+' '+(y-26*s)+'l'+(8*s)+' '+(13*s)+'h'+(-4*s)+'l'+(7*s)+' '+(13*s)+'h'+(-22*s)+'l'+(7*s)+' '+(-13*s)+'h'+(-4*s)+'z" fill="'+c+'"/>';
  }
  function land(){
    var W = hero.clientWidth; if (!W) return;   // hidden: drawn again when it shows (ResizeObserver)
    var k = hero.className, eve = k === 'eve', s = W / 1454, sun = k ? [1130*s, 20, 28] : [1010*s, 96, 52];
    var far = eve ? '#1c4a30' : '#4f9a63', mid = eve ? '#133823' : '#2d7a48', pine = eve ? '#0c2818' : '#1b5c34';
    var pines = [[70,178,1.5],[108,174,2.1],[150,172,1.4],[610,170,1.3],[646,168,1.9],[1120,172,1.5],[1250,170,1.7],[1296,172,2.4],[1346,174,1.6],[1390,178,2]]
      .map(function(t){ return tree(t[0]*s, t[1], t[2], pine); }).join('');
    var svg = hero.querySelector('.land');
    svg.setAttribute('viewBox', '0 0 ' + W + ' 230');
    svg.innerHTML = '<g class="sun"><circle cx="'+sun[0]+'" cy="'+sun[1]+'" r="'+(sun[2]*1.6)+'" fill="'+(eve?'#dfeee4':'#ffd27a')+'" opacity=".25"/><circle cx="'+sun[0]+'" cy="'+sun[1]+'" r="'+sun[2]+'" fill="'+(eve?'#eef6f0':'#ffc04d')+'"/></g>'
      + '<g class="h1"><path transform="scale('+s+' 1)" d="M-60 520V150q150-70 330-30 170-84 360-14 190-70 380 2 190-62 560 24v388z" fill="'+far+'"/></g>'
      + '<g class="h2"><path transform="scale('+s+' 1)" d="M-60 520V186q260-70 520-22 280-52 540 6 240-44 520 8v342z" fill="'+mid+'"/>'+pines+'</g>';
  }
  // Time of day and the greeting; runs every minute while the look is on.
  function paint(){
    var k = sky();
    if (hero.className !== k){ hero.className = k; land(); }
    var raw = (document.getElementById('logged-in-username').textContent || '').trim();
    var nm = raw && raw !== '—' ? ', ' + raw.split(' ')[0] : '';
    hero.querySelector('.dk-hi h1').textContent = HELLO[k] + nm;
  }

  // ── the road: a pin per bin stop, the truck stands on the last one done ──
  function road(){
    var track = view.querySelector('#dash-day-road .dday-track');
    if (!track) return;
    var total = +track.getAttribute('aria-valuemax'), done = +track.getAttribute('aria-valuenow'), pct = done / total * 100;
    for (var i = 1; i <= total; i++){
      var pin = el('<span class="dday-stop' + (i <= done ? ' ok' : '') + '"></span>');
      pin.style.left = (i / total * 100) + '%';
      track.appendChild(pin);
    }
    var truck = track.querySelector('.dday-truck');
    truck.dataset.left = truck.style.left;   // the road's own place for it, put back by off()
    truck.style.left = 'calc(' + pct + '% - ' + (TRUCK_W * pct / 100) + 'px)';
    return truck;
  }

  // ── the phone's tab bar, once the big numbers have scrolled away ──
  function light(id){
    var b = dock.querySelector('[data-target="' + id + '"]'), bar = dock.querySelector('i');
    dock.querySelectorAll('button').forEach(function(x){ x.classList.toggle('on', x === b); });
    bar.style.width = b.offsetWidth + 'px';
    bar.style.transform = 'translateX(' + b.offsetLeft + 'px)';
  }
  function onScroll(){
    if (!hero || !view.classList.contains('active')) return;
    dock.classList.toggle('on', hero.getBoundingClientRect().bottom < 60);
    var cur = TABS[0][1];
    TABS.forEach(function(t){ var s = document.getElementById(t[1]); if (s && s.getBoundingClientRect().top <= 120) cur = t[1]; });
    if (dock.classList.contains('on')) light(cur);
    // The side columns stay in view while the long jobs list scrolls by.
    view.querySelectorAll('.jjl-left,.jjl-right').forEach(function(c){ c.style.top = Math.min(84, innerHeight - c.offsetHeight - 24) + 'px'; });
  }

  // ── the opening, once, at sign-in ──
  function opening(){
    opened = true;
    land();
    go(hero.querySelector('.sun'), [{transform:'translateY(190px)'},{transform:'none'}], 1700);
    go(hero.querySelector('.h1'), [{transform:'translateY(120px)'},{transform:'none'}], 1100);
    go(hero.querySelector('.h2'), [{transform:'translateY(170px)'},{transform:'none'}], 1100, 90);
    go(hero.querySelector('.dk-hi'), [{opacity:0,transform:'translateY(18px)'},{opacity:1,transform:'none'}], 700, 80);
    hero.querySelectorAll('.djj-seg').forEach(function(b, i){ go(b, [{opacity:0,transform:'translateY(18px)'},{opacity:1,transform:'none'}], 600, 180 + i*70); });
    go(sheet, [{transform:'translateY(260px)'},{transform:'none'}], 950, 100);
    view.querySelectorAll('#jjl-grid .jjl-col > *').forEach(function(c, i){ go(c, [{opacity:0,transform:'translateY(46px) scale(.98)'},{opacity:1,transform:'none'}], 650, 420 + i*70); });
    // The road and the bins land a moment after sign-in, when their data does.
    once('#dash-day-road', function(){
      var t = view.querySelector('#dash-day-road .dday-truck');
      if (t) go(t, [{transform:'translateX(-' + (t.offsetLeft + 260) + 'px)'},{transform:'translateX(10px) rotate(1.6deg)',offset:.87},{transform:'none'}], 2000, 250, 'cubic-bezier(.25,.5,.25,1)');
    });
    once('#dash-bin-by-size', function(){
      view.querySelectorAll('.jj-bin>img').forEach(function(b, i){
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

  function on(){
    if (hero) return;
    hero = el('<header id="dk-hero"><svg class="land" viewBox="0 0 1454 230" preserveAspectRatio="xMidYMax slice" aria-hidden="true"></svg><div class="near"></div><div class="dk-top"><div class="dk-hi"></div></div></header>');
    sheet = el('<div id="dk-sheet"></div>');
    dock = el('<nav id="dk-dock" aria-label="Jump to"><i></i>' + TABS.map(function(t){ return '<button type="button" data-target="' + t[1] + '">' + t[0] + '</button>'; }).join('') + '</nav>');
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
    view.appendChild(dock);
    view.classList.add('dk');
    dock.addEventListener('click', function(e){
      var b = e.target.closest('button'); if (!b) return;
      light(b.dataset.target);
      jumpTo(b.dataset.target);
    });
    var ro = new ResizeObserver(land); ro.observe(hero); watchers.push(ro);
    watch(need('#dash-day-road'), { childList:true }, road);
    watch(document.getElementById('logged-in-username'), { childList:true, characterData:true, subtree:true }, function(){
      paint();
      if (!opened && document.body.classList.contains('signed-in')) requestAnimationFrame(opening);
    });
    watch(view, { childList:true, characterData:true, subtree:true }, plain);
    road();
    paint();
    plain();
    timer = setInterval(paint, 60000);
  }

  function off(){
    if (!hero) return;
    watchers.forEach(function(o){ o.disconnect(); }); watchers = [];
    clearInterval(timer);
    moved.reverse().forEach(function(m){ m[1].parentNode.replaceChild(m[0], m[1]); }); moved = [];
    hero.remove(); sheet.remove(); dock.remove();
    hero = sheet = dock = null;
    view.classList.remove('dk');
    view.querySelectorAll('#dash-day-road .dday-stop').forEach(function(p){ p.remove(); });
    view.querySelectorAll('#dash-day-road .dday-truck[data-left]').forEach(function(t){ t.style.left = t.dataset.left; });
    view.querySelectorAll('.jjl-left,.jjl-right').forEach(function(c){ c.style.top = ''; });
  }

  document.addEventListener('scroll', onScroll, { capture:true, passive:true });
  window.DeskLook = { on:on, off:off };
})();

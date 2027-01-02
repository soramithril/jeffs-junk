// ── MOTION FOR THE PHONE APP (Jake, 2026-12-13) ─────────────────────────────
// Every animation in jeff.html and its pricing screen (pq-phone.js) lives here. Plain
// browser animation, no library. The dashboard has its own layer (app-motion.js).
//
// The app redraws its whole screen whenever data lands, which would wipe an animation
// half way through. So an animation is remembered by what it plays on (a function that
// finds the element) and when it started, and resume(), called after every redraw, picks
// it up on the new element at the moment it had reached.
//
// The few moments that need the screen to stay put (a door being stamped, a booking)
// call hold() first: the app skips its redraws until release(). A tap
// during one of those skips to the end of it, so nobody waits on an animation.
//
// A phone with Reduce Motion turned on gets none of it. A computer always plays it:
// Windows' "animation effects" switch is off on the office PC and means something else.
(function(){
  'use strict';

  var off = matchMedia('(prefers-reduced-motion: reduce) and (pointer: coarse)').matches;

  // A spring as a linear() curve. Phones before iOS 17.2 cannot read one and would throw,
  // so they get an ordinary ease-out.
  var springs = CSS.supports('animation-timing-function', 'linear(0,1)');
  function spring(z, w){
    if(!springs) return 'cubic-bezier(.2,.8,.2,1)';
    var p = [], d = w * Math.sqrt(1 - z*z);
    for(var i = 0; i <= 40; i++){ var t = i/40; p.push((1 - Math.exp(-z*w*t) * (Math.cos(d*t) + z*w/d*Math.sin(d*t))).toFixed(4)); }
    p[40] = 1;
    return 'linear(' + p.join(',') + ')';
  }
  var POP = spring(.42, 15), SOFT = spring(.72, 9), OUT = 'cubic-bezier(.2,.8,.2,1)', IN = 'cubic-bezier(.6,0,.9,.4)', SWAY = 'ease-in-out';
  var NONE = { transform:'none' };

  function $(s){ return document.querySelector(s); }
  function $$(s){ return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function at(sel, i){ return function(){ return $$(sel)[i] || null; }; }
  function glass(){ return $('.glass'); }
  function fx(){ return $('#fx'); }
  function box(el){ var g = glass().getBoundingClientRect(), r = el.getBoundingClientRect(); return { x:r.left-g.left, y:r.top-g.top, w:r.width, h:r.height }; }
  function px(b, radius){ return { left:b.x+'px', top:b.y+'px', width:b.w+'px', height:b.h+'px', borderRadius:radius }; }
  function mascot(name){ return 'assets/mascots/' + name + '.webp'; }
  function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

  // ── the engine ──
  var live = {};          // key -> the animation playing under it
  var waits = [];         // ends of every wait, so a tap can finish them all at once
  var holds = 0, skipping = false, missed = false, redraw = null;

  function wait(ms){
    if(off || skipping) return Promise.resolve();
    return new Promise(function(done){
      var id, end = function(){ clearTimeout(id); waits.splice(waits.indexOf(end), 1); done(); };
      waits.push(end);
      id = setTimeout(end, ms);
    });
  }
  function start(a){
    var el = a.find();
    if(!el || el === a.el) return;
    a.el = el;
    a.run = el.animate(a.frames, { duration:a.ms, delay:a.delay, easing:a.ease, fill:a.fill, iterations:a.times, direction:a.times > 1 ? 'alternate' : 'normal' });
    a.run.currentTime = performance.now() - a.t0;
  }
  // Play frames on whatever `target` finds. o: delay, ease, fill, times.
  function play(key, target, frames, ms, o){
    o = o || {};
    stop(key);
    if(off || skipping) return Promise.resolve();
    var a = { find:typeof target === 'function' ? target : function(){ return target; }, frames:frames, ms:ms,
              delay:o.delay||0, ease:o.ease||OUT, fill:o.fill||'backwards', times:o.times||1, t0:performance.now() };
    live[key] = a;
    start(a);
    return wait(a.delay + a.ms * a.times).then(function(){ if(live[key] === a && a.fill === 'backwards') delete live[key]; });
  }
  function stop(key){ var a = live[key]; if(a && a.run) a.run.cancel(); delete live[key]; }
  function stopAll(prefix){ Object.keys(live).forEach(function(k){ if(k.indexOf(prefix) === 0) stop(k); }); }
  // A number running up (or down) to its value. The redraw writes the real value; this
  // writes the running one over it, straight away, so it never flashes.
  function count(key, find, from, to, ms, delay){
    stop(key);
    if(off || skipping || from === to) return;
    var a = { t0:performance.now() + (delay||0), find:find, to:to, tick:function(){
      var p = Math.min(1, Math.max(0, (performance.now() - a.t0) / ms)), el = find();
      if(el) el.textContent = Math.round(from + (a.to - from) * (1 - Math.pow(1 - p, 3))).toLocaleString();
      if(p === 1) delete live[key];
    } };
    live[key] = a;
    (function step(){ if(live[key] !== a) return; a.tick(); requestAnimationFrame(step); })();
  }
  function resume(){
    Object.keys(live).forEach(function(k){
      var a = live[k], el;
      if(!a.tick){ start(a); return; }
      // The redraw just wrote the real number: that is what it counts to.
      el = a.find();
      if(el) a.to = parseInt(el.textContent.replace(/,/g, ''), 10);
      if(isNaN(a.to)) stop(k); else a.tick();
    });
  }

  function hold(){ holds++; }
  function release(){
    if(--holds) return;
    skipping = false;
    if(missed){ missed = false; redraw(); }
  }
  // The app asks before every redraw.
  function holding(){ if(holds) missed = true; return holds > 0; }
  // Finish a held moment now.
  function skip(){
    skipping = true;
    Object.keys(live).forEach(stop);
    waits.slice().forEach(function(end){ end(); });
    fx().innerHTML = '';
  }

  function rise(key, find, delay, y){
    return play(key, find, [{ opacity:0, transform:'translateY('+(y||50)+'px) scale(.97)' }, { opacity:1, transform:'none' }], 560, { delay:delay, ease:SOFT });
  }
  function put(html){ var d = document.createElement('div'); d.innerHTML = html; var el = d.firstElementChild; fx().appendChild(el); return el; }
  var serial = 0;
  function fling(el, frames, ms){ play('bit' + (++serial), el, frames, ms).then(function(){ el.remove(); }); }
  function confetti(x, y, n){
    if(off || skipping) return;
    var colours = ['#30d158', '#ffffff', '#ff9f0a', '#b9f3cd'];
    for(var i = 0; i < n; i++){
      var a = -Math.PI * Math.random(), v = 130 + Math.random()*230, dx = Math.cos(a)*v, dy = Math.sin(a)*v, w = 7 + Math.random()*7;
      fling(put('<div style="left:'+x+'px;top:'+y+'px;width:'+w+'px;height:'+w*1.5+'px;border-radius:2px;background:'+colours[i%4]+'"></div>'), [
        { transform:'none', easing:'cubic-bezier(.1,.7,.4,1)' },
        { transform:'translate('+dx+'px,'+dy+'px) rotate('+300*Math.random()+'deg)', offset:.4, easing:'cubic-bezier(.5,0,.9,.6)' },
        { transform:'translate('+dx*1.35+'px,'+(dy+800)+'px) rotate('+(900*Math.random()-400)+'deg)' }], 1700 + Math.random()*500);
    }
  }
  function dust(x, y){
    if(off || skipping) return;
    for(var i = 0; i < 14; i++){
      var a = Math.PI * i/13, r = 70 + Math.random()*60, s = 16 + Math.random()*20;
      fling(put('<div style="left:'+(x-s/2)+'px;top:'+(y-s/2)+'px;width:'+s+'px;height:'+s+'px;border-radius:50%;background:#e9efe9"></div>'),
        [{ opacity:.9, transform:'scale(.4)' }, { opacity:0, transform:'translate('+Math.cos(a)*r+'px,'+(-Math.sin(a)*r*.45)+'px) scale(1.5)' }], 620);
    }
  }

  // ── pictures the screens draw ──
  function tree(x, y, s, c){ return '<path d="M'+x+' '+(y-26*s)+'l'+8*s+' '+13*s+'h'+(-4*s)+'l'+7*s+' '+13*s+'h'+(-22*s)+'l'+7*s+' '+(-13*s)+'h'+(-4*s)+'z" fill="'+c+'"/>'; }
  // The hills along the bottom of the home header. sky: '' (morning), 'noon' or 'eve'.
  function scene(sky){
    var eve = sky === 'eve', sun = sky ? [334,28,20] : [292,44,29];
    var far = eve?'#1c4a30':'#4f9a63', mid = eve?'#133823':'#2d7a48', near = eve?'#091a10':'#123d24', pine = eve?'#0c2818':'#1b5c34';
    return '<div class="scene" aria-hidden="true"><svg viewBox="0 0 390 138" preserveAspectRatio="xMidYMax slice">'+
      '<g class="sun"><circle cx="'+sun[0]+'" cy="'+sun[1]+'" r="'+sun[2]*1.6+'" fill="'+(eve?'#dfeee4':'#ffd27a')+'" opacity=".25"/><circle cx="'+sun[0]+'" cy="'+sun[1]+'" r="'+sun[2]+'" fill="'+(eve?'#eef6f0':'#ffc04d')+'"/></g>'+
      '<path class="h1" d="M-40 240V80q80-46 142-20 62-46 128-8 70-34 220 20v168z" fill="'+far+'"/>'+
      '<g class="h2"><path d="M-40 240V100q104-40 188-12 96-34 302 8v144z" fill="'+mid+'"/>'+
        [[30,94,.9],[52,92,1.2],[78,90,.8],[328,90,1],[350,92,1.3],[374,92,.9]].map(function(t){ return tree(t[0],t[1],t[2],pine); }).join('')+'</g>'+
      '<g class="h3"><path d="M-40 240V117q220-13 470 0v123z" fill="'+near+'"/><path d="M-40 129q235-11 470 0" fill="none" stroke="#f4c45a" stroke-width="2" stroke-dasharray="12 11"/></g>'+
      '</svg><img class="trk" src="'+mascot('truck-r')+'" alt="" decoding="sync"></div>';
  }
  // A road with the little truck part of the way along. done / goal, with a pin per stop
  // when pins is true.
  function road(done, goal, pins){
    var where = function(i){ return 'calc(33px + (100% - 66px) * '+(Math.min(i, goal)/goal).toFixed(4)+')'; }, dots = '';
    if(pins) for(var i = 1; i <= goal; i++) dots += '<u'+(i <= done ? ' class="ok"' : '')+' style="left:'+where(i)+'"></u>';
    return '<div class="road" role="progressbar" aria-valuemin="0" aria-valuemax="'+goal+'" aria-valuenow="'+Math.min(done, goal)+'">'+dots+'<img src="'+mascot('truck-r')+'" alt="" decoding="sync" style="left:'+where(done)+'"></div>';
  }
  // Drive it to where it stands now: from `was` stops done, or in from off the road.
  function drive(sel, was, done, goal, delay){
    var el = $(sel);
    if(!el || (was !== null && was === done)) return;
    var span = el.clientWidth - 66, to = Math.min(done, goal)/goal, d = was === null ? 33 + span*to + 50 : span * (to - Math.min(was, goal)/goal);
    play('road', function(){ return $(sel + ' img'); }, [{ transform:'translateX('+(-d)+'px)' }, { transform:'translateX(5px) rotate(2deg)', offset:.87 }, NONE], was === null ? 1300 : 900, { delay:delay||0, ease:'cubic-bezier(.3,.2,.2,1)' });
  }

  // ── 0. the gang ── the first thing on the screen when the app opens fresh (Jake, 2026-12-31).
  // The little guys hop in one after another, the truck pulls up in front, and the day comes
  // up behind them. About two seconds, while the day loads; a tap ends it.
  // name, left %, bottom %, width %: back row first, the truck last and in front.
  var GANG = [['sticker',5,65,25],['gauge',37,67,26],['computer',68,65,25],['envelope-wave',1,49,32],['toolbox',37,51,27],['junk',69,49,28],['bin',0,35,42],['couch',58,35,40],['truck-r',18,24,64]];
  var covered = false, FRESH = 3600000;           // an hour away counts as opening it again
  function stampOpen(){ try { sessionStorage.setItem('jjGang', Date.now()); } catch(e){} }
  // Not again when the app was only reloaded, or a quote visit handed back to it.
  function openedLately(){ try { return Date.now() - Number(sessionStorage.getItem('jjGang')) < FRESH; } catch(e){ return false; } }
  // The promise ends when the app is in view.
  function gang(){
    if(off || covered) return Promise.resolve();
    covered = true;
    var el = document.createElement('div');
    el.className = 'pm-gang';
    el.innerHTML = '<div>' + GANG.map(function(g){ return '<img src="'+mascot(g[0])+'" alt="" style="left:'+g[1]+'%;bottom:'+g[2]+'%;width:'+g[3]+'%">'; }).join('') + '</div><b>Jeff\'s Junk</b>';
    glass().appendChild(el);
    var guys = Array.prototype.slice.call(el.querySelectorAll('img')), truck = guys[guys.length-1];
    return new Promise(function(done){
      var timer;
      function end(){
        if(!covered) return;
        clearTimeout(timer);
        covered = false;
        stampOpen();
        redraw();
        el.style.pointerEvents = 'none';
        el.animate([{ opacity:1, transform:'none' }, { opacity:0, transform:'scale(1.12)' }], { duration:300, easing:'ease-in', fill:'both' });
        setTimeout(function(){ el.remove(); }, 300);
        done();
      }
      el.addEventListener('click', function(e){ e.stopPropagation(); end(); });
      // On a weak signal the pictures may not be here: the app doesn't wait for them.
      timer = setTimeout(end, 1500);
      Promise.all(guys.map(function(i){ return i.decode(); })).then(function(){
        if(!covered) return;
        clearTimeout(timer);
        guys.forEach(function(i, n){
          i.style.opacity = 1;
          if(i === truck){
            i.animate([{ transform:'translateX(-150%)' }, { transform:'translateX(5%) rotate(2deg)', offset:.75 }, NONE], { duration:620, delay:430, easing:'ease-out', fill:'backwards' });
          } else {
            i.animate([{ transform:'translateY(100vh)' }, { transform:'translateY(-24px) scale(.95,1.07)', offset:.6 }, { transform:'translateY(0) scale(1.09,.91)', offset:.8 }, NONE], { duration:560, delay:n*70, easing:'cubic-bezier(.2,.7,.3,1)', fill:'backwards' });
          }
          i.animate([NONE, { transform:'rotate('+(n%2 ? 4 : -4)+'deg) translateY(-9px)' }, NONE], { duration:420, delay:1120 + n%3*50 });
        });
        timer = setTimeout(end, 1700);
      }, function(e){ console.error('opening pictures:', e); });
    });
  }
  // Opening the page. Coming back after an hour away is reopen().
  function opening(){ return openedLately() ? Promise.resolve() : gang(); }

  // ── 1. opening the app ──
  var opened = 0, shown = {}, nums = {}, tiles = null;
  function firstTime(key, sel){
    if(shown[key] || !$(sel)) return;
    shown[key] = true;
    var base = Math.max(0, 420 - (performance.now() - opened));
    $$(sel).forEach(function(_, i){ rise('in-'+key+i, at(sel, i), base + i*90); });
  }
  // Called after every redraw of the home screen. Each part comes up once, when its data
  // is in, so nothing ever waits for the sunrise to finish.
  function home(now){
    if(covered) return;                            // the sunrise waits for the gang to leave
    if(!opened){
      opened = performance.now();
      play('sun', at('.scene .sun', 0), [{ transform:'translateY(96px)' }, NONE], 1500, { ease:SOFT });
      [['.scene .h1',70,0],['.scene .h2',100,90],['.scene .h3',80,180]].forEach(function(h){
        play(h[0], at(h[0], 0), [{ transform:'translateY('+h[1]+'px)' }, NONE], 1000, { delay:h[2], ease:SOFT });
      });
      play('trk', at('.scene .trk', 0), [{ transform:'translateX(-280px)' }, { transform:'translateX(8px) rotate(1.5deg)', offset:.86, easing:'ease-out' }, NONE], 1700, { delay:250, ease:'cubic-bezier(.2,.6,.3,1)' })
        .then(function(){ if(opened) play('trk', at('.scene .trk', 0), [NONE, { transform:'translateY(-2px) rotate(-.6deg)' }], 420, { times:14, ease:SWAY }); });
      rise('in-dt', at('.hero .dt', 0), 60, 14);
      rise('in-hi', at('.hero .hi', 0), 130, 14);
      $$('.stats div').forEach(function(_, i){ rise('in-st'+i, at('.stats div', i), 220 + i*70, 12); });
      play('in-sheet', at('.sheet', 0), [{ transform:'translateY(240px)' }, NONE], 800, { delay:80, ease:SOFT });
      play('in-tabs', at('#tabs', 0), [{ transform:'translateY(130px)' }, NONE], 700, { delay:300, ease:SOFT });
    }
    if(now.price) firstTime('reel', '.reel > *, .allpriced');
    if(now.jobs) firstTime('next', '.sheet .nx, .sheet .emptyx');
    firstTime('quiet', '.sheet .quiet');
    now.stats.forEach(function(x){
      var n = x[0], label = x[1];
      if(typeof n !== 'number' || n === nums[label]) return;
      count('num'+label, function(){ return $$('.stats b').filter(function(b){ return b.nextSibling.textContent === label; })[0]; }, nums[label]||0, n, 800, nums[label] === undefined ? 200 : 0);
      nums[label] = n;
    });
    if(now.price){
      var ids = $$('.pqp-tile').map(function(t){ return t.getAttribute('data-id'); });
      if(tiles) toss(ids.filter(function(id){ return tiles.indexOf(id) < 0; }));
      tiles = ids;
    }
    if(partyDue && $('.allpriced img')){ partyDue = false; party(); }
  }
  // Back on the phone after a long while away: let the day come up again.
  function reopen(){ opened = 0; shown = {}; nums = {}; tiles = null; return gang(); }
  // A photo request that was not there before drops into the row.
  function toss(ids){
    ids.forEach(function(id, n){
      var find = function(){ return $('.pqp-tile[data-id="'+id+'"]'); }, el = find();
      el.parentNode.scrollLeft = el.offsetLeft - 16;
      play('toss'+n, find, [{ opacity:0, transform:'translateY(-120px) rotate(-9deg) scale(.8)' }, { opacity:1, transform:'none' }], 680, { delay:160 + n*110, ease:POP });
    });
    if(ids.length) play('badge', at('#tabs em', 0), [NONE, { transform:'scale(1.9)' }, NONE], 500, { delay:360 });
  }

  // ── 2. switching tabs ──
  function tabs(from, to, n){
    var w = ($('#tabs').clientWidth - 12) / n, x = function(i){ return 6 + i*w + 'px'; }, lo = Math.min(from, to), hi = Math.max(from, to), dir = to > from ? 1 : -1;
    play('blob', at('#tabs .blob', 0), [
      { left:x(from), width:w+'px', top:'6px', bottom:'6px' },
      { left:x(lo), width:w*(hi-lo+1)+'px', top:'11px', bottom:'11px', offset:.42 },
      { left:x(to), width:w+'px', top:'6px', bottom:'6px' }], 520, { ease:'cubic-bezier(.3,.9,.3,1.12)' });
    play('tabicon', at('#tabs .on svg', 0), [NONE, { transform:'translateY(-9px) scale(1.2) rotate('+(-8*dir)+'deg)', offset:.35 }, { transform:'translateY(2px) scale(.94)', offset:.65 }, NONE], 580, { delay:100 });
  }
  function slide(dir){ play('screen', at('#screen > *', 0), [{ opacity:0, transform:'translateX('+56*dir+'px)' }, { opacity:1, transform:'none' }], 420, { ease:SOFT }); }

  // ── 3. opening a photo ── `el` is what was tapped, `shot` the photo at the top of the panel
  function photoIn(el, panel, url){
    if(off) return;
    var from = box(el), shot = panel.querySelector('.pqp-shot'), to = box(shot), copy = put('<div class="pm-photo"></div>');
    copy.style.backgroundImage = 'url("'+url+'")';
    shot.style.visibility = 'hidden';
    play('panel', panel, [{ backgroundColor:'rgba(242,244,242,0)' }, { backgroundColor:'rgba(242,244,242,1)' }], 300);
    Array.prototype.slice.call(panel.children, 1).forEach(function(c, i){ rise('pan'+i, c, 140 + i*60, 70); });
    play('photo', copy, [px(from, '22px'), px(to, '0px')], 620, { ease:SOFT, fill:'both' }).then(function(){ shot.style.visibility = ''; copy.remove(); });
  }
  // The panel goes away: the photo shrinks back to its place in the list, or, when there
  // is no photo or no place for it, the whole panel drops.
  function photoOut(panel, el, url){
    var shot = panel.querySelector('.pqp-shot');
    if(off){ panel.remove(); return; }
    if(!shot || !el){
      panel.style.pointerEvents = 'none';
      play('panel', panel, [NONE, { transform:'translateY(100%)' }], 320, { ease:IN, fill:'both' }).then(function(){ panel.remove(); });
      return;
    }
    var from = box(shot), copy = put('<div class="pm-photo"></div>');
    copy.style.backgroundImage = 'url("'+url+'")';
    panel.remove();
    play('photo', copy, [px(from, '0px'), px(box(el), '22px')], 460, { ease:SOFT, fill:'both' }).then(function(){ copy.remove(); });
  }

  // ── 4. setting the price ── the digits roll like a gas pump
  function roll(el, text){
    var chars = text.split(''), shape = text.replace(/\d/g, '0');
    if(off){ el.textContent = text; return; }
    if(el.getAttribute('data-shape') !== shape){
      el.setAttribute('data-shape', shape);
      el.innerHTML = chars.map(function(c){ return c >= '0' && c <= '9' ? '<span class="pm-d"><i>0<br>1<br>2<br>3<br>4<br>5<br>6<br>7<br>8<br>9</i></span>' : '<span>'+c+'</span>'; }).join('');
    }
    Array.prototype.forEach.call(el.children, function(d, i){ if(d.firstElementChild) d.firstElementChild.style.transform = 'translateY('+(-chars[i]*10)+'%)'; });
  }
  // The ruler's ticks swell around the one under the pointer.
  var swollen = [];
  function swell(ruler, tick){
    if(off) return;
    var c = ruler.scrollLeft / tick, all = ruler.querySelectorAll('i');
    swollen.forEach(function(t){ t.style.removeProperty('--g'); });
    swollen = [];
    for(var i = Math.max(0, Math.round(c)-7); i <= Math.round(c)+7 && i < all.length; i++){
      all[i].style.setProperty('--g', (1 + 1.25*Math.exp(-(i-c)*(i-c)/7)).toFixed(2));
      swollen.push(all[i]);
    }
  }

  // ── 5. sending the price ──
  // The button closes up into a spinner while the price is on its way.
  function sending(btn){
    if(off) return;
    var w = btn.offsetWidth;
    btn.classList.add('pm-sending');
    play('send', btn, [{ width:w+'px', marginLeft:'16px' }, { width:'54px', marginLeft:(w+32-54)/2+'px' }], 380, { ease:SOFT, fill:'both' });
  }
  function notSent(btn){ stop('send'); btn.classList.remove('pm-sending'); }
  // It is in: a tick, and the little truck drives off with the number on its side.
  async function sent(btn, price){
    if(off) return;
    btn.classList.add('pm-ok');
    play('tick', btn, [{ transform:'scale(.9)' }, { transform:'scale(1.16)' }, NONE], 360);
    await wait(260);
    var b = box(btn), y = Math.min(b.y + b.h/2 - 62, glass().clientHeight - 128), W = glass().clientWidth;
    var t = put('<div style="left:0;top:'+y+'px;width:190px"><img src="'+mascot('truck-r')+'" alt="" style="width:190px;display:block"><b class="pm-tag">'+esc(price)+'</b></div>');
    await play('sendtruck', t, [
      { transform:'translateX(-210px)', easing:'cubic-bezier(.2,.7,.4,1)' },
      { transform:'translateX('+(W/2-98)+'px)', offset:.46 },
      { transform:'translateX('+(W/2-92)+'px) rotate(-1deg)', offset:.6, easing:'cubic-bezier(.7,0,.9,.5)' },
      { transform:'translateX('+(W+20)+'px) rotate(-3deg)' }], 1300, { fill:'both' });
    t.remove();
  }
  function reveal(panel){
    Array.prototype.forEach.call(panel.children, function(c, i){ rise('pan'+i, c, i*60, 40); });
    $$('.pqp-card').forEach(function(c, i){
      play('card'+i, c, [{ transform:'rotateY(180deg)' }, { transform:'rotateY(180deg) translateY(-12px) scale(1.04)', offset:.25 }, NONE], 760, { delay:360 + i*300, ease:SOFT });
    });
    play('aibar', at('.pqp-ai-bar i', 0), [{ transform:'scaleX(0)' }, NONE], 1000, { delay:500 + $$('.pqp-card').length*300, ease:SOFT });
  }

  // ── 6. all caught up ── the last price of the day was his: the couch celebrates the
  // next time the home screen is up.
  var partyDue = false;
  function allPriced(){ partyDue = true; }
  function party(){
    wait(340).then(function(){                    // the price panel is still sliding away
      var b = $('.allpriced img') && box($('.allpriced img'));
      if(b) confetti(b.x + b.w/2, b.y + 40, 26);
    });
    play('couch', at('.allpriced img', 0), [
      { opacity:0, transform:'translateY(-190px) scale(.9,1.1)', easing:IN },
      { opacity:1, transform:'translateY(0) scale(1.22,.74)', offset:.36, easing:OUT },
      { transform:'translateY(-34px) scale(.95,1.06)', offset:.6, easing:IN },
      { transform:'translateY(0) scale(1.1,.9)', offset:.8 }, { opacity:1, transform:'none' }], 1150, { delay:300 })
      .then(function(){ play('couch', at('.allpriced img', 0), [{ transform:'rotate(-3deg)' }, { transform:'rotate(3deg) translateY(-4px)' }], 560, { times:6, ease:SWAY }); });
  }

  // ── 7. logging a door ──
  function sheetIn(){
    play('dim', at('#sheet', 0), [{ backgroundColor:'rgba(10,18,13,0)' }, { backgroundColor:'rgba(10,18,13,.45)' }], 240);
    play('sheet', at('#sheet .in', 0), [{ transform:'translateY(100%)' }, NONE], 480, { ease:SOFT });
  }
  async function sheetOut(){
    play('dim', at('#sheet', 0), [{ backgroundColor:'rgba(10,18,13,.45)' }, { backgroundColor:'rgba(10,18,13,0)' }], 220, { fill:'both' });
    await play('sheet', at('#sheet .in', 0), [NONE, { transform:'translateY(105%)' }], 220, { ease:IN, fill:'both' });
    stop('dim'); stop('sheet');
  }
  // Stamp the card and throw it off. Called inside a hold. Returns where every other card
  // was, for closeUp() once the list is drawn without it.
  async function stampOff(card, word, colour){
    if(off || !card) return null;
    if(!skipping){
      card.insertAdjacentHTML('beforeend', '<span class="stamp" style="color:'+colour+'">'+esc(word)+'</span>');
      await play('stamp', card.lastElementChild, [{ opacity:0, transform:'rotate(-24deg) scale(2.8)' }, { opacity:1, transform:'rotate(-9deg) scale(.92)', offset:.7 }, { opacity:1, transform:'rotate(-9deg)' }], 280, { ease:IN });
      play('door', card, [{ transform:'scale(.96) rotate(-.6deg)' }, NONE], 360, { ease:POP });
      await wait(430);
      await play('door', card, [{ opacity:1, transform:'none' }, { opacity:.6, transform:'translateX(-115%) rotate(-14deg)' }], 320, { ease:IN, fill:'both' });
    }
    var was = {};
    $$('.door').forEach(function(d){ was[d.getAttribute('data-key')] = d.offsetTop; });
    return was;
  }
  function closeUp(was){
    if(!was) return;
    stop('door');
    $$('.door').forEach(function(d, i){
      var key = d.getAttribute('data-key'), gap = was[key] - d.offsetTop;
      if(gap) play('door'+i, function(){ return $$('.door').filter(function(x){ return x.getAttribute('data-key') === key; })[0]; }, [{ transform:'translateY('+gap+'px)' }, NONE], 520, { delay:Math.min(i,6)*30, ease:SOFT });
    });
  }

  // ── 8. booking a bin ── the big one, and only for a booking. Called inside a hold.
  async function booked(name){
    if(off) return;
    var W = glass().clientWidth, H = glass().clientHeight, top = H*.5;
    var veil = put('<div class="pm-veil"></div>');
    var word = put('<div class="pm-yay" style="top:'+H*.2+'px">Booked!<small>A bin for '+esc(name)+'</small></div>');
    var bin = put('<img src="'+mascot('bin')+'" alt="" style="left:'+(W-300)/2+'px;top:'+top+'px;width:300px">');
    word.style.opacity = 0;
    play('veil', veil, [{ opacity:0 }, { opacity:1 }], 200);
    await play('bin', bin, [{ transform:'translateY('+(-top-260)+'px) rotate(-16deg) scale(.94,1.08)' }, { transform:'translateY(0) rotate(0) scale(.94,1.08)' }], 460, { ease:'cubic-bezier(.5,0,1,.7)' });
    if(!skipping){
      dust(W/2, top + 199);
      confetti(W/2, top + 40, 56);
      play('shake', glass(), [{ transform:'translateY(9px)' }, { transform:'translateY(-5px)' }, { transform:'translateY(3px)' }, NONE], 280);
      word.style.opacity = 1;
      play('word', word, [{ opacity:0, transform:'scale(.4) rotate(-6deg)' }, { opacity:1, transform:'none' }], 560, { ease:POP });
      play('bin', bin, [{ transform:'scale(1.18,.72)' }, { transform:'scale(.93,1.12) translateY(-34px)', offset:.35 }, { transform:'scale(1.06,.93)', offset:.65 }, NONE], 660, { ease:'ease-out' })
        .then(function(){ if(bin.isConnected) play('bin', bin, [{ transform:'rotate(-2.5deg)' }, { transform:'rotate(2.5deg) translateY(-8px)' }], 360, { times:6, ease:SWAY }); });
      await wait(2300);
      await Promise.all([veil, word, bin].map(function(el, i){ return play('bye'+i, el, [{ opacity:1 }, { opacity:0 }], 240, { fill:'both' }); }));
    }
    [veil, word, bin].forEach(function(el){ el.remove(); });
    stopAll('bye');
  }

  // ── 9. changing the day ── dayOut() before the redraw, dayIn() after it. The old stops
  // leave as copies (under the tab bar), so the new day is there at once however fast he taps.
  function dayOut(dir){
    if(off) return;
    stopAll('daynum');
    $$('.stop').slice(0, 7).forEach(function(s, i){
      var b = box(s), c = s.cloneNode(true);
      c.classList.remove('stop');
      c.style.cssText += ';position:absolute;left:'+b.x+'px;top:'+b.y+'px;width:'+b.w+'px;height:'+b.h+'px';
      glass().insertBefore(c, $('#tabs'));
      play('gone'+(++serial), c, [{ opacity:1, transform:'none' }, { opacity:0, transform:'translateX('+(-110*dir)+'%) rotate('+(-5*dir)+'deg)' }], 260, { delay:i*25, ease:IN, fill:'both' }).then(function(){ c.remove(); });
    });
  }
  function dayIn(dir){
    play('daylab', at('.daylab', 0), [{ opacity:0, transform:'translateX('+60*dir+'px)' }, { opacity:1, transform:'none' }], 380, { ease:SOFT });
    stopAll('stop');
    $$('.stop').slice(0, 7).forEach(function(_, i){
      play('stop'+i, at('.stop', i), [{ opacity:0, transform:'translate('+300*dir+'px,60px) rotate('+9*dir+'deg)' }, { opacity:1, transform:'none' }], 560, { delay:120 + i*70, ease:SOFT });
    });
    $$('.daynum').forEach(function(el, i){ count('daynum'+i, at('.daynum', i), 0, +el.textContent, 550); });
  }

  // ── 10. looking at a truck ──
  function truckIn(km){
    if(km !== null) count('odo', at('.odo', 0), 0, km, 1400);
    $$('.life i').forEach(function(_, i){ play('life'+i, at('.life i', i), [{ transform:'scaleX(0)' }, NONE], 900, { delay:600 + i*130, ease:SOFT }); });
    play('truck', at('.bay > :last-child', 0), [{ transform:'translateX(115%)' }, { transform:'translateX(-14px) rotate(-1.8deg)', offset:.74 }, { transform:'translateX(5px) rotate(.8deg)', offset:.88 }, NONE], 1400, { ease:'cubic-bezier(.2,.6,.4,1)' });
    play('beam', at('.beam', 0), [{ opacity:0 }, { opacity:1, offset:.1 }, { opacity:.2, offset:.2 }, { opacity:1, offset:.32 }, { opacity:1, offset:.75 }, { opacity:0 }], 1500, { delay:1400 });
  }
  // Squeeze the picture thin, swap it for the next angle, and let it spring back open.
  async function turn(swap){
    stop('beam');
    await play('truck', at('.bay > :last-child', 0), [NONE, { transform:'scaleX(.12) translateY(-5px)' }], 130, { ease:IN, fill:'both' });
    swap();
    play('truck', at('.bay > :last-child', 0), [{ transform:'scaleX(.12) translateY(-5px)' }, NONE], 480, { ease:POP });
  }

  // ── 10b. the glow ──
  // Green light round the edges of the screen while the app waits for something (Jake,
  // 2027-01-01). glowWhile(promise) lights it until the promise ends, glow(true/false)
  // switches it. It never holds anything up and never takes a tap. Only transforms and
  // opacity move, which a phone can do without working for it.
  var glowing = 0, held = false, lit = 0, unlit = 0;
  function paintGlow(){
    if(off) return;
    var el = $('#glow');
    clearTimeout(unlit);
    if(held || glowing > 0){
      if(!el.classList.contains('on')) lit = performance.now();
      el.classList.add('on');
      return;
    }
    // Long enough to be seen, and never gone before the opening has left.
    unlit = setTimeout(function(){ if(covered) paintGlow(); else el.classList.remove('on'); }, Math.max(covered ? 300 : 0, 900 - (performance.now() - lit)));
  }
  function glow(on){ if(held === on) return; held = on; paintGlow(); }
  function glowWhile(p){
    function end(){ glowing--; paintGlow(); }
    glowing++;
    paintGlow();
    p.then(end, end);
    return p;
  }

  // ── 11. pull to refresh ──
  // o: scroll (the scroller), ready() - may it start now, refresh() - a promise for the
  // words to show. The app stays usable the whole time: on a weak signal "Checking" can
  // take a while.
  function pullToRefresh(o){
    var pull = $('#pull'), x0, y0, full, d = 0, going = null;       // going: null, 'no', 'pull', 'busy'
    pull.innerHTML = '<img src="'+mascot('junk')+'" alt=""><span></span>';
    var guy = pull.firstChild, words = pull.lastChild;
    function place(to){ d = to; o.scroll.style.transform = to ? 'translateY('+to+'px)' : ''; guy.style.transform = 'translateY('+Math.max(0, full - to)*.8+'px)'; }
    function back(){
      var from = d;
      place(0);
      play('pull', o.scroll, [{ transform:'translateY('+from+'px)' }, NONE], 520, { ease:SOFT }).then(function(){ if(going === null) pull.style.display = 'none'; });
    }
    o.scroll.addEventListener('touchstart', function(e){
      if(going === 'busy') return;
      going = (e.touches.length > 1 || o.scroll.scrollTop > 0 || !o.ready()) ? 'no' : null;
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    }, { passive:true });
    o.scroll.addEventListener('touchmove', function(e){
      if(going === 'busy' || going === 'no') return;
      var dx = e.touches[0].clientX - x0, dy = e.touches[0].clientY - y0;
      if(going === null){
        if(Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
        if(dy < Math.abs(dx) * 1.3){ going = 'no'; return; }      // sideways (the photo row) or up
        going = 'pull';
        stop('pull');
        pull.style.display = 'block';
        full = pull.offsetHeight;
      }
      if(e.cancelable) e.preventDefault();
      place(full * 1.25 * (1 - Math.exp(-Math.max(0, dy) / (full * 1.4))));
      words.textContent = d > full * .62 ? 'Let go to check for new work' : 'Pull down to check for new work';
    }, { passive:false });
    async function end(){
      if(going !== 'pull') return;
      if(d <= full * .62){ going = null; back(); return; }
      going = 'busy';
      var from = d;
      place(full);
      play('pull', o.scroll, [{ transform:'translateY('+from+'px)' }, { transform:'translateY('+full+'px)' }], 260);
      words.textContent = 'Checking…';
      play('guy', guy, [{ transform:'rotate(-7deg)' }, { transform:'translateY(-8px) rotate(7deg)' }], 170, { times:1000, ease:SWAY });
      var r = await Promise.all([o.refresh(), wait(700)]);
      play('guy', guy, [NONE, { transform:'translateY(-20px) scale(.95,1.07)' }, NONE], 420);
      words.textContent = r[0];
      await wait(650);
      going = null;
      back();
    }
    o.scroll.addEventListener('touchend', end);
    o.scroll.addEventListener('touchcancel', end);
  }

  var EDGE = '#000 2px,rgba(0,0,0,.35) 12px,transparent 30px,transparent calc(100% - 30px),rgba(0,0,0,.35) calc(100% - 12px),#000 calc(100% - 2px))';
  var GLOWMASK = 'linear-gradient(90deg,'+EDGE+',linear-gradient('+EDGE;
  var css = document.createElement('style');
  css.textContent =
    '#fx{position:absolute;inset:0;z-index:88;pointer-events:none;overflow:hidden;border-radius:inherit}#fx>*{position:absolute;box-sizing:border-box}'+
    // The light fades in from every edge (two masks added together); a wheel of greens turns behind it.
    '#glow{position:absolute;inset:0;z-index:96;pointer-events:none;overflow:hidden;border-radius:inherit;visibility:hidden;opacity:0;transition:opacity .7s,visibility 0s .7s}'+
    '#glow.on{visibility:visible;opacity:1;transition:opacity .35s}'+
    '#glow i{position:absolute;inset:0;overflow:hidden;-webkit-mask-image:'+GLOWMASK+';mask-image:'+GLOWMASK+'}'+
    '#glow i::before{content:"";position:absolute;left:50%;top:50%;width:130vmax;height:130vmax;margin:-65vmax;background:conic-gradient(#30d158,#12a04c 12%,#d5ffb0 24%,#30d158 36%,#12a04c 55%,#ffe08a 68%,#30d158 80%,#12a04c 92%,#30d158)}'+
    '#glow::after{content:"";position:absolute;inset:0;box-shadow:inset 0 0 52px 2px rgba(48,209,88,.75)}'+
    '#glow.on i::before{animation:jspin 3.2s linear infinite}#glow.on::after{animation:pmBreathe 1.5s ease-in-out infinite alternate}@keyframes pmBreathe{from{opacity:.4}to{opacity:1}}'+
    '#pull{display:none;position:absolute;inset:0 0 auto;height:calc(env(safe-area-inset-top,0px) + 142px);background:linear-gradient(#0b2416,#1d6b3e);color:#fff;overflow:hidden}'+
    '#pull img{position:absolute;left:50%;bottom:34px;height:94px;transform-origin:50% 100%;margin-left:-47px}#pull span{position:absolute;left:0;right:0;bottom:9px;text-align:center;font-size:13.5px;font-weight:600}'+
    '.pm-gang{position:absolute;inset:0;z-index:95;overflow:hidden;background:#16a34a;cursor:pointer}.pm-gang div{position:absolute;left:50%;bottom:0;height:min(100%,760px);width:min(100%,430px);transform:translateX(-50%)}'+
    '.pm-gang img{position:absolute;opacity:0}.pm-gang b{position:absolute;left:0;right:0;bottom:15%;text-align:center;color:#fff;font-size:34px;font-weight:800;letter-spacing:-.03em}'+
    '.pm-photo{background:#1b1f1c center/cover no-repeat}'+
    '.pm-d{display:inline-block;height:1.1em;overflow:hidden;vertical-align:top}.pm-d i{display:block;font-style:normal;line-height:1.1;transition:transform .28s cubic-bezier(.2,1.2,.4,1)}'+
    '.pm-tag{position:absolute;left:12px;top:70px;background:#30d158;color:#03230e;border-radius:9px;padding:2px 9px;font-size:19px;font-weight:800}'+
    '.pqp-send.pm-sending{color:transparent;height:54px;padding:0;border-radius:27px;opacity:1;position:relative;overflow:hidden;white-space:nowrap}'+
    '.pm-sending::after{content:"";position:absolute;left:50%;top:50%;width:24px;height:24px;margin:-12px;box-sizing:border-box;border-radius:50%;border:3.5px solid rgba(3,35,14,.25);border-top-color:#03230e;animation:jspin .8s linear infinite}'+
    '.pm-ok::after{animation:none;border:solid #03230e;border-width:0 4px 4px 0;border-radius:2px;width:12px;height:22px;margin:-14px -6px;transform:rotate(42deg)}'+
    '.pm-veil{inset:0;background:radial-gradient(circle at 50% 55%,#23784a,#0b2416 75%)}'+
    '.pm-yay{left:16px;right:16px;text-align:center;color:#fff;font-size:58px;font-weight:800;letter-spacing:-.05em;line-height:1}.pm-yay small{display:block;font-size:17px;font-weight:600;letter-spacing:0;line-height:1.3;margin-top:10px;color:#cfe8d8}'+
    '.scene{position:absolute;inset:auto 0 22px;height:138px}.scene svg{position:absolute;inset:0;width:100%;height:138px;overflow:visible}.scene .trk{position:absolute;left:37%;bottom:3px;width:96px}'+
    '.road{position:relative;height:56px;margin-top:6px}.road::before{content:"";position:absolute;left:0;right:0;bottom:4px;height:12px;border-radius:6px;background:#0a170f}'+
    '.road::after{content:"";position:absolute;left:8px;right:8px;bottom:9px;height:2px;background:repeating-linear-gradient(90deg,#f4c45a 0 9px,transparent 9px 18px)}'+
    '.road u{position:absolute;bottom:2px;width:16px;height:16px;margin-left:-8px;box-sizing:border-box;border-radius:50%;background:#dcefe3;border:3px solid #2c6a45;z-index:1}.road u.ok{background:#30d158}'+
    '.road img{position:absolute;bottom:8px;width:66px;margin-left:-33px;z-index:2}'+
    '.stamp{position:absolute;right:20px;top:20px;border:3.5px solid currentColor;border-radius:10px;padding:5px 12px;font-size:22px;font-weight:800;letter-spacing:-.01em;transform:rotate(-9deg);background:#fff;z-index:2}';
  document.head.appendChild(css);

  window.PhoneMotion = {
    onRedraw:function(f){ redraw = f; }, resume:resume, hold:hold, release:release, holding:holding, skip:skip,
    scene:scene, road:road, drive:drive, mascot:mascot,
    opening:opening, home:home, reopen:reopen, tabs:tabs, slide:slide, photoIn:photoIn, photoOut:photoOut, roll:roll, swell:swell,
    sending:sending, notSent:notSent, sent:sent, reveal:reveal, allPriced:allPriced,
    sheetIn:sheetIn, sheetOut:sheetOut, stampOff:stampOff, closeUp:closeUp, booked:booked,
    dayOut:dayOut, dayIn:dayIn, truckIn:truckIn, turn:turn, pullToRefresh:pullToRefresh,
    glow:glow, glowWhile:glowWhile
  };
})();

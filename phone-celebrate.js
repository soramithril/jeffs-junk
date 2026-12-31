// phone-celebrate.js — a little party when a quote is finished (Jake, 2026-12-31).
// Used by the phone app (jeff.html) and the quote visit form (quotes.html).
//
// Every finished quote gets a small one down the sides of the screen: confetti, fire,
// fireworks or stars, taking turns. Every 10th gets the big one: the screen goes dark, the
// little guys jump and there are fireworks and confetti all over. Each burst buzzes the phone.
//
// "Finished" is a price sent from the phone, or a quote visit sent to the office, the
// first time only: changing one later is not another quote.
//
// To see them any time: JJCelebrate.play(1) to play(4) are the small ones, play(10) the big one.
window.JJCelebrate = (function(){
  'use strict';

  var still = matchMedia('(prefers-reduced-motion: reduce) and (pointer: coarse)').matches;
  var EVERY = 10, GOLD = '#ffd166';
  var CONFETTI = ['#30d158', '#ff9f0a', '#3aa7ff', '#ff6b4a', '#ffd166'];
  var CREW = ['envelope-wave', 'couch', 'truck-r', 'junk', 'sticker'];
  var who = null;          // {db, user, crew}: who is signed in
  var box = null, cv, ctx, W, H, bits, last, timers = [], over = null;

  function rnd(a, b){ return a + Math.random() * (b - a); }

  // ── the buzz ──
  // iPhones have no vibrate command. Flipping a switch gives a light tick there (iOS 18 and
  // up), so a hidden one is flipped; how strong it is can't be set.
  var flip = null;
  function buzz(ms){
    if(navigator.vibrate){ navigator.vibrate(ms || 12); return; }
    if(!flip){
      flip = document.createElement('label');
      flip.setAttribute('aria-hidden', 'true');
      flip.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:.01;pointer-events:none';
      flip.innerHTML = '<input type="checkbox" switch tabindex="-1">';
      document.body.appendChild(flip);
    }
    flip.click();
  }

  // ── how many so far ──
  function me(db, user, crew){ who = { db:db, user:user, crew:crew }; }
  async function total(){
    var head = { count:'exact', head:true };
    var asks = ['photo_quote_prices', 'quote_visit_prices'].map(function(t){ return who.db.from(t).select('id', head).eq('quoter_id', who.user); });
    if(who.crew) asks.push(who.db.from('jobs').select('job_id', head).eq('service', 'Junk Quote').not('quote_bins', 'is', null).contains('assigned_crew_ids', [who.crew]));
    return (await Promise.all(asks)).reduce(function(sum, r){ if(r.error) throw r.error; return sum + r.count; }, 0);
  }

  // ── drawing ── every spark, flame, star and paper is one bit on one canvas
  function open(big){
    box = document.createElement('div');
    box.className = 'jjc';
    box.style.cssText = 'position:fixed;inset:0;z-index:99990;overflow:hidden;font-family:Geist,Inter,system-ui,sans-serif;pointer-events:' + (big ? 'auto' : 'none');
    box.innerHTML = '<canvas style="position:absolute;inset:0;width:100%;height:100%"></canvas>';
    document.body.appendChild(box);
    cv = box.firstChild; ctx = cv.getContext('2d');
    W = innerWidth; H = innerHeight;
    var d = Math.min(devicePixelRatio || 1, 2);
    cv.width = W * d; cv.height = H * d; ctx.scale(d, d);
    bits = []; last = 0;
    if(!still) requestAnimationFrame(loop(cv));
  }
  function close(){
    timers.forEach(clearTimeout); timers = [];
    if(box) box.remove();
    box = null;
    if(over){ over(); over = null; }
  }
  function at(ms, f){ timers.push(setTimeout(f, ms)); }
  // One loop per canvas: it stops when its canvas is gone or another took over.
  function loop(canvas){ return function next(now){ if(box && cv === canvas){ draw(now); requestAnimationFrame(next); } }; }
  function draw(now){
    var dt = last ? Math.min(.04, (now - last) / 1000) : 0;
    last = now;
    ctx.clearRect(0, 0, W, H);
    bits = bits.filter(function(b){
      b.age += dt;
      if(b.age >= b.life) return false;
      var slow = Math.exp(-b.drag * dt), left = 1 - b.age / b.life;
      b.vx *= slow; b.vy = b.vy * slow + b.fall * dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
      ctx.globalAlpha = Math.min(1, left * 2.2);
      SHAPES[b.kind](b, left);
      return true;
    });
    ctx.globalAlpha = 1;
  }
  var SHAPES = {
    spark: function(b){
      ctx.strokeStyle = b.col; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * .05, b.y - b.vy * .05); ctx.stroke();
    },
    paper: function(b){
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.turn * b.age); ctx.scale(1, Math.cos(b.age * b.flip));
      ctx.fillStyle = b.col; ctx.fillRect(-b.size / 2, -b.size * .75, b.size, b.size * 1.5); ctx.restore();
    },
    flame: function(b, left){
      // A tongue of fire: round at the bottom, a tip that leans the way it drifts.
      var r = b.size * Math.sin(Math.PI * Math.min(1, left + .12)), tip = b.y - r * 3.4, lean = b.x + b.vx * .35;
      ctx.fillStyle = left > .7 ? '#ffe27a' : left > .4 ? '#ff9f0a' : '#f4511e';
      ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, Math.PI);
      ctx.quadraticCurveTo(b.x - r, b.y - r * 1.5, lean, tip); ctx.quadraticCurveTo(b.x + r, b.y - r * 1.5, b.x + r, b.y); ctx.fill();
    },
    star: function(b){
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.turn * b.age); ctx.fillStyle = b.col; ctx.beginPath();
      for(var i = 0; i < 10; i++){ var r = i % 2 ? b.size * .45 : b.size, a = i * Math.PI / 5; ctx.lineTo(Math.sin(a) * r, -Math.cos(a) * r); }
      ctx.fill(); ctx.restore();
    }
  };
  function bit(kind, x, y, vx, vy, life, col, more){ bits.push(Object.assign({ kind:kind, x:x, y:y, vx:vx, vy:vy, life:life, age:0, col:col, size:8, fall:300, drag:1.2, turn:rnd(-6, 6), flip:rnd(6, 14) }, more)); }

  // x and y are parts of the screen, side is -1 for the left edge and 1 for the right.
  function burst(x, y, col, big){
    for(var i = 0, n = big ? 48 : 30; i < n; i++){ var a = i / n * 6.283, v = (big ? 400 : 260) * rnd(.65, 1.1); bit('spark', x * W, y * H, Math.cos(a) * v, Math.sin(a) * v, rnd(.9, 1.3), col, { fall:150, drag:2 }); }
  }
  function paper(side, y, n){
    for(var i = 0; i < n; i++) bit('paper', side < 0 ? -8 : W + 8, y * H, -side * rnd(60, 420), rnd(-900, -250), rnd(1.6, 2.4), CONFETTI[i % 5], { size:rnd(7, 12), fall:900 });
  }
  function flame(side){
    for(var i = 0; i < 16; i++) bit('flame', (side < 0 ? 0 : W) - side * rnd(0, 40), H + 14, rnd(-20, 20), -H * rnd(.12, .8), rnd(.4, .85), '', { size:rnd(7, 17), fall:0, drag:1.1 });
  }
  function stars(side){
    for(var i = 0; i < 9; i++) bit('star', side < 0 ? 0 : W, H * .96, -side * rnd(20, 190), -H * rnd(.75, 1.35), rnd(1.3, 1.9), i % 3 ? GOLD : '#30d158', { size:rnd(7, 14), fall:H * .95, drag:.5 });
  }

  // ── the small ones ── each is a few bursts, [when, what]
  function both(f){ return function(){ f(-1); f(1); }; }
  var SMALL = [
    // confetti from both edges
    [[0, function(){ paper(-1, .7, 26); }], [260, function(){ paper(1, .7, 26); }], [560, both(function(s){ paper(s, .55, 20); })]],
    // fire up both sides
    [0, 90, 180, 520, 610, 700, 1040, 1130, 1220].map(function(ms){ return [ms, both(flame), ms % 520 !== 0]; }),
    // fireworks down the sides
    [[0, function(){ burst(.14, .3, '#ff9f0a'); }], [260, function(){ burst(.86, .24, '#ff6b4a'); }], [520, function(){ burst(.12, .55, '#3aa7ff'); }], [780, function(){ burst(.88, .5, '#1fa651'); }]],
    // stars out of the bottom corners
    [0, 220, 440, 660].map(function(ms){ return [ms, both(stars)]; })
  ];
  function small(n){
    close(); open(false);
    var said = document.createElement('div');
    said.textContent = 'Quote done!';
    said.style.cssText = 'position:absolute;left:50%;top:22%;white-space:nowrap;background:#10241a;color:#fff;font-size:26px;font-weight:800;letter-spacing:-.03em;border-radius:18px;padding:13px 22px;transform:translateX(-50%);box-shadow:0 12px 26px -10px rgba(0,0,0,.5)';
    box.appendChild(said);
    if(!still) said.animate([{ transform:'translateX(-50%) scale(0)' }, { transform:'translateX(-50%) scale(1.14)', offset:.6 }, { transform:'translateX(-50%)' }], { duration:420, easing:'cubic-bezier(.2,.7,.3,1)' });
    // The third part of a step says it carries on the burst before it, so no buzz of its own.
    SMALL[(n - 1) % SMALL.length].forEach(function(s){ at(s[0], function(){ if(!s[2]) buzz(25); if(!still) s[1](); }); });
    at(1500, function(){ said.style.transition = 'opacity .3s'; said.style.opacity = 0; });
    at(3200, close);
  }

  // ── the big one ── ends by itself, or at a tap
  function big(n){
    close(); open(true);
    var done = new Promise(function(r){ over = r; }), night = document.createElement('div');
    night.style.cssText = 'position:absolute;inset:0;background:#0b2417';
    box.insertBefore(night, cv);
    box.insertAdjacentHTML('beforeend',
      '<div style="position:absolute;left:0;right:0;top:20%;text-align:center;color:#fff;font-weight:800;letter-spacing:-.04em;line-height:.95;font-size:38px"><b style="display:block;font-size:112px">' + n + '</b>quotes done!</div>' +
      '<div style="position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 18px);width:min(100%,460px);transform:translateX(-50%);display:flex;align-items:flex-end;justify-content:center">' +
      CREW.map(function(c){ return '<img src="assets/mascots/' + c + '.webp" alt="" style="min-width:0;flex:' + (c === 'truck-r' ? 1.5 : 1) + '">'; }).join('') + '</div>');
    var words = box.children[2], crew = [].slice.call(box.children[3].children);
    box.addEventListener('click', close);
    if(!still){
      night.animate([{ opacity:0 }, { opacity:1 }], { duration:260 });
      words.animate([{ transform:'scale(0)' }, { transform:'scale(1.15)', offset:.6 }, { transform:'none' }], { duration:520, delay:160, easing:'cubic-bezier(.2,.7,.3,1)', fill:'backwards' });
      crew.forEach(function(i, k){
        i.animate([{ transform:'translateY(220px)' }, { transform:'none' }], { duration:480, delay:240 + k * 80, easing:'cubic-bezier(.3,1.5,.5,1)', fill:'backwards' });
        i.animate([{ transform:'none' }, { transform:'translateY(-28px) scale(.96,1.05)' }, { transform:'scale(1.05,.95)', offset:.9 }, { transform:'none' }], { duration:520, delay:800 + k * 80, iterations:7 });
      });
    }
    [[.25, .2, 600], [.75, .26, 930], [.5, .12, 1260], [.18, .44, 1590], [.82, .46, 1920], [.5, .56, 2250], [.3, .16, 2450], [.72, .14, 2640], [.5, .3, 2830]].forEach(function(b, i){
      at(b[2], function(){ buzz(i < 5 ? 25 : 45); if(!still) burst(b[0], b[1], [GOLD, '#ff6b4a', '#5fe08f', '#3aa7ff'][i % 4], true); });
    });
    at(2900, function(){ buzz([40, 40, 90]); if(!still) both(function(s){ paper(s, .75, 46); paper(s, .5, 30); })(); });
    at(4900, function(){ box.style.transition = 'opacity .3s'; box.style.opacity = 0; });
    at(5200, close);
    return done;
  }

  // Which one is number n's? The big one's promise ends with it; the small ones play over
  // whatever the app shows next, so they never hold anything up.
  function play(n){
    if(n % EVERY === 0) return big(n);
    small(n);
    return Promise.resolve();
  }
  // A quote was just finished. ready: a promise to wait for first (the truck driving off).
  async function quote(ready){
    var n = await total();
    await ready;
    return play(n);
  }

  return { me:me, quote:quote, play:play, buzz:buzz };
})();

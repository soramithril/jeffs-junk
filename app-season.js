/* ===== app-season.js ===== */
// The Lawn / Snow switch (Jake, 2026-11-30). Lawn & Grounds and Snow & Ice are two
// pages of the Schedule container; people could not find the other one. So both
// pages open with the same full-width switch, the season you are on filled in solid,
// and changing season plays a short aerial scene in Jeff White Group green: a mower
// stripes a rough lawn, or a plow clears a white lot, and the oak emblem comes up
// underneath. The scene folds away when it finishes (or when clicked) so the page
// keeps its height for the work.
//
// app-jwg-scheduler.js render() puts bar() above the page and calls start().
window.JJSeason = (function(){
"use strict";

var ROWS = 3, SECS = 4.5, HOLD = 1400;       // rows mown, seconds to do it, ms the finished scene stays
var shown = null;                            // the season the scene last played for
var raf = 0, fold = 0;
// Opening a season draws the page twice in a row (go() draws it, then the tab switch
// draws it again), and the second draw throws away the switch and scene the first one
// started. So both are remembered here and carried on to the new copy.
var began = 0;                               // when the scene now playing started, 0 when none is
var slid = null;                             // {from, at}: the season the switch last slid away from
var mark = new Image(); mark.src = 'assets/jwg-mark.png';

var SUN = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"/></svg>';
var FLAKE = '<svg viewBox="0 0 24 24"><path d="M12 2v20M3.5 7l17 10M20.5 7l-17 10M12 6l-2.5-2.5M12 6l2.5-2.5M12 18l-2.5 2.5M12 18l2.5 2.5"/></svg>';

function half(tab, on, icon, name, hint){
  return '<button type="button" class="' + (on ? 'on' : '') + '" data-season="' + tab + '" aria-pressed="' + on + '"><b>' + icon + name + '</b><span>' + hint + '</span></button>';
}
// The switch, drawn at the season we came from so start() can slide it across.
function bar(tab){
  if(tab !== 'summer' && tab !== 'winter') throw new Error('JJSeason.bar: unknown season ' + tab);
  var from = shown || tab;
  if(from !== tab) slid = {from: from, at: performance.now()};
  else if(slid && performance.now() - slid.at < 250) from = slid.from;
  return '<div class="jjs" data-now="' + tab + '"><div class="jjs-sw' + (from === 'winter' ? ' snow' : '') + '"><span class="jjs-thumb"></span>'
    + half('summer', tab === 'summer', SUN, 'Lawn &amp; Grounds', 'Summer sites &amp; cut days')
    + half('winter', tab === 'winter', FLAKE, 'Snow &amp; Ice', 'Winter sites, salt &amp; contracts')
    + '</div><div class="jjs-scene"><canvas aria-hidden="true"></canvas><span class="jjs-done"></span></div></div>';
}

function start(){
  var el = document.querySelector('#view-jwgscheduler .jjs');
  if(!el) throw new Error('JJSeason.start: the switch is not on the page');
  var tab = el.dataset.now, sw = el.querySelector('.jjs-sw');
  sw.addEventListener('click', function(e){
    var b = e.target.closest('[data-season]');
    if(b && b.dataset.season !== tab) goJwg(b.dataset.season);
  });
  requestAnimationFrame(function(){ sw.classList.toggle('snow', tab === 'winter'); });
  cancelAnimationFrame(raf); clearTimeout(fold);
  // The scene is for arriving at a season, not for every repaint of the same page.
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){ shown = tab; return; }
  if(shown === tab){
    // Same season drawn again. Carry on a scene that was cut off mid-run, otherwise nothing.
    if(began && performance.now() - began < SECS * 1000) play(el, tab === 'winter', began);
    return;
  }
  shown = tab;
  play(el, tab === 'winter', 0);
}

// since = when this scene first started, to carry it on from where it was; 0 = from the top.
function play(el, snow, since){
  var scene = el.querySelector('.jjs-scene'), cv = scene.querySelector('canvas'), cx = cv.getContext('2d');
  scene.classList.add('open');
  scene.querySelector('.jjs-done').textContent = snow ? '❄ Plowed and salted' : '☀ Freshly cut';
  var r = cv.getBoundingClientRect(), D = Math.min(2, devicePixelRatio || 1), W = r.width, H = r.height;
  cv.width = W * D; cv.height = H * D; cx.setTransform(D, 0, 0, D, 0, 0);
  var seed = 7; function rnd(){ seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
  var bits = [], flakes = [], t0 = since, last = 0, rh = H / ROWS;
  for(var f = 0; f < 110; f++) flakes.push({x: Math.random() * W, y: Math.random() * H, z: .4 + Math.random(), ph: Math.random() * 6.28});

  function layer(draw){ var c = document.createElement('canvas'); c.width = W * D; c.height = H * D; var g = c.getContext('2d'); g.setTransform(D, 0, 0, D, 0, 0); draw(g); return c; }
  function emblem(g, colour, alpha){
    if(!mark.complete || !mark.naturalWidth) return;
    var h = H * .86, w = h * mark.naturalWidth / mark.naturalHeight, c = document.createElement('canvas'); c.width = w * D; c.height = h * D;
    var m = c.getContext('2d'); m.drawImage(mark, 0, 0, c.width, c.height); m.globalCompositeOperation = 'source-in'; m.fillStyle = colour; m.fillRect(0, 0, c.width, c.height);
    g.globalAlpha = alpha; g.drawImage(c, (W - w) / 2, (H - h) / 2, w, h); g.globalAlpha = 1;
  }
  function strokes(g, n, len, cols, spread){
    for(var i = 0; i < n; i++){ var x = rnd() * W, y = rnd() * H, a = -1.57 + (rnd() - .5) * spread; g.strokeStyle = cols[(rnd() * cols.length) | 0]; g.globalAlpha = .35 + rnd() * .5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len * (.5 + rnd())); g.stroke(); }
    g.globalAlpha = 1;
  }
  function blobs(g, n, r0, r1, rgb, a){
    for(var i = 0; i < n; i++){ var x = rnd() * W, y = rnd() * H, rr2 = r0 + rnd() * r1, gr = g.createRadialGradient(x, y, 0, x, y, rr2); gr.addColorStop(0, 'rgba(' + rgb + ',' + a + ')'); gr.addColorStop(1, 'rgba(' + rgb + ',0)'); g.fillStyle = gr; g.fillRect(x - rr2, y - rr2, rr2 * 2, rr2 * 2); }
  }
  // Before: rough grass, or fresh snow. After: mown stripes, or the cleared lot. The emblem is in the "after".
  var before = snow ? layer(function(g){
    g.fillStyle = '#f3f7fb'; g.fillRect(0, 0, W, H); blobs(g, 40, 20, 50, '170,195,225', .3);
    for(var j = 0; j < W * H / 60; j++){ g.fillStyle = 'rgba(255,255,255,' + (.5 + rnd() * .5) + ')'; g.fillRect(rnd() * W, rnd() * H, 1.2, 1.2); }
  }) : layer(function(g){
    g.fillStyle = '#2c6a35'; g.fillRect(0, 0, W, H); g.lineWidth = 1.2;
    strokes(g, W * H / 9, 9, ['#1f5328', '#3d8a45', '#4d9a4c', '#27602f', '#6aa955'], 2.6); blobs(g, 26, 14, 30, '15,45,20', .35);
  });
  var after = snow ? layer(function(g){
    g.fillStyle = '#2a3038'; g.fillRect(0, 0, W, H);
    for(var j = 0; j < W * H / 22; j++){ g.fillStyle = 'rgba(' + (rnd() < .5 ? '255,255,255' : '0,0,0') + ',' + (rnd() * .07) + ')'; g.fillRect(rnd() * W, rnd() * H, 1.5, 1.5); }
    g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 2; for(var x = 22; x < W; x += 34){ g.beginPath(); g.moveTo(x, 6); g.lineTo(x, 26); g.moveTo(x, H - 6); g.lineTo(x, H - 26); g.stroke(); }
    emblem(g, '#35b866', .95);
  }) : layer(function(g){
    for(var r2 = 0; r2 < ROWS; r2++) for(var k = 0; k < 2; k++){ g.fillStyle = (r2 * 2 + k) % 2 ? '#3fae5c' : '#35994f'; g.fillRect(0, r2 * rh + k * rh / 2, W, rh / 2 + 1); }
    g.lineWidth = 1; strokes(g, W * H / 14, 4, ['#4cc06b', '#2f8f49', '#58c877'], .5);
    emblem(g, '#d9f7c4', .5);
    var sh = g.createLinearGradient(0, 0, W, H); sh.addColorStop(0, 'rgba(255,255,220,.16)'); sh.addColorStop(.6, 'rgba(255,255,220,0)'); g.fillStyle = sh; g.fillRect(0, 0, W, H);
  });

  function glow(x, y, rad, a){ var q = cx.createRadialGradient(x, y, 0, x, y, rad); q.addColorStop(0, 'rgba(255,170,40,' + a + ')'); q.addColorStop(1, 'rgba(255,170,40,0)'); cx.fillStyle = q; cx.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
  function rr(x, y, w, h, rad){ cx.beginPath(); cx.moveTo(x + rad, y); cx.arcTo(x + w, y, x + w, y + h, rad); cx.arcTo(x + w, y + h, x, y + h, rad); cx.arcTo(x, y + h, x, y, rad); cx.arcTo(x, y, x + w, y, rad); cx.closePath(); }
  function mower(){                             // seen from above, pointing right
    cx.fillStyle = 'rgba(0,0,0,.28)'; rr(-22, -13, 50, 32, 9); cx.fill();
    cx.fillStyle = '#1b2a1f'; rr(6, -19, 22, 38, 6); cx.fill();                          // cutting deck
    var b = cx.createLinearGradient(0, -12, 0, 12); b.addColorStop(0, '#49c774'); b.addColorStop(1, '#23884a'); cx.fillStyle = b; rr(-24, -12, 40, 24, 7); cx.fill();
    cx.fillStyle = '#17743c'; rr(-2, -9, 16, 18, 4); cx.fill();                            // hood
    cx.fillStyle = '#111'; rr(-26, -15, 12, 6, 2); cx.fill(); rr(-26, 9, 12, 6, 2); cx.fill();
    cx.fillStyle = '#f2f5f3'; cx.beginPath(); cx.arc(-12, 0, 5.5, 0, 6.28); cx.fill();     // driver's hat
    cx.fillStyle = 'rgba(255,255,255,.35)'; rr(-22, -11, 36, 5, 3); cx.fill();
  }
  function plow(t){
    var pulse = .5 + .5 * Math.sin(t * 9);
    var beam = cx.createLinearGradient(34, 0, 150, 0); beam.addColorStop(0, 'rgba(255,246,214,.42)'); beam.addColorStop(1, 'rgba(255,246,214,0)');
    cx.fillStyle = beam; cx.beginPath(); cx.moveTo(34, -9); cx.lineTo(150, -40); cx.lineTo(150, 40); cx.lineTo(34, 9); cx.fill();
    cx.fillStyle = 'rgba(0,0,0,.3)'; rr(-34, -13, 74, 32, 8); cx.fill();
    var b = cx.createLinearGradient(0, -14, 0, 14); b.addColorStop(0, '#ffffff'); b.addColorStop(1, '#cfd8e0'); cx.fillStyle = b; rr(-36, -14, 70, 28, 7); cx.fill();
    cx.fillStyle = '#2fa45a'; cx.fillRect(-36, -3, 34, 6);                                 // brand stripe over the box
    cx.fillStyle = '#1b2a33'; rr(2, -11, 12, 22, 3); cx.fill(); rr(-10, -11, 8, 22, 2); cx.fill();
    cx.fillStyle = '#e9eef2'; rr(-34, -11, 22, 22, 3); cx.fill();
    cx.strokeStyle = '#f2c200'; cx.lineWidth = 5; cx.lineCap = 'round'; cx.beginPath(); cx.moveTo(40, -24); cx.quadraticCurveTo(50, 0, 40, 24); cx.stroke();
    cx.strokeStyle = '#333'; cx.lineWidth = 3; cx.beginPath(); cx.moveTo(34, 0); cx.lineTo(42, 0); cx.stroke();
    glow(-2, 0, 20 + pulse * 22, .2 + .6 * pulse); cx.fillStyle = '#ffb340'; rr(-5, -3, 6, 6, 2); cx.fill();
  }

  function close(){ began = 0; cancelAnimationFrame(raf); clearTimeout(fold); scene.classList.remove('open', 'finished'); }
  scene.onclick = close;

  (function frame(now){
    if(!cv.isConnected) return;                 // the page was redrawn under us
    if(!t0) t0 = now;
    began = t0;
    var t = (now - t0) / 1000, dt = Math.min(.05, (now - last) / 1000 || 0); last = now;
    var p = Math.min(1, t / SECS), rowf = p * ROWS, row = Math.min(ROWS - 1, Math.floor(rowf)), rp = p >= 1 ? 1 : rowf - row;
    var ltr = row % 2 === 0, lead = ltr ? -50 + rp * (W + 100) : W + 50 - rp * (W + 100), vy = row * rh + rh / 2;
    cx.clearRect(0, 0, W, H);
    cx.drawImage(before, 0, 0, W, H);
    cx.save(); cx.beginPath();                  // everything already mown or plowed
    if(row > 0) cx.rect(0, 0, W, row * rh);
    var edge = snow ? 40 : 26;                  // the blade or the deck does the work, not the middle of the machine
    if(p >= 1) cx.rect(0, 0, W, H); else if(ltr) cx.rect(0, row * rh, Math.max(0, lead + edge), rh); else cx.rect(Math.max(0, lead - edge), row * rh, W, rh);
    cx.clip(); cx.drawImage(after, 0, 0, W, H); cx.restore();
    if(p < 1){
      for(var k = 0; k < (snow ? 5 : 3); k++) bits.push({x: lead + (ltr ? (snow ? 44 : -20) : (snow ? -44 : 20)), y: vy + (Math.random() - .5) * rh * .8,
        vx: (ltr ? 1 : -1) * (snow ? 60 + Math.random() * 60 : -30 - Math.random() * 40), vy: (Math.random() - .5) * (snow ? 150 : 60), life: 1, c: snow ? '#ffffff' : (Math.random() < .5 ? '#bfe89a' : '#7cc46a')});
      cx.save(); cx.translate(lead, vy); if(!ltr) cx.scale(-1, 1); if(snow) plow(t); else mower(); cx.restore();
    }
    bits = bits.filter(function(b){ return b.life > 0; });
    bits.forEach(function(b){ b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt * (snow ? 1.6 : 2.2); cx.globalAlpha = Math.max(0, b.life) * .9; cx.fillStyle = b.c; cx.beginPath(); cx.arc(b.x, b.y, snow ? 2 : 1.3, 0, 6.28); cx.fill(); });
    cx.globalAlpha = 1;
    if(snow){
      flakes.forEach(function(fl){ fl.y += (18 + fl.z * 30) * dt; fl.x += Math.sin(t * 1.2 + fl.ph) * 12 * dt; if(fl.y > H + 4){ fl.y = -4; fl.x = Math.random() * W; }
        cx.globalAlpha = .35 + fl.z * .4; cx.fillStyle = '#ffffff'; cx.beginPath(); cx.arc(fl.x, fl.y, fl.z * 1.8, 0, 6.28); cx.fill(); });
      cx.globalAlpha = 1;
      var cold = cx.createLinearGradient(0, 0, 0, H); cold.addColorStop(0, 'rgba(120,160,210,.16)'); cold.addColorStop(1, 'rgba(20,40,70,.22)'); cx.fillStyle = cold; cx.fillRect(0, 0, W, H);
    }else{
      var sun = cx.createLinearGradient(0, 0, W, H); sun.addColorStop(0, 'rgba(255,240,180,.22)'); sun.addColorStop(.5, 'rgba(255,240,180,0)'); sun.addColorStop(1, 'rgba(0,30,10,.25)'); cx.fillStyle = sun; cx.fillRect(0, 0, W, H);
    }
    var vg = cx.createRadialGradient(W / 2, H / 2, H * .3, W / 2, H / 2, W * .75); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.3)'); cx.fillStyle = vg; cx.fillRect(0, 0, W, H);
    if(p >= 1){ began = 0; scene.classList.add('finished'); fold = setTimeout(close, HOLD); return; }
    raf = requestAnimationFrame(frame);
  })(performance.now());
}

return {bar: bar, start: start};
})();

/* ===== app-season.js ===== */
// Lawn & Grounds and Snow & Ice (Jake, 2026-11-30, banner 2026-12-18).
// Both pages open with the same full-width switch, the season you are on filled in solid.
// Under it each page has a banner in the Dashboard's look: the title, the page's numbers
// and its buttons on the left and bottom, and on the right an aerial scene in Jeff White
// Group green. Arriving at a season plays it: a plow clears a snowy lot row by row, or a
// mower stripes a rough lawn. Redraws of the same season show the finished scene at once.
//
// app-jwg-scheduler.js render() puts bar() above the page and calls start(); each page
// puts banner() in its own markup (so its own click handling still reaches the buttons),
// fills the numbers with stats() and calls paint() once the banner is on the page.
window.JJSeason = (function(){
"use strict";

var ROWS = 3, SECS = 7;                      // rows cleared, seconds to do them
// Animations play even with Windows' "reduce motion" on (Jake, 2026-12-17); only a
// phone or tablet that asks for less motion gets the finished scene straight away.
var STILL = matchMedia('(prefers-reduced-motion: reduce) and (pointer: coarse)').matches;
var shown = null;                            // the season the switch last arrived at
var pending = false;                         // arrived, and the scene has not started yet
var began = 0;                               // when the scene now playing started, 0 when none is
// Opening a season draws the page twice in a row (go() draws it, then the tab switch
// draws it again), and the second draw throws away the switch the first one started.
var slid = null;                             // {from, at}: the season the switch last slid away from

var SUN = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"/></svg>';
var FLAKE = '<svg viewBox="0 0 24 24"><path d="M12 2v20M3.5 7l17 10M20.5 7l-17 10M12 6l-2.5-2.5M12 6l2.5-2.5M12 18l-2.5 2.5M12 18l2.5 2.5"/></svg>';

function season(tab){
  if(tab !== 'summer' && tab !== 'winter') throw new Error('JJSeason: unknown season ' + tab);
  return tab;
}
function half(tab, on, icon, name, hint){
  return '<button type="button" class="' + (on ? 'on' : '') + '" data-season="' + tab + '" aria-pressed="' + on + '"><b>' + icon + name + '</b><span>' + hint + '</span></button>';
}
// The switch, drawn at the season we came from so start() can slide it across.
function bar(tab){
  season(tab);
  var from = shown || tab;
  if(from !== tab) slid = {from: from, at: performance.now()};
  else if(slid && performance.now() - slid.at < 250) from = slid.from;
  return '<div class="jjs" data-now="' + tab + '"><div class="jjs-sw' + (from === 'winter' ? ' snow' : '') + '"><span class="jjs-thumb"></span>'
    + half('summer', tab === 'summer', SUN, 'Lawn &amp; Grounds', 'Summer sites &amp; cut days')
    + half('winter', tab === 'winter', FLAKE, 'Snow &amp; Ice', 'Winter sites, salt &amp; contracts')
    + '</div></div>';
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
  if(shown !== tab){ shown = tab; pending = !STILL; began = 0; }
}

// The banner's markup. o = {tab, eyebrow, title, acts}: acts is the page's own buttons.
function banner(o){
  var snow = season(o.tab) === 'winter';
  return '<div class="jjs-ban' + (snow ? ' snow' : '') + '" data-scene="' + o.tab + '">'
    + '<div class="jjs-art"><canvas aria-hidden="true"></canvas></div>'
    + '<div class="jjs-ban-l"><div class="jjs-eye">' + (snow ? FLAKE : SUN) + o.eyebrow + '</div>'
    + '<h1>' + o.title + '</h1><div class="jjs-stats"></div></div>'
    + '<span class="jjs-done">' + (snow ? '❄ Plowed and salted' : '☀ Freshly cut') + '</span>'
    + (o.acts ? '<div class="jjs-acts">' + o.acts + '</div>' : '')
    + '</div>';
}
// The numbers: [{n, label, warn}], warn shows the number in orange.
function stats(ban, list){
  ban.querySelector('.jjs-stats').innerHTML = list.map(function(s){
    return '<div class="jjs-stat"><b' + (s.warn ? ' class="warn"' : '') + '>' + s.n + '</b><span>' + s.label + '</span></div>';
  }).join('');
}

// Draws the scene into the banner: from the top on arrival, carried on if the page was
// redrawn mid-run, otherwise the finished scene straight away.
function paint(ban){
  var cv = ban.querySelector('canvas'), snow = ban.dataset.scene === 'winter';
  if(pending){ pending = false; began = performance.now(); }
  var playing = began && performance.now() - began < SECS * 1000;
  var r = cv.getBoundingClientRect(), D = Math.min(2, devicePixelRatio || 1), W = r.width, H = r.height;
  if(!W || !H) return;                       // drawn while the page is hidden: the next visit draws it again
  cv.width = W * D; cv.height = H * D;
  var cx = cv.getContext('2d'); cx.setTransform(D, 0, 0, D, 0, 0);
  var art = scene(W, H, snow, D);
  if(!playing){ art.draw(cx, 1, 0, 0); ban.classList.add('fin'); return; }
  var last = 0;
  (function frame(now){
    if(!cv.isConnected) return;               // the page was redrawn under us
    var t = (now - began) / 1000, dt = Math.min(.05, (now - last) / 1000 || 0); last = now;
    var p = Math.min(1, t / SECS);
    art.draw(cx, p, t, dt);
    if(p >= 1){ began = 0; ban.classList.add('fin'); return; }
    requestAnimationFrame(frame);
  })(performance.now());
}

// The aerial scene: a "before" layer, an "after" layer uncovered row by row behind the
// machine, and a layer that never changes (snowbanks and pines, or the flower bed,
// sidewalk and trees) on top of both.
function scene(W, H, snow, D){
  var seed = 11; function rnd(){ seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
  function layer(draw){ var c = document.createElement('canvas'); c.width = W * D; c.height = H * D; var g = c.getContext('2d'); g.setTransform(D, 0, 0, D, 0, 0); draw(g); return c; }
  function blob(g, x, y, rad, c0, c1){ var gr = g.createRadialGradient(x - rad * .25, y - rad * .3, rad * .1, x, y, rad); gr.addColorStop(0, c0); gr.addColorStop(1, c1); g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 6.283); g.fill(); }
  var top = snow ? 44 : 30, bot = snow ? H - 44 : H - 46, rh = (bot - top) / ROWS;
  var trees = snow ? [[W * .9, 26, 30], [W * .62, H - 14, 24], [W * .98, H - 30, 26]] : [[W * .88, 24, 36], [W * .56, H - 8, 30], [W * .99, H - 40, 28]];
  var before, after, fixed;
  if(snow){
    before = layer(function(g){
      g.fillStyle = '#e9f0f6'; g.fillRect(0, 0, W, H);
      for(var i = 0; i < 70; i++){ var x = rnd() * W, y = rnd() * H, rr = 20 + rnd() * 60, gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, 'rgba(160,185,215,.22)'); gr.addColorStop(1, 'rgba(160,185,215,0)'); g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
      g.strokeStyle = 'rgba(150,170,195,.35)'; g.lineWidth = 7;           // tyre tracks in the snow
      [top + rh * .8, top + rh * 2.3].forEach(function(yy){ g.beginPath(); g.moveTo(0, yy); g.bezierCurveTo(W * .3, yy - 14, W * .6, yy + 16, W, yy - 4); g.stroke(); });
      for(var j = 0; j < W * H / 40; j++){ g.fillStyle = 'rgba(255,255,255,' + (.4 + rnd() * .6) + ')'; g.fillRect(rnd() * W, rnd() * H, 1.3, 1.3); }
    });
    after = layer(function(g){
      var a = g.createLinearGradient(0, 0, W, H); a.addColorStop(0, '#3b424b'); a.addColorStop(1, '#2c3239'); g.fillStyle = a; g.fillRect(0, 0, W, H);
      for(var j = 0; j < W * H / 14; j++){ g.fillStyle = 'rgba(' + (rnd() < .5 ? '255,255,255' : '0,0,0') + ',' + (rnd() * .09) + ')'; g.fillRect(rnd() * W, rnd() * H, 1.4, 1.4); }
      for(var i = 0; i < 14; i++){ g.fillStyle = 'rgba(20,24,30,.35)'; g.beginPath(); g.ellipse(rnd() * W, rnd() * H, 12 + rnd() * 20, 6 + rnd() * 10, rnd() * 3, 0, 6.283); g.fill(); }
      g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 2.5;          // parking stalls
      for(var x = W * .16; x < W; x += 44){ g.beginPath(); g.moveTo(x, top + 2); g.lineTo(x, top + rh * .85); g.moveTo(x, bot - 2); g.lineTo(x, bot - rh * .85); g.stroke(); }
      g.strokeStyle = 'rgba(242,194,0,.85)'; g.lineWidth = 3; g.setLineDash([22, 16]);
      g.beginPath(); g.moveTo(0, top + rh * 1.5); g.lineTo(W, top + rh * 1.5); g.stroke(); g.setLineDash([]);
    });
    fixed = layer(function(g){
      [[0, 1], [H, -1]].forEach(function(e){                               // snowbanks along both edges
        for(var x = -10; x < W + 20; x += 14){ var rr = 16 + rnd() * 18, y = e[0] + e[1] * (6 + rnd() * 14);
          g.fillStyle = 'rgba(40,60,90,.28)'; g.beginPath(); g.arc(x + 5, y + e[1] * 7, rr, 0, 6.283); g.fill(); blob(g, x, y, rr, '#ffffff', '#cfdbe8'); }
      });
      trees.forEach(function(tr){ var x = tr[0], y = tr[1], s = tr[2];       // snowy pines from above
        g.fillStyle = 'rgba(10,20,35,.35)'; g.beginPath(); g.arc(x + 10, y + 12, s, 0, 6.283); g.fill();
        for(var k = 0; k < 3; k++){ var ss = s * (1 - k * .28); g.fillStyle = ['#1d4d35', '#246044', '#2e7553'][k]; g.beginPath();
          for(var p = 0; p < 16; p++){ var a = p / 16 * 6.283, r2 = p % 2 ? ss * .62 : ss; g.lineTo(x + Math.cos(a) * r2, y + Math.sin(a) * r2); } g.closePath(); g.fill(); }
        for(var d = 0; d < 26; d++){ var a2 = rnd() * 6.283, r3 = rnd() * s * .9; g.fillStyle = 'rgba(255,255,255,' + (.6 + rnd() * .4) + ')'; g.beginPath(); g.arc(x + Math.cos(a2) * r3, y + Math.sin(a2) * r3, 1.5 + rnd() * 2.6, 0, 6.283); g.fill(); }
      });
    });
  } else {
    before = layer(function(g){
      g.fillStyle = '#2f6e37'; g.fillRect(0, 0, W, H); g.lineWidth = 1.3;
      var cols = ['#245a2c', '#3d8a45', '#4d9a4c', '#2a6331', '#6aa955', '#7fb862'];
      for(var i = 0; i < W * H / 7; i++){ var x = rnd() * W, y = rnd() * H, a = -1.57 + (rnd() - .5) * 2.6; g.strokeStyle = cols[(rnd() * 6) | 0]; g.globalAlpha = .4 + rnd() * .5;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 10, y + Math.sin(a) * 10 * (.5 + rnd())); g.stroke(); }
      g.globalAlpha = 1;
      for(var j = 0; j < 40; j++){ g.fillStyle = rnd() < .5 ? 'rgba(250,230,90,.9)' : 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(rnd() * W, rnd() * H, 1.8, 0, 6.283); g.fill(); }
    });
    after = layer(function(g){
      for(var i = 0; i < ROWS * 2 + 2; i++){ g.fillStyle = i % 2 ? '#4bb866' : '#3b9f55'; g.fillRect(0, top - rh / 2 + i * rh / 2, W, rh / 2 + 1); }
      g.lineWidth = 1; var cols = ['#56c472', '#36924d', '#62cf7c'];
      for(var j = 0; j < W * H / 11; j++){ var x = rnd() * W, y = rnd() * H; g.strokeStyle = cols[(rnd() * 3) | 0]; g.globalAlpha = .35 + rnd() * .4; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - .5) * 2, y - 4); g.stroke(); }
      g.globalAlpha = 1;
      var sh = g.createLinearGradient(0, 0, W, H); sh.addColorStop(0, 'rgba(255,250,210,.18)'); sh.addColorStop(.6, 'rgba(255,250,210,0)'); g.fillStyle = sh; g.fillRect(0, 0, W, H);
    });
    fixed = layer(function(g){
      var x, edge = function(xx){ return top - 10 + Math.sin(xx / 37) * 6; };
      g.fillStyle = '#4a2f1c'; g.beginPath(); g.moveTo(0, 0); g.lineTo(W, 0);    // the flower bed
      for(x = W; x >= 0; x -= 20) g.lineTo(x, edge(x)); g.closePath(); g.fill();
      g.strokeStyle = '#2e1c10'; g.lineWidth = 3; g.beginPath(); for(x = 0; x <= W; x += 20) g.lineTo(x, edge(x)); g.stroke();
      var petals = ['#ff7a59', '#ffd23f', '#f4f1ea', '#e85d9a'];
      for(x = 12; x < W; x += 26){ var y = 6 + rnd() * (top - 24); blob(g, x, y, 7, '#4f9a42', '#2f6a2a'); g.fillStyle = petals[(rnd() * 4) | 0];
        for(var p = 0; p < 5; p++){ g.beginPath(); g.arc(x + (rnd() - .5) * 10, y + (rnd() - .5) * 10, 2, 0, 6.283); g.fill(); } }
      var sy = bot + 8; g.fillStyle = '#d8d4c8'; g.fillRect(0, sy, W, H - sy);   // the sidewalk
      g.fillStyle = '#bfbab0'; g.fillRect(0, sy, W, 3); g.strokeStyle = 'rgba(120,115,105,.45)'; g.lineWidth = 1.5;
      for(x = 20; x < W; x += 46){ g.beginPath(); g.moveTo(x, sy); g.lineTo(x, H); g.stroke(); }
      trees.forEach(function(tr){ var tx = tr[0], ty = tr[1], s = tr[2];       // round trees and their shadows
        g.fillStyle = 'rgba(8,30,12,.4)'; g.beginPath(); g.ellipse(tx + 16, ty + 18, s * 1.05, s * .9, 0, 0, 6.283); g.fill();
        for(var k = 0; k < 9; k++){ var a = k / 9 * 6.283; blob(g, tx + Math.cos(a) * s * .45, ty + Math.sin(a) * s * .45, s * .55, '#5fb24f', '#2d6b2c'); }
        blob(g, tx, ty, s * .6, '#74c45d', '#3a8a37');
        for(var d = 0; d < 18; d++){ var a3 = rnd() * 6.283, r4 = rnd() * s * .8; g.fillStyle = 'rgba(190,240,140,.35)'; g.beginPath(); g.arc(tx + Math.cos(a3) * r4 - 4, ty + Math.sin(a3) * r4 - 4, 2 + rnd() * 3, 0, 6.283); g.fill(); }
      });
    });
  }

  var cx;
  function rr(x, y, w, h, rad){ cx.beginPath(); cx.moveTo(x + rad, y); cx.arcTo(x + w, y, x + w, y + h, rad); cx.arcTo(x + w, y + h, x, y + h, rad); cx.arcTo(x, y + h, x, y, rad); cx.arcTo(x, y, x + w, y, rad); cx.closePath(); }
  function mower(){                             // seen from above, pointing right
    cx.fillStyle = 'rgba(0,0,0,.3)'; rr(-20, -12, 52, 34, 9); cx.fill();
    cx.fillStyle = '#1b2a1f'; rr(6, -19, 22, 38, 6); cx.fill();                          // cutting deck
    var b = cx.createLinearGradient(0, -12, 0, 12); b.addColorStop(0, '#ff9f43'); b.addColorStop(1, '#e8711a'); cx.fillStyle = b; rr(-24, -12, 40, 24, 7); cx.fill();
    cx.fillStyle = '#c85d10'; rr(-2, -9, 16, 18, 4); cx.fill();                            // hood
    cx.fillStyle = '#111'; rr(-26, -15, 12, 6, 2); cx.fill(); rr(-26, 9, 12, 6, 2); cx.fill();
    cx.fillStyle = '#f2f5f3'; cx.beginPath(); cx.arc(-12, 0, 5.5, 0, 6.283); cx.fill();  // driver's hat
    cx.fillStyle = 'rgba(255,255,255,.35)'; rr(-22, -11, 36, 5, 3); cx.fill();
  }
  function plow(t){
    var pulse = .5 + .5 * Math.sin(t * 9);
    var beam = cx.createLinearGradient(40, 0, 170, 0); beam.addColorStop(0, 'rgba(255,246,214,.45)'); beam.addColorStop(1, 'rgba(255,246,214,0)');
    cx.fillStyle = beam; cx.beginPath(); cx.moveTo(40, -10); cx.lineTo(170, -46); cx.lineTo(170, 46); cx.lineTo(40, 10); cx.fill();
    cx.fillStyle = 'rgba(0,0,0,.32)'; rr(-34, -12, 76, 34, 8); cx.fill();
    var b = cx.createLinearGradient(0, -15, 0, 15); b.addColorStop(0, '#fff'); b.addColorStop(1, '#cfd8e0'); cx.fillStyle = b; rr(-38, -15, 74, 30, 7); cx.fill();
    cx.fillStyle = '#16833f'; cx.fillRect(-38, -3, 36, 6);                                // brand stripe over the box
    cx.fillStyle = '#1b2a33'; rr(2, -12, 13, 24, 3); cx.fill();                           // cab glass
    cx.strokeStyle = '#f2c200'; cx.lineWidth = 6; cx.lineCap = 'round'; cx.beginPath(); cx.moveTo(42, -26); cx.quadraticCurveTo(53, 0, 42, 26); cx.stroke();
    cx.fillStyle = 'rgba(255,179,64,' + (.4 + .6 * pulse) + ')'; rr(-6, -3, 7, 6, 2); cx.fill();
  }

  var bits = [], flakes = [];
  for(var f = 0; f < 120; f++) flakes.push({x: rnd() * W, y: rnd() * H, z: .4 + rnd(), ph: rnd() * 6.28});
  // p = how far along, 0 to 1; t = seconds since it started; dt = seconds since the last frame.
  function draw(ctx, p, t, dt){
    cx = ctx;
    var rowf = p * ROWS, row = Math.min(ROWS - 1, Math.floor(rowf)), rp = p >= 1 ? 1 : rowf - row;
    var ltr = row % 2 === 0, lead = ltr ? -60 + rp * (W + 120) : W + 60 - rp * (W + 120), vy = top + row * rh + rh / 2;
    cx.clearRect(0, 0, W, H);
    cx.drawImage(before, 0, 0, W, H);
    cx.save(); cx.beginPath();                  // everything already cleared or mown
    var edge = snow ? 44 : 26;                  // the blade or the deck does the work, not the middle of the machine
    if(p >= 1) cx.rect(0, 0, W, H);
    else { cx.rect(0, 0, W, top + row * rh); if(ltr) cx.rect(0, top + row * rh, Math.max(0, lead + edge), rh); else cx.rect(Math.max(0, lead - edge), top + row * rh, W, rh); }
    cx.clip(); cx.drawImage(after, 0, 0, W, H); cx.restore();
    cx.drawImage(fixed, 0, 0, W, H);
    if(p < 1){
      for(var k = 0; k < (snow ? 6 : 3); k++) bits.push({x: lead + (ltr ? (snow ? 48 : -20) : (snow ? -48 : 20)), y: vy + (Math.random() - .5) * rh * .7,
        vx: (ltr ? 1 : -1) * (snow ? 60 + Math.random() * 70 : -30 - Math.random() * 40), vy: (Math.random() - .5) * (snow ? 160 : 60), life: 1, c: snow ? '#fff' : (Math.random() < .5 ? '#bfe89a' : '#7cc46a')});
      cx.save(); cx.translate(lead, vy); if(!ltr) cx.scale(-1, 1); cx.scale(1.15, 1.15); if(snow) plow(t); else mower(); cx.restore();
    }
    bits = bits.filter(function(b){ return b.life > 0; });
    bits.forEach(function(b){ b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt * (snow ? 1.5 : 2.2); cx.globalAlpha = Math.max(0, b.life) * .9; cx.fillStyle = b.c; cx.beginPath(); cx.arc(b.x, b.y, snow ? 2.2 : 1.4, 0, 6.283); cx.fill(); });
    cx.globalAlpha = 1;
    if(snow){
      flakes.forEach(function(fl){ fl.y += (16 + fl.z * 28) * dt; fl.x += Math.sin(t * 1.2 + fl.ph) * 12 * dt; if(fl.y > H + 4){ fl.y = -4; fl.x = Math.random() * W; }
        cx.globalAlpha = .4 + fl.z * .4; cx.fillStyle = '#fff'; cx.beginPath(); cx.arc(fl.x, fl.y, fl.z * 1.9, 0, 6.283); cx.fill(); });
      cx.globalAlpha = 1;
    } else {
      var s = cx.createLinearGradient(W, 0, 0, H); s.addColorStop(0, 'rgba(255,236,170,.22)'); s.addColorStop(.5, 'rgba(255,236,170,0)'); cx.fillStyle = s; cx.fillRect(0, 0, W, H);
    }
  }
  return {draw: draw};
}

return {bar: bar, start: start, banner: banner, stats: stats, paint: paint};
})();

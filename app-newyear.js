/* New Year fireworks (Jake, 2026-12-30). The little truck drives in, fires them off the
   back, and one big shell bursts into the year. About ten seconds; a click or any key ends it.
   app.js and jeff.html call greet() once their home screen is up. To see it any time:
   JJNewYear.play({year:2027, words:'Happy New Year!'}) */
window.JJNewYear = (function(){
"use strict";
var COLOURS = ['#30d158', '#a6f5bd', '#ffd166', '#ffffff', '#ff8a4c', '#6fd3ff'];
var GOLD = '#ffd166', END = 10.2;
var box = null;

function play(o){
  if(box) return;
  box = document.createElement('div');
  box.style.cssText = 'position:fixed;inset:0;z-index:99999;cursor:pointer;opacity:0;transition:opacity .6s;overflow:hidden;background:linear-gradient(180deg,rgba(3,10,18,.97),rgba(4,22,17,.94))';
  box.innerHTML = '<canvas style="position:absolute;inset:0;width:100%;height:100%"></canvas>'
    + '<div style="position:absolute;left:0;right:0;top:56%;text-align:center;color:#fff;font:700 clamp(24px,3.4vw,52px)/1.1 Geist,Inter,system-ui,sans-serif;letter-spacing:-.03em;opacity:0;transform:translateY(14px);transition:opacity .8s,transform .8s"></div>'
    + '<img src="assets/mascots/truck-r.webp" alt="" style="position:absolute;bottom:14px;left:0;width:clamp(150px,15vw,230px)">';
  document.body.appendChild(box);
  var cv = box.children[0], ctx = cv.getContext('2d'), words = box.children[1], truck = box.children[2];
  words.textContent = o.words;
  var W = innerWidth, H = innerHeight, D = Math.min(devicePixelRatio || 1, 2);
  cv.width = W * D; cv.height = H * D;
  var shells = [], sparks = [], flashes = [], t = 0, last = 0, next = 1.7, big = false, raf = 0;
  requestAnimationFrame(function(){ if(box) box.style.opacity = 1; });

  function rnd(a, b){ return a + Math.random() * (b - a); }
  function bed(){ var r = truck.getBoundingClientRect(); return [r.left + r.width * .25, r.top + r.height * .32]; }
  // A shell climbs from the truck to (x, y) and bursts there.
  function fire(x, y, kind){
    var b = bed();
    shells.push({x0:b[0], y0:b[1], x1:x, y1:y, k:0, rise:rnd(.85, 1.1), kind:kind, col:COLOURS[Math.floor(Math.random() * COLOURS.length)]});
  }
  function spark(x, y, vx, vy, life, col, more){ sparks.push(Object.assign({x:x, y:y, vx:vx, vy:vy, life:life, age:0, col:col, size:2, fall:70, drag:1.5}, more)); }
  function burst(s){
    var n, a, v, R = Math.min(W, H) * .62;
    flashes.push({x:s.x1, y:s.y1, age:0, r:s.kind === 'year' ? 420 : 210});
    if(s.kind === 'year'){
      yearDots().forEach(function(p){ a = rnd(0, 6.283); v = rnd(.2, 1) * R; spark(s.x1, s.y1, Math.cos(a) * v, Math.sin(a) * v, rnd(6, 6.8), Math.random() < .25 ? '#fff' : GOLD, {home:p, size:Math.max(3, Math.min(W * .3, H * .42) / 62), ph:rnd(0, 6)}); });
      words.style.opacity = 1; words.style.transform = 'none';
    } else if(s.kind === 'ring'){
      for(n = 0; n < 70; n++){ a = n / 70 * 6.283; spark(s.x1, s.y1, Math.cos(a) * R * .8, Math.sin(a) * R * .8, rnd(1.2, 1.5), s.col); }
      for(n = 0; n < 40; n++){ a = rnd(0, 6.283); v = rnd(0, .4) * R; spark(s.x1, s.y1, Math.cos(a) * v, Math.sin(a) * v, rnd(1, 1.4), '#fff'); }
    } else if(s.kind === 'willow'){
      for(n = 0; n < 110; n++){ a = rnd(0, 6.283); v = Math.sqrt(Math.random()) * R * .8; spark(s.x1, s.y1, Math.cos(a) * v, Math.sin(a) * v, rnd(2, 2.8), GOLD, {fall:130, drag:1.9, tail:.16}); }
    } else {
      for(n = 0; n < 150; n++){ a = rnd(0, 6.283); v = Math.sqrt(rnd(.1, 1)) * R; spark(s.x1, s.y1, Math.cos(a) * v, Math.sin(a) * v, rnd(1.1, 1.8), Math.random() < .2 ? '#fff' : s.col); }
    }
  }
  // Where each spark of the big one ends up: dots that spell the year.
  function yearDots(){
    var c = document.createElement('canvas'), g = c.getContext('2d'), size = Math.min(W * .3, H * .42), out = [], step = Math.max(4, size / 36);
    c.width = W; c.height = Math.ceil(size * 1.2);
    g.font = '800 ' + size + 'px Geist,Inter,system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(o.year, W / 2, c.height / 2);
    var px = g.getImageData(0, 0, c.width, c.height).data;
    for(var y = 0; y < c.height; y += step) for(var x = 0; x < W; x += step) if(px[(Math.floor(y) * c.width + Math.floor(x)) * 4 + 3] > 120) out.push([x + rnd(-1, 1), y + H * .33 - c.height / 2 + rnd(-1, 1)]);
    return out;
  }

  function draw(now){
    raf = requestAnimationFrame(draw);
    var dt = last ? Math.min(.04, (now - last) / 1000) : 0; last = now; t += dt;
    // the truck: in from the left, parked in the middle, off to the right at the end
    var tw = truck.offsetWidth, mid = W / 2 - tw / 2, k = Math.min(1, t / 1.5), away = Math.max(0, t - 8.3), x = -tw + (mid + tw) * (1 - Math.pow(1 - k, 3)) + away * away * W * .5;
    truck.style.transform = 'translate(' + x + 'px,' + (k < 1 || away ? Math.abs(Math.sin(t * 16)) * -3 : 0) + 'px)';
    if(!big && t > 2.5){ big = true; fire(W / 2, H * .33, 'year'); }
    if(t > next && t < 8){
      next = t + (t > 6.6 ? rnd(.12, .25) : rnd(.35, .6));        // the last second and a half is the finale
      var side = Math.random() < .5 ? rnd(.07, .3) : rnd(.7, .93);
      fire(W * side, H * rnd(.12, .48), ['ball', 'ball', 'ring', 'willow'][Math.floor(Math.random() * 4)]);
    }
    ctx.setTransform(D, 0, 0, D, 0, 0); ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    shells = shells.filter(function(s){
      s.k += dt / s.rise;
      if(s.k >= 1){ burst(s); return false; }
      var e = 1 - Math.pow(1 - s.k, 2), f = 1 - Math.pow(1 - Math.max(0, s.k - .09), 2), dx = s.x1 - s.x0, dy = s.y1 - s.y0;
      ctx.strokeStyle = GOLD; ctx.globalAlpha = .9; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(s.x0 + dx * f, s.y0 + dy * f); ctx.lineTo(s.x0 + dx * e, s.y0 + dy * e); ctx.stroke();
      spark(s.x0 + dx * e, s.y0 + dy * e, rnd(-20, 20), rnd(10, 50), .4, GOLD, {size:1.2});
      return true;
    });
    flashes = flashes.filter(function(f){
      f.age += dt * 2.6; if(f.age >= 1) return false;
      var g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r); g.addColorStop(0, 'rgba(255,246,214,.75)'); g.addColorStop(1, 'rgba(255,246,214,0)');
      ctx.globalAlpha = 1 - f.age; ctx.fillStyle = g; ctx.fillRect(f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      return true;
    });
    sparks = sparks.filter(function(p){
      p.age += dt; if(p.age >= p.life) return false;
      if(p.home && p.age > .55 && p.life - p.age > 1.3){          // pulled into its place in the year
        p.vx += ((p.home[0] - p.x) * 40 - p.vx * 11) * dt; p.vy += ((p.home[1] - p.y) * 40 - p.vy * 11) * dt;
      } else { var d = Math.exp(-p.drag * dt); p.vx *= d; p.vy = p.vy * d + p.fall * dt; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      ctx.globalAlpha = p.home ? Math.min(1, (p.life - p.age) / 1.2) * (.72 + .28 * Math.sin(t * 7 + p.ph)) : Math.min(1, (1 - p.age / p.life) * 1.7);
      var q = p.tail || .05;
      ctx.strokeStyle = p.col; ctx.lineWidth = p.size; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * q - .1, p.y - p.vy * q); ctx.stroke();
      return true;
    });
    ctx.globalAlpha = 1;
    if(t > END) stop();
  }
  function stop(){
    if(!box) return;
    var b = box; box = null; b.style.opacity = 0; b.style.pointerEvents = 'none';
    removeEventListener('keydown', stop);
    setTimeout(function(){ cancelAnimationFrame(raf); b.remove(); }, 600);
  }
  box.addEventListener('click', stop); addEventListener('keydown', stop);
  raf = requestAnimationFrame(draw);
}
// Once per person per year, the first time they open the app in January. The year is kept on
// their login, so a second computer or the phone doesn't play it again. It is written down
// first: if that fails nothing plays, rather than playing on every visit.
async function greet(db){
  var now = new Date(), year = now.getFullYear();
  if(now.getMonth() !== 0) return;
  var me = await db.auth.getUser();              // asked fresh: the saved session can be weeks old
  if(me.error) throw me.error;
  if(me.data.user.user_metadata.fireworks_year === year) return;
  var saved = await db.auth.updateUser({data:{fireworks_year:year}});
  if(saved.error) throw saved.error;
  play({year:year, words:'Happy New Year!'});
}
return {play:play, greet:greet};
})();

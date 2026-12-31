/* The town in the Dashboard header (Jake, mockups approved 2026-12-26).
   A painted town seen from above. Trucks back into the driveways, leave a bin, people carry
   boxes out of the garage (its roof comes off) until the bin is full, and a truck takes it.

   What is real in it:
     - the stops: renderDayRoad() in app.js hands over today's bin stops with setDay().
       Each gets a driveway; pointing at one says who, where and whether it is done, and a
       click opens the job. The trucks themselves are play: they go on all day whatever the
       real ones do, and houses past the last real stop have no label.
     - the light: sunrise and sunset for the yard, worked out from the date.
     - the snow: Open-Meteo, the feed the office TV reads. White when snow is on the ground
       at the yard and all through December to March (Jake, 2026-12-30: a thaw must not
       bring summer back), flakes when it is falling.

   app-desk-look.js calls open(hero) and close(). Nothing is drawn while the header is
   scrolled away, on another page or in a hidden tab. */
window.JJTown = (function(){
"use strict";

var V = 1254, VH = 706, TOP = 119;           // the picture's units, and the highest the header's cut starts
// The street is longer than the picture: it carries on to the left as mirrored copies, whose
// edges always meet. The real picture is the one on the right, clear of the greeting.
var TILES = 4, LEFT = -(TILES - 1) * V;
var SHOW = 673;                              // how much of the picture's height the header shows: more = smaller town
var LAT = 44.404, LON = -79.691;             // the yard
var ROAD = [[0,371.6],[30,379.6],[60,391.1],[90,397.6],[120,399.3],[150,399.8],[180,401],[210,399.5],[240,400.5],[270,403.1],[300,406],[330,405.2],[360,397.2],[390,386.9],[420,377.9],[450,376.6],[480,367.2],[510,362.6],[540,360],[570,366.9],[600,362],[630,357.2],[660,352.5],[690,355.3],[720,357.3],[750,356.1],[780,351.8],[810,348],[840,349.9],[870,355.3],[1050,358.6],[1080,359.3],[1110,356.6],[1140,358.9],[1200,357.6],[1230,359.5]];
var LAMPS = [[90,340],[350,350],[467,320],[745,303],[945,322],[1175,312],[233,442],[633,397],[662,495],[1024,405]];
var WINDOWS = [[166,322],[400,286],[630,274],[826,272],[1008,286]];
var SHIRTS = ['#d9534f','#3b82c4','#e0a23a','#7a5bc7','#2f9e8f','#c75b9b'];
// Only a touch screen that asks for less motion gets a still picture (same rule as app-desk-look.js).
var STILL = matchMedia('(prefers-reduced-motion: reduce) and (pointer: coarse)').matches;
var GAP = STILL ? 60000 : 30;                // ms between drawings: about 30 a second is plenty

var hero = null, cv, ctx, tip, watchers = [], weatherTimer = 0, raf = 0, seen = false;
var W = 0, H = 0, S = 1, DPR = 1, last = 0;
var art = null, ready = false;
var mouse = {x:-999, y:-999, inside:false}, pan = 0, panX = 0, hot = null, tipFor = '';
var legs = [], turn = 0;
function winter(){ var m = new Date().getMonth(); return m === 11 || m < 3; }   // December to March
var ground = winter() ? 1 : 0, falling = false, snowLevel = ground, weatherIn = false, look = null;

// Where a spot on the long street is in the picture itself.
function fold(x){ x = Math.abs(x) % (2 * V); return x > V ? 2 * V - x : x; }
function roadY(x){
  x = fold(x);
  if(x <= ROAD[0][0]) return ROAD[0][1];
  for(var i = 0; i < ROAD.length - 1; i++) if(x <= ROAD[i+1][0]){ var a = ROAD[i], b = ROAD[i+1]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); }
  return ROAD[ROAD.length - 1][1];
}
function smooth(a, b, x){ var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function ease(t){ return t * t * (3 - 2 * t); }

// ── the driveways, easiest to see first ──  side -1 = house above the road, 1 = below it
// state: want (waiting for a bin) · loading (people filling it) · full (waiting for a truck) · none
var SPOTS = [[829,-1],[611,-1],[412,-1],[185,-1],[315,1],[190,1],[-190,1],[-185,-1],[-315,1],[-412,-1],[-611,-1],[-829,-1]].map(function(d, i){
  var ry = roadY(d[0]), s = {dx:d[0], side:d[1], by:ry + d[1] * 52, parkY:ry + d[1] * 40, gy:ry + d[1] * 118, glow:0, idle:0, leg:null, state:'loading', fill:i * .15 % .9, busy:false, lifting:false};
  s.people = [0, 1].map(function(n){ return {p:n * .5, out:true, shirt:SHIRTS[(i * 2 + n) % SHIRTS.length], x:s.dx, y:s.gy, a:0, show:0}; });
  return s;
});
var trucks = [], nextJob = 2;

// ── today's real stops ──
function key(l){ return l.j.id + l.leg; }
function start(s, leg){
  s.leg = leg;
  s.state = leg && leg.leg === 'pickup' ? 'full' : 'want';
  s.fill = s.state === 'full' ? 1 : 0;
}
// The next stop that no driveway is showing, or null when they all have one.
function nextLeg(){
  var shown = SPOTS.map(function(s){ return s.leg && key(s.leg); });
  for(var n = 0; n < legs.length; n++){
    var l = legs[(turn + n) % legs.length];
    if(shown.indexOf(key(l)) < 0){ turn = (turn + n + 1) % legs.length; return l; }
  }
  return null;
}
function setDay(list){
  legs = list; turn = 0;
  var now = {}; legs.forEach(function(l){ now[key(l)] = l; });
  // Same stop, fresh status. A stop that left the day leaves its driveway unlabelled.
  SPOTS.forEach(function(s){ if(s.leg) s.leg = now[key(s.leg)] || null; });
  SPOTS.forEach(function(s){ if(!s.leg && !s.busy){ var l = nextLeg(); if(l) start(s, l); } });
  tipFor = '';
}

// ── the real sky ──
function hourNow(){ var d = new Date(); return look ? look.hour : d.getHours() + d.getMinutes() / 60; }
// How much daylight there is, 0 to 1, from the sun's own times at the yard (good to ~15 min).
function daylight(){
  var d = new Date(), day = (d - new Date(d.getFullYear(), 0, 0)) / 864e5;
  var tilt = -23.44 * Math.cos(2 * Math.PI * (day + 10) / 365) * Math.PI / 180;
  var half = Math.acos(-Math.tan(LAT * Math.PI / 180) * Math.tan(tilt)) * 12 / Math.PI;
  var noon = 12 - d.getTimezoneOffset() / 60 - LON / 15, h = hourNow();
  return smooth(noon - half - .5, noon - half + .8, h) * (1 - smooth(noon + half - .8, noon + half + .5, h));
}
async function weather(){
  try {
    var r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=' + LAT + '&longitude=' + LON + '&current=weather_code,snow_depth&timezone=auto');
    if(!r.ok) throw new Error('HTTP ' + r.status);
    var c = (await r.json()).current;
    falling = [71, 73, 75, 77, 85, 86].indexOf(c.weather_code) >= 0;
    ground = winter() || c.snow_depth >= .01 ? 1 : falling ? .5 : 0;   // metres: a centimetre makes it white
    if(!weatherIn){ weatherIn = true; snowLevel = ground; }   // no slow snowfall on opening the page
  } catch(e){ console.warn('town weather:', e); }             // stays as it was, asked again later
}

// ── snow lying on the road, at half size; trucks cut tracks through it ──
var cover = document.createElement('canvas'), mask = document.createElement('canvas'), cx2 = cover.getContext('2d'), coverAt = 0;
cover.width = mask.width = TILES * V / 2; cover.height = mask.height = VH / 2;
(function(){
  var m = mask.getContext('2d'); m.strokeStyle = '#fff'; m.lineCap = m.lineJoin = 'round';
  for(var n = 0; n < TILES; n++){            // one picture at a time, every other one mirrored
  m.setTransform(n % 2 ? -.5 : .5, 0, 0, .5, (-LEFT - (n % 2 ? n - 1 : n) * V) / 2, 0);
  m.lineWidth = 50; m.beginPath(); m.moveTo(-40, ROAD[0][1]); ROAD.forEach(function(p){ m.lineTo(p[0], p[1]); }); m.lineTo(V + 40, ROAD[ROAD.length - 1][1]); m.stroke();
  m.lineWidth = 34; m.beginPath(); m.moveTo(512, 345); m.lineTo(512, 100); m.stroke();
  m.beginPath(); m.moveTo(966, 380); m.lineTo(966, 720); m.stroke();
  }
})();
// Once a second: a thinner layer every drawing would round away to nothing.
function roadSnow(t, snowing){
  if(t - coverAt < 1) return;
  coverAt = t;
  cx2.globalCompositeOperation = snowing ? 'source-over' : 'destination-out';
  cx2.fillStyle = 'rgba(244,248,255,.05)'; cx2.fillRect(0, 0, cover.width, cover.height);
  cx2.globalCompositeOperation = 'destination-in'; cx2.drawImage(mask, 0, 0);
}

var flies = [], flakes = [], clouds = [], i;
for(i = 0; i < 96; i++) flies.push({x:LEFT + Math.random() * TILES * V, y:120 + Math.random() * 360, vx:0, vy:0, ph:Math.random() * 6});
for(i = 0; i < 150; i++) flakes.push({x:Math.random(), y:Math.random(), r:Math.random() * 1.9 + .8, s:Math.random() * .5 + .5, ph:Math.random() * 6});
for(i = 0; i < 16; i++) clouds.push({x:LEFT + Math.random() * TILES * V, y:120 + Math.random() * 360, r:90 + Math.random() * 70, v:8 + Math.random() * 6});

// ── the trucks ──
// A delivery comes from the yard end (right) with an empty bin; a pickup comes in from the
// left and carries the full bin on toward the yard. Both drive just past and back in.
function send(s){
  var deliver = s.state === 'want', dir = deliver ? -1 : 1;
  s.busy = true;
  trucks.push({s:s, deliver:deliver, dir:dir, lane:dir * 13, ex:dir * 36, x:deliver ? V + 80 : V - W / S - 120, y:0, h:0, phase:'in', t:0, speed:0, cargo:deliver ? 0 : -1});
}
function schedule(dt){
  SPOTS.forEach(function(s){ if(s.state === 'none' && !s.busy){ s.idle -= dt; if(s.idle <= 0) start(s, nextLeg()); } });
  nextJob -= dt; if(nextJob > 0 || trucks.length >= 5) return;
  var todo = SPOTS.filter(function(s){ return (s.state === 'want' || s.state === 'full') && !s.busy; });
  if(todo.length) send(todo[Math.floor(Math.random() * todo.length)]);
  nextJob = 1.5 + Math.random() * 2;
}
function along(k){ k.y = roadY(k.x) + k.lane; k.h = Math.atan2((roadY(k.x + 12) - roadY(k.x - 12)) * k.dir, 24 * k.dir); }
// Moves one truck on; false once it has driven off the picture.
function drive(k, dt){
  var s = k.s, stopX = s.dx + k.ex, laneY = roadY(stopX) + k.lane, rise = s.parkY - laneY;
  if(k.phase === 'in'){
    var left = (stopX - k.x) * k.dir, want = left < 90 ? Math.max(16, left * 1.6) : 150;
    k.speed += (want - k.speed) * Math.min(1, dt * 3); k.x += k.dir * k.speed * dt; along(k);
    if(left <= 1.5){ k.phase = 'back'; k.t = 0; }
  } else if(k.phase === 'back' || k.phase === 'out'){
    k.t += dt / (k.phase === 'back' ? 3 : 2.4);
    var e = ease(Math.min(1, k.t)), th = (k.phase === 'back' ? e : 1 - e) * Math.PI / 2;
    k.x = s.dx + k.ex * (1 - Math.sin(th)); k.y = laneY + rise * (1 - Math.cos(th));
    k.h = Math.atan2(-rise * Math.sin(th), k.ex * Math.cos(th));      // the cab always points back at the road
    if(k.t >= 1){
      if(k.phase === 'back'){ k.phase = 'work'; k.t = 0; if(!k.deliver) s.lifting = true; }
      else { k.phase = 'leave'; k.speed = 30; }
    }
  } else if(k.phase === 'work'){
    k.t += dt / 1.5;
    if(k.t >= 1){
      if(k.deliver){ s.state = 'loading'; s.fill = 0; k.cargo = -1; s.people.forEach(function(p, n){ p.p = n * .5; p.out = true; }); }
      else { s.state = 'none'; s.leg = null; s.lifting = false; s.idle = 4 + Math.random() * 8; k.cargo = 1; }
      k.phase = 'out'; k.t = 0;
    }
  } else {
    k.speed += (165 - k.speed) * Math.min(1, dt * 1.5); k.x += k.dir * k.speed * dt; along(k);
    if(k.x < V - W / S - 150 || k.x > V + 110){ s.busy = false; return false; }
  }
  return true;
}
function binArt(fill){ return fill < .3 ? art.bin : fill < .72 ? art['bin-half'] : art['bin-full']; }

// ── one drawing ──
function draw(now){
  var dt = Math.min(.05, (now - last) / 1000), t = now / 1000; last = now;
  var day = daylight(), night = 1 - day;
  var snowing = look ? look.falling : falling, white = look ? look.ground : ground;
  snowLevel += Math.max(-dt / 10, Math.min(dt / 14, white - snowLevel));
  pan += ((mouse.inside ? (mouse.y / H - .5) * 24 : 0) - pan) * Math.min(1, dt * 2.5);
  panX += ((mouse.inside ? mouse.x / W - .5 : 0) - panX) * Math.min(1, dt * 2.5);
  var oy = Math.min(TOP, VH - H / S - 13) + pan, ox = V - W / S - 40 * (.5 - panX);
  function sx(x){ return (x - ox) * S; }
  function sy(y){ return (y - oy) * S; }
  function whole(im){
    for(var n = 0; n < TILES; n++){
      var x = sx(-n * V); if(x + V * S < 0) break;
      if(n % 2){ ctx.save(); ctx.translate(x + V * S, 0); ctx.scale(-1, 1); ctx.drawImage(im, -1, -oy * S, V * S + 2, VH * S); ctx.restore(); }   // a hair wider, so no seam shows
      else ctx.drawImage(im, x, -oy * S, V * S, VH * S);
    }
  }
  function each(list, fn){                    // a light in the picture, once for every copy of it on screen
    for(var n = 0; n < TILES; n++) list.forEach(function(l, i){
      var x = sx(n % 2 ? -(n - 1) * V - l[0] : -n * V + l[0]); if(x > -90 && x < W + 90) fn(x, sy(l[1]), i);
    });
  }
  function glow(x, y, r, a, col){ var g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(' + col + ',' + a + ')'); g.addColorStop(1, 'rgba(' + col + ',0)'); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); }

  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if(snowLevel < 1) whole(art.summer);
  if(snowLevel > 0){ ctx.globalAlpha = ease(snowLevel); whole(art.winter); ctx.globalAlpha = 1; }
  roadSnow(t, snowing);
  ctx.globalAlpha = .75; ctx.drawImage(cover, sx(LEFT), sy(0), TILES * V * S, VH * S); ctx.globalAlpha = 1;
  if(snowLevel < .5) clouds.forEach(function(c){
    c.x += c.v * dt; if(c.x - c.r > V) c.x = LEFT - c.r;
    glow(sx(c.x), sy(c.y), c.r * S, .2 * day, '8,24,20');
  });

  hot = null;
  if(mouse.inside) SPOTS.forEach(function(s){ if(s.leg && Math.abs(mouse.x - sx(s.dx)) < Math.max(20, 30 * S) && Math.abs(mouse.y - sy((s.by + s.gy) / 2)) < 52 * S) hot = s; });
  hero.style.cursor = hot ? 'pointer' : '';

  function person(p){
    var u = S * 1.75, step = Math.sin(t * 11 + p.x) * 1.2 * u;
    ctx.save(); ctx.translate(sx(p.x), sy(p.y)); ctx.globalAlpha = p.show; ctx.rotate(p.a);
    ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(1.5 * u, 2 * u, 5.5 * u, 4 * u, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#39424e'; ctx.fillRect(-2.5 * u + step, -3.6 * u, 3 * u, 2.2 * u); ctx.fillRect(-2.5 * u - step, 1.4 * u, 3 * u, 2.2 * u);   // feet
    ctx.fillStyle = p.shirt; ctx.beginPath(); ctx.ellipse(0, 0, 3.2 * u, 5.2 * u, 0, 0, 7); ctx.fill();                                    // shoulders
    if(p.out){ ctx.fillStyle = '#b98a55'; ctx.fillRect(3 * u, -4 * u, 7 * u, 8 * u); ctx.fillStyle = '#e5cfa5'; ctx.fillRect(3 * u, -.7 * u, 7 * u, 1.4 * u);
               ctx.strokeStyle = 'rgba(70,45,20,.7)'; ctx.lineWidth = .8 * u; ctx.strokeRect(3 * u, -4 * u, 7 * u, 8 * u); }                 // the box
    ctx.fillStyle = '#f0c9a0'; ctx.beginPath(); ctx.arc(.6 * u, 0, 2.5 * u, 0, 7); ctx.fill();
    ctx.fillStyle = '#5a3d28'; ctx.beginPath(); ctx.arc(-.2 * u, 0, 2.3 * u, 1.2, 5.08); ctx.fill();
    ctx.restore();
  }

  // each driveway: the see-through garage, the bin, the mark for work to do, the people
  var BW = 46 * S, BH = 25 * S;
  SPOTS.forEach(function(s){
    var x = sx(s.dx), y = sy(s.by), pulse = .5 + .5 * Math.sin(t * 3 + s.dx);
    var truckIn = trucks.some(function(k){ return k.s === s && (k.phase === 'back' || k.phase === 'work' || k.phase === 'out'); });
    var working = s.state === 'loading' && !truckIn;
    s.glow += ((working ? 1 : 0) - s.glow) * Math.min(1, dt * 1.6);
    if(s.glow > .02){
      var GW = 66 * S, GH = 56 * S;
      ctx.save(); ctx.translate(x, sy(s.gy)); if(s.side > 0) ctx.rotate(Math.PI); ctx.globalAlpha = s.glow;
      ctx.drawImage(art.garage, -GW / 2, -GH / 2, GW, GH);
      ctx.fillStyle = 'rgba(150,235,255,.35)'; ctx.fillRect(-GW / 2, -GH / 2 + (t * .35 + s.dx) % 1 * GH, GW, 2 * S);
      ctx.strokeStyle = 'rgba(130,225,255,.25)'; ctx.lineWidth = 6 * S; ctx.strokeRect(-GW / 2, -GH / 2, GW, GH);
      ctx.strokeStyle = 'rgba(150,235,255,.85)'; ctx.lineWidth = 1.5 * S; ctx.strokeRect(-GW / 2, -GH / 2, GW, GH);
      ctx.restore();
    }
    if((s.state === 'loading' || s.state === 'full') && !s.lifting){
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 2);
      ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(-BW / 2 + 2 * S, -BH / 2 + 3 * S, BW, BH);
      ctx.drawImage(binArt(s.fill), -BW / 2, -BH / 2, BW, BH); ctx.restore();
    }
    if(s.state === 'want' && !truckIn){
      ctx.save(); ctx.setLineDash([5 * S, 4 * S]); ctx.lineWidth = 2 * S; ctx.strokeStyle = 'rgba(255,255,255,' + (.55 + .4 * pulse) + ')';
      ctx.strokeRect(x - BH / 2 - 2, y - BW / 2 - 2, BH + 4, BW + 4); ctx.restore();
    }
    if(s.state === 'full' && !truckIn){
      ctx.beginPath(); ctx.arc(x, y, (27 + pulse * 5) * S, 0, 7); ctx.lineWidth = 2.5 * S; ctx.strokeStyle = 'rgba(255,190,70,' + (.9 - pulse * .5) + ')'; ctx.stroke();
    }
    s.people.forEach(function(p, n){            // out with a box, tip it in, back for the next
      var off = n ? 19 : -19, door = [s.dx + off * .45, s.gy - s.side * 24], bin = [s.dx + off, s.by + s.side * 4];
      p.show += ((working ? 1 : 0) - p.show) * Math.min(1, dt * 3);
      if(working){
        p.p += dt * .26;
        if(p.p >= 1){ p.p = 0; if(p.out){ s.fill = Math.min(1, s.fill + .07); if(s.fill >= 1) s.state = 'full'; } p.out = !p.out; }
      }
      var a = p.out ? door : bin, b = p.out ? bin : door, e = ease(p.p);
      p.x = a[0] + (b[0] - a[0]) * e; p.y = a[1] + (b[1] - a[1]) * e; p.a = Math.atan2(b[1] - a[1], b[0] - a[0]);
      if(p.show > .03) person(p);
    });
    if(s === hot){ ctx.beginPath(); ctx.arc(x, y, 36 * S, 0, 7); ctx.lineWidth = 2 * S; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.stroke(); }
  });

  schedule(dt);
  trucks = trucks.filter(function(k){ return drive(k, dt); });
  var TL = 76 * S, TW = TL * art.truck.naturalHeight / art.truck.naturalWidth;
  cx2.globalCompositeOperation = 'destination-out'; cx2.fillStyle = 'rgba(0,0,0,.5)';
  trucks.forEach(function(k){
    [-7, 7].forEach(function(o){ cx2.beginPath(); cx2.arc((k.x - LEFT - Math.sin(k.h) * o) / 2, (k.y + Math.cos(k.h) * o) / 2, 2.4, 0, 7); cx2.fill(); });   // tyre tracks
    ctx.save(); ctx.translate(sx(k.x), sy(k.y)); ctx.rotate(k.h);
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(-TL / 2 + 3 * S, -TW / 2 + 4 * S, TL, TW);
    ctx.drawImage(art.truck, -TL / 2, -TW / 2, TL, TW);
    if(k.cargo >= 0) ctx.drawImage(binArt(k.cargo), -TL * .17 - 22 * S, -12 * S, 44 * S, 24 * S);
    if(k.phase === 'back' && Math.floor(t * 4) % 2){ ctx.fillStyle = '#fff3c0'; ctx.fillRect(-TL / 2 - 1, -TW * .36, 3 * S, 4 * S); ctx.fillRect(-TL / 2 - 1, TW * .36 - 4 * S, 3 * S, 4 * S); }
    ctx.restore();
  });

  // the light
  if(day > .02){ ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = 'rgba(255,246,214,' + (.62 * day) + ')'; ctx.fillRect(0, 0, W, H);
                 ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = 'rgba(70,84,60,' + (.34 * day * (1 - snowLevel * .6)) + ')'; ctx.fillRect(0, 0, W, H); }
  if(night > .02){
    ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = 'rgba(52,66,128,' + (.8 * night) + ')'; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'screen';
    each(LAMPS, function(x, y, i){ glow(x, y + 8 * S, 62 * S, (.62 + .05 * Math.sin(t * 2 + i)) * night, '255,196,110'); });
    each(WINDOWS, function(x, y){ glow(x, y, 40 * S, .5 * night, '255,176,90'); });
    SPOTS.forEach(function(s){ if(s.glow > .05) glow(sx(s.dx), sy(s.gy), 46 * S, .55 * night * s.glow, '255,214,150'); });
    trucks.forEach(function(k){
      ctx.save(); ctx.translate(sx(k.x), sy(k.y)); ctx.rotate(k.h);
      var g = ctx.createLinearGradient(34 * S, 0, 180 * S, 0); g.addColorStop(0, 'rgba(255,240,180,' + (.8 * night) + ')'); g.addColorStop(1, 'rgba(255,240,180,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(34 * S, -6 * S); ctx.lineTo(180 * S, -42 * S); ctx.lineTo(180 * S, 42 * S); ctx.lineTo(34 * S, 6 * S); ctx.fill(); ctx.restore();
    });
    if(mouse.inside) glow(mouse.x, mouse.y, 120 * S, .3 * night, '200,225,255');
    if(snowLevel < .3) flies.forEach(function(f){
      var to = mouse.inside ? [mouse.x / S + ox, mouse.y / S + oy, 14] : [f.x + Math.sin(t * .4 + f.ph) * 60, f.y + Math.cos(t * .3 + f.ph) * 40, 3];
      f.vx += ((to[0] - f.x) * .012 * to[2] + Math.sin(t * 1.7 + f.ph * 3) * 26 - f.vx) * dt * 1.2;
      f.vy += ((to[1] - f.y) * .012 * to[2] + Math.cos(t * 1.3 + f.ph * 2) * 26 - f.vy) * dt * 1.2;
      f.x += f.vx * dt; f.y += f.vy * dt;
      glow(sx(f.x), sy(f.y), 9 * S, night * (1 - snowLevel * 3) * (.45 + .55 * Math.abs(Math.sin(t * 1.8 + f.ph))), '230,255,140');
    });
  }
  ctx.globalCompositeOperation = 'source-over';
  if(snowing) flakes.forEach(function(f){       // they drift out of the mouse's way
    f.y += dt * .11 * f.s; f.x += Math.sin(t * .7 + f.ph) * dt * .014; if(f.y > 1.03){ f.y = -.03; f.x = Math.random(); }
    var px = f.x * W, py = f.y * H, dx = px - mouse.x, dy = py - mouse.y, dd = dx * dx + dy * dy, push = dd < 6400 ? (1 - dd / 6400) * 26 : 0, q = Math.sqrt(dd) + 1;
    ctx.fillStyle = 'rgba(255,255,255,' + (.6 + .35 * f.s) + ')'; ctx.beginPath(); ctx.arc(px + dx / q * push, py + dy / q * push, f.r, 0, 7); ctx.fill();
  });

  label(hot, hot && sx(hot.dx), hot && sy(hot.by));
}

// Who the driveway is, in the job's own words.
function label(s, x, y){
  if(!s){ tip.classList.remove('on'); tipFor = ''; return; }
  var j = s.leg.j, done = s.leg.status === 'complete';
  if(tipFor !== key(s.leg)){
    tipFor = key(s.leg);
    tip.innerHTML = '<b>' + escHtml(j.name) + '</b>' + escHtml([binSizeLabel(j.binSize), j.city].filter(Boolean).join(' · '))
      + '<br><i class="' + (done ? 'ok' : '') + '">' + (s.leg.leg === 'pickup' ? 'Pickup' : 'Drop-off') + (done ? ' done' : ' still to do') + '</i>';
  }
  tip.classList.add('on');
  tip.style.transform = 'translate(' + Math.max(8, Math.min(W - tip.offsetWidth - 8, x + 40 * S)) + 'px,' + Math.max(8, Math.min(H - tip.offsetHeight - 60, y - 60)) + 'px)';
}

// ── running only while it can be seen ──
function tick(now){
  raf = requestAnimationFrame(tick);
  if(now - last < GAP) return;
  draw(now);
}
function run(){
  cancelAnimationFrame(raf); raf = 0;
  if(hero && ready && seen && W) raf = requestAnimationFrame(tick);
}
function size(){
  W = hero.clientWidth; H = hero.clientHeight; if(!W) return;      // hidden: sized when it shows
  DPR = Math.min(devicePixelRatio || 1, 2);
  S = Math.max(H / SHOW, (W + 40) / (TILES * V));                  // always fills the header
  cv.width = W * DPR; cv.height = H * DPR; last = 0;
  run();
}
function loadArt(){
  if(art) return;
  art = {};
  var names = ['summer', 'winter', 'truck', 'bin', 'bin-half', 'bin-full', 'garage'], left = names.length;
  names.forEach(function(n){
    var im = art[n] = new Image();
    im.onload = function(){ if(--left) return; ready = true; if(hero) hero.classList.add('town-in'); run(); };
    im.onerror = function(){ throw new Error('app-town.js: assets/town/' + n + '.webp did not load'); };
    im.src = 'assets/town/' + n + '.webp';
  });
}
// The header's own buttons, the search box and the truck on the day road keep their clicks.
function onButton(e){ return e.target.closest('button,input,a,#global-search-wrap,#dash-day-road'); }
function onMove(e){
  var r = hero.getBoundingClientRect();
  mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; mouse.inside = !onButton(e);
}
function onLeave(){ mouse.inside = false; mouse.x = mouse.y = -999; }
function onClick(e){ if(hot && !onButton(e)) openDetail(hot.leg.j.id); }

function open(el){
  hero = el;
  hero.insertAdjacentHTML('afterbegin', '<canvas class="town" aria-hidden="true"></canvas><div class="town-shade"></div>');
  hero.insertAdjacentHTML('beforeend', '<div class="town-tip"></div>');
  cv = hero.querySelector('.town'); ctx = cv.getContext('2d'); tip = hero.querySelector('.town-tip');
  if(ready) hero.classList.add('town-in');
  hero.addEventListener('mousemove', onMove); hero.addEventListener('mouseleave', onLeave); hero.addEventListener('click', onClick);
  var ro = new ResizeObserver(size); ro.observe(hero);
  var io = new IntersectionObserver(function(es){ seen = es[es.length - 1].isIntersecting; run(); }); io.observe(hero);
  watchers = [ro, io];
  loadArt(); weather();
  weatherTimer = setInterval(function(){ if(!document.hidden) weather(); }, 30 * 60000);
}
// The header itself is thrown away by app-desk-look.js, and its listeners with it.
function close(){
  watchers.forEach(function(o){ o.disconnect(); }); clearInterval(weatherTimer);
  hero = null; seen = false; onLeave(); run();
}

return {open:open, close:close, setDay:setDay,
  // To check a look by hand: JJTown.look({hour:21, ground:1, falling:true}), then JJTown.look(null).
  look:function(o){ look = o; }};
})();

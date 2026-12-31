/* The town in the Dashboard header (Jake, mockups approved 2026-12-26).
   A painted town seen from above. Trucks back into the driveways, leave a bin, people carry
   boxes out of the garage (its roof comes off) until the bin is full, and a truck takes it.
   The junk truck and the Furniture Bank van wait while people carry things out to them.

   What is real in it:
     - the stops: renderDayRoad() in app.js hands over today's bin stops, junk removals and
       furniture pickups with setDay(). Each gets a driveway; pointing at one says who and
       where, and a click opens the job. The trucks themselves are play: they go on all day
       whatever the real ones do, and houses past the last real stop have no label.
     - the light: sunrise and sunset for the yard, worked out from the date. After dark
       some houses are lit, and more come on with every one of today's bin stops done.
     - the snow: Open-Meteo, the feed the office TV reads. White when snow is on the ground
       at the yard and all through December to March (Jake, 2026-12-30: a thaw must not
       bring summer back), flakes when it is falling, and then a plow clears the road.

   It changes through the day (Jake, 2026-12-31): by daylight the view drifts slowly down an
   endless street and waits while the mouse is on it; in snow it stands still for the plow;
   after dark the houses light up. Birds, koi, walkers and their dogs roam freely and come to
   the mouse, like the koi in the video this banner started from.

   app-desk-look.js calls open(hero) and close(). Nothing is drawn while the header is
   scrolled away, on another page or in a hidden tab. */
window.JJTown = (function(){
"use strict";

var V = 1254, VH = 706, TOP = 119;           // the picture's units, and the highest the header's cut starts
// The street is longer than the picture: it carries on both ways as copies, every other one
// mirrored, whose edges always meet. It repeats every RING.
var TILES = 4, LEFT = -(TILES - 1) * V, RING = TILES * V;
var SHOW = 673;                              // how much of the picture's height the header shows: more = smaller town
var LAT = 44.404, LON = -79.691;             // the yard
var ROAD = [[0,371.6],[30,379.6],[60,391.1],[90,397.6],[120,399.3],[150,399.8],[180,401],[210,399.5],[240,400.5],[270,403.1],[300,406],[330,405.2],[360,397.2],[390,386.9],[420,377.9],[450,376.6],[480,367.2],[510,362.6],[540,360],[570,366.9],[600,362],[630,357.2],[660,352.5],[690,355.3],[720,357.3],[750,356.1],[780,351.8],[810,348],[840,349.9],[870,355.3],[1050,358.6],[1080,359.3],[1110,356.6],[1140,358.9],[1200,357.6],[1230,359.5]];
var SIDE_STREET = 966;                       // the one that runs down off the picture
var LAMPS = [[90,340],[350,350],[467,320],[745,303],[945,322],[1175,312],[233,442],[633,397],[662,495],[1024,405]];
var HOUSES = [[167,289],[394,250],[632,239],[825,242],[1010,248],[126,530],[358,528],[1088,512]];
var CHIMNEYS = [[142,247],[356,221],[547,49],[675,196],[855,202],[94,488],[393,499],[1125,474]];
var POND = [821,546,84,54];                  // the middle of the water, and how far it reaches
var SHIRTS = ['#d9534f','#3b82c4','#e0a23a','#7a5bc7','#2f9e8f','#c75b9b'];
// Only a touch screen that asks for less motion gets a still picture (same rule as app-desk-look.js).
var STILL = matchMedia('(prefers-reduced-motion: reduce) and (pointer: coarse)').matches;
var GAP = STILL ? 60000 : 30;                // ms between drawings: about 30 a second is plenty

var hero = null, cv, ctx, tip, watchers = [], weatherTimer = 0, raf = 0, seen = false;
var W = 0, H = 0, S = 1, DPR = 1, last = 0;
var art = null, ready = false;
var mouse = {x:-999, y:-999, inside:false}, pan = 0, panX = 0, hot = null, tipFor = '';
var cam = null, drift = 0, view = [0, V], oy = 0;   // the left edge of the view, its speed, what is in view, and its top
var legs = [], turn = 0, share = 1;          // share = how much of today's bin stops is done
function winter(){ var m = new Date().getMonth(); return m === 11 || m < 3; }   // December to March
var ground = winter() ? 1 : 0, falling = false, snowLevel = ground, weatherIn = false, look = null;

// Where a spot on the long street is in the picture itself, and the other way round.
function fold(x){ x = Math.abs(x) % (2 * V); return x > V ? 2 * V - x : x; }
function onCopy(x, n){ return n & 1 ? (n + 1) * V - x : n * V + x; }
function roadY(x){
  x = fold(x);
  if(x <= ROAD[0][0]) return ROAD[0][1];
  for(var i = 0; i < ROAD.length - 1; i++) if(x <= ROAD[i+1][0]){ var a = ROAD[i], b = ROAD[i+1]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); }
  return ROAD[ROAD.length - 1][1];
}
function smooth(a, b, x){ var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function ease(t){ return t * t * (3 - 2 * t); }
function turnTo(h, to, most){ var d = Math.atan2(Math.sin(to - h), Math.cos(to - h)); return h + Math.max(-most, Math.min(most, d)); }
// Whoever leaves the view on one side comes back in on the other.
function keep(o, room){
  var wide = view[1] - view[0] + 2 * room;
  if(o.x < view[0] - room) o.x += wide; else if(o.x > view[1] + room) o.x -= wide;
}

// ── the driveways, easiest to see first ──  side -1 = house above the road, 1 = below it
// state: want (waiting for a bin) · loading (people filling it) · full (waiting for a truck)
//        call (waiting for the junk truck or the van) · none
var HOMES = [[829,-1],[611,-1],[412,-1],[185,-1],[315,1],[190,1]];
var SPOTS = [0, -1, -2, -3].reduce(function(all, n){ return all.concat(HOMES.map(function(d){ return [onCopy(d[0], n), d[1]]; })); }, []).map(function(d, i){
  var ry = roadY(d[0]), s = {dx:d[0], side:d[1], by:ry + d[1] * 52, parkY:ry + d[1] * 40, gy:ry + d[1] * 118, glow:0, idle:0, leg:null, kind:'dropoff', state:'loading', fill:i * .15 % .9, busy:false, lifting:false, crew:false};
  s.people = [0, 1].map(function(n){ return {p:n * .5, out:true, shirt:SHIRTS[(i * 2 + n) % SHIRTS.length], x:s.dx, y:s.gy, a:0, show:0}; });
  return s;
});
var trucks = [], nextJob = 2, nextPass = 5;

// ── today's real stops ──
var VISIT = {junk:'Junk removal', furniture:'Furniture Bank pickup'};
function key(l){ return l.j.id + l.leg; }
function start(s, leg){
  s.leg = leg;
  s.kind = leg ? leg.leg : ['dropoff', 'dropoff', 'junk', 'furniture'][Math.floor(Math.random() * 4)];
  s.state = s.kind === 'pickup' ? 'full' : s.kind === 'dropoff' ? 'want' : 'call';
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
function setDay(bins, visits){
  share = bins.length ? bins.filter(function(l){ return l.status === 'complete'; }).length / bins.length : 1;
  legs = []; turn = 0;                       // two bins, then a visit, for as long as there are any
  for(var b = 0, v = 0; b < bins.length || v < visits.length; b += 2, v++) legs = legs.concat(bins.slice(b, b + 2), visits.slice(v, v + 1));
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

// ── snow lying on the road, at half size, one RING long; trucks cut tracks through it ──
var cover = document.createElement('canvas'), mask = document.createElement('canvas'), cx2 = cover.getContext('2d'), coverAt = 0, snowArt = null;
cover.width = mask.width = RING / 2; cover.height = mask.height = VH / 2;
(function(){
  var m = mask.getContext('2d'); m.strokeStyle = '#fff'; m.lineCap = m.lineJoin = 'round';
  for(var n = 0; n < TILES; n++){            // one picture at a time, every other one mirrored
    m.setTransform(n % 2 ? -.5 : .5, 0, 0, .5, (-LEFT - (n % 2 ? n - 1 : n) * V) / 2, 0);
    m.lineWidth = 50; m.beginPath(); m.moveTo(-40, ROAD[0][1]); ROAD.forEach(function(p){ m.lineTo(p[0], p[1]); }); m.lineTo(V + 40, ROAD[ROAD.length - 1][1]); m.stroke();
    m.lineWidth = 34; m.beginPath(); m.moveTo(512, 345); m.lineTo(512, 100); m.stroke();
    m.beginPath(); m.moveTo(SIDE_STREET, 380); m.lineTo(SIDE_STREET, 720); m.stroke();
  }
})();
function onCover(x){ return (((x - LEFT) % RING) + RING) % RING / 2; }
// The snow is cut out of the painting, folded so its own edges meet.
function layer(a){
  if(!snowArt){
    snowArt = document.createElement('canvas'); snowArt.width = 300; snowArt.height = 110;
    var q = art.winter.naturalWidth / V, c = snowArt.getContext('2d');
    for(var n = 0; n < 4; n++){ c.setTransform(n & 1 ? -1 : 1, 0, 0, n & 2 ? -1 : 1, n & 1 ? 300 : 0, n & 2 ? 110 : 0); c.drawImage(art.winter, 95 * q, 55 * q, 190 * q, 70 * q, 0, 0, 150, 55); }
  }
  cx2.globalCompositeOperation = 'source-over'; cx2.globalAlpha = a;
  cx2.fillStyle = cx2.createPattern(snowArt, 'repeat'); cx2.fillRect(0, 0, cover.width, cover.height); cx2.globalAlpha = 1;
  cx2.globalCompositeOperation = 'destination-in'; cx2.drawImage(mask, 0, 0);
}
// Now and then: a thinner layer every drawing would round away to nothing.
function roadSnow(t, snowing){
  if(t - coverAt < (snowing ? 3 : 1)) return;
  coverAt = t;
  if(snowing) return layer(.05);
  cx2.globalCompositeOperation = 'destination-out'; cx2.fillStyle = 'rgba(0,0,0,.05)'; cx2.fillRect(0, 0, cover.width, cover.height);
}
// The plow does one lane, turns out of sight and does the other. It goes home once the snow
// has stopped and both lanes are done.
var plow = null;
function runPlow(dt, snowing){
  if(!plow){
    if(!snowing) return;
    layer(.9); plow = {x:view[0] + (view[1] - view[0]) * .55, y:0, h:0, dir:1, wait:0, left:2, spray:[]};
  }
  if(snowing) plow.left = 2;
  if(plow.wait > 0){ plow.wait -= dt; return; }
  if(!plow.left){ plow = null; return; }
  if(blocked(plow)) return;
  var from = plow.x, d = plow.dir; plow.x += d * 85 * dt; plow.y = roadY(plow.x) + d * 13;
  plow.h = Math.atan2((roadY(plow.x + 12) - roadY(plow.x - 12)) * d, 24 * d);
  cx2.globalCompositeOperation = 'destination-out'; cx2.fillStyle = '#000';
  for(var x = from; d * (plow.x - x) > 0; x += d * 3){ cx2.beginPath(); cx2.ellipse(onCover(x + d * 44), (roadY(x + d * 44) + d * 13) / 2, 3, 7.6, 0, 0, 7); cx2.fill(); }
  for(var n = 0; n < 2; n++) plow.spray.push({x:plow.x + d * 42, y:plow.y + d * (8 + Math.random() * 8), vx:d * (30 + Math.random() * 50), vy:d * (28 + Math.random() * 38), a:1, r:4 + Math.random() * 6});
  if(d > 0 ? plow.x > view[1] + 120 : plow.x < view[0] - 120){ plow.dir = -d; plow.wait = 4; plow.left--; }
}
// A soft puff, painted once: chimney smoke and flying snow.
var puff = document.createElement('canvas'); puff.width = puff.height = 64;
(function(){
  var c = puff.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(.5, 'rgba(255,255,255,.38)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
})();

// ── the free ones: they go where they like, and to the mouse ──
var KOI = [['#f4f0e6','#e2562c'],['#f08a2c','#fff3df'],['#f4f0e6','#d8412f'],['#f2b33d','#fff6e0'],['#e9632f','#33302e']];
var koi = [], birds = [], walkers = [], skaters = [], rings = [], bits = [], flies = [], flakes = [], clouds = [], lit = [], i;
for(i = 0; i < 11; i++) koi.push({x:Math.cos(i * 2.4) * 50, y:Math.sin(i * 2.4) * 32, h:i * 1.7, v:12, ph:i * 1.9, l:9 + i % 4 * 1.6, c:KOI[i % KOI.length]});
for(i = 0; i < 18; i++) birds.push({x:Math.random() * V, y:200 + Math.random() * 300, vx:40, vy:0, ph:Math.random() * 6, size:.85 + Math.random() * .35, fright:0, c:i % 3 ? ['#f3f4f0','#c9cfd2'] : ['#d23a2e','#8f221b']});
for(i = 0; i < 20; i++) walkers.push({x:LEFT + RING * i / 20, side:i % 2 ? 1 : -1, dir:i % 3 ? 1 : -1, v:9 + i % 4 * 2, ph:i, show:1, slow:5, shirt:SHIRTS[i % SHIRTS.length], dog:i % 2 ? null : {x:-1e6, y:0, h:0, c:['#8a5a32','#2f2b29','#d9b98a'][i / 2 % 3]}});
for(i = 0; i < 5; i++) skaters.push({ph:i * 1.31, sp:.42 + i % 3 * .11, rx:62 - i % 3 * 17, ry:40 - i % 2 * 14, way:i === 3 ? -1 : 1, shirt:SHIRTS[i]});
for(i = 0; i < 96; i++) flies.push({x:LEFT + Math.random() * RING, y:120 + Math.random() * 360, vx:0, vy:0, ph:Math.random() * 6});
for(i = 0; i < 150; i++) flakes.push({x:Math.random(), y:Math.random(), r:Math.random() * 1.9 + .8, s:Math.random() * .5 + .5, ph:Math.random() * 6});
for(i = 0; i < 16; i++) clouds.push({x:LEFT + Math.random() * RING, y:120 + Math.random() * 360, r:90 + Math.random() * 70, v:8 + Math.random() * 6});
// The order the houses light up in: scattered along the street, not from one end.
function litAt(n, i){ return ((((n % TILES) + TILES) % TILES * HOUSES.length + i) * 13 % (TILES * HOUSES.length) + .5) / (TILES * HOUSES.length); }

// ── the trucks ──
// A delivery comes from the yard end (right) with an empty bin; a pickup comes in from the
// left and carries the full bin on toward the yard. Both drive just past and back in. The
// junk truck and the van come from either end and wait while people carry things out.
function send(s){
  var visit = s.state === 'call', deliver = s.state === 'want', dir = visit ? (Math.random() < .5 ? 1 : -1) : deliver ? -1 : 1;
  s.busy = true;
  trucks.push({s:s, kind:visit ? s.kind : 'bin', deliver:deliver, dir:dir, lane:dir * 13, ex:dir * 36, parkY:visit ? s.by - s.side * 22 : s.parkY, x:dir < 0 ? view[1] + 80 : view[0] - 120, y:0, h:0, phase:'in', t:0, speed:0, cargo:deliver ? 0 : -1, load:0});
}
// Others only pass through, and take the side street on the way.
function pass(){
  var streets = [];
  for(var n = Math.floor(view[0] / V); n * V < view[1]; n++){ var at = onCopy(SIDE_STREET, n); if(at > view[0] + 60 && at < view[1] - 60) streets.push(at); }
  if(!streets.length) return;
  var dir = Math.random() < .5 ? 1 : -1, leaving = Math.random() < .5, path = [];
  var x = streets[Math.floor(Math.random() * streets.length)] + (leaving ? -9 : 9), y = roadY(x) + dir * 13;   // everyone keeps right
  function road(from, to){ for(var p = from; dir * (to - p) > 0; p += dir * 12) path.push([p, roadY(p) + dir * 13]); }
  function street(from, to){ var d = to > from ? 12 : -12; for(var p = from; d * (to - p) > 0; p += d) path.push([x, p]); }
  function bend(a, b){ for(var q = 1; q < 6; q++){ var e = q / 6, f = 1 - e; path.push([a[0]*f*f + 2*x*e*f + b[0]*e*e, a[1]*f*f + 2*y*e*f + b[1]*e*e]); } }
  var near = x + (leaving ? -1 : 1) * dir * 34, onRoad = [near, roadY(near) + dir * 13], onStreet = [x, y + 38];
  if(leaving){ road(dir > 0 ? view[0] - 80 : view[1] + 80, near); bend(onRoad, onStreet); street(y + 44, 790); }
  else { street(790, y + 44); bend(onStreet, onRoad); road(near + dir * 6, dir > 0 ? view[1] + 90 : view[0] - 90); }
  trucks.push({s:null, kind:['bin', 'junk', 'furniture'][Math.floor(Math.random() * 3)], path:path, at:0, dir:dir, x:path[0][0], y:path[0][1], h:Math.atan2(path[1][1] - path[0][1], path[1][0] - path[0][0]), phase:'pass', speed:90, cargo:Math.floor(Math.random() * 3) - 1, load:Math.random()});
}
function schedule(dt){
  SPOTS.forEach(function(s){ if(s.state === 'none' && !s.busy){ s.idle -= dt; if(s.idle <= 0) start(s, nextLeg()); } });
  nextPass -= dt; if(nextPass <= 0){ if(trucks.length < 8) pass(); nextPass = 6 + Math.random() * 7; }
  nextJob -= dt; if(nextJob > 0 || trucks.length >= 7) return;
  var todo = SPOTS.filter(function(s){ return (s.state === 'want' || s.state === 'full' || s.state === 'call') && !s.busy && s.dx > view[0] + 60 && s.dx < view[1] - 40; });
  if(todo.length) send(todo[Math.floor(Math.random() * todo.length)]);
  nextJob = 1.5 + Math.random() * 2;
}
function onRoad(k){ return k.phase === 'in' || k.phase === 'leave' || k.phase === 'pass'; }
// Something in the way just ahead: a truck in the same lane, the plow, or one backing across?
function blocked(k){
  return trucks.concat(plow && plow.wait <= 0 ? plow : []).some(function(o){
    if(o === k || o.phase === 'work') return false;
    var dx = o.x - k.x, dy = o.y - k.y, ahead = dx * Math.cos(k.h) + dy * Math.sin(k.h), aside = Math.abs(dy * Math.cos(k.h) - dx * Math.sin(k.h));
    if(ahead <= 0 || ahead > 98) return false;
    return o.phase === 'back' || o.phase === 'out' ? aside < 42 : aside < 14 && Math.cos(o.h - k.h) > .5;
  });
}
// Nobody about to go by the end of this driveway?
function clear(s){
  return !trucks.concat(plow && plow.wait <= 0 ? plow : []).some(function(o){ return (o === plow || onRoad(o)) && Math.abs(o.x - s.dx) < 105 && Math.abs(o.y - roadY(o.x)) < 30; });
}
function along(k){ k.y = roadY(k.x) + k.lane; k.h = Math.atan2((roadY(k.x + 12) - roadY(k.x - 12)) * k.dir, 24 * k.dir); }
// Moves one truck on; false once it has driven off the picture.
function drive(k, dt){
  if(k.phase === 'pass'){
    k.speed += ((blocked(k) ? 0 : 125) - k.speed) * Math.min(1, dt * 3); k.at += k.speed * dt / 12;
    var a = Math.floor(k.at), p = k.path[a], q = k.path[a + 1]; if(!q) return false;
    k.x = p[0] + (q[0] - p[0]) * (k.at - a); k.y = p[1] + (q[1] - p[1]) * (k.at - a);
    k.h = turnTo(k.h, Math.atan2(q[1] - p[1], q[0] - p[0]), dt * 4);
    return true;
  }
  var s = k.s, stopX = s.dx + k.ex, laneY = roadY(stopX) + k.lane, rise = k.parkY - laneY;
  if(k.phase === 'in'){
    var left = (stopX - k.x) * k.dir, want = left < 90 ? Math.max(16, left * 1.6) : blocked(k) ? 0 : 150;
    k.speed += (want - k.speed) * Math.min(1, dt * 3); k.x += k.dir * k.speed * dt; along(k);
    if(left <= 1.5){ k.phase = 'back'; k.t = 0; }
  } else if(k.phase === 'back' || k.phase === 'out'){
    k.t += dt / (k.phase === 'back' ? 3 : 2.4);
    var e = ease(Math.min(1, k.t)), th = (k.phase === 'back' ? e : 1 - e) * Math.PI / 2;
    k.x = s.dx + k.ex * (1 - Math.sin(th)); k.y = laneY + rise * (1 - Math.cos(th));
    k.h = Math.atan2(-rise * Math.sin(th), k.ex * Math.cos(th));      // the cab always points back at the road
    if(k.t >= 1){
      if(k.phase === 'back'){
        k.phase = 'work'; k.t = 0; s.lifting = s.state === 'full'; s.crew = k.kind !== 'bin';
        if(s.crew) carry(s);
      }
      else { k.phase = 'leave'; k.speed = 30; }
    }
  } else if(k.phase === 'work'){
    k.t += dt / (s.crew ? 16 : 1.5);
    if(s.crew) k.load = Math.min(1, k.t);
    if(k.t >= 1 && clear(s)){
      if(k.deliver){ s.state = 'loading'; s.fill = 0; k.cargo = -1; carry(s); }
      else { s.state = 'none'; s.leg = null; s.lifting = s.crew = false; s.idle = 4 + Math.random() * 8; k.cargo = 1; }
      k.phase = 'out'; k.t = 0;
    }
  } else {
    k.speed += ((blocked(k) ? 0 : 165) - k.speed) * Math.min(1, dt * 1.5); k.x += k.dir * k.speed * dt; along(k);
    if(k.x < view[0] - 150 || k.x > view[1] + 110){ s.busy = false; return false; }
  }
  return true;
}
function carry(s){ s.people.forEach(function(p, n){ p.p = n * .5; p.out = true; }); }
function binArt(fill){ return fill < .3 ? art.bin : fill < .72 ? art['bin-half'] : art['bin-full']; }

// The junk truck and the van, made once out of the painted truck: a green cab with an open
// box that fills up, and a white cab with a closed box.
var bodies = null;
function paintTrucks(){
  var w = art.truck.naturalWidth, h = art.truck.naturalHeight;
  function body(fn){ var c = document.createElement('canvas'), g = c.getContext('2d'); c.width = w; c.height = h; g.drawImage(art.truck, 0, 0); fn(g); return c; }
  function junk(load){
    return body(function(g){
      g.globalCompositeOperation = 'multiply'; g.fillStyle = '#2fae62'; g.beginPath(); g.roundRect(w * .735, h * .06, w * .2, h * .88, 10); g.fill();
      g.globalCompositeOperation = 'destination-in'; g.drawImage(art.truck, 0, 0);
      g.globalCompositeOperation = 'source-over'; g.drawImage(binArt(load), 0, 0, w * .73, h);
    });
  }
  bodies = {junk:[junk(0), junk(.5), junk(1)], furniture:body(function(g){
    var roof = g.createLinearGradient(0, 0, 0, h); roof.addColorStop(0, '#b9bfbc'); roof.addColorStop(.12, '#f1f3f0'); roof.addColorStop(.55, '#ffffff'); roof.addColorStop(.9, '#dfe3e0'); roof.addColorStop(1, '#a3a9a6');
    g.fillStyle = roof; g.beginPath(); g.roundRect(3, 3, w * .72, h - 6, 7); g.fill(); g.lineWidth = 3; g.strokeStyle = '#7d8581'; g.stroke();
    g.fillStyle = 'rgba(90,100,95,.2)'; for(var x = 24; x < w * .7; x += 24) g.fillRect(x, 6, 2, h - 12);
    g.fillStyle = '#17803f'; g.fillRect(5, h * .12, w * .72 - 4, 7); g.fillRect(5, h * .88 - 7, w * .72 - 4, 7);
    g.textAlign = 'center'; g.font = '800 31px Geist,system-ui,sans-serif'; g.fillText('FURNITURE', w * .365, h * .49); g.fillText('BANK', w * .365, h * .74);
  })};
}
function truckArt(k){ return k.kind === 'junk' ? bodies.junk[k.load < .3 ? 0 : k.load < .72 ? 1 : 2] : k.kind === 'furniture' ? bodies.furniture : art.truck; }

// ── one drawing ──
function draw(now){
  var dt = Math.min(.05, (now - last) / 1000), t = now / 1000; last = now;
  var day = daylight(), night = 1 - day;
  var snowing = look ? look.falling : falling, white = look ? look.ground : ground, done = look && look.share != null ? look.share : share;
  snowLevel += Math.max(-dt / 10, Math.min(dt / 14, white - snowLevel));
  pan += ((mouse.inside ? (mouse.y / H - .5) * 24 : 0) - pan) * Math.min(1, dt * 2.5);
  panX += ((mouse.inside ? mouse.x / W - .5 : 0) - panX) * Math.min(1, dt * 2.5);
  if(cam === null) cam = V - W / S - 20;
  drift += ((day > .5 && !snowing && !plow && !mouse.inside && !STILL ? 14 : 0) - drift) * Math.min(1, dt * .8);
  cam += drift * dt;
  var ox = cam + 40 * panX; oy = Math.min(TOP, VH - H / S - 13) + pan;
  view = [ox, ox + W / S];
  // A driveway that has long gone by comes round again further on, with the next stop.
  SPOTS.forEach(function(s){ if(!s.busy && s.dx < ox - 120 - (RING - W / S) / 2){ s.dx += RING; start(s, nextLeg()); } });
  var mx = mouse.x / S + ox, my = mouse.y / S + oy;          // the mouse, in the town
  function sx(x){ return (x - ox) * S; }
  function sy(y){ return (y - oy) * S; }
  function whole(im){
    for(var n = Math.floor(ox / V); n * V < view[1]; n++){
      var x = sx(n * V);
      if(n & 1){ ctx.save(); ctx.translate(x + V * S, 0); ctx.scale(-1, 1); ctx.drawImage(im, -1, -oy * S, V * S + 2, VH * S); ctx.restore(); }   // a hair wider, so no seam shows
      else ctx.drawImage(im, x, -oy * S, V * S, VH * S);
    }
  }
  function each(list, fn){                    // a thing in the picture, once for every copy of it on screen
    for(var n = Math.floor(ox / V); n * V < view[1]; n++) list.forEach(function(l, i){
      var x = sx(onCopy(l[0], n)); if(x > -90 && x < W + 90) fn(x, sy(l[1]), i, n);
    });
  }
  function glow(x, y, r, a, col){ var g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(' + col + ',' + a + ')'); g.addColorStop(1, 'rgba(' + col + ',0)'); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); }

  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if(snowLevel < 1) whole(art.summer);
  if(snowLevel > 0){ ctx.globalAlpha = ease(snowLevel); whole(art.winter); ctx.globalAlpha = 1; }
  roadSnow(t, snowing); runPlow(dt, snowing);
  ctx.globalAlpha = .95;
  for(var c0 = LEFT + Math.floor((ox - LEFT) / RING) * RING; c0 < view[1]; c0 += RING) ctx.drawImage(cover, sx(c0), sy(0), RING * S, VH * S);
  ctx.globalAlpha = 1;
  if(snowLevel < .5) clouds.forEach(function(c){
    c.x += c.v * dt; keep(c, c.r);
    glow(sx(c.x), sy(c.y), c.r * S, .2 * day, '8,24,20');
  });

  hot = null;
  if(mouse.inside) SPOTS.forEach(function(s){ if(s.leg && Math.abs(mouse.x - sx(s.dx)) < Math.max(20, 30 * S) && Math.abs(mouse.y - sy((s.by + s.gy) / 2)) < 52 * S) hot = s; });
  hero.style.cursor = hot ? 'pointer' : '';

  function person(p){
    var u = S * 1.75, step = Math.sin(p.slow ? t * p.slow + p.ph : t * 11 + p.x) * 1.2 * u;
    ctx.save(); ctx.translate(sx(p.x), sy(p.y)); ctx.globalAlpha = p.show; ctx.rotate(p.a);
    ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(1.5 * u, 2 * u, 5.5 * u, 4 * u, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#39424e'; ctx.fillRect(-2.5 * u + step, -3.6 * u, 3 * u, 2.2 * u); ctx.fillRect(-2.5 * u - step, 1.4 * u, 3 * u, 2.2 * u);   // feet
    ctx.fillStyle = p.shirt; ctx.beginPath(); ctx.ellipse(0, 0, 3.2 * u, 5.2 * u, 0, 0, 7); ctx.fill();                                    // shoulders
    if(p.out && p.chair) ctx.drawImage(art.garage, 16, 80, 34, 64, 2 * u, -6 * u, 7 * u, 12 * u);                                          // an armchair out of the painted garage
    else if(p.out){ ctx.fillStyle = '#b98a55'; ctx.fillRect(3 * u, -4 * u, 7 * u, 8 * u); ctx.fillStyle = '#e5cfa5'; ctx.fillRect(3 * u, -.7 * u, 7 * u, 1.4 * u);
               ctx.strokeStyle = 'rgba(70,45,20,.7)'; ctx.lineWidth = .8 * u; ctx.strokeRect(3 * u, -4 * u, 7 * u, 8 * u); }                 // the box
    ctx.fillStyle = '#f0c9a0'; ctx.beginPath(); ctx.arc(.6 * u, 0, 2.5 * u, 0, 7); ctx.fill();
    ctx.fillStyle = '#5a3d28'; ctx.beginPath(); ctx.arc(-.2 * u, 0, 2.3 * u, 1.2, 5.08); ctx.fill();
    ctx.restore();
  }

  // The pond: koi that come to the mouse, dimmer under the ice, and people skating over them.
  // One school, seen in every copy of the pond.
  function pond(){
    var to = null, seenThrough = 1 - snowLevel * .42;
    if(mouse.inside) each([POND], function(x, y, i, n){
      var dx = (mouse.x - x) / S * (n & 1 ? -1 : 1), dy = (mouse.y - y) / S;
      if(dx * dx / 16900 + dy * dy / 9000 < 1) to = [dx, dy];
    });
    koi.forEach(function(k){
      var aim = to ? Math.atan2(to[1] + Math.sin(k.ph) * 12 - k.y, to[0] + Math.cos(k.ph) * 16 - k.x)
                   : Math.atan2(Math.sin(t * .23 + k.ph * 2) * 34 - k.y, Math.cos(t * .17 + k.ph) * 62 - k.x) + Math.sin(t * .7 + k.ph) * .8;
      if(Math.pow(k.x / POND[2], 2) + Math.pow(k.y / POND[3], 2) > .8) aim = Math.atan2(-k.y, -k.x);       // back from the edge
      k.v += (((to ? 30 : 11) + 5 * Math.sin(t + k.ph)) * (1 - snowLevel * .35) - k.v) * Math.min(1, dt * 2);
      k.h = turnTo(k.h, aim, dt * (to ? 2.6 : 1.1)); k.x += Math.cos(k.h) * k.v * dt; k.y += Math.sin(k.h) * k.v * dt;
    });
    if(!snowLevel){
      if(to && Math.random() < dt * 2.5) rings.push({x:to[0], y:to[1], a:0});
      if(Math.random() < dt * .5){ var up = koi[Math.floor(Math.random() * koi.length)]; rings.push({x:up.x, y:up.y, a:0}); }
    }
    rings = rings.filter(function(g){ g.a += dt / 2.2; return g.a < 1; });
    each([POND], function(px, py, i, n){
      ctx.save(); ctx.translate(px, py); ctx.scale(n & 1 ? -S : S, S);
      koi.forEach(function(k){
        var w = Math.sin(t * (3 + k.v * .16) + k.ph), L = k.l;
        ctx.save(); ctx.translate(k.x, k.y); ctx.rotate(k.h); ctx.globalAlpha = seenThrough;
        ctx.fillStyle = 'rgba(2,18,28,.3)'; ctx.beginPath(); ctx.ellipse(-1, 4, L * .9, L * .26, 0, 0, 7); ctx.fill();
        ctx.fillStyle = k.c[0]; ctx.beginPath(); ctx.moveTo(L * .95, 0); ctx.bezierCurveTo(L * .7, -L * .42, -L * .2, -L * .36, -L * .8, w * L * .16); ctx.bezierCurveTo(-L * .2, L * .36, L * .7, L * .42, L * .95, 0); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-L * .7, w * L * .14); ctx.quadraticCurveTo(-L * 1.1, w * L * .3 - L * .1, -L * 1.5, w * L * .6 - L * .3); ctx.quadraticCurveTo(-L * 1.2, w * L * .45, -L * 1.5, w * L * .6 + L * .3); ctx.quadraticCurveTo(-L * 1.1, w * L * .3 + L * .1, -L * .7, w * L * .14); ctx.fill();   // tail
        ctx.beginPath(); ctx.ellipse(L * .3, -L * .36, L * .26, L * .11, .7, 0, 7); ctx.fill(); ctx.beginPath(); ctx.ellipse(L * .3, L * .36, L * .26, L * .11, -.7, 0, 7); ctx.fill();   // fins
        ctx.fillStyle = k.c[1]; ctx.beginPath(); ctx.ellipse(L * .42, 0, L * .24, L * .2, 0, 0, 7); ctx.fill(); ctx.beginPath(); ctx.ellipse(-L * .16, L * .04, L * .22, L * .16, 0, 0, 7); ctx.fill();
        ctx.restore();
      });
      rings.forEach(function(g){ [0, .28].forEach(function(o){ var a = g.a - o; if(a <= 0) return; ctx.strokeStyle = 'rgba(210,240,255,' + .5 * (1 - g.a) + ')'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.ellipse(g.x, g.y, a * 38, a * 28, 0, 0, 7); ctx.stroke(); }); });
      ctx.restore();
      if(snowLevel > .9) skaters.forEach(function(k){
        function at(b){ return [px + (Math.cos(b) * k.rx + Math.sin(b * 2 + k.ph) * 9) * S, py + Math.sin(b) * k.ry * S]; }
        var a = t * k.sp * k.way + k.ph, h = at(a), nx = at(a + .05 * k.way);
        ctx.lineWidth = S;
        for(var m = 0; m < 9; m++){ var p1 = at(a - k.way * m * .09), p2 = at(a - k.way * (m + 1) * .09); ctx.strokeStyle = 'rgba(255,255,255,' + .5 * (1 - m / 9) + ')'; ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke(); }
        person({x:h[0] / S + ox, y:h[1] / S + oy, a:Math.atan2(nx[1] - h[1], nx[0] - h[0]), show:1, slow:3, ph:k.ph, shirt:k.shirt});
      });
    });
  }
  pond();

  // each driveway: the see-through garage, the bin, the mark for work to do, the people
  var BW = 46 * S, BH = 25 * S;
  SPOTS.forEach(function(s){
    var x = sx(s.dx), y = sy(s.by), pulse = .5 + .5 * Math.sin(t * 3 + s.dx);
    var truckIn = trucks.some(function(k){ return k.s === s && (k.phase === 'back' || k.phase === 'work' || k.phase === 'out'); });
    var working = s.crew || (s.state === 'loading' && !truckIn);
    function ring(col, r){ ctx.beginPath(); ctx.arc(x, y, (r + pulse * 5) * S, 0, 7); ctx.lineWidth = 2.5 * S; ctx.strokeStyle = 'rgba(' + col + ',' + (.9 - pulse * .5) + ')'; ctx.stroke(); }
    s.glow += ((working ? 1 : 0) - s.glow) * Math.min(1, dt * 1.6);
    if(s.glow > .02){
      var GW = 66 * S, GH = 56 * S;
      ctx.save(); ctx.translate(x, sy(s.gy)); if(s.side > 0) ctx.rotate(Math.PI); ctx.globalAlpha = s.glow;
      ctx.drawImage(art.garage, -GW / 2, -GH / 2, GW, GH);
      ctx.fillStyle = 'rgba(150,235,255,.35)'; ctx.fillRect(-GW / 2, -GH / 2 + (((t * .35 + s.dx) % 1) + 1) % 1 * GH, GW, 2 * S);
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
    if(s.state === 'full' && !truckIn) ring('255,190,70', 27);
    if(s.state === 'call' && !truckIn) ring(s.kind === 'junk' ? '90,225,140' : '130,195,255', 20);
    s.people.forEach(function(p, n){            // out with a box, tip it in, back for the next
      var off = n ? 19 : -19;
      var door = s.crew ? [s.dx + off * 1.1, s.gy + s.side * 8] : [s.dx + off * .45, s.gy - s.side * 24];
      var bin = s.crew ? [s.dx + off * .4, s.by + s.side * 24] : [s.dx + off, s.by + s.side * 4];       // with a crew: the back of the truck
      p.show += ((working ? 1 : 0) - p.show) * Math.min(1, dt * 3);
      if(working){
        p.chair = s.crew && s.kind === 'furniture';
        p.p += dt * .26;
        if(p.p >= 1){ p.p = 0; if(p.out && !s.crew){ s.fill = Math.min(1, s.fill + .07); if(s.fill >= 1) s.state = 'full'; } p.out = !p.out; }
      }
      var a = p.out ? door : bin, b = p.out ? bin : door, e = ease(p.p);
      p.x = a[0] + (b[0] - a[0]) * e; p.y = a[1] + (b[1] - a[1]) * e; p.a = Math.atan2(b[1] - a[1], b[0] - a[0]);
      if(p.show > .03) person(p);
    });
    if(s === hot){ ctx.beginPath(); ctx.arc(x, y, 36 * S, 0, 7); ctx.lineWidth = 2 * S; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.stroke(); }
  });

  // people out for a walk; the dogs run to the mouse and back
  walkers.forEach(function(p){
    p.x += p.dir * p.v * dt; keep(p, 60); p.y = roadY(p.x) + p.side * 33;
    p.a = Math.atan2((roadY(p.x + 8) - roadY(p.x - 8)) * p.dir, 16 * p.dir);
    var d = p.dog;
    if(d){
      var chase = mouse.inside && Math.hypot(mx - p.x, my - p.y) < 120;
      var gx = chase ? mx + Math.cos(p.ph) * 12 : p.x + p.dir * 13 + Math.sin(t * .6 + p.ph) * 7, gy = chase ? my + Math.sin(p.ph) * 12 : p.y + p.side * (6 + Math.sin(t * .9 + p.ph) * 4);
      if(Math.abs(d.x - p.x) > 260){ d.x = gx; d.y = gy; }        // walker came back in on the other side
      var far = Math.hypot(gx - d.x, gy - d.y) + .01, go = Math.min(far * 2.4, 75) * dt / far; d.x += (gx - d.x) * go; d.y += (gy - d.y) * go;
      if(far > 2) d.h = turnTo(d.h, Math.atan2(gy - d.y, gx - d.x), dt * 9);
      var u = S * 1.5; ctx.save(); ctx.translate(sx(d.x), sy(d.y)); ctx.rotate(d.h);
      ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(u, 1.6 * u, 4.4 * u, 2 * u, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = d.c; ctx.lineWidth = 1.1 * u; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-3.4 * u, 0); ctx.lineTo(-6 * u, Math.sin(t * 14 + p.ph) * 1.8 * u); ctx.stroke();   // the tail wags
      ctx.fillStyle = d.c; ctx.beginPath(); ctx.ellipse(0, 0, 4 * u, 1.9 * u, 0, 0, 7); ctx.fill(); ctx.beginPath(); ctx.ellipse(4.2 * u, 0, 2 * u, 1.6 * u, 0, 0, 7); ctx.fill();
      ctx.restore();
    }
    person(p);
  });

  schedule(dt);
  trucks = trucks.filter(function(k){ return drive(k, dt); });
  var TL = 76 * S, TW = TL * art.truck.naturalHeight / art.truck.naturalWidth;
  cx2.globalCompositeOperation = 'destination-out'; cx2.fillStyle = 'rgba(0,0,0,.5)';
  trucks.forEach(function(k){
    [-7, 7].forEach(function(o){ cx2.beginPath(); cx2.arc(onCover(k.x - Math.sin(k.h) * o), (k.y + Math.cos(k.h) * o) / 2, 2.4, 0, 7); cx2.fill(); });   // tyre tracks
    ctx.save(); ctx.translate(sx(k.x), sy(k.y)); ctx.rotate(k.h);
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(-TL / 2 + 3 * S, -TW / 2 + 4 * S, TL, TW);
    ctx.drawImage(truckArt(k), -TL / 2, -TW / 2, TL, TW);
    if(k.kind === 'bin' && k.cargo >= 0) ctx.drawImage(binArt(k.cargo), -TL * .17 - 22 * S, -12 * S, 44 * S, 24 * S);
    if(k.phase === 'back' && Math.floor(t * 4) % 2){ ctx.fillStyle = '#fff3c0'; ctx.fillRect(-TL / 2 - 1, -TW * .36, 3 * S, 4 * S); ctx.fillRect(-TL / 2 - 1, TW * .36 - 4 * S, 3 * S, 4 * S); }
    ctx.restore();
  });
  var plowing = plow && plow.wait <= 0;
  if(plowing){
    ctx.save(); ctx.translate(sx(plow.x), sy(plow.y)); ctx.rotate(plow.h);
    ctx.fillStyle = 'rgba(0,0,0,.32)'; ctx.fillRect(-TL / 2 + 3 * S, -TW / 2 + 4 * S, TL * 1.12, TW);
    ctx.fillStyle = '#2d3135'; ctx.fillRect(TL * .46, -7 * S, 8 * S, 3 * S); ctx.fillRect(TL * .46, 4 * S, 8 * S, 3 * S);      // the arms
    ctx.drawImage(art.truck, -TL / 2, -TW / 2, TL, TW); ctx.drawImage(art.bin, -TL * .17 - 22 * S, -12 * S, 44 * S, 24 * S);
    ctx.save(); ctx.beginPath(); ctx.roundRect(-TL * .17 - 18 * S, -8.5 * S, 36 * S, 17 * S, 5 * S); ctx.clip(); ctx.drawImage(snowArt, -TL * .17 - 40 * S, -20 * S, 90 * S, 40 * S); ctx.restore();   // a load of salt
    ctx.translate(TL * .58, 0); ctx.rotate(.2);
    var steel = ctx.createLinearGradient(-4 * S, 0, 4 * S, 0); steel.addColorStop(0, '#5a3a08'); steel.addColorStop(.35, '#d98a16'); steel.addColorStop(.6, '#ffc04a'); steel.addColorStop(1, '#3c3f43');
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.roundRect(-2 * S, -16 * S, 8 * S, 36 * S, 3 * S); ctx.fill();
    ctx.fillStyle = steel; ctx.beginPath(); ctx.roundRect(-3.5 * S, -18 * S, 7 * S, 36 * S, 2.5 * S); ctx.fill();             // the blade
    ctx.restore();
  }
  // bits that fly and fade: snow off the blade, snow or leaves where someone clicked
  function fly(f, fade, grow){
    f.a -= dt * fade; if(f.a <= 0) return false;
    f.x += f.vx * dt; f.y += f.vy * dt; f.r += dt * grow; ctx.globalAlpha = f.a * .85;
    if(f.c){ ctx.fillStyle = f.c; ctx.beginPath(); ctx.ellipse(sx(f.x), sy(f.y), f.r * S, f.r * .5 * S, f.a * 7, 0, 7); ctx.fill(); }
    else ctx.drawImage(puff, sx(f.x) - f.r * S, sy(f.y) - f.r * S, f.r * 2 * S, f.r * 2 * S);
    ctx.globalAlpha = 1; return true;
  }
  if(plow) plow.spray = plow.spray.filter(function(f){ return fly(f, 1.15, 9); });
  bits = bits.filter(function(f){ return fly(f, .9, f.c ? 0 : 8); });

  // the flock circles over the town, or over the mouse; gone to roost by night
  var awake = smooth(.15, .7, day);
  if(awake > .03){
    var fx = mouse.inside ? mx : ox + W / S * (.68 + .24 * Math.sin(t * .11)), fy = mouse.inside ? my : 330 + Math.sin(t * .17) * 170, reach = mouse.inside ? 60 : 120;
    birds.forEach(function(b, i){
      keep(b, 160);
      var dx = fx - b.x, dy = fy - b.y, d = Math.hypot(dx, dy) + 1, pull = Math.min(1.6, d / reach) * 60, spin = i % 2 ? 34 : -34;
      var ax = dx / d * pull - dy / d * spin + Math.sin(t * 1.1 + b.ph) * 26, ay = dy / d * pull + dx / d * spin + Math.cos(t * .9 + b.ph * 2) * 26;
      birds.forEach(function(o){ var ex = b.x - o.x, ey = b.y - o.y, e = ex * ex + ey * ey; if(e && e < 500){ ax += ex / e * 700; ay += ey / e * 700; } });
      b.vx += ax * dt; b.vy += ay * dt; b.fright -= dt;
      var v = Math.hypot(b.vx, b.vy) + .01, to = Math.max(38, Math.min(b.fright > 0 ? 190 : 82, v)) / v; b.vx *= to; b.vy *= to; b.x += b.vx * dt; b.y += b.vy * dt;
      var h = Math.atan2(b.vy, b.vx), wing = Math.sin(t * .8 + b.ph) > .35 ? .95 : .55 + .45 * Math.sin(t * 13 + b.ph), u = S * b.size * 1.15;   // glides, then flaps
      [1, 0].forEach(function(shade){
        ctx.save(); ctx.translate(sx(b.x) + shade * 9 * S, sy(b.y) + shade * 20 * S); ctx.rotate(h); ctx.globalAlpha = awake * (shade ? .2 : 1);
        ctx.fillStyle = shade ? '#000' : b.c[1];
        [-1, 1].forEach(function(q){ ctx.beginPath(); ctx.moveTo(3.4 * u, 0); ctx.quadraticCurveTo(3 * u, q * 6 * u * wing, -1.5 * u, q * 12.5 * u * wing); ctx.quadraticCurveTo(-2.6 * u, q * 6 * u * wing, -3 * u, 0); ctx.fill(); });
        ctx.fillStyle = shade ? '#000' : b.c[0]; ctx.beginPath(); ctx.ellipse(.6 * u, 0, 5 * u, 1.9 * u, 0, 0, 7); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-3.6 * u, 0); ctx.lineTo(-7.4 * u, -2 * u); ctx.lineTo(-7.4 * u, 2 * u); ctx.fill();
        ctx.restore();
      });
    });
  }

  // the light
  if(day > .02){ ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = 'rgba(255,246,214,' + (.62 * day) + ')'; ctx.fillRect(0, 0, W, H);
                 ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = 'rgba(70,84,60,' + (.34 * day * (1 - snowLevel * .6)) + ')'; ctx.fillRect(0, 0, W, H); }
  if(night > .02){
    ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = 'rgba(52,66,128,' + (.8 * night) + ')'; ctx.fillRect(0, 0, W, H);
    each(HOUSES, function(x, y, i, n){           // some always have the lights on; the rest wait for their share of the day
      var at = litAt(n, i), a = lit[at * 1000 | 0] || 0; a = lit[at * 1000 | 0] = a + ((at < .3 + .7 * done ? 1 : 0) - a) * Math.min(1, dt);
      if(a < .98){
        var g = ctx.createRadialGradient(x, y, 20 * S, x, y, 105 * S), c = 'rgba(38,48,98,', k = (1 - a) * night;
        g.addColorStop(0, c + .5 * k + ')'); g.addColorStop(.6, c + .4 * k + ')'); g.addColorStop(1, c + '0)');
        ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = g; ctx.fillRect(x - 105 * S, y - 105 * S, 210 * S, 210 * S);
      }
      ctx.globalCompositeOperation = 'screen'; glow(x, y + 30 * S, 120 * S, .5 * a * night, '255,176,84'); glow(x, y + 44 * S, 48 * S, .7 * a * night, '255,214,140');
    });
    ctx.globalCompositeOperation = 'screen';
    each(LAMPS, function(x, y, i){ glow(x, y + 8 * S, 62 * S, (.62 + .05 * Math.sin(t * 2 + i)) * night, '255,196,110'); });
    SPOTS.forEach(function(s){ if(s.glow > .05) glow(sx(s.dx), sy(s.gy), 46 * S, .55 * night * s.glow, '255,214,150'); });
    trucks.concat(plowing ? plow : []).forEach(function(k){
      ctx.save(); ctx.translate(sx(k.x), sy(k.y)); ctx.rotate(k.h);
      var g = ctx.createLinearGradient(34 * S, 0, 180 * S, 0); g.addColorStop(0, 'rgba(255,240,180,' + (.8 * night) + ')'); g.addColorStop(1, 'rgba(255,240,180,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(34 * S, -6 * S); ctx.lineTo(180 * S, -42 * S); ctx.lineTo(180 * S, 42 * S); ctx.lineTo(34 * S, 6 * S); ctx.fill(); ctx.restore();
    });
    if(mouse.inside) glow(mouse.x, mouse.y, 120 * S, .3 * night, '200,225,255');
    flies.forEach(function(f){                   // fireflies in summer, warm specks of light over the snow
      keep(f, 60);
      var to = mouse.inside ? [mx, my, 14] : [f.x + Math.sin(t * .4 + f.ph) * 60, f.y + Math.cos(t * .3 + f.ph) * 40, 3];
      f.vx += ((to[0] - f.x) * .012 * to[2] + Math.sin(t * 1.7 + f.ph * 3) * 26 - f.vx) * dt * 1.2;
      f.vy += ((to[1] - f.y) * .012 * to[2] + Math.cos(t * 1.3 + f.ph * 2) * 26 - f.vy) * dt * 1.2;
      f.x += f.vx * dt; f.y += f.vy * dt;
      glow(sx(f.x), sy(f.y), 9 * S, night * (1 - snowLevel * .35) * (.45 + .55 * Math.abs(Math.sin(t * 1.8 + f.ph))), snowLevel < .5 ? '230,255,140' : '255,226,170');
    });
  }
  if(plowing){ ctx.globalCompositeOperation = 'screen'; glow(sx(plow.x + plow.dir * 18), sy(plow.y), 90 * S, (.2 + .6 * Math.pow(.5 + .5 * Math.sin(t * 6), 3)) * (.45 + .55 * night), '255,150,30'); }
  ctx.globalCompositeOperation = 'source-over';
  if(snowLevel > .5){                            // smoke from the chimneys
    each(CHIMNEYS, function(x, y, i){
      for(var n = 0; n < 8; n++){
        var p = (t * .11 + n / 8 + i * .37) % 1, r = (5 + p * 24) * S;
        ctx.globalAlpha = Math.min(1, p * 7) * Math.pow(1 - p, 1.4) * (.42 + .2 * day);
        ctx.drawImage(puff, x + (p * 46 + Math.sin(p * 7 + i + t * .3) * 6 * p) * S - r, y - p * 62 * S - r, r * 2, r * 2);
      }
    });
    ctx.globalAlpha = 1;
  }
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
  var j = s.leg.j, done = s.leg.status === 'complete', visit = VISIT[s.leg.leg];
  if(tipFor !== key(s.leg)){
    tipFor = key(s.leg);
    tip.innerHTML = '<b>' + escHtml(j.name) + '</b>' + escHtml([visit ? '' : binSizeLabel(j.binSize), j.city].filter(Boolean).join(' · '))
      + '<br><i class="' + (visit || done ? 'ok' : '') + '">' + (visit ? visit + ' today'        // nobody ticks these off in the app
        : (s.leg.leg === 'pickup' ? 'Pickup' : 'Drop-off') + (done ? ' done' : ' still to do')) + '</i>';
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
  S = Math.max(H / SHOW, (W + 40) / RING);                         // always fills the header
  cv.width = W * DPR; cv.height = H * DPR; last = 0;
  run();
}
function loadArt(){
  if(art) return;
  art = {};
  var names = ['summer', 'winter', 'truck', 'bin', 'bin-half', 'bin-full', 'garage'], left = names.length;
  names.forEach(function(n){
    var im = art[n] = new Image();
    im.onload = function(){ if(--left) return; paintTrucks(); ready = true; if(hero) hero.classList.add('town-in'); run(); };
    im.onerror = function(){ throw new Error('app-town.js: assets/town/' + n + '.webp did not load'); };
    im.src = 'assets/town/' + n + '.webp';
  });
}
// The header's own buttons and the search box keep their clicks.
function onButton(e){ return e.target.closest('button,input,a,#global-search-wrap'); }
function onMove(e){
  var r = hero.getBoundingClientRect();
  mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; mouse.inside = !onButton(e);
}
function onLeave(){ mouse.inside = false; mouse.x = mouse.y = -999; }
// A stop opens its job. Anywhere else the birds take off, out of a puff of snow or leaves.
function onClick(e){
  if(onButton(e)) return;
  if(hot) return openDetail(hot.leg.j.id);
  var x = mouse.x / S + view[0], y = mouse.y / S + oy;
  for(var n = 0; n < 16; n++){ var a = Math.random() * 7, v = 20 + Math.random() * 60; bits.push({x:x, y:y, vx:Math.cos(a) * v, vy:Math.sin(a) * v, a:1, r:3 + Math.random() * 4, c:snowLevel > .5 ? null : ['#d8432f','#c8c23a','#4f9a3f'][n % 3]}); }
  birds.forEach(function(b){ var dx = b.x - x, dy = b.y - y, d = Math.hypot(dx, dy) + 1; if(d < 320){ b.vx = dx / d * 190; b.vy = dy / d * 190; b.fright = 1.4; } });
}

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
  // To check a look by hand: JJTown.look({hour:21, ground:1, falling:true, share:.5}), then JJTown.look(null).
  look:function(o){ look = o; }};
})();

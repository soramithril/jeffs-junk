/* The town in the Dashboard header (Jake, mockups approved 2026-12-26).
   A painted town seen from above. Trucks back into the driveways, leave a bin, people carry
   boxes out of the garage (its roof comes off) until the bin is full, and a truck takes it.
   Two Jeff's Junk guys climb out of the junk truck or the Furniture Bank van, carry things out
   of the house and load them, and the customer waves them off.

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

   The street is made of three paintings (SCENES): the pond, the river with the farm, and the
   downtown by the lake. Every day it opens on the next stretch.

   app-desk-look.js calls open(hero) and close(). Nothing is drawn while the header is
   scrolled away, on another page or in a hidden tab. */
window.JJTown = (function(){
"use strict";

var V = 1254, VH = 706, TOP = 119;           // the picture's units, and the highest the header's cut starts
// The street is longer than one picture: four pieces, every other one mirrored, whose edges
// always meet (the new paintings carry the first one's edges; two downtowns share one lake).
var TILES = 4, LEFT = -(TILES - 1) * V, RING = TILES * V;
var SHOW = 673;                              // how much of the picture's height the header shows: more = smaller town
var LAT = 44.404, LON = -79.691;             // the yard
// homes: x of the driveway, side of the road (-1 above it, 1 below), how far the house stands from it
var SCENES = [
  {name:'', road:[[0,371.6],[30,379.6],[60,391.1],[90,397.6],[120,399.3],[150,399.8],[180,401],[210,399.5],[240,400.5],[270,403.1],[300,406],[330,405.2],[360,397.2],[390,386.9],[420,377.9],[450,376.6],[480,367.2],[510,362.6],[540,360],[570,366.9],[600,362],[630,357.2],[660,352.5],[690,355.3],[720,357.3],[750,356.1],[780,351.8],[810,348],[840,349.9],[870,355.3],[1050,358.6],[1080,359.3],[1110,356.6],[1140,358.9],[1200,357.6],[1230,359.5]],
   homes:[[829,-1,84],[611,-1,84],[412,-1,84],[185,-1,84],[315,1,84],[190,1,84]],
   lamps:[[90,340],[350,350],[467,320],[745,303],[945,322],[1175,312],[233,442],[633,397],[662,495],[1024,405]],
   houses:[[167,289],[394,250],[632,239],[825,242],[1010,248],[126,530],[358,528],[1088,512]],
   chimneys:[[142,247],[356,221],[547,49],[675,196],[855,202],[94,488],[393,499],[1125,474]],
   side:[966], pond:[[821,546]], deer:[[215,105,120,52]], snowman:[[652,528]]},
  {name:'-2', road:[[0,370.7],[30,372.4],[60,373.0],[90,373.7],[120,372.8],[150,369.5],[180,362.0],[210,350.6],[240,340.1],[270,331.0],[300,323.1],[330,317.7],[360,314.8],[390,312.6],[420,312.7],[450,318.8],[480,328.7],[510,343.1],[540,354.3],[570,359.6],[600,363.5],[630,366.1],[660,368.7],[720,370.5],[780,369.9],[840,370.7],[900,366.2],[960,366.2],[990,364.8],[1020,362.6],[1050,359.7],[1110,359.1],[1140,355.7],[1170,354.4],[1230,353.1]],
   homes:[[193,-1,84],[455,-1,84],[158,1,86],[549,1,97],[948,-1,78]],
   lamps:[[96,330],[331.5,270],[524.25,292.5],[215.25,384],[426,351],[620.25,398.25],[858,324.75],[915,399.75],[1116.75,310.5],[1140,390]],
   houses:[[177,210],[441,187.5],[150,502.5],[537,502.5],[937.5,247.5],[1064.25,161.25]],
   chimneys:[[138,180],[486,159],[114,474],[578.25,472.5],[973.5,220.5]],
   river:[[735,0]], deer:[[1165,292,48,26]], round:[[318,524,52,36,4,.55]]},
  {name:'-3', road:[[0,370.5],[30,372.7],[60,372.6],[90,371.1],[150,372.0],[180,373.7],[210,378.8],[240,386.6],[270,391.4],[300,394.3],[330,395.7],[360,395.7],[390,394.9],[420,393.1],[450,390.1],[480,383.4],[510,380.2],[540,378.5],[570,373.8],[600,367.7],[630,360.3],[660,352.3],[690,344.9],[720,337.1],[750,331.2],[780,329.1],[810,326.1],[840,323.9],[900,322.8],[960,324.6],[990,326.9],[1020,331.5],[1050,335.7],[1080,339.0],[1110,341.2],[1140,342.6],[1230,342.0]],
   homes:[[814,-1,118],[1054,-1,120],[142,1,72]],
   lamps:[[110.25,330],[196.5,408.75],[395.25,354],[490.5,412.5],[572.25,332.25],[743.25,367.5],[873,282],[981.75,358.5],[1162.5,303],[497.25,528.75],[672,528.75]],
   houses:[[222,217.5],[346.5,210],[472.5,213.75],[810.75,163.5],[1044.75,171],[135,486],[309.75,493.5]],
   chimneys:[[174.75,171],[381,152.25],[521.25,174],[854.25,132.75],[1087.5,141],[93.75,458.25],[348.75,468]],
   lake:[[1254,632]], round:[[587,511,72,68,5,.13]]}
];
var ORDER = [0, 1, 2, 2];                    // which painting each piece of the street is; the two lakes must be a pair
function scene(n){ return SCENES[ORDER[((n % TILES) + TILES) % TILES]]; }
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

// Where a spot of painting n is on the long street, and the other way round.
function onCopy(x, n){ return n & 1 ? (n + 1) * V - x : n * V + x; }
function roadY(x){
  var n = Math.floor(x / V), road = scene(n).road, end = road.length - 1;
  x = n & 1 ? (n + 1) * V - x : x - n * V;
  for(var i = 0; i < end; i++) if(x <= road[i+1][0]){ var a = road[i], b = road[i+1]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); }
  return road[end][1];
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
function driveways(first){
  var all = [];
  for(var n = first; n > first - TILES; n--) scene(n).homes.forEach(function(h){
    var i = all.length, x = onCopy(h[0], n), side = h[1], front = h[2], ry = roadY(x);
    var s = {dx:x, side:side, ry:ry, front:front, by:ry + side * Math.min(52, front - 23), parkY:ry + side * 40, gy:ry + side * (front + 34), glow:0, idle:0, leg:null, kind:'dropoff', state:'loading', fill:i * .15 % .9, busy:false, lifting:false, crew:null};
    s.people = [0, 1].map(function(n){ return {p:n * .5, out:true, shirt:SHIRTS[(i * 2 + n) % SHIRTS.length], x:s.dx, y:s.gy, a:0, show:0}; });
    all.push(s);
  });
  return all;
}
var today = new Date(), first = Math.floor((today - new Date(today.getFullYear(), 0, 0)) / 864e5) % TILES;   // the stretch in view first: the next one every day
var SPOTS = driveways(first);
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
// Shows another stretch of the street, from the start.
function goTo(n){
  first = n; cam = null; trucks = []; plow = null; SPOTS = driveways(n);
  SPOTS.forEach(function(s){ var l = nextLeg(); if(l) start(s, l); });
}
function setDay(bins, visits){
  share = bins.length ? bins.filter(function(l){ return l.status === 'complete'; }).length / bins.length : 1;
  legs = []; turn = 0;                       // a visit, then two bins, for as long as there are any
  for(var b = 0, v = 0; b < bins.length || v < visits.length; b += 2, v++) legs = legs.concat(visits.slice(v, v + 1), bins.slice(b, b + 2));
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
  for(var n = -TILES + 1; n <= 0; n++){      // one picture at a time, every other one mirrored
    var c = scene(n), at = (onCopy(0, n) - LEFT) / 2, end = c.road[c.road.length - 1];
    m.setTransform(n & 1 ? -.5 : .5, 0, 0, .5, at, 0);
    m.lineWidth = 50; m.beginPath(); m.moveTo(-40, c.road[0][1]); c.road.forEach(function(p){ m.lineTo(p[0], p[1]); }); m.lineTo(V + 40, end[1]); m.stroke();
    if(c.side){ m.lineWidth = 34; m.beginPath(); m.moveTo(512, 345); m.lineTo(512, 100); m.stroke(); m.beginPath(); m.moveTo(c.side[0], 380); m.lineTo(c.side[0], 720); m.stroke(); }
  }
})();
function onCover(x){ return (((x - LEFT) % RING) + RING) % RING / 2; }
// The snow is cut out of the painting, folded so its own edges meet.
function layer(a){
  var im = art.season.winter[0];
  if(!snowArt){
    snowArt = document.createElement('canvas'); snowArt.width = 300; snowArt.height = 110;
    var q = im.naturalWidth / V, c = snowArt.getContext('2d');
    for(var n = 0; n < 4; n++){ c.setTransform(n & 1 ? -1 : 1, 0, 0, n & 2 ? -1 : 1, n & 1 ? 300 : 0, n & 2 ? 110 : 0); c.drawImage(im, 95 * q, 55 * q, 190 * q, 70 * q, 0, 0, 150, 55); }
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
    layer(.9); plow = {x:view[0] + (view[1] - view[0]) * .55, y:0, h:0, speed:85, dir:1, wait:0, left:2, spray:[]};
  }
  if(snowing) plow.left = 2;
  if(plow.wait > 0){ plow.wait -= dt; return; }
  if(!plow.left){ plow = null; return; }
  plow.speed = blocked(plow) ? 0 : 85; if(!plow.speed) return;
  var from = plow.x, d = plow.dir; plow.x += d * 85 * dt; plow.y = roadY(plow.x) + d * LANE;
  plow.h = Math.atan2((roadY(plow.x + 12) - roadY(plow.x - 12)) * d, 24 * d);
  cx2.globalCompositeOperation = 'destination-out'; cx2.fillStyle = '#000';
  for(var x = from; d * (plow.x - x) > 0; x += d * 3){ cx2.beginPath(); cx2.ellipse(onCover(x + d * 44), (roadY(x + d * 44) + d * LANE) / 2, 3, 7.6, 0, 0, 7); cx2.fill(); }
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
var deer = {}, raccoon = null, koi = [], birds = [], walkers = [], skaters = [], rings = [], bits = [], flies = [], flakes = [], clouds = [], lit = [], i;
for(i = 0; i < 11; i++) koi.push({x:Math.cos(i * 2.4) * 50, y:Math.sin(i * 2.4) * 32, h:i * 1.7, v:12, ph:i * 1.9, l:9 + i % 4 * 1.6, c:KOI[i % KOI.length]});
for(i = 0; i < 18; i++) birds.push({x:Math.random() * V, y:200 + Math.random() * 300, vx:40, vy:0, ph:Math.random() * 6, size:.85 + Math.random() * .35, fright:0, c:i % 3 ? ['#f3f4f0','#c9cfd2'] : ['#d23a2e','#8f221b']});
for(i = 0; i < 20; i++) walkers.push({x:LEFT + RING * i / 20, side:i % 2 ? 1 : -1, dir:i % 3 ? 1 : -1, v:9 + i % 4 * 2, ph:i, show:1, slow:5, shirt:SHIRTS[i % SHIRTS.length], dog:i % 2 ? null : {x:-1e6, y:0, h:0, c:['#8a5a32','#2f2b29','#d9b98a'][i / 2 % 3]}});
for(i = 0; i < 5; i++) skaters.push({ph:i * 1.31, sp:.42 + i % 3 * .11, rx:62 - i % 3 * 17, ry:40 - i % 2 * 14, way:i === 3 ? -1 : 1, shirt:SHIRTS[i]});
for(i = 0; i < 96; i++) flies.push({x:LEFT + Math.random() * RING, y:120 + Math.random() * 360, vx:0, vy:0, ph:Math.random() * 6});
for(i = 0; i < 150; i++) flakes.push({x:Math.random(), y:Math.random(), r:Math.random() * 1.9 + .8, s:Math.random() * .5 + .5, ph:Math.random() * 6});
for(i = 0; i < 16; i++) clouds.push({x:LEFT + Math.random() * RING, y:120 + Math.random() * 360, r:90 + Math.random() * 70, v:8 + Math.random() * 6});
// The order the houses light up in: scattered along the street, not from one end.
function litAt(n, i){ return ((((n % TILES) + TILES) % TILES * 8 + i) * 13 % 32 + .5) / 32; }        // no painting has more than 8 houses

// ── the trucks ──
var LANE = 14;                               // how far from the middle of the road they keep
// A delivery comes from the yard end (right) with an empty bin; a pickup comes in from the
// left and carries the full bin on toward the yard. Both drive just past and back in. The
// junk truck and the van keep to the house's own side of the road and wait for their crew.
function send(s){
  var visit = s.state === 'call', deliver = s.state === 'want', dir = visit ? s.side : deliver ? -1 : 1;
  var x = dir < 0 ? view[1] + 80 : view[0] - 120; if(!room(x, roadY(x) + dir * LANE)) return;
  if(visit ? movers(-dir) : movers(dir)) return;
  s.busy = true;
  trucks.push({s:s, kind:visit ? s.kind : 'bin', deliver:deliver, dir:dir, lane:dir * LANE, ex:dir * 36, parkY:visit ? s.ry + s.side * Math.max(34, s.front - 48) : s.parkY, x:x, y:roadY(x) + dir * LANE, h:0, phase:'in', t:0, speed:0, cargo:deliver ? 0 : -1, pile:[]});
}
// Others only pass through, and take the side street on the way.
function pass(){
  var streets = [];
  for(var n = Math.floor(view[0] / V); n * V < view[1]; n++) (scene(n).side || []).forEach(function(x){ x = onCopy(x, n); if(x > view[0] + 60 && x < view[1] - 60) streets.push(x); });
  streets = streets.filter(function(x){ return !trucks.some(function(k){ return k.path && k.turn < 1e6 && Math.abs(k.path[k.turn][0] - x) < 60; }); });      // one at a time in the narrow street
  var dir = Math.random() < .5 ? 1 : -1, leaving = Math.random() < .5, path = [], pile = [];
  var x = (streets.length ? streets[Math.floor(Math.random() * streets.length)] : view[0]) + (leaving ? -9 : 9), y = roadY(x) + dir * LANE;   // everyone keeps right
  function road(from, to){ for(var p = from; dir * (to - p) > 0; p += dir * 12) path.push([p, roadY(p) + dir * LANE]); }
  function street(from, to){ var d = to > from ? 12 : -12; for(var p = from; d * (to - p) > 0; p += d) path.push([x, p]); }
  function bend(a, b){ for(var q = 1; q < 6; q++){ var e = q / 6, f = 1 - e; path.push([a[0]*f*f + 2*x*e*f + b[0]*e*e, a[1]*f*f + 2*y*e*f + b[1]*e*e]); } }
  var turn = 1e6, near = x + (leaving ? -1 : 1) * dir * 34, onRoad = streets.length && [near, roadY(near) + dir * LANE], onStreet = [x, y + 38];
  for(var m = Math.floor(Math.random() * 7); m > 0; m--) pile.push(onPile(6 + Math.floor(Math.random() * 6), pile.length));
  if(!streets.length || Math.random() < .3) road(dir > 0 ? view[0] - 80 : view[1] + 80, dir > 0 ? view[1] + 90 : view[0] - 90);      // straight through
  else if(leaving){ road(dir > 0 ? view[0] - 80 : view[1] + 80, near); turn = path.length; bend(onRoad, onStreet); street(y + 44, 790); }
  else { street(790, y + 44); turn = path.length; bend(onStreet, onRoad); road(near + dir * 6, dir > 0 ? view[1] + 90 : view[0] - 90); }
  if(movers(dir) || !room(path[0][0], path[0][1])) return;
  trucks.push({s:null, kind:['bin', 'junk', 'furniture'][Math.floor(Math.random() * 3)], path:path, turn:turn, at:0, dir:dir, x:path[0][0], y:path[0][1], h:Math.atan2(path[1][1] - path[0][1], path[1][0] - path[0][0]), phase:'pass', speed:90, cargo:Math.floor(Math.random() * 3) - 1, pile:pile});
}
function schedule(dt){
  SPOTS.forEach(function(s){ if(s.state === 'none' && !s.busy){ s.idle -= dt; if(s.idle <= 0) start(s, nextLeg()); } });
  nextPass -= dt; if(nextPass <= 0){ if(trucks.length < 8) pass(); nextPass = 6 + Math.random() * 7; }
  nextJob -= dt; if(nextJob > 0 || trucks.length >= 7) return;
  var todo = SPOTS.filter(function(s){ return (s.state === 'want' || s.state === 'full' || s.state === 'call') && !s.busy && s.dx > view[0] + 60 && s.dx < view[1] - 40 && !trucks.some(function(k){ return k.s && k.phase !== 'work' && k.phase !== 'leave' && Math.abs(k.s.dx - s.dx) < 170; }); });   // one at a time in the same corner
  if(!movers(1) && !movers(-1)){             // there is always a crew somewhere, best on the right: the left half is under the header's words
    var right = function(s){ return s.dx > view[0] * .5 + view[1] * .5 && s.dx < view[1] - 40; }, calls = todo.filter(function(s){ return s.state === 'call'; });
    var spare = SPOTS.filter(function(s){ return right(s) && !s.leg && !s.busy; });      // a house without a real stop can always call one in
    if(!calls.some(right) && spare.length){ var s = spare[Math.floor(Math.random() * spare.length)]; s.kind = Math.random() < .5 ? 'junk' : 'furniture'; s.state = 'call'; s.fill = 0; calls = [s]; }
    if(calls.length) todo = calls.some(right) ? calls.filter(right) : calls;
  }
  if(todo.length) send(todo[Math.floor(Math.random() * todo.length)]);
  nextJob = 1.5 + Math.random() * 2;
}
// The movers' truck sticks out into its lane, so that lane stays free of new traffic meanwhile.
function movers(dir){ return trucks.some(function(k){ return k.s && k.kind !== 'bin' && k.phase !== 'leave' && k.dir === dir; }); }
function inLane(k){ return (k === plow || onRoad(k)) && !turning(k) && Math.abs(k.y - roadY(k.x)) < 30; }
function onRoad(k){ return k.phase === 'in' || k.phase === 'leave' || k.phase === 'pass'; }
// Something in the way just ahead: a truck in the same lane, the plow, or one backing across?
function blocked(k){
  return trucks.concat(plow && plow.wait <= 0 ? plow : []).some(function(o){
    if(o === k || !o.phase && o !== plow) return false;
    var dx = o.x - k.x, dy = o.y - k.y;
    if(inLane(k) && inLane(o)) return k.dir === o.dir && dx * k.dir > 0 && dx * k.dir < 112;
    var ahead = dx * Math.cos(k.h) + dy * Math.sin(k.h), aside = Math.abs(dy * Math.cos(k.h) - dx * Math.sin(k.h));
    if(ahead <= 0 || ahead > 112) return false;
    return o.phase === 'work' ? k.dir === o.s.side && aside < 38 : o.phase === 'back' || o.phase === 'out' || turning(o) ? aside < 42 : aside < 14 && Math.cos(o.h - k.h) > .5;
  });
}
// Nobody about to go by here, or still turning here?
function clear(x, k){
  return !trucks.concat(plow && plow.wait <= 0 ? plow : []).some(function(o){
    if(o === k || Math.abs(o.x - x) > 130) return false;
    return o.phase === 'back' || o.phase === 'out' || turning(o) || (o === plow || onRoad(o)) && (o.speed > 4 || Math.abs(o.x - x) < 28) && Math.abs(o.y - roadY(o.x)) < 30;
  });
}
function turning(k){ return k.phase === 'pass' && k.go && k.at < k.turn + 9 && !(k.at > k.turn + 3 && Math.abs(k.y - roadY(k.x) - k.dir * LANE) < 5); }      // round the corner of the side street
function along(k){ k.y = roadY(k.x) + k.lane; k.h = Math.atan2((roadY(k.x + 12) - roadY(k.x - 12)) * k.dir, 24 * k.dir); }
// Is there room to drive in here?
function room(x, y){ return !trucks.some(function(o){ return Math.hypot(o.x - x, o.y - y) < 120; }); }
// Moves one truck on; false once it has driven off the picture.
function drive(k, dt){
  if(k.phase === 'pass'){
    if(!k.go && k.at > k.turn - 5) k.go = clear(k.path[k.turn + 2][0], k);           // waits at the corner for a gap
    k.speed += ((blocked(k) || !k.go && k.at > k.turn - 5 ? 0 : 125) - k.speed) * Math.min(1, dt * 6); k.at += k.speed * dt / 12;
    var a = Math.floor(k.at), p = k.path[a], q = k.path[a + 1]; if(!q) return false;
    k.x = p[0] + (q[0] - p[0]) * (k.at - a); k.y = p[1] + (q[1] - p[1]) * (k.at - a);
    k.h = turnTo(k.h, Math.atan2(q[1] - p[1], q[0] - p[0]), dt * 4);
    return true;
  }
  var s = k.s, stopX = s.dx + k.ex, laneY = roadY(stopX) + k.lane, rise = k.parkY - laneY;
  if(k.phase === 'in'){
    var left = (stopX - k.x) * k.dir, want = blocked(k) ? 0 : left < 90 ? Math.max(16, left * 1.6) : 150;
    k.speed += (want - k.speed) * Math.min(1, dt * (want ? 3 : 6)); k.x += k.dir * k.speed * dt; along(k);
    if(left <= 1.5){ k.speed = 0; k.x = stopX; if(clear(s.dx, k)){ k.phase = 'back'; k.t = 0; } }
  } else if(k.phase === 'back' || k.phase === 'out'){
    k.t += dt / (k.phase === 'back' ? 3 : 2.4);
    var e = ease(Math.min(1, k.t)), th = (k.phase === 'back' ? e : 1 - e) * Math.PI / 2;
    k.x = s.dx + k.ex * (1 - Math.sin(th)); k.y = laneY + rise * (1 - Math.cos(th));
    k.h = Math.atan2(-rise * Math.sin(th), k.ex * Math.cos(th));      // the cab always points back at the road
    if(k.t >= 1){
      if(k.phase === 'back'){
        k.phase = 'work'; k.t = 0; s.lifting = s.state === 'full';
        if(k.kind !== 'bin') s.crew = newCrew(k);
      }
      else { k.phase = 'leave'; k.speed = 30; }
    }
  } else if(k.phase === 'work'){
    if(!s.crew) k.t += dt / 1.5; else if(crewWork(k, s.crew, dt)) k.t = 1;
    if(k.t >= 1 && clear(s.dx, k)){
      if(k.deliver){ s.state = 'loading'; s.fill = 0; k.cargo = -1; carry(s); }
      else { s.state = 'none'; s.leg = null; s.lifting = false; s.crew = null; s.idle = 4 + Math.random() * 8; k.cargo = 1; }
      k.phase = 'out'; k.t = 0;
    }
  } else {
    var stop = blocked(k); k.speed += ((stop ? 0 : 165) - k.speed) * Math.min(1, dt * (stop ? 6 : 1.5)); k.x += k.dir * k.speed * dt; along(k);
    if(k.x < view[0] - 150 || k.x > view[1] + 110){ s.busy = false; return false; }
  }
  return true;
}
function carry(s){ s.people.forEach(function(p, n){ p.p = n * .5; p.out = true; }); }
function binArt(fill){ return fill < .3 ? art.bin : fill < .72 ? art['bin-half'] : art['bin-full']; }

// ── the two Jeff's Junk guys ──
// Places are [across, away]: across the driveway, and away from the middle of the road toward
// the house. Out of the cab, into the house, one trip per big thing (or two small ones), back
// into the cab. THINGS is one picture of 6 by 2 squares, 30 units each: house things, then junk.
var LONG = [28,18,18,22,22,13, 18,18,14,25,18,16], BIG = [1,0,1,1,1,0, 1,0,0,1,1,0];
function thing(ctx, i, size){ var c = art.things.naturalWidth / 6; ctx.drawImage(art.things, i % 6 * c, Math.floor(i / 6) * c, c, c, -size / 2, -size / 2, size, size); }
function onPile(i, n){ return {i:i, x:-36 + n * 17 % 40, y:(n * 7 % 3 - 1) * 5, r:n * 2.1}; }       // where it lands in the open box
function newCrew(k){
  var s = k.s, from = k.kind === 'junk' ? 6 : 0, all = [0,1,2,3,4,5].map(function(i){ return i + from; }).sort(function(){ return Math.random() - .5; });
  var big = all.filter(function(i){ return BIG[i]; }), small = all.filter(function(i){ return !BIG[i]; });
  var trips = [[big[0]], [small[0], small[1]], [big[1]], [big[2]]].map(function(t, n){ return {things:t, at:[n % 2 ? 15 : -15, s.front + 26 + (n > 1 ? 20 : 0)]}; });
  var cab = Math.abs(k.parkY - s.ry) - 28, rear = cab + 72;
  return {act:'out', trips:trips, cab:cab, rear:rear, held:null, fly:null, bye:0,
    men:[-1, 1].map(function(m){ return {m:m, u:m * 11, d:cab, a:0, show:1, path:[[m * 21, cab], [m * 21, rear + 5], [m * 7, s.front + 12]], shirt:'#0b8a45', cap:'#f4f6f3'}; })};
}
function spotAt(s, u, d){ return [s.dx + u, s.ry + s.side * d]; }
function walk(s, m, dt){
  var to = m.path[0]; if(!to){ m.slow = .001; return true; }
  var du = to[0] - m.u, dd = to[1] - m.d, far = Math.hypot(du, dd), go = 36 * dt;
  m.slow = 9; if(!m.back) m.a = Math.atan2(dd * s.side, du);
  if(far <= go){ m.u = to[0]; m.d = to[1]; m.path.shift(); } else { m.u += du / far * go; m.d += dd / far * go; }
  return false;
}
// Moves the crew on; true when both are back in the cab.
function crewWork(k, c, dt){
  var s = k.s, trip = c.trips[0], a = c.men[0], b = c.men[1];
  c.bye += dt;
  if(c.act === 'done') return true;
  if(c.act === 'load'){
    c.fly.t += dt / .6; if(c.fly.t < 1) return false;
    if(k.kind === 'junk') c.fly.things.forEach(function(i){ k.pile.push(onPile(i, k.pile.length)); });
    c.fly = null; a.back = b.back = false;
    if(trip){ c.men.forEach(function(m){ m.path = [[m.m * 7, s.front + 8]]; }); c.act = 'out'; }
    else { c.bye = 0; c.men.forEach(function(m){ m.path = [[m.m * 21, c.rear + 5], [m.m * 21, c.cab], [m.m * 9, c.cab]]; }); c.act = 'home'; }
    return false;
  }
  if(![walk(s, a, dt), walk(s, b, dt)].every(Boolean)) return false;
  if(c.act === 'out'){                       // in the house: each to his end of it, or to his own small thing
    var L = LONG[trip.things[0]] / 2 + 4, two = trip.things.length > 1;
    a.path = [two ? [trip.at[0] - 6, trip.at[1] - 6] : [trip.at[0], trip.at[1] - L]]; b.path = [two ? [trip.at[0] + 6, trip.at[1] - 6] : [trip.at[0], trip.at[1] + L]];
    c.act = 'grip';
  } else if(c.act === 'grip'){
    var t = c.trips.shift(), len = LONG[t.things[0]] + 8, pair = t.things.length > 1; c.held = t.things; c.act = 'carry';
    if(pair){ a.path = [[-6, s.front], [-6, c.rear + 6]]; b.path = [[6, s.front], [6, c.rear + 6]]; }
    else { a.back = true; a.a = s.side * Math.PI / 2; a.path = [[0, s.front + 4], [0, c.rear + 2]]; b.path = [[0, s.front + 4 + len], [0, c.rear + 2 + len]]; }   // the first one walks backwards
  } else if(c.act === 'carry'){
    c.fly = {things:c.held, t:0, from:c.held.length > 1 ? c.rear - 2 : (a.d + b.d) / 2}; c.held = null; c.act = 'load';
  } else { c.act = 'done'; a.show = b.show = 0; return true; }
  return false;
}
function truckArt(k){ return k.kind === 'junk' ? art.junk : k.kind === 'furniture' ? art.van : art.truck; }

// ── one drawing ──
function draw(now){
  var dt = Math.min(.05, (now - last) / 1000), t = now / 1000; last = now;
  var day = daylight(), night = 1 - day;
  var snowing = (look ? look.falling : falling) && !!season('winter'), white = look ? look.ground : ground, done = look && look.share != null ? look.share : share;
  snowLevel += Math.max(-dt / 10, Math.min(dt / 14, white - snowLevel));
  pan += ((mouse.inside ? (mouse.y / H - .5) * 24 : 0) - pan) * Math.min(1, dt * 2.5);
  panX += ((mouse.inside ? mouse.x / W - .5 : 0) - panX) * Math.min(1, dt * 2.5);
  if(cam === null) cam = (first + 1) * V - W / S - 20;
  drift += ((day > .5 && !snowing && !plow && !mouse.inside && !STILL ? 14 : 0) - drift) * Math.min(1, dt * .8);
  cam += drift * dt;
  var ox = cam + 40 * panX; oy = Math.min(TOP, VH - H / S - 13) + pan;
  view = [ox, ox + W / S];
  // A driveway that has long gone by comes round again further on, with the next stop.
  SPOTS.forEach(function(s){ if(!s.busy && s.dx < ox - 120 - (RING - W / S) / 2){ s.dx += RING; start(s, nextLeg()); } });
  var mx = mouse.x / S + ox, my = mouse.y / S + oy;          // the mouse, in the town
  function sx(x){ return (x - ox) * S; }
  function sy(y){ return (y - oy) * S; }
  function whole(ims){
    for(var n = Math.floor(ox / V); n * V < view[1]; n++){
      var x = sx(n * V), im = ims[ORDER[((n % TILES) + TILES) % TILES]];
      if(n & 1){ ctx.save(); ctx.translate(x + V * S, 0); ctx.scale(-1, 1); ctx.drawImage(im, -1, -oy * S, V * S + 2, VH * S); ctx.restore(); }   // a hair wider, so no seam shows
      else ctx.drawImage(im, x, -oy * S, V * S, VH * S);
    }
  }
  function each(what, fn){                    // a thing in the paintings, once for every copy of it on screen
    for(var n = Math.floor(ox / V) - 1; n * V < view[1] + V; n++) (scene(n)[what] || []).forEach(function(l, i){
      var x = sx(onCopy(l[0], n)); if(x > -220 && x < W + 220) fn(x, sy(l[1]), i, n, l);
    });
  }
  function glow(x, y, r, a, col){ var g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(' + col + ',' + a + ')'); g.addColorStop(1, 'rgba(' + col + ',0)'); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); }

  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  var green = snowLevel < 1 && season('summer'), snowy = snowLevel > 0 && season('winter');        // the other season loads when it is first needed
  if(green) whole(green);
  if(snowy){ ctx.globalAlpha = green ? ease(snowLevel) : 1; whole(snowy); ctx.globalAlpha = 1; }
  if(!green && !snowy) whole(art.season.winter || art.season.summer);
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
    var u = S * (p.small ? 1.3 : 1.75), step = Math.sin(p.slow ? t * p.slow + p.ph : t * 11 + p.x) * 1.2 * u;
    ctx.save(); ctx.translate(sx(p.x), sy(p.y)); ctx.globalAlpha = p.show; ctx.rotate(p.a);
    ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(1.5 * u, 2 * u, 5.5 * u, 4 * u, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#39424e'; ctx.fillRect(-2.5 * u + step, -3.6 * u, 3 * u, 2.2 * u); ctx.fillRect(-2.5 * u - step, 1.4 * u, 3 * u, 2.2 * u);   // feet
    ctx.fillStyle = p.shirt; ctx.beginPath(); ctx.ellipse(0, 0, 3.2 * u, 5.2 * u, 0, 0, 7); ctx.fill();                                    // shoulders
    if(p.wave){ ctx.strokeStyle = '#f0c9a0'; ctx.lineWidth = 1.7 * u; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(0, 4.4 * u); ctx.lineTo((4 + Math.sin(t * 9) * 2.6) * u, 8.6 * u); ctx.stroke(); }
    if(p.arms){ ctx.strokeStyle = '#f0c9a0'; ctx.lineWidth = 1.5 * u; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(u, -4 * u); ctx.lineTo(5 * u, -3 * u); ctx.moveTo(u, 4 * u); ctx.lineTo(5 * u, 3 * u); ctx.stroke(); }
    if(p.out){ ctx.fillStyle = '#b98a55'; ctx.fillRect(3 * u, -4 * u, 7 * u, 8 * u); ctx.fillStyle = '#e5cfa5'; ctx.fillRect(3 * u, -.7 * u, 7 * u, 1.4 * u);
               ctx.strokeStyle = 'rgba(70,45,20,.7)'; ctx.lineWidth = .8 * u; ctx.strokeRect(3 * u, -4 * u, 7 * u, 8 * u); }                 // the box
    ctx.fillStyle = '#f0c9a0'; ctx.beginPath(); ctx.arc(.6 * u, 0, 2.5 * u, 0, 7); ctx.fill();
    if(p.cap){ ctx.fillStyle = p.cap; ctx.beginPath(); ctx.arc(.4 * u, 0, 2.5 * u, 0, 7); ctx.fill(); ctx.fillStyle = '#0b8a45'; ctx.beginPath(); ctx.ellipse(2.6 * u, 0, 1.3 * u, 2.1 * u, 0, 0, 7); ctx.fill(); }
    else { ctx.fillStyle = '#5a3d28'; ctx.beginPath(); ctx.arc(-.2 * u, 0, 2.3 * u, 1.2, 5.08); ctx.fill(); }
    ctx.restore();
  }

  // The pond: koi that come to the mouse, dimmer under the ice, and people skating over them.
  // One school, seen in every copy of the pond.
  function pond(){
    var to = null, seenThrough = 1 - snowLevel * .42;
    if(mouse.inside) each('pond', function(x, y, i, n){
      var dx = (mouse.x - x) / S * (n & 1 ? -1 : 1), dy = (mouse.y - y) / S;
      if(dx * dx / 16900 + dy * dy / 9000 < 1) to = [dx, dy];
    });
    koi.forEach(function(k){
      var aim = to ? Math.atan2(to[1] + Math.sin(k.ph) * 12 - k.y, to[0] + Math.cos(k.ph) * 16 - k.x)
                   : Math.atan2(Math.sin(t * .23 + k.ph * 2) * 34 - k.y, Math.cos(t * .17 + k.ph) * 62 - k.x) + Math.sin(t * .7 + k.ph) * .8;
      if(Math.pow(k.x / 84, 2) + Math.pow(k.y / 54, 2) > .8) aim = Math.atan2(-k.y, -k.x);       // back from the edge
      k.v += (((to ? 30 : 11) + 5 * Math.sin(t + k.ph)) * (1 - snowLevel * .35) - k.v) * Math.min(1, dt * 2);
      k.h = turnTo(k.h, aim, dt * (to ? 2.6 : 1.1)); k.x += Math.cos(k.h) * k.v * dt; k.y += Math.sin(k.h) * k.v * dt;
    });
    if(!snowLevel){
      if(to && Math.random() < dt * 2.5) rings.push({x:to[0], y:to[1], a:0});
      if(Math.random() < dt * .5){ var up = koi[Math.floor(Math.random() * koi.length)]; rings.push({x:up.x, y:up.y, a:0}); }
    }
    rings = rings.filter(function(g){ g.a += dt / 2.2; return g.a < 1; });
    each('pond', function(px, py, i, n){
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
      skate(px, py, 1, 1);
    });
    each('lake', function(px, py, i, n){
      if(n & 1) return;                       // the two halves share one lake
      skate(px, py, 2.6, 1);
      if(snowLevel < .5) for(var q = 0; q < 2; q++) family(function(b){ b = b * .06 + q * 3.1; return [onCopy(1254, n) + Math.cos(b) * (150 - q * 50), 628 + Math.sin(b) * (36 - q * 12)]; });
    });
    each('river', function(px, py, i, n){
      family(function(b){ var y = (((b * 13 + n * 170) % 860) + 860) % 860 - 60; return [onCopy(740 + Math.sin(y * .011) * 10 + smooth(520, 700, y) * 42, n), y]; });
    });
    function skate(px, py, wide, tall){
      if(snowLevel > .9) skaters.forEach(function(k){
        function at(b){ return [px + (Math.cos(b) * k.rx + Math.sin(b * 2 + k.ph) * 9) * wide * S, py + Math.sin(b) * k.ry * tall * S]; }
        var a = t * k.sp * k.way + k.ph, h = at(a), nx = at(a + .05 * k.way);
        ctx.lineWidth = S;
        for(var m = 0; m < 9; m++){ var p1 = at(a - k.way * m * .09), p2 = at(a - k.way * (m + 1) * .09); ctx.strokeStyle = 'rgba(255,255,255,' + .5 * (1 - m / 9) + ')'; ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke(); }
        person({x:h[0] / S + ox, y:h[1] / S + oy, a:Math.atan2(nx[1] - h[1], nx[0] - h[0]), show:1, slow:3, ph:k.ph, shirt:k.shirt});
      });
    }
    // a duck and her ducklings in a row; at(seconds) is where she is, and they are where she was
    function family(at){
      for(var m = 0; m < 5; m++){
        var p = at(t - (m ? 1.1 + m * .75 : 0)), b = at(t - (m ? 1.1 + m * .75 : 0) + .1), u = S * (m ? .62 : 1.15);
        if(Math.abs(p[0] - b[0]) + Math.abs(p[1] - b[1]) > 40 || Math.abs(p[1] - roadY(p[0])) < 52 && scene(Math.floor(p[0] / V)).river) continue;      // under the bridge
        ctx.save(); ctx.translate(sx(p[0]), sy(p[1])); ctx.rotate(Math.atan2(b[1] - p[1], b[0] - p[0]));
        ctx.strokeStyle = 'rgba(215,240,250,.35)'; ctx.lineWidth = u; ctx.beginPath(); ctx.moveTo(-14 * u, -6 * u); ctx.lineTo(3 * u, 0); ctx.lineTo(-14 * u, 6 * u); ctx.stroke();
        ctx.fillStyle = m ? '#e9c84a' : '#8a6b48'; ctx.beginPath(); ctx.ellipse(0, 0, 6 * u, 3.7 * u, 0, 0, 7); ctx.fill(); ctx.beginPath(); ctx.moveTo(-5 * u, -2 * u); ctx.lineTo(-8.5 * u, 0); ctx.lineTo(-5 * u, 2 * u); ctx.fill();
        if(!m){ ctx.fillStyle = '#6d5236'; ctx.beginPath(); ctx.ellipse(-1 * u, 0, 4.2 * u, 2.2 * u, 0, 0, 7); ctx.fill(); }
        ctx.fillStyle = m ? '#f2d868' : '#1f6b45'; ctx.beginPath(); ctx.arc(5.4 * u, 0, 2.5 * u, 0, 7); ctx.fill();
        ctx.fillStyle = '#e8912c'; ctx.beginPath(); ctx.ellipse(8.4 * u, 0, 1.7 * u, 1 * u, 0, 0, 7); ctx.fill(); ctx.restore();
      }
    }
  }
  // deer in the open grass, kids at the playground, people round the fountain, and a snowman
  // that grows with the day's stops
  function life(){
    each('deer', function(px, py, i, n, l){
      [0, 1, 2].forEach(function(m){
        var c = t * .035 * (m & 1 ? -1 : 1) + m * 2.1 + n, hop = Math.max(0, Math.sin(t * .23 + m * 2)), key = n + ':' + m, d = deer[key] || (deer[key] = {u:0, d:0, a:m * 2});
        var gx = Math.cos(c * 1.7) * l[2] * .8, gy = Math.sin(c * 2.3) * l[3] * .8, ex = mx - onCopy(l[0], n) - d.u, ey = my - l[1] - d.d, near = mouse.inside && Math.hypot(ex, ey) < 60;
        if(near){ var e = Math.hypot(ex, ey) + 1; gx = d.u - ex / e * 60; gy = d.d - ey / e * 60; }
        gx = Math.max(-l[2], Math.min(l[2], gx)); gy = Math.max(-l[3], Math.min(l[3], gy));
        var far = Math.hypot(gx - d.u, gy - d.d) + .01, go = Math.min(far, (near ? 70 : 7 * hop) * dt); d.u += (gx - d.u) / far * go; d.d += (gy - d.d) / far * go;
        if(far > 3 && (near || hop > .1)) d.a = turnTo(d.a, Math.atan2(gy - d.d, gx - d.u), dt * (near ? 8 : 1.5));
        var u = S * (m === 2 ? 1.05 : 1.5), leg = near ? Math.sin(t * 20 + m) * 1.6 : 0;
        ctx.save(); ctx.translate(px + d.u * S, py + d.d * S); ctx.rotate(d.a);
        ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(1.5 * u, 2.5 * u, 8 * u, 3 * u, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#6f4a2b'; [[-4, -2.6], [-4, 2.6], [3.4, -2.6], [3.4, 2.6]].forEach(function(f, x){ ctx.fillRect((f[0] + (x % 2 ? leg : -leg)) * u, (f[1] - .7) * u, 2.6 * u, 1.4 * u); });
        ctx.fillStyle = '#a06f42'; ctx.beginPath(); ctx.ellipse(0, 0, 7 * u, 3 * u, 0, 0, 7); ctx.fill(); ctx.beginPath(); ctx.ellipse(8.6 * u, Math.sin(t * .8 + m) * u, 3 * u, 1.7 * u, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#c79a69'; [-1, 1].forEach(function(o){ ctx.beginPath(); ctx.ellipse(6.8 * u, o * 2.3 * u, 1.8 * u, .8 * u, o * 1.1, 0, 7); ctx.fill(); });
        ctx.fillStyle = '#f5efe4'; ctx.beginPath(); ctx.ellipse(-6.8 * u, 0, 1.6 * u, 1.3 * u, 0, 0, 7); ctx.fill(); if(m === 2){ [[-3, -1], [-1, 1], [1, -1], [3, 1]].forEach(function(f){ ctx.beginPath(); ctx.arc(f[0] * u, f[1] * u, .6 * u, 0, 7); ctx.fill(); }); }
        ctx.restore();
      });
    });
    var out = smooth(.1, .5, day); if(out > .03) each('round', function(px, py, i, n, l){
      for(var m = 0; m < l[4]; m++){
        var w = m % 3 ? 1 : -1, c = t * l[5] * w * (1 + m * .13) + m * 1.9, at = function(b){ return [Math.cos(b) * l[2] * (1 + .1 * Math.sin(b * 3 + m)), Math.sin(b) * l[3]]; }, p = at(c), b = at(c + .04 * w);
        person({x:px / S + ox + p[0], y:py / S + oy + p[1], a:Math.atan2(b[1] - p[1], b[0] - p[0]), show:out, slow:l[5] > .3 ? 11 : 5, ph:m, small:l[5] > .3, shirt:SHIRTS[(m * 2 + 1) % SHIRTS.length]});
      }
    });
    if(snowLevel > .9) each('snowman', function(px, py){
      var u = S * 1.5, parts = 1 + Math.floor(done * 2.99);
      function ball(x, y, r){ var g = ctx.createRadialGradient(px + (x - r * .3) * u, py + (y - r * .4) * u, 0, px + x * u, py + y * u, r * u); g.addColorStop(0, '#fff'); g.addColorStop(.7, '#e9effa'); g.addColorStop(1, '#b9c6de'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px + x * u, py + y * u, r * u, 0, 7); ctx.fill(); }
      ctx.fillStyle = 'rgba(40,55,95,.3)'; ctx.beginPath(); ctx.ellipse(px + 4 * u, py + 7 * u, 13 * u, 7 * u, 0, 0, 7); ctx.fill();
      ball(0, 3, 10); if(parts > 1) ball(0, -7, 7.4);
      if(parts > 2){
        ball(0, -15.5, 5.4); ctx.fillStyle = '#0b8a45'; ctx.fillRect(px - 5 * u, py - 12 * u, 10 * u, 2.4 * u); ctx.fillRect(px + 2 * u, py - 11 * u, 2.6 * u, 7 * u);        // green scarf
        ctx.fillStyle = '#22282c'; [[-1.8, -16.6], [1.8, -16.6], [0, -8], [0, -5]].forEach(function(e){ ctx.beginPath(); ctx.arc(px + e[0] * u, py + e[1] * u, .8 * u, 0, 7); ctx.fill(); });
        ctx.fillRect(px - 5 * u, py - 20.6 * u, 10 * u, 1.8 * u); ctx.fillRect(px - 3.4 * u, py - 26 * u, 6.8 * u, 6 * u);
        ctx.fillStyle = '#ee8a2c'; ctx.beginPath(); ctx.moveTo(px, py - 15.6 * u); ctx.lineTo(px + 5 * u, py - 14.6 * u); ctx.lineTo(px, py - 14 * u); ctx.fill();
      }
    });
  }
  pond(); life();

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
      if(s.crew && s.kind === 'furniture'){   // the living room: boards and a rug
        ctx.fillStyle = '#8d6742'; ctx.fillRect(-GW / 2, -GH / 2, GW, GH); ctx.fillStyle = 'rgba(50,28,10,.35)'; for(var pl = 1; pl < 9; pl++) ctx.fillRect(-GW / 2, -GH / 2 + pl * GH / 9, GW, Math.max(.6, .6 * S));
        ctx.fillStyle = '#7d3b36'; ctx.fillRect(-GW * .3, -GH * .26, GW * .6, GH * .56); ctx.strokeStyle = '#d9b98a'; ctx.lineWidth = S; ctx.strokeRect(-GW * .27, -GH * .22, GW * .54, GH * .48);
      }
      else ctx.drawImage(art.garage, -GW / 2, -GH / 2, GW, GH);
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
    if(s.crew) crew(s, s.crew);
    s.people.forEach(function(p, n){            // out with a box, tip it in, back for the next
      var off = n ? 19 : -19;
      var door = [s.dx + off * .45, s.gy - s.side * 24], bin = [s.dx + off, s.by + s.side * 4], busy = working && !s.crew;
      p.show += ((busy ? 1 : 0) - p.show) * Math.min(1, dt * 3);
      if(busy){
        p.p += dt * .26;
        if(p.p >= 1){ p.p = 0; if(p.out){ s.fill = Math.min(1, s.fill + .07); if(s.fill >= 1) s.state = 'full'; } p.out = !p.out; }
      }
      var a = p.out ? door : bin, b = p.out ? bin : door, e = ease(p.p);
      p.x = a[0] + (b[0] - a[0]) * e; p.y = a[1] + (b[1] - a[1]) * e; p.a = Math.atan2(b[1] - a[1], b[0] - a[0]);
      if(p.show > .03) person(p);
    });
    if(s === hot){ ctx.beginPath(); ctx.arc(x, y, 36 * S, 0, 7); ctx.lineWidth = 2 * S; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.stroke(); }
  });

  function put(i, x, y, a, k){ ctx.save(); ctx.translate(sx(x), sy(y)); ctx.rotate(a); ctx.fillStyle = 'rgba(0,0,0,.2)'; ctx.beginPath(); ctx.ellipse(2 * S, 3 * S, LONG[i] * .42 * S, LONG[i] * .3 * S, 0, 0, 7); ctx.fill(); thing(ctx, i, 30 * S * (k || 1)); ctx.restore(); }
  function crew(s, c){
    c.trips.forEach(function(tr){ tr.things.forEach(function(i, n){ var p = spotAt(s, tr.at[0] + (tr.things.length > 1 ? n * 12 - 6 : 0), tr.at[1]); put(i, p[0], p[1], 0); }); });
    if(c.fly && s.kind === 'furniture') c.fly.things.forEach(function(i, n){ var p = spotAt(s, c.fly.things.length > 1 ? n * 10 - 5 : 0, c.fly.from - ease(Math.min(1, c.fly.t)) * 30); put(i, p[0], p[1], Math.PI / 2); });   // slides in under the roof
    c.men.forEach(function(m, n){
      var p = spotAt(s, m.u, m.d); m.x = p[0]; m.y = p[1]; m.ph = n; m.arms = !!c.held;
      if(c.held && c.held.length > 1) put(c.held[n], m.x + Math.cos(m.a) * 11, m.y + Math.sin(m.a) * 11, 0);
      if(m.show) person(m);
    });
    if(c.held && c.held.length === 1){ var a = c.men[0], b = c.men[1]; if(b.d > a.d) put(c.held[0], (a.x + b.x) / 2, (a.y + b.y) / 2, Math.atan2(b.y - a.y, b.x - a.x) + (c.held[0] === 6 ? Math.PI / 2 : 0)); }
    var home = c.act === 'home' || c.act === 'done', q = spotAt(s, 25, s.front + 2);
    person({x:q[0], y:q[1], a:-s.side * Math.PI / 2, show:1, slow:.001, ph:0, wave:home || c.bye < 2.5, shirt:s.people[0].shirt});
  }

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
  var TL = 72 * S, TW = TL * art.truck.naturalHeight / art.truck.naturalWidth;
  cx2.globalCompositeOperation = 'destination-out'; cx2.fillStyle = 'rgba(0,0,0,.5)';
  trucks.forEach(function(k){
    [-7, 7].forEach(function(o){ cx2.beginPath(); cx2.arc(onCover(k.x - Math.sin(k.h) * o), (k.y + Math.cos(k.h) * o) / 2, 2.4, 0, 7); cx2.fill(); });   // tyre tracks
    ctx.save(); ctx.translate(sx(k.x), sy(k.y)); ctx.rotate(k.h);
    var im = truckArt(k), L = TL, D = L * im.naturalHeight / im.naturalWidth, B = k.kind === 'bin' ? D : D * .84;      // B: without the mirrors
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(-L / 2 + 3 * S, -B / 2 + 4 * S, L, B);
    ctx.drawImage(im, -L / 2, -D / 2, L, D);
    if(k.kind === 'junk') k.pile.forEach(function(p){ ctx.save(); ctx.translate((p.x + 1) * S, p.y * S); ctx.rotate(p.r); thing(ctx, p.i, 23 * S); ctx.restore(); });
    if(k.kind === 'bin' && k.cargo >= 0) ctx.drawImage(binArt(k.cargo), -TL * .17 - 22 * S, -12 * S, 44 * S, 24 * S);
    if(k.phase === 'back' && Math.floor(t * 4) % 2){ ctx.fillStyle = '#fff3c0'; ctx.fillRect(-TL / 2 - 1, -TW * .36, 3 * S, 4 * S); ctx.fillRect(-TL / 2 - 1, TW * .36 - 4 * S, 3 * S, 4 * S); }
    ctx.restore();
  });
  // junk goes up and over into the open box
  trucks.forEach(function(k){
    var c = k.phase === 'work' && k.kind === 'junk' && k.s.crew; if(!c || !c.fly) return;
    c.fly.things.forEach(function(i, n){
      var from = spotAt(k.s, c.fly.things.length > 1 ? n * 10 - 5 : 0, c.fly.from), to = onPile(i, k.pile.length + n), e = Math.min(1, c.fly.t);
      var x = k.x + Math.cos(k.h) * to.x - Math.sin(k.h) * to.y, y = k.y + Math.sin(k.h) * to.x + Math.cos(k.h) * to.y, up = Math.sin(e * Math.PI);
      ctx.save(); ctx.translate(sx(from[0] + (x - from[0]) * e), sy(from[1] + (y - from[1]) * e) - up * 12 * S); ctx.rotate(Math.PI / 2 + (k.h + to.r - Math.PI / 2) * e); thing(ctx, i, (30 - 7 * e + up * 9) * S); ctx.restore();
    });
  });
  // by night a raccoon goes through the full bins, and runs from the mouse
  var bins = night > .6 ? SPOTS.filter(function(s){ return (s.state === 'full' || s.state === 'loading' && s.fill > .3) && !s.busy && s.dx > ox + 40 && s.dx < view[1] - 40; }) : [];
  if(!bins.length) raccoon = null;
  else {
    if(!raccoon) raccoon = {x:bins[0].dx + 60, y:bins[0].by + bins[0].side * 30, a:0, to:bins[0], stay:0};
    var rc = raccoon, scared = mouse.inside && Math.hypot(mx - rc.x, my - rc.y) < 55;
    if(bins.indexOf(rc.to) < 0 || rc.stay > 14 || scared && rc.stay > 0){ var others = bins.filter(function(s){ return s !== rc.to; }); if(others.length) rc.to = others[Math.floor(Math.random() * others.length)]; rc.stay = 0; }
    var bx = rc.to.dx - rc.x, by = rc.to.by - rc.y, away = Math.hypot(bx, by), in_ = away < 4;
    if(in_) rc.stay += dt; else { rc.x += bx / away * (scared ? 95 : 42) * dt; rc.y += by / away * (scared ? 95 : 42) * dt; rc.a = turnTo(rc.a, Math.atan2(by, bx), dt * 8); }
    if(in_) rc.a += Math.sin(t * 2.3) * dt * 1.4;
    var ru = S * 1.55; ctx.save(); ctx.translate(sx(rc.x), sy(rc.y)); ctx.rotate(rc.a);
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(ru, 2 * ru, 6 * ru, 3.4 * ru, 0, 0, 7); ctx.fill();
    for(var g = 0; g < 5; g++){ ctx.fillStyle = g % 2 ? '#2f3136' : '#b9bdc4'; ctx.beginPath(); ctx.arc((-6 - g * 1.9) * ru, Math.sin(t * 5 - g * .6) * g * .5 * ru, (2 - g * .16) * ru, 0, 7); ctx.fill(); }          // ringed tail
    ctx.fillStyle = '#8b9099'; ctx.beginPath(); ctx.ellipse(0, 0, 5.8 * ru, 3.6 * ru, 0, 0, 7); ctx.fill(); ctx.beginPath(); ctx.arc(6 * ru, 0, 3 * ru, 0, 7); ctx.fill();
    ctx.fillStyle = '#5d626b'; [-1, 1].forEach(function(o){ ctx.beginPath(); ctx.arc(4.8 * ru, o * 2.6 * ru, 1.1 * ru, 0, 7); ctx.fill(); });
    ctx.fillStyle = '#23252a'; ctx.beginPath(); ctx.ellipse(7 * ru, 0, 1 * ru, 2.7 * ru, 0, 0, 7); ctx.fill(); ctx.fillStyle = '#fff6b8'; [-1, 1].forEach(function(o){ ctx.beginPath(); ctx.arc(7.3 * ru, o * 1.2 * ru, .55 * ru, 0, 7); ctx.fill(); });
    ctx.restore();
  }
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
    each('houses', function(x, y, i, n){           // some always have the lights on; the rest wait for their share of the day
      var at = litAt(n, i), a = lit[at * 1000 | 0] || 0; a = lit[at * 1000 | 0] = a + ((at < .3 + .7 * done ? 1 : 0) - a) * Math.min(1, dt);
      if(a < .98){
        var g = ctx.createRadialGradient(x, y, 20 * S, x, y, 105 * S), c = 'rgba(38,48,98,', k = (1 - a) * night;
        g.addColorStop(0, c + .5 * k + ')'); g.addColorStop(.6, c + .4 * k + ')'); g.addColorStop(1, c + '0)');
        ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = g; ctx.fillRect(x - 105 * S, y - 105 * S, 210 * S, 210 * S);
      }
      ctx.globalCompositeOperation = 'screen'; glow(x, y + 30 * S, 120 * S, .5 * a * night, '255,176,84'); glow(x, y + 44 * S, 48 * S, .7 * a * night, '255,214,140');
    });
    ctx.globalCompositeOperation = 'screen';
    each('lamps', function(x, y, i){ glow(x, y + 8 * S, 62 * S, (.62 + .05 * Math.sin(t * 2 + i)) * night, '255,196,110'); });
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
    each('chimneys', function(x, y, i){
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
// The pieces first and the season it is now; the other season only once it is needed.
function load(path, done){
  var im = new Image();
  im.onload = done; im.onerror = function(){ throw new Error('app-town.js: assets/town/' + path + '.webp did not load'); };
  im.src = 'assets/town/' + path + '.webp';
  return im;
}
var asked = {};
function season(name, then){
  if(!asked[name]){
    var left = SCENES.length, ims = SCENES.map(function(c){ return load(name + c.name, function(){ if(--left) return; art.season[name] = ims; if(then) then(); }); });
    asked[name] = true;
  }
  return art.season[name];
}
function loadArt(){
  if(art) return;
  art = {season:{}};
  var names = ['truck', 'van', 'junk', 'things', 'bin', 'bin-half', 'bin-full', 'garage'], left = names.length + 1;
  function one(){ if(--left) return; ready = true; if(hero) hero.classList.add('town-in'); run(); }
  names.forEach(function(n){ art[n] = load(n, one); });
  season(ground ? 'winter' : 'summer', one);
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

// app.js calls this once the dashboard's numbers are drawn. The pictures wait for it, so they
// never slow the jobs down.
var begun = false;
function start(){ begun = true; if(hero) loadArt(); }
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
  if(begun) loadArt();
  weather();
  weatherTimer = setInterval(function(){ if(!document.hidden) weather(); }, 30 * 60000);
}
// The header itself is thrown away by app-desk-look.js, and its listeners with it.
function close(){
  watchers.forEach(function(o){ o.disconnect(); }); clearInterval(weatherTimer);
  hero = null; seen = false; onLeave(); run();
}

return {start:start, open:open, close:close, setDay:setDay,
  // To check a look by hand: JJTown.look({hour:21, ground:1, falling:true, share:.5}), then JJTown.look(null).
  // JJTown.goTo(1) shows another stretch of the street, 0 to 3.
  look:function(o){ look = o; }, goTo:goTo};
})();

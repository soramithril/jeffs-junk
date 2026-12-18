// ─── DISPATCH: the board (Jake, 2026-11-09; the driver board since 2026-12-17) ───
// The day as a dispatch board: one column per working driver, with "Needs a driver"
// first, and the dark Google map above it. A stop is a card. There is ONE way to give
// one out: click it (a card or a pin) and pick a driver from its menu, which shows what
// the move does to each driver's day. Dragging a card onto a column does the same, and
// while it is dragged every column shows its hours before and after. Stops that travel
// together (a pair, a swap-out, two 14s on one trip) sit clipped together in one group
// and move as one. Nothing is taken off a driver by a stray click: "Take it off" is a
// worded button in the menu.
// Every write goes through dispatchAssignJob, and every time comes from
// dispatchSimulateLane, including the dump and yard trips between stops.
// The little fellas (the website mascots) are the faces: the steering wheel is Haul, the
// guide; a truck stands on each driver's column; the bin heads "Needs a driver". The 3D
// layer (three.js, loaded the first time a truck drives) is only the truck that drives a
// stop's leg along real roads, drawn over the map and nowhere else.
(function(){
'use strict';

// The site's browser map key, the same one the office TV and Winter routes use. It is
// public by design: locked to soramithril.github.io and to the Maps JavaScript API.
var GMAPS_KEY = 'AIzaSyDP9mUAQ0DCWBt8GRQN6649senq4hIDIG8';
var THREE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
// Haul, the guide in the top bar who says what to do next: the steering-wheel fella.
var GUIDE = '__guide';
var DAY_MINS = DISPATCH_DAY_MINS;
// A hand stack is offered only with 14 yd drops this close (twice what the page itself stacks).
var NEED_WIDE_STOPS = 6;
var STACK_NEAR_KM = DISPATCH_STACK_MAX_KM * 2;   // the 8-hour day the load bar measures against

var S = {ctx: null, sims: {}, root: null, picked: null, pending: null, hidden: null, pop: null, newRow: null,
         map: null, layer: null, lines: [], fitted: null, mapLoading: false,
         clock: null, playing: false, playDate: null, menu: null, help: false, hot: null,
         prevSpan: {}, delta: {}, mapOpen: localStorage.getItem('dispatch_map_open') !== '0'};

// ─── small helpers ───
function find(id){ return S.ctx.jobs.find(function(j){ return String(j.id) === String(id); }); }
// While plans are up this is the chosen plan's driver, so the page draws (and plays) that plan.
function curOf(j){ return dispatchProposedCrewId(j); }
function colOf(c){ return c.color || crewAvatarColor(c.id); }
function nameOf(id){ var c = dispatchCrewById(id); return c ? c.name : ''; }
function sizeN(j){ var n = parseInt(j.binSize, 10); return isNaN(n) ? null : n; }
function addrOf(j){ return escHtml(j.address || j.name || ('#' + j.id)); }
function sizeHtml(j){ if(j._isMaterial) return '<span class="dm-size" style="background:#b45309" title="' + escHtml(materialSummary(j)) + '">&#9968;&#65039;</span>'; var n = sizeN(j); return '<span class="dm-size" style="background:' + binSizeColor(j.binSize) + '">' + (n || 'BIN') + (n ? '<small>YD</small>' : '') + '</span>'; }
function legHtml(j){ if(j._isMaterial) return '<span class="dm-leg drop">&darr; Material: ' + escHtml(materialSummary(j)) + '</span>'; return '<span class="dm-leg ' + (j._isPickup ? 'pick' : 'drop') + '">' + (j._isPickup ? '&uarr; Pickup' : '&darr; Drop') + '</span>'; }
function bigWarn(j, crewId){ return dispatchNeedsBigTruck(j) && crewId && crewId !== dispatchBigTruckDriverId(); }
function townOf(j){ return dispatchCityResolve(j.city) || String(j.city || '').trim(); }
function plural(n, one, many){ return n + ' ' + (n === 1 ? one : (many || one + 's')); }
// A point on the timeline: 'yard', 'dump' or a job. Null for a job not on the map yet.
function placePt(place){ return typeof place === 'string' ? dispatchPoint(place) : dispatchJobCoord(place); }
function placeKey(place){ return typeof place === 'string' ? place : 'j' + place.id; }
function dayLabel(){
  var d = new Date(S.ctx.date + 'T00:00:00'), t = new Date(todayStr() + 'T00:00:00');
  var diff = Math.round((d - t) / 86400000);
  return {long: d.toLocaleDateString('en-CA', {weekday: 'long', month: 'short', day: 'numeric'}),
          rel: diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : '',
          today: diff === 0,
          stamp: diff === 1 ? 'TOMORROW' : diff === 0 ? 'TODAY' : d.toLocaleDateString('en-CA', {weekday: 'long'}).toUpperCase()};
}
// Two bins nested, for the "two bins, one trip" groups.
var NEST_SVG = '<svg class="dm-nest" viewBox="0 0 40 26" aria-hidden="true"><path d="M2 6h36l-3 18H5z" fill="#16a34a" stroke="#bbf7d0" stroke-width="2" stroke-linejoin="round"/><path d="M8 2h24l-2 13H10z" fill="#22c55e" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>';

// ─── styles (kept in this file so the page stays out of style.css) ───
var CSS = ''
// the board: deep Jeff's Junk green, white cards on it, orange for what needs doing
+ '.dm{--ink:#10231a;--ink2:#4d6156;--c:#64748b;position:relative;isolation:isolate;display:flex;flex-direction:column;gap:16px;padding:18px 18px 22px;border-radius:28px;color:#eef5f0;font-family:Inter,system-ui,sans-serif;'
+ 'background:radial-gradient(900px 380px at 12% -8%,rgba(34,197,94,.22),transparent 62%),radial-gradient(700px 320px at 100% 0%,rgba(249,115,22,.10),transparent 60%),linear-gradient(180deg,#12291d 0%,#0b1912 100%);'
+ 'box-shadow:inset 0 1px 0 rgba(255,255,255,.07),0 30px 70px -30px rgba(0,0,0,.6),0 10px 24px -12px rgba(0,0,0,.35)}'
+ '.dm button{font-family:inherit}'
// top bar
+ '.dm-top{display:flex;align-items:center;gap:12px;flex-wrap:wrap}'
+ '.dm-top h1{margin:0 6px 0 2px;font:400 40px/1 "Bebas Neue",Impact,sans-serif;letter-spacing:2px;color:#fff;text-shadow:0 2px 0 rgba(0,0,0,.35)}'
+ '.dm-day{display:inline-flex;align-items:center;gap:2px;padding:5px;border-radius:999px;background:linear-gradient(180deg,rgba(255,255,255,.12),rgba(255,255,255,.04));box-shadow:inset 0 1px 0 rgba(255,255,255,.14),0 8px 18px -10px rgba(0,0,0,.7)}'
+ '.dm-day button{border:0;width:36px;height:36px;border-radius:50%;background:linear-gradient(180deg,#fff,#dfe8e2);color:var(--ink);font-size:22px;line-height:1;cursor:pointer;box-shadow:0 3px 0 rgba(0,0,0,.35)}'
+ '.dm-day button:active{transform:translateY(2px);box-shadow:0 1px 0 rgba(0,0,0,.35)}'
+ '.dm-day span{padding:0 12px;font-weight:800;font-size:17px;white-space:nowrap;color:#fff}'
+ '.dm-day small{margin-left:8px;padding:2px 9px;border-radius:999px;background:#16a34a;color:#fff;font-size:12px;font-weight:800;vertical-align:2px}'
+ '.dm-top-r{margin-left:auto;display:inline-flex;gap:8px;flex-wrap:wrap}'
+ '.dm-ghost{display:inline-flex;align-items:center;gap:7px;border:0;border-radius:999px;padding:10px 16px;font-weight:700;font-size:13.5px;cursor:pointer;white-space:nowrap;color:#eef5f0;background:linear-gradient(180deg,rgba(255,255,255,.13),rgba(255,255,255,.06));box-shadow:inset 0 1px 0 rgba(255,255,255,.16),inset 0 0 0 1px rgba(255,255,255,.10),0 4px 0 rgba(0,0,0,.35)}'
+ '.dm-ghost:hover{background:linear-gradient(180deg,rgba(255,255,255,.20),rgba(255,255,255,.09))}'
+ '.dm-ghost:active{transform:translateY(3px);box-shadow:inset 0 1px 0 rgba(255,255,255,.16),0 1px 0 rgba(0,0,0,.35)}'
+ '.dm-ghost.on{background:linear-gradient(180deg,#bbf7d0,#86efac);color:#0b2a17}'
+ '.dm-ghost b{display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;background:rgba(255,255,255,.18);font-size:12px}'
// Haul, the guide, says in plain words what to do next
+ '.dm-haul{flex:1 1 380px;min-width:300px;display:flex;align-items:center;gap:6px;margin:-14px 0 -10px}'
+ '.dm-haul .dm-gslot{position:relative;left:auto;top:auto;flex:none;width:80px;height:84px}'
+ '.dm-say{position:relative;flex:1;min-width:0;padding:9px 15px 10px;border-radius:16px;background:linear-gradient(180deg,#fff,#edf3ef);color:var(--ink);font-size:13.5px;line-height:1.4;font-weight:600;box-shadow:inset 0 1px 0 #fff,0 12px 24px -12px rgba(0,0,0,.85),0 2px 0 rgba(0,0,0,.25)}'
+ '.dm-say::before{content:"";position:absolute;left:-8px;top:50%;margin-top:-8px;border:8px solid transparent;border-left:0;border-right-color:#f6f9f7}'
+ '.dm-say .lbl{display:block;font-size:10.5px;font-weight:800;letter-spacing:1.1px;text-transform:uppercase;color:#15803d;margin-bottom:1px}'
+ '.dm-say b{font-weight:800}.dm-say b.o{color:#ea580c}'
+ '.dm-say button{margin-left:8px;border:0;border-radius:999px;padding:4px 12px;font-weight:800;font-size:12.5px;cursor:pointer;color:#fff;background:linear-gradient(180deg,#22c55e,#16a34a);box-shadow:0 3px 0 #0f6b30;vertical-align:1px}'
// the map and the day panel
+ '.dm-hero{display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:16px}'
+ '.dm-mapc{container-type:inline-size;position:relative;isolation:isolate;min-height:580px;border-radius:22px;overflow:hidden;background:#141a17;box-shadow:0 0 0 1px rgba(255,255,255,.09),0 22px 44px -20px rgba(0,0,0,.8)}'
+ '.dm.nomap .dm-mapc{display:none}.dm.nomap .dm-hero{grid-template-columns:1fr}'
+ '.dm.nomap .dm-panel{flex-direction:row;flex-wrap:wrap;align-items:stretch}.dm.nomap .dm-panel>*{flex:1 1 260px}'
+ '.dm-panel{display:flex;flex-direction:column;gap:12px;padding:14px;border-radius:22px;background:linear-gradient(180deg,rgba(255,255,255,.10),rgba(255,255,255,.035));box-shadow:inset 0 1px 0 rgba(255,255,255,.13),0 22px 44px -22px rgba(0,0,0,.8)}'
+ '.dm-sum{display:flex;flex-direction:column;gap:8px}'
+ '.dm-need{display:flex;align-items:center;gap:14px;padding:12px 16px;border-radius:18px;background:linear-gradient(180deg,#fff7ed,#fed7aa);color:#7c2d12;box-shadow:inset 0 1px 0 #fff,0 4px 0 #c2410c,0 16px 26px -14px rgba(249,115,22,.9)}'
+ '.dm-need b{font:400 62px/.86 "Bebas Neue",Impact,sans-serif;color:#ea580c;min-width:44px;text-align:center;text-shadow:0 2px 0 rgba(255,255,255,.7)}'
+ '.dm-need span{font-weight:800;font-size:17px;line-height:1.15}'
+ '.dm-need small{display:block;font-weight:600;font-size:12px;color:#9a3412;margin-top:3px}'
+ '.dm-need.ok{background:linear-gradient(180deg,#f0fdf4,#bbf7d0);color:#14532d;box-shadow:inset 0 1px 0 #fff,0 4px 0 #15803d,0 16px 26px -14px rgba(34,197,94,.8)}.dm-need.ok b{color:#16a34a}.dm-need.ok small{color:#166534}'
+ '.dm-nums{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}'
+ '.dm-num{padding:8px 6px 7px;border-radius:14px;background:rgba(0,0,0,.25);box-shadow:inset 0 1px 0 rgba(255,255,255,.07),inset 0 -2px 0 rgba(0,0,0,.25);text-align:center}'
+ '.dm-num b{display:block;font:400 32px/1 "Bebas Neue",Impact,sans-serif;color:#fff;letter-spacing:.5px}'
+ '.dm-num small{font-size:11.5px;color:#a9bcb1;font-weight:700}'
+ '.dm-go{display:block;width:100%;text-align:center;padding:14px 16px 13px;border:0;border-radius:16px;font-weight:800;font-size:18px;letter-spacing:-.2px;color:#fff;cursor:pointer;background:linear-gradient(180deg,#fb923c,#ea580c);box-shadow:inset 0 1px 0 rgba(255,255,255,.45),0 5px 0 #9a3412,0 18px 28px -12px rgba(234,88,12,.9);transition:transform .08s,box-shadow .08s}'
+ '.dm-go:hover{filter:brightness(1.06)}'
+ '.dm-go:active{transform:translateY(4px);box-shadow:inset 0 1px 0 rgba(255,255,255,.45),0 1px 0 #9a3412}'
+ '.dm-go small{display:block;font-weight:600;font-size:12px;opacity:.92;margin-top:3px;letter-spacing:0}'
+ '.dm-go.calm{background:linear-gradient(180deg,#fff,#e3ebe6);color:var(--ink);box-shadow:inset 0 1px 0 #fff,0 5px 0 #7f998a,0 18px 28px -14px rgba(0,0,0,.8)}'
+ '.dm-go.calm small{color:var(--ink2)}'
+ '.dm-go[disabled]{opacity:.6;cursor:default;transform:none}'
+ '.dm-days{display:flex;flex-direction:column;gap:5px}'
+ '.dm-days>span,.dm-work>span{font-size:11.5px;font-weight:800;color:#a9bcb1;text-transform:uppercase;letter-spacing:.9px}'
+ '.dm-days button{display:grid;grid-template-columns:64px 1fr 56px;align-items:center;gap:9px;border:0;border-radius:12px;padding:6px 10px;background:rgba(0,0,0,.22);color:#eef5f0;cursor:pointer;text-align:left;box-shadow:inset 0 1px 0 rgba(255,255,255,.05)}'
+ '.dm-days button:hover,.dm-days button.on{background:rgba(255,255,255,.10);box-shadow:inset 0 0 0 1.5px var(--c)}'
+ '.dm-days b{font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
+ '.dm-days button>span{height:9px;border-radius:9px;background:rgba(255,255,255,.10);overflow:hidden}'
+ '.dm-days i{display:block;height:100%;border-radius:9px;background:var(--c);box-shadow:0 0 10px var(--c);transition:width .7s cubic-bezier(.2,.8,.2,1)}'
+ '.dm-days em{font-style:normal;font-weight:800;font-size:13px;text-align:right;font-variant-numeric:tabular-nums}.dm-days em.bad{color:#fca5a5}'
+ '.dm-work{display:flex;flex-wrap:wrap;gap:7px;align-items:center}'
+ '.dm-work>span{width:100%}'
+ '.dm-work button{display:inline-flex;align-items:center;gap:7px;border:0;border-radius:999px;padding:8px 14px 8px 10px;font-weight:700;font-size:13.5px;cursor:pointer;background:rgba(255,255,255,.06);color:#b8cabf;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.16)}'
+ '.dm-work button i{width:12px;height:12px;border-radius:50%;background:var(--c);opacity:.55}'
+ '.dm-work button.on{background:linear-gradient(180deg,#fff,#e9f0eb);color:var(--ink);box-shadow:inset 0 0 0 2px var(--c),0 3px 0 rgba(0,0,0,.4)}'
+ '.dm-work button.on i{opacity:1}'
+ '.dm-work button small{font-size:11px;color:var(--ink2);font-weight:600}'
// notes over the board: warnings, the help card, the plan on screen
+ '.dm-notes{display:flex;flex-direction:column;gap:12px}.dm-notes[hidden]{display:none}'
+ '.dm-notes>*{margin:0!important}'
+ '.dm-note{padding:14px 18px;border-radius:18px;background:linear-gradient(180deg,#fff,#f3f7f4);color:var(--ink);font-size:13.5px;line-height:1.5;box-shadow:inset 0 1px 0 #fff,0 14px 28px -16px rgba(0,0,0,.8)}'
+ '.dm-note h4{margin:0 0 4px;font-size:15px;font-weight:800;letter-spacing:-.2px}'
// "Things to check": each problem in plain words, with a one-click fix that says what it costs
+ '.dm-todo{padding:12px 14px 14px;border-radius:20px;background:linear-gradient(180deg,rgba(0,0,0,.30),rgba(0,0,0,.18));box-shadow:inset 0 1px 0 rgba(255,255,255,.06),inset 0 0 0 1px rgba(251,146,60,.30)}'
+ '.dm-todo>h4{display:flex;align-items:center;gap:9px;margin:0 0 9px 4px;font:800 15px/1.2 Poppins,Inter,system-ui,sans-serif;color:#fff}'
+ '.dm-todo>h4 .n{display:inline-grid;place-items:center;min-width:26px;height:26px;padding:0 7px;border-radius:999px;background:linear-gradient(180deg,#fb923c,#ea580c);color:#fff;font:400 19px/1 "Bebas Neue",Impact,sans-serif;box-shadow:0 2px 0 #9a3412}'
+ '.dm-todo>h4 small{font:600 12px Inter,system-ui,sans-serif;color:#a9bcb1}'
+ '.dm-tlist{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:8px}'
+ '.dm-ti{display:flex;align-items:center;gap:12px;padding:9px 10px 9px 12px;border-radius:14px;background:linear-gradient(180deg,#fff,#f3f7f4);color:var(--ink);box-shadow:inset 4px 0 0 #f97316,0 8px 18px -12px rgba(0,0,0,.9)}'
+ '.dm-ti.bad{box-shadow:inset 4px 0 0 #dc2626,0 8px 18px -12px rgba(0,0,0,.9)}.dm-ti.info{box-shadow:inset 4px 0 0 #94a3b8,0 8px 18px -12px rgba(0,0,0,.9)}'
+ '.dm-ti>span{flex:1;min-width:0;font-size:13px;line-height:1.35}.dm-ti>span b{display:block;font-size:13.5px;font-weight:800}.dm-ti>span small{display:block;color:var(--ink2);font-size:12px}'
+ '.dm-fix{flex:none;max-width:310px;border:0;border-radius:13px;padding:7px 13px 8px;text-align:left;font-weight:800;font-size:12.5px;line-height:1.25;cursor:pointer;color:#fff;background:linear-gradient(180deg,#22c55e,#16a34a);box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 3px 0 #0f6b30}'
+ '.dm-fix:active{transform:translateY(2px);box-shadow:0 1px 0 #0f6b30}'
+ '.dm-fix small{display:block;font-weight:600;font-size:11.5px;color:#dcfce7;margin-top:2px}.dm-fix small em{font-style:normal;color:#fde68a;font-weight:800}'
+ '.dm-gpsw>*{margin:0!important}'
+ '.dm-hgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px 22px;margin-top:8px}'
+ '.dm-hgrid h5{margin:0 0 3px;font-size:13px;font-weight:800;color:#15803d;text-transform:uppercase;letter-spacing:.7px}'
+ '.dm-hgrid .dm-leg,.dm-hgrid .dm-size,.dm-hgrid .dm-t{vertical-align:1px;margin:0 2px}'
+ '.dm-hgrid .dm-size{display:inline-grid;height:24px;min-width:32px;font-size:18px}'
// the plan on screen (drawn by dispatchPreviewBannerHtml)
+ '.dp-banner{padding:16px 18px;border-radius:20px;background:linear-gradient(180deg,#fff,#f3f7f4);color:var(--ink);box-shadow:inset 6px 0 0 #f97316,0 18px 36px -18px rgba(0,0,0,.9)}'
+ '.dp-head{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding-left:6px}'
+ '.dp-title{flex:1;min-width:220px;line-height:1.3}.dp-title b{display:block;font-size:18px;font-weight:800;letter-spacing:-.3px}.dp-title small{font-size:12.5px;color:var(--ink2)}'
+ '.dp-btns{display:inline-flex;gap:10px}'
+ '.dp-cancel,.dp-use{border:0;border-radius:14px;padding:12px 20px;font-weight:800;font-size:15px;cursor:pointer}'
+ '.dp-cancel{background:linear-gradient(180deg,#fff,#e3ebe6);color:var(--ink);box-shadow:inset 0 0 0 1px #cbd6cf,0 4px 0 #9fb3a6}'
+ '.dp-use{color:#fff;background:linear-gradient(180deg,#fb923c,#ea580c);box-shadow:inset 0 1px 0 rgba(255,255,255,.45),0 4px 0 #9a3412,0 14px 24px -12px rgba(234,88,12,.9)}'
+ '.dp-cancel:active,.dp-use:active{transform:translateY(3px);box-shadow:none}'
+ '.dp-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px;margin-top:12px;padding-left:6px}'
+ '.dp-card{text-align:left;cursor:pointer;color:var(--ink);background:#fff;border:0;border-radius:16px;padding:12px 14px;box-shadow:inset 0 0 0 1px #d8e2dc,0 3px 0 #cbd6cf;transition:transform .12s}'
+ '.dp-card:hover{transform:translateY(-2px)}'
+ '.dp-card.on{background:#f0fdf4;box-shadow:inset 0 0 0 3px #16a34a,0 3px 0 #15803d,0 14px 24px -14px rgba(22,163,74,.8)}'
+ '.dp-ch{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.dp-ch b{font-size:16px;font-weight:800}'
+ '.dp-tag{font-size:11px;font-weight:800;padding:2px 8px;border-radius:999px;background:#dcfce7;color:#15803d}.dp-tag.me{background:#ffedd5;color:#c2410c}'
+ '.dp-on{margin-left:auto;font-size:11.5px;font-weight:800;color:#15803d}'
+ '.dp-sub{font-size:12px;color:var(--ink2);margin:2px 0 8px}'
+ '.dp-row{display:flex;align-items:center;gap:7px;font-size:12px;margin-top:4px}'
+ '.dp-nm{width:104px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
+ '.dp-bar{flex:1;height:8px;border-radius:5px;background:#e4ebe6;overflow:hidden;box-shadow:inset 0 1px 2px rgba(0,0,0,.15)}.dp-bar i{display:block;height:100%;border-radius:5px}'
+ '.dp-len{font-variant-numeric:tabular-nums;font-weight:700;min-width:46px;text-align:right}.dp-area{font-size:11px;color:var(--ink2);min-width:36px}'
+ '.dp-lines{font-size:12px;line-height:1.6;border-top:1px solid #e1e8e3;margin-top:9px;padding-top:7px}'
+ '.dp-bad{color:#dc2626;font-weight:800}.dp-warn{color:#c2410c;font-weight:700}.dp-mut{color:var(--ink2)}'
+ '.dp-note{font-size:12px;color:var(--ink2);margin:8px 0 0 6px}'
+ '.dp-more{margin:10px 0 0 6px;background:none;border:0;padding:2px 0;color:var(--ink2);font-size:12.5px;font-weight:800;cursor:pointer}'
+ '.dp-morebox{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin:8px 0 0 6px}'
+ '.dp-lbl{font-size:12px;color:var(--ink2);font-weight:800;margin:0 2px 0 6px}'
+ '.dp-chip{border:0;border-radius:999px;padding:6px 13px;font-weight:800;font-size:12.5px;cursor:pointer;background:#eef3f0;color:var(--ink);box-shadow:inset 0 0 0 1px #cbd6cf}'
+ '.dp-chip.on{background:#dcfce7;color:#15803d;box-shadow:inset 0 0 0 2px #16a34a}'
// the columns
// The columns wrap onto a second row past five; nothing scrolls sideways, so the
// column headers can stay pinned at the top while the page scrolls.
+ '.dm-board{display:grid;grid-template-columns:repeat(auto-fit,minmax(262px,1fr));gap:14px;padding-top:12px;align-items:start}'
+ '.dm-lane{position:relative;display:flex;flex-direction:column;gap:10px;padding:10px;border-radius:24px;min-height:260px;background:linear-gradient(180deg,rgba(255,255,255,.075),rgba(255,255,255,.02));box-shadow:inset 0 1px 0 rgba(255,255,255,.09),inset 0 0 0 1px rgba(255,255,255,.05);transition:background .18s,box-shadow .18s,transform .18s,opacity .2s}'
+ '.dm-lane.need{background:linear-gradient(180deg,rgba(249,115,22,.20),rgba(249,115,22,.05));box-shadow:inset 0 0 0 2px rgba(251,146,60,.45)}'
+ '.dm-lane.need.ok{background:linear-gradient(180deg,rgba(34,197,94,.16),rgba(34,197,94,.03));box-shadow:inset 0 0 0 2px rgba(134,239,172,.35)}'
+ '.dm-lane.dim{opacity:.5}'
+ '.dm-lane.dm-over{background:linear-gradient(180deg,rgba(74,222,128,.28),rgba(74,222,128,.10));box-shadow:inset 0 0 0 3px #4ade80,0 0 0 6px rgba(74,222,128,.16),0 20px 40px -18px rgba(74,222,128,.6);transform:translateY(-3px)}'
+ '.dm-lane.need.dm-over{background:linear-gradient(180deg,rgba(251,146,60,.35),rgba(251,146,60,.12));box-shadow:inset 0 0 0 3px #fb923c,0 0 0 6px rgba(251,146,60,.18)}'
+ '.dm-lh,.dm-nh{position:sticky;top:8px;z-index:3}'
+ '.dm-lh{padding:12px 14px 12px;border-radius:18px;border-top:7px solid var(--c);background:linear-gradient(180deg,#fff,#f1f5f2);color:var(--ink);cursor:pointer;box-shadow:inset 0 1px 0 #fff,0 12px 26px -14px rgba(0,0,0,.85),0 2px 4px rgba(0,0,0,.2)}'
+ '.dm-lane.on .dm-lh{box-shadow:inset 0 1px 0 #fff,0 0 0 3px var(--c),0 0 30px -4px var(--c)}'
// a little fella stands in the slot: driver columns put a truck on a disc of the driver's colour
+ '.dm-gslot{position:absolute;left:4px;top:10px;width:92px;height:72px;pointer-events:none;display:flex;align-items:flex-end;justify-content:center}'
+ '.dm-gslot img{position:relative;z-index:1;display:block;height:100%;width:auto;filter:drop-shadow(0 4px 4px rgba(0,0,0,.28));transform-origin:50% 100%}'
+ '.dm-lh .dm-gslot::before{content:"";position:absolute;left:8px;right:8px;bottom:-5px;height:16px;border-radius:50%;background:var(--c);opacity:.85;box-shadow:0 2px 0 rgba(0,0,0,.18)}'
+ '.dm-gslot.wave img{animation:dmWave .5s ease-in-out 4}'
+ '.dm-gslot.cheer img{animation:dmHop .42s ease-out 3}'
+ '@keyframes dmWave{0%,100%{transform:rotate(0)}30%{transform:rotate(-7deg)}70%{transform:rotate(7deg)}}'
+ '@keyframes dmHop{0%,100%{transform:translateY(0) scale(1)}40%{transform:translateY(-14px) scale(1.04)}70%{transform:translateY(0) scale(1.06,.94)}}'
+ '.dm-lhtop{min-height:84px;padding-left:100px}'
+ '.dm-nh{position:relative}.dm-nh .dm-nguy{float:right;margin:-6px -4px 0 8px;height:64px;pointer-events:none}.dm-nh .dm-nguy img{height:100%;width:auto;filter:drop-shadow(0 4px 4px rgba(0,0,0,.25))}'
+ '.dm-lname{display:flex;flex-direction:column;align-items:flex-start;gap:1px;min-width:0}'
+ '.dm-lname>b{max-width:100%;font:800 20px/1.1 Poppins,Inter,system-ui,sans-serif;letter-spacing:-.4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
+ '.dm-hrs{display:flex;flex-wrap:wrap;align-items:baseline;column-gap:6px;white-space:nowrap;line-height:1}'
+ '.dm-hrs b{font:400 36px/.9 "Bebas Neue",Impact,sans-serif;letter-spacing:.5px;color:var(--ink)}'
+ '.dm-hrs small{font-size:11px;color:var(--ink2);font-weight:700}'
+ '.dm-lsub{font-size:12.5px;color:var(--ink2);font-weight:700;margin-top:3px}'
+ '.dm-when{font-size:12.5px;color:var(--ink2);margin-top:5px;line-height:1.35}.dm-when b{color:var(--ink)}'
// the day strip: one hour ruler shared by every driver, the run from leave to back,
// a dot per stop, a flag per promised time, the 10 AM pickup line, and past 8 hours hatched
+ '.dm-strip{margin:9px 0 0}'
+ '.dm-trk{position:relative;height:16px;border-radius:8px;background:#e1e9e3;box-shadow:inset 0 1px 2px rgba(0,0,0,.18)}'
+ '.dm-trk .hr{position:absolute;top:3px;bottom:3px;width:1px;background:rgba(16,35,26,.13)}'
+ '.dm-trk .over{position:absolute;top:0;bottom:0;right:0;border-radius:0 8px 8px 0;background:repeating-linear-gradient(135deg,rgba(220,38,38,.20) 0 4px,transparent 4px 8px)}'
+ '.dm-trk .run{position:absolute;top:2px;bottom:2px;border-radius:6px;box-shadow:inset 0 1px 0 rgba(255,255,255,.4);transition:left .7s cubic-bezier(.2,.8,.2,1),width .7s cubic-bezier(.2,.8,.2,1)}'
+ '.dm-trk .ten{position:absolute;top:-4px;bottom:-4px;border-left:2px dashed #f97316}'
+ '.dm-trk .st{position:absolute;top:50%;width:7px;height:7px;margin:-3.5px 0 0 -3.5px;border-radius:50%;background:#fff;box-shadow:0 0 0 1.5px rgba(16,35,26,.55)}'
+ '.dm-trk .fl{position:absolute;top:-9px;width:2px;height:13px;margin-left:-1px;background:#be123c}'
+ '.dm-trk .fl::after{content:"";position:absolute;left:2px;top:0;border:4px solid transparent;border-left:7px solid #be123c;border-right:0}'
+ '.dm-trk .fl.ok{background:#15803d}.dm-trk .fl.ok::after{border-left-color:#15803d}'
+ '.dm-ticks{position:relative;height:12px;margin-top:2px;font-size:9.5px;font-weight:700;color:#7b8f84}'
+ '.dm-ticks span{position:absolute;transform:translateX(-50%);white-space:nowrap}'
+ '.dm-slbl{display:flex;justify-content:space-between;gap:8px;margin-top:1px;font-size:11.5px;color:var(--ink2);font-weight:600}'
+ '.dm-slbl b{color:var(--ink)}.dm-slbl b.bad{color:#dc2626}.dm-slbl em{font-style:normal;color:#c2410c;font-weight:700;white-space:nowrap}'
+ '.dm-lacts{display:flex;gap:6px;flex-wrap:wrap;margin-top:9px;align-items:center}'
+ '.dm-pill{display:inline-flex;align-items:center;gap:5px;border:0;border-radius:999px;padding:6px 12px;font-weight:800;font-size:12px;cursor:pointer;text-decoration:none;white-space:nowrap}'
+ '.dm-pill.play{background:linear-gradient(180deg,#22c55e,#16a34a);color:#fff;box-shadow:0 3px 0 #0f6b30}'
+ '.dm-pill.play:active{transform:translateY(2px);box-shadow:0 1px 0 #0f6b30}'
+ '.dm-pill.gm{background:#eef3f0;color:#1d4430;box-shadow:inset 0 0 0 1px #cbd6cf,0 3px 0 #cbd6cf}'
+ '.dm-pill.fold{cursor:help;font-weight:700;background:#fdf1dc;color:#854d0e;box-shadow:inset 0 0 0 1px #f5d9a8}.dm-pill.fold.all{background:#dcfce7;color:#15803d;box-shadow:inset 0 0 0 1px #86efac}'
+ '.dm-pill.miss{cursor:default;background:#fff1e6;color:#c2410c;box-shadow:inset 0 0 0 1.5px #fb923c}'
+ '.dm-delta{position:absolute;right:12px;top:-15px;padding:4px 10px;border-radius:999px;font-weight:800;font-size:13px;color:#fff;pointer-events:none;animation:dmDelta 3.2s ease forwards;box-shadow:0 6px 14px -4px rgba(0,0,0,.6)}'
+ '.dm-delta.up{background:#ea580c}.dm-delta.down{background:#16a34a}'
+ '@keyframes dmDelta{0%{opacity:0;transform:translateY(8px) scale(.7)}10%{opacity:1;transform:none}80%{opacity:1}100%{opacity:0;transform:translateY(-6px)}}'
// what a drag would do, on every column while a stop is dragged
+ '.dm-pv{display:none}'
+ '.dm.dragging .dm-pv:not(:empty){display:block;position:absolute;left:12px;right:12px;bottom:-16px;z-index:3;padding:6px 10px;border-radius:12px;text-align:center;font-size:13px;font-weight:700;color:#fff;background:#0f2419;box-shadow:0 0 0 2px #4ade80,0 10px 20px -8px rgba(0,0,0,.8);pointer-events:none}'
+ '.dm-pv b{font-size:15px}.dm-pv b.bad{color:#fca5a5}.dm-pv em{display:block;font-style:normal;font-size:11.5px;color:#fdba74}'
+ '.dm-pv.warn{box-shadow:0 0 0 2px #fb923c,0 10px 20px -8px rgba(0,0,0,.8)}'
+ '.dm-nh{padding:14px 16px;border-radius:18px;background:linear-gradient(180deg,#fff7ed,#ffedd5);color:#7c2d12;box-shadow:inset 0 1px 0 #fff,0 12px 26px -14px rgba(0,0,0,.85)}'
+ '.dm-nh h3{margin:0;display:flex;align-items:center;gap:10px;font:800 19px/1.2 Poppins,Inter,system-ui,sans-serif;letter-spacing:-.3px}'
+ '.dm-nh h3 .n{display:inline-grid;place-items:center;min-width:34px;height:34px;padding:0 8px;border-radius:999px;background:linear-gradient(180deg,#fb923c,#ea580c);color:#fff;font:400 24px/1 "Bebas Neue",Impact,sans-serif;box-shadow:0 3px 0 #9a3412}'
+ '.dm-nh small{display:block;font-size:12.5px;font-weight:600;color:#9a3412;margin-top:5px}'
+ '.dm-nh.ok{background:linear-gradient(180deg,#f0fdf4,#dcfce7);color:#14532d}.dm-nh.ok small{color:#166534}'
+ '.dm-stops{display:flex;flex-direction:column;gap:8px}'
+ '.dm-nstops{display:flex;flex-direction:column;gap:8px}'
+ '.dm-lane.need.wide{grid-column:span 2}.dm-lane.need.wide .dm-nstops{display:block;columns:2;column-gap:10px}'
+ '.dm-lane.need.wide .dm-nstops>*{break-inside:avoid;margin-bottom:9px}'
+ '.dm-empty{border:2px dashed rgba(255,255,255,.22);border-radius:16px;padding:26px 16px;text-align:center;color:#b2c4b9;font-size:14px;line-height:1.45}'
+ '.dm-lnote{border-radius:14px;padding:9px 12px;background:rgba(249,115,22,.16);color:#fed7aa;font-size:12.5px;font-weight:700;line-height:1.45;box-shadow:inset 0 0 0 1px rgba(251,146,60,.45)}'
// a stop card
+ '.dm-stop{position:relative;display:grid;grid-template-columns:46px minmax(0,1fr);column-gap:11px;row-gap:7px;align-items:center;padding:9px 11px 9px 9px;border-radius:15px;background:linear-gradient(180deg,#fff,#f5f8f6);color:var(--ink);cursor:grab;outline:none;box-shadow:inset 0 1px 0 #fff,0 9px 18px -10px rgba(0,0,0,.75),0 2px 3px rgba(0,0,0,.22);transition:transform .15s,box-shadow .15s}'
+ '.dm-stop:hover,.dm-stop:focus-visible,.dm-stop.hot{transform:translateY(-2px);box-shadow:inset 0 1px 0 #fff,0 16px 26px -12px rgba(0,0,0,.8),0 0 0 3px #86efac}'
+ '.dm-stop:active{cursor:grabbing}'
+ '.dm-stop.dragging,.dm-unit.dragging{opacity:.35}'
+ '.dm-stop.plan{box-shadow:inset 0 1px 0 #fff,0 9px 18px -10px rgba(0,0,0,.75),0 0 0 2.5px #fb923c}'
+ '.dm-stop.new{animation:dmIn 1.1s cubic-bezier(.2,.9,.3,1.25)}'
+ '@keyframes dmIn{0%{transform:translateY(-14px) scale(.94);box-shadow:0 0 0 6px rgba(74,222,128,.9)}60%{box-shadow:0 0 0 5px rgba(74,222,128,.5)}100%{transform:none}}'
+ '.dm-sr1{display:flex;align-items:center;gap:7px;min-width:0}'
+ '.dm-sb{min-width:0}'
+ '.dm-stop>.dm-size{width:46px;height:46px;min-width:0;padding:0;grid-auto-flow:row;justify-items:center;font-size:30px;line-height:.82;border-radius:12px}'
+ '.dm-stop>.dm-size small{font-size:8.5px;margin-top:1px}'
+ '.dm-time{font-weight:800;font-size:14.5px;font-variant-numeric:tabular-nums;color:var(--ink);letter-spacing:-.2px}'
+ '.dm-leg{display:inline-flex;align-items:center;gap:3px;border-radius:999px;font-weight:800;font-size:12px;padding:3px 10px 3px 8px;white-space:nowrap}'
+ '.dm-leg.drop{background:#fef3c7;color:#92400e;box-shadow:inset 0 0 0 1px #fcd34d}'
+ '.dm-leg.pick{background:#dbeafe;color:#1e40af;box-shadow:inset 0 0 0 1px #93c5fd}'
+ '.dm-size{display:grid;grid-auto-flow:column;align-items:baseline;gap:1px;min-width:44px;height:34px;padding:0 7px;place-content:center;border-radius:10px;color:#fff;font:400 26px/1 "Bebas Neue",Impact,sans-serif;letter-spacing:.5px;box-shadow:inset 0 1px 0 rgba(255,255,255,.35),inset 0 -3px 0 rgba(0,0,0,.22),0 3px 6px -2px rgba(0,0,0,.4)}'
+ '.dm-size small{font:800 9px Inter,system-ui,sans-serif;letter-spacing:.3px;opacity:.9}'
+ '.dm-addr{margin-top:3px;font-weight:800;font-size:15.5px;line-height:1.22;letter-spacing:-.3px;overflow-wrap:anywhere}'
+ '.dm-ctown{margin-left:auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11.5px;font-weight:800;color:var(--ink2);text-transform:uppercase;letter-spacing:.7px}'
+ '.dm-tags{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;gap:5px}'
+ '.dm-tags>button{margin-left:auto}'
+ '.dm-t{display:inline-block;font-weight:800;font-size:11.5px;line-height:1.3;border-radius:7px;padding:3px 8px}'
+ '.dm-t.appt{background:#be123c;color:#fff}'
+ '.dm-t.plan{background:#ffedd5;color:#c2410c}'
+ '.dm-t.stack{background:#14532d;color:#bbf7d0}'
+ '.dm-t.pair,.dm-t.swap{background:#dcfce7;color:#166534}'
+ '.dm-t.warn{background:#fff1e6;color:#c2410c;box-shadow:inset 0 0 0 1px #fdba74}'
+ '.dm-t.guess{background:#fef3c7;color:#92400e}'
// stops that travel together, clipped into one group
+ '.dm-unit{position:relative;display:flex;flex-direction:column;gap:7px;padding:8px;border-radius:21px;background:rgba(255,255,255,.07);box-shadow:inset 0 0 0 2px rgba(255,255,255,.20);cursor:grab}'
+ '.dm-unit.stack{background:linear-gradient(180deg,rgba(34,197,94,.34),rgba(34,197,94,.12));box-shadow:inset 0 0 0 2px #86efac,0 0 28px -8px rgba(34,197,94,.75)}'
+ '.dm-unit.swap{background:rgba(134,239,172,.10);box-shadow:inset 0 0 0 2px rgba(134,239,172,.45)}'
+ '.dm-uh{display:flex;align-items:center;gap:9px;padding:2px 4px 3px 6px;color:#fff;font-weight:800;font-size:13px;letter-spacing:.7px;text-transform:uppercase;line-height:1.2}'
+ '.dm-uh small{display:block;text-transform:none;letter-spacing:0;font-weight:600;font-size:11.5px;color:rgba(238,245,240,.78);margin-top:1px}'
+ '.dm-unit.stack .dm-uh{color:#dcfce7}'
+ '.dm-nest{width:34px;height:23px;flex:none;filter:drop-shadow(0 2px 2px rgba(0,0,0,.4))}'
+ '.dm-ulink{flex:none;margin-left:auto;display:flex;flex-direction:column;align-items:flex-end;gap:3px}'
+ '.dm-ubtn{border:0;border-radius:999px;padding:5px 11px;font-weight:800;font-size:11.5px;cursor:pointer;text-transform:none;letter-spacing:0;background:rgba(0,0,0,.28);color:#fff;box-shadow:inset 0 0 0 1px rgba(255,255,255,.3)}'
+ '.dm-ubtn:hover{background:rgba(0,0,0,.45)}'
+ '.dm-ubtn.lnk{background:none;box-shadow:none;padding:0 2px;font-size:11px;text-decoration:underline;color:#bbf7d0}'
+ '.dm-uicon{flex:none;display:grid;place-items:center;width:28px;height:23px;border-radius:7px;background:rgba(255,255,255,.16);font-size:14px}'
// dump and yard trips between the cards
+ '.dm-trip{position:relative;display:flex;align-items:center;gap:9px;padding:1px 6px 1px 10px;font-size:12.5px;color:#bfd1c5;line-height:1.3}'
+ '.dm-trip::before{content:"";position:absolute;left:31px;top:-9px;bottom:-9px;border-left:2px dashed rgba(255,255,255,.25)}'
+ '.dm-trip .t{position:relative;font-weight:800;color:#eef5f0;font-variant-numeric:tabular-nums;min-width:0;order:2}'
+ '.dm-trip i{position:relative;z-index:1;flex:none;width:44px;text-align:center;font:800 9.5px/1 Inter,system-ui,sans-serif;letter-spacing:.8px;font-style:normal;padding:5px 0;border-radius:999px;color:#fff;box-shadow:0 0 0 3px #132a1e}'
+ '.dm-trip i.dump{background:#78716c}.dm-trip i.yard{background:#16a34a}'
+ '.dm-trip span:last-child{order:3;flex:1;min-width:0}'
+ '.dm-trip.home{margin-top:2px;font-weight:700;color:#eef5f0}'
// the stop menu
+ '.dm-menu{position:absolute;z-index:20;width:370px;max-width:calc(100% - 16px);background:#fff;color:var(--ink);border-radius:20px;box-shadow:0 0 0 1px rgba(0,0,0,.06),0 30px 60px -12px rgba(0,0,0,.6);overflow:hidden;font-size:13px;animation:dmMenu .16s ease-out}'
+ '@keyframes dmMenu{from{opacity:0;transform:translateY(-6px) scale(.98)}}'
+ '.dm-mh{display:flex;gap:12px;align-items:flex-start;padding:14px 16px 12px;background:linear-gradient(180deg,#f3f7f4,#fff);border-bottom:1px solid #e3e9e5;line-height:1.35}'
+ '.dm-mh .dm-size{margin:2px 0 0;flex:none;min-width:48px}'
+ '.dm-mh b{font-size:15.5px;letter-spacing:-.2px}'
+ '.dm-mh small{display:block;color:var(--ink2);font-size:12px;margin-top:2px}'
+ '.dm-ml{padding:11px 16px 4px;font-size:11px;font-weight:800;color:var(--ink2);text-transform:uppercase;letter-spacing:.8px}'
+ '.dm-mo{display:flex;width:100%;align-items:center;gap:11px;padding:9px 16px;border:0;border-top:1px solid #eef2ef;background:#fff;color:var(--ink);font-size:14px;font-weight:700;cursor:pointer;text-align:left}'
+ '.dm-mo:hover,.dm-mo:focus-visible{background:#f0fdf4;outline:none}'
+ '.dm-mo .av{flex:none;display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:var(--c);color:#fff;font-weight:800;font-size:14px;box-shadow:inset 0 1px 0 rgba(255,255,255,.4),0 2px 0 rgba(0,0,0,.25)}'
+ '.dm-mo .mid{flex:1;min-width:0}'
+ '.dm-mo .nm{display:flex;align-items:center;gap:7px}'
+ '.dm-mo .best{font-style:normal;font-size:10.5px;font-weight:800;padding:2px 7px;border-radius:999px;background:#dcfce7;color:#15803d;box-shadow:inset 0 0 0 1px #86efac}'
+ '.dm-mo .bar{position:relative;display:block;height:7px;margin-top:5px;border-radius:7px;background:#e6ece8;overflow:hidden}'
+ '.dm-mo .bar u{position:absolute;left:0;top:0;bottom:0;border-radius:7px;background:var(--c);opacity:.35}.dm-mo .bar u.over{background:#dc2626;opacity:.55}'
+ '.dm-mo .bar i{position:absolute;left:0;top:0;bottom:0;border-radius:7px;background:var(--c)}'
+ '.dm-mo .h{flex:none;text-align:right;font-size:12px;font-weight:600;color:var(--ink2);white-space:nowrap;font-variant-numeric:tabular-nums;line-height:1.15}'
+ '.dm-mo .h b{display:block;color:var(--ink);font-size:15px}.dm-mo .h b.bad{color:#dc2626}'
+ '.dm-mo .w{display:block;font-size:11.5px;color:#c2410c;font-weight:700;margin-top:3px}'
+ '.dm-mo.over{background:#fef2f2}.dm-mo.over:hover{background:#fee2e2}'
+ '.dm-mo[disabled]{cursor:default;background:#f0fdf4}'
+ '.dm-mo.off{color:var(--ink2);font-weight:600;font-size:13px;padding:11px 16px}'
+ '.dm-mnote{padding:9px 16px;font-size:12.5px;color:var(--ink2);border-bottom:1px solid #eef2ef;line-height:1.45;background:#fafcfb}'
+ '.dm-mnote button,.dm-mstack .lnk{border:0;background:none;padding:0;color:#15803d;font-size:12.5px;font-weight:800;cursor:pointer;text-decoration:underline}'
+ '.dm-mstack{display:flex;align-items:center;gap:10px;padding:8px 16px;border-top:1px solid #eef2ef;font-size:13px;line-height:1.35}'
+ '.dm-mstack span{flex:1;min-width:0}.dm-mstack small{display:block;font-size:11.5px;color:var(--ink2)}'
+ '.dm-mstack.on{background:#f0fdf4}'
+ '.dm-mstack button:not(.lnk){flex:none;border:0;border-radius:999px;padding:6px 12px;font-weight:800;font-size:12px;cursor:pointer;color:#fff;background:linear-gradient(180deg,#22c55e,#16a34a);box-shadow:0 3px 0 #0f6b30}'
+ '.dm-mstack.on button:not(.lnk){color:var(--ink);background:#fff;box-shadow:inset 0 0 0 1.5px #9fb3a6,0 3px 0 #cbd6cf}'
+ '.dm-mlink{display:block;padding:11px 16px;color:#15803d;text-decoration:none;font-weight:800;border-top:1px solid #eef2ef}'
// the map's own layer: hint, key, Play the day, pins, labels
+ '@container (max-width:860px){.dm-hint{display:none}.dm-key{max-width:calc(100% - 24px)}}'   // a narrow map has no room for the hint beside the Play bar
+ '.dm-play{position:absolute;z-index:4;left:12px;right:64px;bottom:12px;display:flex;align-items:center;gap:14px;padding:10px 14px 10px 10px;border-radius:20px;background:rgba(12,20,16,.92);box-shadow:0 0 0 1px rgba(255,255,255,.12),0 16px 32px -12px rgba(0,0,0,.9);color:#fff}'
+ '.dm-play[hidden]{display:none}'
+ '.dm-pbtn{width:54px;height:54px;flex:none;border-radius:50%;border:0;cursor:pointer;color:#fff;font-size:19px;line-height:1;display:grid;place-items:center;background:radial-gradient(circle at 35% 28%,#86efac,#22c55e 45%,#15803d);box-shadow:inset 0 2px 0 rgba(255,255,255,.4),inset 0 -4px 8px rgba(0,0,0,.25),0 10px 20px -5px rgba(22,163,74,.75),0 3px 0 #0f6b30}'
+ '.dm-pbtn:active{transform:translateY(2px)}'
+ '.dm-plbl{display:flex;flex-direction:column;min-width:96px;line-height:1.15}'
+ '.dm-plbl b{font-size:14px;font-weight:800}'
+ '.dm-clock{font:400 24px/1.05 "Bebas Neue",Impact,sans-serif;letter-spacing:.6px;color:#4ade80;font-variant-numeric:tabular-nums}'
+ '.dm-clock.idle{font:600 11.5px/1.3 Inter,system-ui,sans-serif;color:#a9bcb1;letter-spacing:0}'
+ '.dm-ptrack{position:relative;flex:1;min-width:0;height:62px}'
+ '.dm-ptrack .hrs{position:absolute;left:0;right:0;top:0;height:13px}'
+ '.dm-ptrack .hrs span{position:absolute;transform:translateX(-50%);font-size:10px;font-weight:700;color:#8fa398;white-space:nowrap}'
+ '.dm-ptrack .hrs span::after{content:"";position:absolute;left:50%;top:13px;width:1px;height:49px;background:rgba(255,255,255,.07)}'
+ '.dm-plns{position:absolute;left:0;right:0;top:18px;bottom:2px;display:flex;flex-direction:column;justify-content:space-evenly}'
+ '.dm-pln{position:relative;height:9px;border-radius:9px;background:rgba(255,255,255,.05)}'
+ '.dm-pln i{position:absolute;top:0;bottom:0;border-radius:9px;box-shadow:inset 0 1px 0 rgba(255,255,255,.3)}'
+ '.dm-pln b{position:absolute;top:50%;width:7px;height:7px;margin:-3.5px 0 0 -3.5px;border-radius:50%;background:#fff;box-shadow:0 0 0 1.5px rgba(0,0,0,.45)}'
+ '.dm-needle{position:absolute;top:12px;bottom:-3px;width:2px;margin-left:-1px;border-radius:2px;background:#fff;box-shadow:0 0 10px rgba(255,255,255,.85);pointer-events:none}'
+ '.dm-needle::before{content:"";position:absolute;left:-5px;top:-6px;width:12px;height:12px;border-radius:50%;background:#fff;box-shadow:0 0 0 3px rgba(74,222,128,.6)}'
+ '.dm-needle[hidden]{display:none}'
+ '.dm-ptrack input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:ew-resize;margin:0}'
+ '.dm-pstop{flex:none;border:0;width:34px;height:34px;border-radius:50%;cursor:pointer;color:#fff;background:rgba(255,255,255,.08);box-shadow:inset 0 0 0 1px rgba(255,255,255,.25)}'
+ '.dm-truck{transform:translate(-50%,-50%);z-index:60000;pointer-events:none;padding:4px 9px;border-radius:999px;background:var(--c);color:#fff;font:700 12px/1 Inter,system-ui,sans-serif;border:2px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.55);white-space:nowrap}'
+ '.dm-pin.done{opacity:.25}'
+ '.dm-map{position:absolute;inset:0}'
+ '.dm-maperr{position:absolute;inset:0;display:grid;place-items:center;color:#c3cbc6;font-size:14px;padding:20px;text-align:center}'
+ '.dm-hint{position:absolute;left:12px;top:12px;z-index:3;max-width:340px;padding:9px 12px;border-radius:12px;background:rgba(14,20,17,.86);box-shadow:0 0 0 1px rgba(255,255,255,.12);font-size:12.5px;line-height:1.45;color:#d3d9d5;pointer-events:none}'
+ '.dm-hint b{color:#fff}'
+ '.dm-key{position:absolute;right:12px;top:12px;z-index:3;display:flex;flex-wrap:wrap;gap:12px;align-items:center;padding:8px 12px;border-radius:12px;background:rgba(14,20,17,.86);box-shadow:0 0 0 1px rgba(255,255,255,.12);font-size:11.5px;color:#d3d9d5;pointer-events:none;max-width:min(470px,calc(100% - 380px));justify-content:flex-end}'
+ '.dm-key span{display:inline-flex;gap:6px;align-items:center}'
+ '.dm-key i{display:inline-block;width:15px;height:15px;background:#64748b;border:1.5px solid #fff;border-radius:50%}'
+ '.dm-key i.sq{border-radius:4px}.dm-key i.un{background:transparent;border:1.5px dashed #fbbf24}'
+ '.dm-key i.ln{width:22px;height:0;border:0;border-top:3px solid #94a3b8;border-radius:0;background:none}'
+ '.dm-key .lost{color:#fbbf24;font-weight:600}'
+ '.dm-layer>*{position:absolute}'
+ '.dm-pin{transform:translate(-50%,-50%);width:30px;height:30px;padding:0;margin:0;display:grid;place-items:center;font-family:"Bebas Neue",Impact,sans-serif;font-size:17px;line-height:1;color:#fff;background:var(--c);border:2px solid rgba(255,255,255,.92);border-radius:50%;box-shadow:0 4px 12px rgba(0,0,0,.5);cursor:pointer;transition:opacity .25s,transform .15s}'
+ '.dm-pin.pick{border-radius:9px}'
+ '.dm-pin:hover,.dm-pin.hot{filter:brightness(1.2);transform:translate(-50%,-50%) scale(1.35);box-shadow:0 0 0 4px rgba(134,239,172,.8),0 4px 12px rgba(0,0,0,.5);z-index:59999!important}'
+ '.dm-pin i{position:absolute;right:-6px;bottom:-6px;width:15px;height:15px;border-radius:50%;font-style:normal;font:800 10px/15px Inter,system-ui,sans-serif;text-align:center;border:1.5px solid #141a17}'
+ '.dm-pin.drop i{background:#eab308;color:#111}.dm-pin.pick i{background:#3b82f6;color:#fff}'
+ '.dm-pin.un{background:rgba(20,26,23,.92);color:#fbbf24;border:2px dashed #fbbf24;box-shadow:0 0 0 4px rgba(251,191,36,.18),0 4px 12px rgba(0,0,0,.5);animation:dmPulse 1.8s ease-in-out infinite}'
+ '.dm-pin.dim{opacity:.4}'
+ '.dm-pin.wait{opacity:0;pointer-events:none}'
+ '.dm-pin.pop{animation:dmPop .5s cubic-bezier(.3,1.7,.5,1);box-shadow:0 0 0 5px rgba(134,239,172,.55),0 4px 12px rgba(0,0,0,.5)}'
+ '.dm-pin b{position:absolute;left:-7px;top:-7px;width:15px;height:15px;border-radius:50%;background:#334155;color:#fff;font:700 9px/15px Inter,system-ui,sans-serif;text-align:center;border:1.5px solid #141a17}'
+ '.dm-pin b.bad{background:#f59e0b;color:#111}'
+ '@keyframes dmPop{0%{transform:translate(-50%,-50%) scale(.3)}100%{transform:translate(-50%,-50%) scale(1)}}'
+ '@keyframes dmPulse{0%,100%{box-shadow:0 0 0 3px rgba(251,191,36,.12),0 4px 12px rgba(0,0,0,.5)}50%{box-shadow:0 0 0 7px rgba(251,191,36,.28),0 4px 12px rgba(0,0,0,.5)}}'
+ '.dm-town{transform:translate(-50%,22px);white-space:nowrap;font:700 20px/1 Poppins,Inter,system-ui,sans-serif;letter-spacing:.4px;color:#fff;text-shadow:0 0 3px #0d1310,0 0 4px #0d1310,0 0 9px #0d1310;pointer-events:none}'
+ '.dm-link{transform:translate(-50%,-185%);z-index:59990;display:inline-flex;align-items:center;gap:6px;padding:4px 10px 4px 6px;border-radius:999px;background:linear-gradient(180deg,#22c55e,#15803d);color:#fff;font:800 11.5px/1 Inter,system-ui,sans-serif;white-space:nowrap;box-shadow:0 0 0 2px #bbf7d0,0 6px 14px rgba(0,0,0,.55);pointer-events:none}'
+ '.dm-link .dm-nest{width:22px;height:15px}.dm-link.dim{opacity:.3}'
+ '.dm-base{transform:translate(-50%,-50%);font:700 10px/1 Inter,system-ui,sans-serif;letter-spacing:1px;padding:4px 8px;border-radius:999px;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.5);pointer-events:none}'
+ '.dm-base.yard{background:#16a34a;transform:translate(-50%,-190%)}.dm-base.dump{background:#57534e;transform:translate(-130%,-50%)}'
// the 3D layer: see-through, clicks pass straight through it
+ '.dm-fx{position:absolute;left:0;top:0;display:none;pointer-events:none;z-index:6}'
+ '.dm-stamp{position:fixed;left:50%;top:45%;z-index:9999;font-family:"Bebas Neue",Impact,sans-serif;font-size:58px;letter-spacing:4px;color:#86efac;border:4px solid #86efac;border-radius:16px;padding:4px 24px 0;background:rgba(14,20,17,.85);transform:translate(-50%,-50%) rotate(-6deg);pointer-events:none;animation:dmStamp 2.8s ease forwards;white-space:nowrap}'
+ '@keyframes dmStamp{0%{opacity:0;transform:translate(-50%,-50%) rotate(-6deg) scale(2)}12%{opacity:1;transform:translate(-50%,-50%) rotate(-6deg) scale(1)}80%{opacity:1}100%{opacity:0}}'
+ '@media (max-width:900px){.dm{padding:12px;border-radius:20px}.dm-hero{grid-template-columns:1fr}.dm-mapc{height:52vh}.dm-board{grid-template-columns:1fr}.dm-lane.need.wide{grid-column:auto}.dm-lane.need.wide .dm-nstops{columns:1}.dm-haul{flex-basis:100%;min-width:0;order:9;margin:0}.dm-tlist{grid-template-columns:1fr}.dm-ti{flex-wrap:wrap}.dm-key{display:none}.dm-play{left:8px;right:8px}.dm-hint{display:none}.dm-top-r{margin-left:0}.dm-plbl{display:none}.dm-stamp{font-size:32px}}'
+ '@media (prefers-reduced-motion:reduce){.dm-pin.pop,.dm-pin.un,.dm-stop.new,.dm-stamp,.dm-delta,.dm-menu{animation-duration:.01s;animation-iteration-count:1}}';

// ─── the page ───
// ─── the look (Jake 2026-12-18): the Dashboard's green band over a light sheet of
// white cards, three numbered steps a first-day office person can follow without being
// shown. Green is "do this", orange "needs a look", each driver keeps one colour. ───
var SKIN = ''
+ '.dm{--ink:#0d1611;--ink2:#68766d;--faint:#9aa69e;--hair:#e6ebe7;--hair2:#f0f3f1;--go:#16833f;--go5:#22a352;--g1:#e8f6ed;--g0:#f3faf5;--o6:#e8590c;--o1:#fff1e6;'
+ '--f:Geist,Inter,system-ui,sans-serif;--mono:"Geist Mono",ui-monospace,Menlo,monospace;--sh:0 1px 1px rgba(13,22,17,.04),0 8px 20px -8px rgba(13,22,17,.12),0 28px 56px -28px rgba(13,22,17,.22);'
+ 'display:block;padding:0;gap:0;border-radius:28px;overflow:clip;background:#eef2ef;color:var(--ink);font-family:var(--f);box-shadow:0 30px 60px -36px rgba(13,22,17,.45)}'
+ '.dm,.dm button,.dm input{font-family:var(--f)}'
// the band
+ '.dm-band{position:relative;padding:28px 36px 132px;color:#fff;background:radial-gradient(900px 300px at 82% 0%,rgba(60,207,110,.26),transparent 60%),linear-gradient(180deg,#05220f 0%,#0a3a1f 55%,#125c31 100%)}'
+ '.dm-band::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:120px;pointer-events:none;background:url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 1440 120%27 preserveAspectRatio=%27none%27%3E%3Cpath d=%27M0 50C180 14 340 22 520 42s340 38 520 0 260-38 400-12V120H0Z%27 fill=%27%2314683a%27 opacity=%27.55%27/%3E%3Cpath d=%27M0 78c220-30 420-18 640-4s380 26 580-6 160-18 220-10V120H0Z%27 fill=%27%231b7a44%27 opacity=%27.7%27/%3E%3Cpath d=%27M0 104c260-18 520-12 760-4s440 16 680-4V120H0Z%27 fill=%27%23eef2ef%27/%3E%3C/svg%3E") bottom/100% 100% no-repeat}'
+ '.dm .dm-top{position:relative;z-index:2;display:flex;align-items:flex-start;gap:16px;flex-wrap:wrap}'
+ '.dm-eyebrow{display:flex;align-items:center;gap:9px;font-size:12px;font-weight:600;letter-spacing:.16em;text-transform:uppercase;color:#86e0a6}'
+ '.dm-eyebrow i{width:6px;height:6px;border-radius:50%;background:#3ccf6e;box-shadow:0 0 0 4px rgba(60,207,110,.18)}'
+ '.dm-title{display:flex;align-items:center;gap:12px;margin-top:9px;flex-wrap:wrap}'
+ '.dm-title h1{margin:0 4px;font:700 42px/1.02 var(--f);letter-spacing:-.045em;color:#fff;text-shadow:none}'
+ '.dm-nav{width:38px;height:38px;border:0;border-radius:50%;cursor:pointer;background:rgba(255,255,255,.08);color:#d9f3e2;font-size:19px;line-height:1;box-shadow:inset 0 0 0 1px rgba(255,255,255,.12)}'
+ '.dm-nav:hover{background:rgba(255,255,255,.16)}'
+ '.dm-rel{font-size:12px;font-weight:700;padding:5px 10px;border-radius:999px;background:rgba(60,207,110,.16);color:#9ff0bb;box-shadow:inset 0 0 0 1px rgba(60,207,110,.35)}'
+ '.dm .dm-top-r{margin-left:auto;display:flex;gap:8px;flex-wrap:wrap}'
+ '.dm .dm-ghost{height:38px;padding:0 14px;border-radius:12px;font-weight:600;font-size:13px;color:#dff3e6;background:rgba(255,255,255,.07);box-shadow:inset 0 0 0 1px rgba(255,255,255,.10)}'
+ '.dm .dm-ghost:hover{background:rgba(255,255,255,.14)}.dm .dm-ghost:active{transform:none;box-shadow:inset 0 0 0 1px rgba(255,255,255,.10)}'
+ '.dm .dm-ghost b{width:auto;height:auto;background:none;font-size:14px}'
+ '.dm .dm-ghost.on{background:#dff7e7;color:#0b3a1d}'
+ '.dm .dm-panel{position:relative;z-index:2;display:flex;flex-direction:row;align-items:flex-end;gap:10px;flex-wrap:wrap;margin-top:22px;padding:0;border-radius:0;background:none;box-shadow:none}'
+ '.dm-stat{min-width:112px;padding:11px 16px 10px;border-radius:16px;background:linear-gradient(180deg,rgba(255,255,255,.12),rgba(255,255,255,.05));box-shadow:inset 0 1px 0 rgba(255,255,255,.14),inset 0 0 0 1px rgba(255,255,255,.07),0 12px 26px -16px rgba(0,0,0,.6)}'
+ '.dm-stat b{display:block;font-size:24px;font-weight:700;letter-spacing:-.03em;line-height:1;font-variant-numeric:tabular-nums}'
+ '.dm-stat span{font-size:12px;color:#b5dcc3;font-weight:500}'
+ '.dm-stat.hot{box-shadow:inset 0 1px 0 rgba(255,255,255,.14),inset 0 0 0 1px rgba(255,160,100,.4),0 12px 26px -16px rgba(0,0,0,.6)}.dm-stat.hot b{color:#ffb27a}'
+ '.dm-stat.ok b{color:#8ff0b0}'
+ '.dm .dm-go{margin-left:auto;width:auto;display:flex;align-items:center;gap:14px;text-align:left;padding:12px 14px 12px 20px;border-radius:18px;color:#04210f;font-size:16px;font-weight:700;letter-spacing:-.01em;'
+ 'background:linear-gradient(180deg,#5ae38a,#30c463);box-shadow:inset 0 1px 0 rgba(255,255,255,.55),inset 0 -2px 0 rgba(0,0,0,.12),0 18px 36px -14px rgba(48,209,99,.75)}'
+ '.dm .dm-go:hover{filter:brightness(1.04)}.dm .dm-go:active{transform:translateY(1px);box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 8px 18px -10px rgba(48,209,99,.75)}'
+ '.dm .dm-go small{display:block;font-size:12px;font-weight:500;opacity:.72;margin-top:2px;color:inherit}'
+ '.dm .dm-go .arr{flex:none;display:grid;place-items:center;width:34px;height:34px;border-radius:11px;background:rgba(4,33,15,.12);font-size:16px}'
+ '.dm .dm-go.calm{color:#eafff1;background:rgba(255,255,255,.08);box-shadow:inset 0 0 0 1px rgba(255,255,255,.16)}.dm .dm-go.calm small{color:#b5dcc3;opacity:1}.dm .dm-go.calm .arr{background:rgba(255,255,255,.10)}'
+ '.dm .dm-go[disabled]{opacity:.7;cursor:default}'
// the sheet: two columns of cards pulled up over the band
+ '.dm-sheet{position:relative;z-index:3;display:grid;grid-template-columns:minmax(0,1fr) minmax(380px,500px);gap:22px;align-items:start;padding:0 36px 40px;margin-top:-104px}'
+ '.dm-colL,.dm-colR{display:flex;flex-direction:column;gap:18px;min-width:0}'
+ '.dm-card{position:relative;padding:20px 22px;border-radius:24px;background:#fff;box-shadow:var(--sh),inset 0 0 0 1px rgba(13,22,17,.04)}'
+ '.dm-sh{display:flex;align-items:center;gap:14px}'
+ '.dm-sh h2{margin:0;font-size:18px;font-weight:700;letter-spacing:-.02em;color:var(--ink)}'
+ '.dm-sh p{margin:2px 0 0;font-size:13.5px;color:var(--ink2)}'
+ '.dm-sh .r{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap}'
+ '.dm-chip{font-size:12px;font-weight:600;padding:6px 10px;border-radius:999px;background:var(--hair2);color:#2b3a31}'
+ '.dm-step{flex:none;width:30px;height:30px;border-radius:10px;display:grid;place-items:center;font-size:13px;font-weight:700;background:var(--hair2);color:#2b3a31;box-shadow:inset 0 0 0 1px var(--hair)}'
+ '.dm-step.todo{background:var(--o1);color:var(--o6);box-shadow:inset 0 0 0 1px #ffd9bd}'
+ '.dm-step.done{background:var(--g1);color:var(--go);box-shadow:inset 0 0 0 1px #bfe6cc}'
+ '.dm-sh3{padding:4px 4px 0}'
// Haul
+ '.dm-haulc{display:flex;align-items:center;gap:18px;padding:16px 24px 16px 16px}'
+ '.dm-haulc .dm-gslot{position:relative;left:auto;top:auto;flex:none;width:86px;height:86px;border-radius:24px;align-items:flex-end;background:radial-gradient(circle at 50% 40%,#eaf7ef,#d6eedf);box-shadow:inset 0 -6px 12px rgba(22,131,63,.08)}'
+ '.dm-haulc .dm-gslot img{height:76px}'
+ '.dm-say2 .who{font-size:12px;font-weight:600;color:var(--go)}'
+ '.dm-say2 p{margin:3px 0 0;font-size:18.5px;line-height:1.35;font-weight:600;letter-spacing:-.015em;color:var(--ink)}'
+ '.dm-say2 p b{font-weight:700}.dm-say2 p b.o{color:var(--o6)}'
+ '.dm-say2 small{display:block;margin-top:6px;font-size:13.5px;color:var(--ink2)}'
+ '.dm-say2 button{margin-left:8px;border:0;border-radius:10px;padding:6px 12px;font-weight:650;font-size:13px;cursor:pointer;color:#04210f;background:linear-gradient(180deg,#5ae38a,#30c463);vertical-align:2px}'
// step 1: who is driving
+ '.dm .dm-work{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}'
+ '.dm .dm-work button{display:inline-flex;align-items:center;gap:10px;padding:7px 12px 7px 7px;border-radius:16px;font-size:14.5px;font-weight:600;color:var(--ink2);background:#fff;box-shadow:inset 0 0 0 1.5px var(--hair)}'
+ '.dm .dm-work button.on{color:var(--ink);background:var(--g0);box-shadow:inset 0 0 0 1.5px #bfe6cc}'
+ '.dm .dm-work button small{font-size:11.5px;font-weight:600;color:var(--o6)}'
+ '.dm-av{flex:none;display:inline-grid;place-items:center;width:30px;height:30px;border-radius:50%;background:var(--c);color:#fff;font-size:13px;font-weight:700;box-shadow:inset 0 -2px 0 rgba(0,0,0,.15),0 2px 6px -2px rgba(0,0,0,.3)}'
+ '.dm-work button:not(.on) .dm-av{filter:grayscale(1);opacity:.55}'
+ '.dm-ck{flex:none;display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;font-size:11px;color:var(--faint);box-shadow:inset 0 0 0 1.5px #cfd8d2}'
+ '.dm-work button.on .dm-ck{background:var(--go);color:#fff;box-shadow:none}'
// things to check: a quiet amber card, green outline fixes
+ '.dm .dm-notes{gap:18px}'
+ '.dm .dm-todo{padding:16px 18px;border-radius:20px;background:linear-gradient(180deg,#fffaf2,#fff5e6);box-shadow:inset 0 0 0 1px #f5e1c2,0 1px 2px rgba(13,22,17,.05)}'
+ '.dm .dm-todo>h4{margin:0 0 10px;font:700 15px/1.2 var(--f);color:#4a3415;gap:10px}'
+ '.dm .dm-todo>h4 .n{min-width:24px;height:24px;font:700 12.5px/1 var(--f);background:#ffe1bd;color:#9a4a00;box-shadow:none}'
+ '.dm .dm-todo>h4 small{font:500 12.5px var(--f);color:#8a6a42}'
+ '.dm .dm-tlist{grid-template-columns:1fr;gap:8px}'
+ '.dm .dm-ti{gap:14px;padding:12px 12px 12px 16px;border-radius:14px;background:#fff;box-shadow:inset 0 0 0 1px #f3e2c8}'
+ '.dm .dm-ti.bad{box-shadow:inset 3px 0 0 #dc2626,inset 0 0 0 1px #f3d2c8}.dm .dm-ti.info{box-shadow:inset 0 0 0 1px var(--hair)}'
+ '.dm .dm-ti>span b{font-weight:650;font-size:14px}.dm .dm-ti>span small{color:var(--ink2);font-size:12.5px;margin-top:2px}'
+ '.dm .dm-fix{max-width:300px;padding:9px 13px;border-radius:12px;font-weight:650;font-size:13px;color:#0f5f2e;background:var(--g0);box-shadow:inset 0 0 0 1.5px #9fd9b4}'
+ '.dm .dm-fix:hover{background:var(--g1)}.dm .dm-fix:active{transform:translateY(1px);box-shadow:inset 0 0 0 1.5px #9fd9b4}'
+ '.dm .dm-fix small{color:#4d7a5e;font-weight:500;font-family:var(--mono);font-size:11px;letter-spacing:-.02em}.dm .dm-fix small em{color:var(--o6);font-weight:600}'
+ '.dm .dm-note,.dm .dp-banner{border-radius:22px;background:#fff;box-shadow:var(--sh)}'
+ '.dm .dp-banner{box-shadow:inset 4px 0 0 #30c463,var(--sh)}'
+ '.dm .dp-use{color:#04210f;background:linear-gradient(180deg,#5ae38a,#30c463);box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 10px 22px -10px rgba(48,209,99,.8)}'
+ '.dm .dp-cancel{background:#fff;box-shadow:inset 0 0 0 1.5px var(--hair)}'
+ '.dm .dp-card{box-shadow:inset 0 0 0 1.5px var(--hair)}.dm .dp-card.on{background:var(--g0);box-shadow:inset 0 0 0 2px var(--go5),0 10px 20px -12px rgba(34,163,82,.6)}'
+ '.dm .dm-hgrid h5{color:var(--go);letter-spacing:.06em}'
// step 2: the stops that need a driver
+ '.dm .dm-lane.need{display:block;min-height:0;padding:20px 22px;border-radius:24px;background:#fff;box-shadow:var(--sh),inset 0 0 0 1px rgba(13,22,17,.04)}'
+ '.dm .dm-lane.need.dm-over{background:#fff8f0;box-shadow:inset 0 0 0 2px #fb923c,var(--sh);transform:none}'
+ '.dm .dm-nh{position:relative;top:auto;padding:0;border-radius:0;background:none;box-shadow:none;color:var(--ink)}'
+ '.dm .dm-nh .dm-nguy{float:none;margin:0 0 0 auto;height:54px}'
+ '.dm .dm-nstops{display:flex;flex-direction:column;gap:0;margin-top:14px}'
+ '.dm-wait{padding:14px 0;border-top:1px solid var(--hair2)}'
+ '.dm-wait:first-child{border-top:0;padding-top:4px}'
+ '.dm-wait.solo{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:16px;align-items:center}'
+ '.dm-wait.solo .dm-stop{padding:0;background:none;box-shadow:none}'
+ '.dm-wait.unitw{padding:14px 0}'
+ '.dm-give{display:flex;align-items:center;justify-content:flex-end;gap:10px;flex-wrap:wrap}'
+ '.dm-give>small{font-size:11px;font-weight:600;color:var(--faint);letter-spacing:.07em;text-transform:uppercase}'
+ '.dm-give>div{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}'
+ '.dm-gv{position:relative;display:flex;align-items:center;gap:9px;min-width:118px;padding:8px 12px 8px 8px;border:0;border-radius:14px;text-align:left;cursor:pointer;background:#fff;box-shadow:inset 0 0 0 1.5px var(--hair),0 1px 2px rgba(13,22,17,.05);transition:transform .12s,box-shadow .12s}'
+ '.dm-gv:hover{transform:translateY(-1px);box-shadow:inset 0 0 0 1.5px var(--c),0 8px 16px -10px rgba(13,22,17,.35)}'
+ '.dm-gv:active{transform:translateY(0)}'
+ '.dm-gv .dm-av{width:26px;height:26px;font-size:11.5px}'
+ '.dm-gv>span:last-child{display:block;min-width:0}'
+ '.dm-gv b{display:block;font-size:13.5px;font-weight:650;color:var(--ink)}'
+ '.dm-gv em{display:block;font-style:normal;font-family:var(--mono);font-size:11px;letter-spacing:-.02em;color:var(--ink2);margin-top:1px;white-space:nowrap}'
+ '.dm-gv.best{background:var(--g0);box-shadow:inset 0 0 0 2px var(--go5),0 8px 18px -10px rgba(34,163,82,.6)}'
+ '.dm-gv.best em{color:#11592f}'
+ '.dm-gv.best::before{content:"Best fit";position:absolute;top:-9px;right:10px;font-size:10px;font-weight:700;padding:2px 7px;border-radius:999px;background:var(--go);color:#fff;font-family:var(--f);letter-spacing:.01em}'
+ '.dm-gv.warn em{color:var(--o6)}'
+ '.dm-gv[disabled]{cursor:not-allowed;opacity:.45;transform:none;box-shadow:inset 0 0 0 1.5px var(--hair2)}.dm-gv[disabled] .dm-av{filter:grayscale(1)}'
// stop cards: flat rows on white
+ '.dm .dm-stop{grid-template-columns:52px minmax(0,1fr);column-gap:14px;row-gap:6px;padding:10px 12px 10px 10px;border-radius:16px;background:#fff;color:var(--ink);box-shadow:inset 0 0 0 1px var(--hair);cursor:pointer}'
+ '.dm .dm-stop:hover,.dm .dm-stop:focus-visible,.dm .dm-stop.hot{transform:none;background:#f7faf8;box-shadow:inset 0 0 0 1.5px #9fd9b4}'
+ '.dm .dm-wait.solo .dm-stop:hover,.dm .dm-wait.solo .dm-stop.hot{background:none;box-shadow:none}'
+ '.dm .dm-wait.solo .dm-stop:hover .dm-addr{color:var(--go)}'
+ '.dm .dm-stop.plan{box-shadow:inset 0 0 0 2px #fdba74}'
+ '.dm .dm-stop>.dm-size,.dm .dm-mh .dm-size,.dm .dm-hgrid .dm-size{width:52px;height:52px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0;border-radius:15px;color:var(--ink);font:700 21px/1 var(--f);letter-spacing:-.04em;background:linear-gradient(180deg,#fbfcfb,#eef3ef)!important;box-shadow:inset 0 0 0 1px var(--hair),inset 0 -3px 0 rgba(13,22,17,.04)}'
+ '.dm .dm-stop>.dm-size small,.dm .dm-mh .dm-size small{font:700 9px var(--f);letter-spacing:.08em;color:var(--faint);margin-top:3px;opacity:1}'
+ '.dm .dm-hgrid .dm-size{display:inline-flex;width:34px;height:28px;font-size:15px;border-radius:9px}'
+ '.dm .dm-sr1{gap:8px;font-size:12.5px;color:var(--ink2);font-weight:500}'
+ '.dm .dm-time{font-family:var(--mono);font-size:13px;font-weight:600;letter-spacing:-.02em}'
+ '.dm .dm-leg{gap:4px;padding:3px 8px 3px 6px;border-radius:7px;font-size:11.5px;font-weight:700;box-shadow:none}'
+ '.dm .dm-leg.drop{background:var(--g1);color:#11592f}.dm .dm-leg.pick{background:#eef1f6;color:#3d4a63}'
+ '.dm .dm-ctown{margin-left:0;font-size:12.5px;font-weight:500;color:var(--ink2);text-transform:none;letter-spacing:0}'
+ '.dm .dm-addr{margin-top:4px;font-size:16.5px;font-weight:650;letter-spacing:-.02em}'
+ '.dm .dm-tags{grid-column:2/-1;gap:6px}'
+ '.dm .dm-t{border-radius:7px;font-size:12px;font-weight:600;padding:3px 8px;background:var(--hair2);color:#2b3a31;box-shadow:none}'
+ '.dm .dm-t.appt,.dm .dm-t.warn{background:var(--o1);color:var(--o6)}'
+ '.dm .dm-t.plan{background:#fff4e8;color:#b45309;box-shadow:inset 0 0 0 1px #fcd9b0}'
+ '.dm .dm-t.guess{background:#fdf6e3;color:#8a6a1c}'
// stops that go together
+ '.dm .dm-unit{gap:0;padding:4px 16px 4px;border-radius:20px;background:linear-gradient(180deg,#f7faf8,#f2f6f3);box-shadow:inset 0 0 0 1px var(--hair);cursor:grab}'
+ '.dm .dm-unit .dm-stop{padding:12px 0;border-radius:0;background:none;box-shadow:none;border-top:1px solid #e9eeea}'
+ '.dm .dm-unit .dm-stop:hover,.dm .dm-unit .dm-stop.hot{background:none;box-shadow:none}.dm .dm-unit .dm-stop:hover .dm-addr{color:var(--go)}'
+ '.dm .dm-unit .dm-stop>.dm-size{background:#fff!important}'
+ '.dm .dm-unit .dm-uh{gap:10px;padding:12px 0 8px;color:var(--ink);font-size:13.5px;font-weight:700;letter-spacing:0;text-transform:none}'
+ '.dm .dm-unit .dm-uh small{display:inline;margin-left:6px;font-size:13px;font-weight:500;color:var(--ink2)}'
+ '.dm .dm-uh>span:nth-child(2){flex:1;min-width:0}'
+ '.dm .dm-nest{width:30px;height:20px;filter:none}'
+ '.dm .dm-uicon{width:28px;height:28px;border-radius:9px;background:var(--g1);color:var(--go);font-size:14px}'
+ '.dm .dm-ubtn{padding:6px 11px;border-radius:10px;font-weight:600;font-size:12px;color:#2b3a31;background:#fff;box-shadow:inset 0 0 0 1.5px var(--hair)}'
+ '.dm .dm-ubtn:hover{background:var(--hair2)}.dm .dm-ubtn.lnk{color:var(--go);background:none;box-shadow:none}'
+ '.dm .dm-unitw .dm-give{padding:12px 0 0}'
+ '.dm .dm-unit.stack,.dm .dm-unit.swap{background:linear-gradient(180deg,#f7faf8,#f2f6f3);box-shadow:inset 0 0 0 1px var(--hair)}'
// dump and yard trips: small grey lines
+ '.dm .dm-trip{gap:10px;padding:5px 0 5px 12px;font-size:12px;color:var(--faint)}'
+ '.dm .dm-trip::before{left:36px;top:0;bottom:0;border-left:1.5px dashed #d5ddd8}'
+ '.dm .dm-trip i{width:46px;padding:4px 0;font:700 9px/1 var(--f);letter-spacing:.08em;color:#fff;box-shadow:0 0 0 3px #fff}'
+ '.dm .dm-trip i.dump{background:#a8a29e}.dm .dm-trip i.yard{background:#4fb879}'
+ '.dm .dm-trip .t{font-family:var(--mono);font-weight:600;color:#7b877f;letter-spacing:-.02em}'
+ '.dm .dm-trip.home{color:var(--ink2);font-weight:600}'
+ '.dm .dm-unit .dm-trip i{box-shadow:0 0 0 3px #f4f8f5}'
// step 3: each driver's day, one card each
+ '.dm .dm-board{display:flex;flex-direction:column;gap:16px;padding:0}'
+ '.dm .dm-lane{gap:12px;min-height:0;padding:18px 18px 16px;border-radius:24px;background:#fff;box-shadow:var(--sh),inset 0 0 0 1px rgba(13,22,17,.04)}'
+ '.dm .dm-lane.dm-over{background:var(--g0);box-shadow:inset 0 0 0 2px var(--go5),var(--sh);transform:none}'
+ '.dm .dm-lane.dim{opacity:.55}'
+ '.dm .dm-lane.on{box-shadow:inset 0 0 0 2px var(--c),var(--sh)}'
+ '.dm .dm-lh{position:relative;top:auto;padding:0;border:0;border-radius:0;background:none;box-shadow:none;color:var(--ink)}'
+ '.dm .dm-lane.on .dm-lh{box-shadow:none}'
+ '.dm .dm-lh .dm-gslot{left:0;top:0;width:66px;height:54px;border-radius:16px;overflow:hidden;align-items:flex-end;background:radial-gradient(circle at 50% 95%,color-mix(in srgb,var(--c) 26%,transparent),color-mix(in srgb,var(--c) 6%,transparent) 72%)}'
+ '.dm .dm-lh .dm-gslot::before{display:none}'
+ '.dm .dm-lh .dm-gslot img{height:44px;margin-bottom:3px}'
+ '.dm .dm-lhtop{min-height:54px;padding-left:80px}'
+ '.dm .dm-lname{flex-direction:row;align-items:flex-start;justify-content:space-between;gap:10px}'
+ '.dm .dm-lname>b{display:flex;align-items:center;gap:8px;font:700 17px/1.2 var(--f);letter-spacing:-.02em}'
+ '.dm .dm-lname>b::before{content:"";width:9px;height:9px;border-radius:50%;background:var(--c)}'
+ '.dm .dm-hrs{flex-direction:column;align-items:flex-end}'
+ '.dm .dm-hrs b{font:700 26px/1 var(--f);letter-spacing:-.045em}'
+ '.dm .dm-hrs small{font-size:11.5px;font-weight:500;color:var(--faint);margin-top:3px}'
+ '.dm .dm-lsub{font-size:12.5px;font-weight:500;margin-top:2px}'
+ '.dm .dm-when{font-size:12.5px;margin-top:3px}'
+ '.dm .dm-trk{height:8px;border-radius:9px;background:var(--hair2);box-shadow:inset 0 1px 1px rgba(0,0,0,.05)}'
+ '.dm .dm-trk .hr{display:none}'
+ '.dm .dm-trk .run{top:0;bottom:0;border-radius:9px;background:var(--c)!important;box-shadow:none}'
+ '.dm .dm-trk .st{width:6px;height:6px;margin:-3px 0 0 -3px;background:#fff;box-shadow:none}'
+ '.dm .dm-trk .ten{top:-3px;bottom:-3px;border-left:1.5px dashed #f0b58a}'
+ '.dm .dm-ticks{font-family:var(--mono);font-size:10.5px;font-weight:500;color:var(--faint);margin-top:4px}'
+ '.dm .dm-slbl{font-size:11.5px;font-weight:500;color:var(--faint);margin-top:3px}.dm .dm-slbl b{color:var(--ink2);font-weight:600}.dm .dm-slbl em{color:#c98a5a;font-weight:500}'
+ '.dm .dm-lacts{gap:8px;margin-top:12px}'
+ '.dm .dm-pill{height:32px;padding:0 12px;border-radius:10px;font-weight:600;font-size:12.5px;box-shadow:none}'
+ '.dm .dm-pill.play{background:var(--g1);color:#11592f}.dm .dm-pill.play:active{transform:none}'
+ '.dm .dm-pill.gm{background:var(--hair2);color:#2b3a31}'
+ '.dm .dm-pill.fold{background:#fdf6e8;color:#7a5a1c;box-shadow:none}.dm .dm-pill.fold.all{background:var(--g1);color:#11592f}'
+ '.dm .dm-pill.miss{background:var(--o1);color:var(--o6);box-shadow:none}'
+ '.dm .dm-stops{gap:6px;padding-top:12px;border-top:1px solid var(--hair2)}'
+ '.dm .dm-lane:not(.need) .dm-stop{grid-template-columns:44px minmax(0,1fr);padding:8px 10px 8px 8px;border-radius:14px}'
+ '.dm .dm-lane:not(.need) .dm-stop>.dm-size{width:44px;height:44px;font-size:18px;border-radius:12px}'
+ '.dm .dm-lane:not(.need) .dm-addr{font-size:14.5px}'
+ '.dm .dm-lane:not(.need) .dm-unit{padding:2px 12px}'
+ '.dm .dm-lane:not(.need) .dm-unit .dm-stop{padding:9px 0}'
+ '.dm .dm-lane:not(.need) .dm-uh{font-size:12.5px;padding:10px 0 4px}.dm .dm-lane:not(.need) .dm-uh small{display:none}'
+ '.dm .dm-empty{border:1.5px dashed #d5ddd8;color:var(--ink2);border-radius:16px;padding:20px 16px}'
+ '.dm .dm-lnote{background:var(--o1);color:#9a4a00;box-shadow:none;font-weight:500}'
+ '.dm .dm-delta{top:-12px}'
+ '.dm.dragging .dm-pv:not(:empty){position:static;margin-top:10px;background:var(--ink);box-shadow:none;border-radius:12px}'
// the map card
+ '.dm-mapcard{padding:14px}'
+ '.dm-mh2{display:flex;align-items:center;gap:10px;padding:4px 6px 12px;flex-wrap:wrap}'
+ '.dm-mh2>b{font-size:15px;font-weight:700}'
+ '.dm .dm-key{position:static;margin-left:auto;display:flex;flex-direction:row;align-items:center;flex-wrap:wrap;gap:4px 12px;padding:0;background:none;box-shadow:none;backdrop-filter:none;font-size:12px;font-weight:600;color:var(--ink2)}'
+ '.dm .dm-key span{display:inline-flex;align-items:center;gap:5px;color:var(--ink2)}'
+ '.dm .dm-key i{display:inline-block;width:8px;height:8px;border:0;border-radius:50%}'
+ '.dm .dm-key{max-width:none;pointer-events:auto;justify-content:flex-end}'
+ '.dm .dm-mapc{min-height:0;height:380px;border-radius:16px;box-shadow:inset 0 0 0 1px rgba(0,0,0,.2)}'
+ '.dm .dm-map{position:absolute;inset:0}'
+ '.dm .dm-hint{display:none}.dm .dm-hint.on{display:block;top:12px;left:12px;right:auto;bottom:auto;max-width:300px}'
+ '.dm.nomap .dm-mapcard{display:none}'
// the board stacks on a narrow screen
+ '@media (max-width:1100px){.dm-sheet{grid-template-columns:1fr}.dm-band{padding-bottom:120px}}'
+ '@media (max-width:760px){.dm-wait.solo{grid-template-columns:1fr}.dm-give{justify-content:flex-start}.dm-title h1{font-size:30px}}';

function buildRoot(){
  var st = document.createElement('style'); st.textContent = CSS + SKIN; document.head.appendChild(st);
  var r = document.createElement('div');
  r.className = 'dm';
  r.innerHTML = '<header class="dm-band"><div class="dm-top"></div><div class="dm-panel" data-tour="dispatch-summary"></div></header>'
    + '<div class="dm-sheet"><div class="dm-colL"><div class="dm-card dm-haulc"></div><section class="dm-card dm-s1"></section><div class="dm-notes"></div><div class="dm-needbox"></div></div>'
    + '<div class="dm-colR"><section class="dm-card dm-mapcard"><div class="dm-mh2"><b>Today on the map</b><div class="dm-key"></div></div>'
    + '<section class="dm-mapc"><div class="dm-map"></div><div class="dm-hint"></div><div class="dm-play" hidden></div></section></section>'
    + '<div class="dm-sh dm-sh3"><span class="dm-step">3</span><div><h2>Each driver&rsquo;s day</h2><p>In driving order, dump and yard trips included. Click a name to show only that run on the map.</p></div></div>'
    + '<div class="dm-board" data-tour="dispatch-lanes"></div></div></div><canvas class="dm-fx" aria-hidden="true"></canvas>';
  r.addEventListener('click', onClick);
  r.addEventListener('keydown', function(e){
    if(e.key === 'Escape' && S.menu){ closeMenu(); return; }
    var el = e.target.closest && e.target.closest('.dm-stop[data-job]');
    if(el && e.target === el && (e.key === 'Enter' || e.key === ' ')){ e.preventDefault(); openMenu(el.dataset.job, el); }
  });
  // Hovering a card lights its pin on the map, and the other way round.
  r.addEventListener('mouseover', function(e){
    if(!e.target.closest) return;
    var el = e.target.closest('[data-job]'); hot(el ? el.dataset.job : null);
    var ln = S.drag ? null : e.target.closest('.dm-lane[data-drop]');
    lightRun(ln ? (ln.dataset.drop || ln.dataset.focus || null) : null);
  });
  r.addEventListener('mouseleave', function(){ lightRun(null); });
  // Dragging a card (or a whole group) onto a driver's column, or back onto "Needs a
  // driver", is the same move as the menu. While it is dragged every column shows its
  // day before and after.
  r.addEventListener('dragstart', startDrag);
  r.addEventListener('dragend', endDrag);
  r.addEventListener('dragover', function(e){
    var t = e.target.closest && e.target.closest('[data-drop]');
    if(!t || !S.drag) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    r.querySelectorAll('.dm-over').forEach(function(x){ if(x !== t) x.classList.remove('dm-over'); });
    t.classList.add('dm-over');
  });
  r.addEventListener('dragleave', function(e){
    var t = e.target.closest && e.target.closest('[data-drop]');
    if(t && !t.contains(e.relatedTarget)) t.classList.remove('dm-over');
  });
  r.addEventListener('drop', function(e){
    var t = e.target.closest && e.target.closest('[data-drop]');
    var id = e.dataTransfer.getData('text/plain');
    endDrag();
    if(!t || !id) return;
    e.preventDefault();
    give(id, t.dataset.drop, true);
  });
  window.addEventListener('resize', kick);
  window.addEventListener('scroll', kick, {passive: true});
  document.addEventListener('mousedown', function(e){ if(S.menu && !e.target.closest('.dm-menu')) closeMenu(); });
  S.root = r;
}
// A card, a group or a map pin picked up to drag onto a driver's column.
function startDrag(e){
  var el = e.target.closest && e.target.closest('[data-job],[data-unit]');
  if(!el || S.drag) return;
  var j = find(el.dataset.job || el.dataset.unit);
  if(!j) return;
  closeMenu();
  e.dataTransfer.setData('text/plain', String(j.id));
  e.dataTransfer.effectAllowed = 'move';
  dragPreview(j, el);
}
function hot(id){
  if(S.hot === id) return;
  S.hot = id;
  S.root.querySelectorAll('.hot').forEach(function(x){ x.classList.remove('hot'); });
  if(id) S.root.querySelectorAll('[data-job="' + id + '"]').forEach(function(x){ x.classList.add('hot'); });
}
function dragPreview(j, el){
  var opts = dispatchMoveOptions(j, dispatchMovePartner(j)), from = curOf(j);
  S.drag = {id: j.id};
  el.classList.add('dragging');
  S.root.classList.add('dragging');
  S.root.querySelectorAll('[data-pv]').forEach(function(pv){
    var id = pv.dataset.pv, o = null, h;
    if(!id) h = from ? 'Back to &ldquo;Needs a driver&rdquo;' : 'Waiting here now';
    else {
      o = opts.find(function(x){ return x.id === id; });
      h = !o ? '' : o.has ? 'Has it now &middot; <b>' + dispatchFmtTotal(o.after.mins) + '</b>'
        : dispatchFmtTotal(o.before.mins) + ' &rarr; <b class="' + (o.after.mins > DAY_MINS ? 'bad' : '') + '">' + dispatchFmtTotal(o.after.mins) + '</b>'
          + (o.big ? '<em>&#9888; ' + DISPATCH_BIG_TRUCK_DRIVER + ' only: a loaded 4 or 7 yd needs his truck</em>' : o.missMore ? '<em>&#9888; Would miss a promised time</em>' : '');
    }
    pv.innerHTML = h;
    pv.classList.toggle('warn', !!(o && !o.has && (o.big || o.missMore)));
  });
}
function endDrag(){
  if(!S.root) return;
  S.drag = null;
  S.root.classList.remove('dragging');
  S.root.querySelectorAll('.dragging,.dm-over').forEach(function(x){ x.classList.remove('dragging', 'dm-over'); });
}

function drawTop(){
  var d = dayLabel(), full = new Date(S.ctx.date + 'T00:00:00').toLocaleDateString('en-CA', {weekday: 'long', month: 'long', day: 'numeric'});
  S.root.querySelector('.dm-top').innerHTML = '<div><div class="dm-eyebrow"><i></i>Dispatch</div>'
    + '<div class="dm-title"><button class="dm-nav" onclick="dispatchShiftDate(-1)" title="Previous day" aria-label="Previous day">&lsaquo;</button><h1>' + full + '</h1>'
    + '<button class="dm-nav" onclick="dispatchShiftDate(1)" title="Next day" aria-label="Next day">&rsaquo;</button>'
    + (d.rel ? '<span class="dm-rel">' + d.rel + '</span>' : '')
    + (d.today ? '' : '<button class="dm-ghost" onclick="_dispatchDate=null;renderDispatch()">Back to today</button>') + '</div></div>'
    + '<span class="dm-top-r">'
    + '<button class="dm-ghost" data-mapt title="' + (S.mapOpen ? 'Fold the map away' : 'Show the map again') + '">' + (S.mapOpen ? 'Hide the map' : 'Show the map') + '</button>'
    + '<button class="dm-ghost" onclick="dispatchUndoLastChange()" title="Puts back the last driver change YOU made on this day. It shows what it will undo first."><b>&#8630;</b> Undo</button>'
    + '<button class="dm-ghost' + (S.help ? ' on' : '') + '" data-help data-tour="dispatch-combo-info" title="What the words and colours mean, and how the times are worked out">How it works</button>'
    + '</span>';
}
// What to do next, in plain words: the one line Haul says.
function folderCount(){
  var filed = 0, total = 0;
  S.ctx.laneIds.forEach(function(id){ (S.ctx.byLane[id] || []).forEach(function(j){ total++; if(dispatchFolderState(j, id).state === 'filed') filed++; }); });
  return {filed: filed, total: total};
}
function haulSays(){
  var c = S.ctx, d = dayLabel(), un = c.unassigned.length, todo = S.todo.items.filter(function(i){ return i.lvl !== 'info'; }).length;
  if(!c.jobs.length) return 'No bin stops on ' + escHtml(d.long) + '. Use the arrows to look at another day.';
  if(!c.laneIds.length) return 'Who is driving? Switch them on under <b>Who&rsquo;s driving</b>, just below.';
  if(c.planning) return 'Here is an even day. Click a plan to compare, then press <b class="o">Use Plan ' + _dispatchPreview.chosen + '</b>. Nothing saves until you do.';
  if(un) return '<b class="o">' + plural(un, 'stop') + ' ' + (un === 1 ? 'needs' : 'need') + ' a driver.</b> Press a driver&rsquo;s name next to each stop to give it to them.';
  if(todo) return 'Every stop has a driver. I found <b class="o">' + plural(todo, 'thing') + '</b> worth a look in <b>Things to check</b>. Each has a one-click fix.';
  var f = folderCount();
  if(f.filed < f.total) return 'The day looks good. Tick each stop as its printed sheet goes in the driver&rsquo;s folder: <b>' + f.filed + ' of ' + f.total + '</b> so far.';
  return 'All set for ' + escHtml(d.long) + '! Every stop has a driver and every sheet is in its folder.<button type="button" data-playday>&#9654; Play the day</button>';
}
function workRow(){
  var c = S.ctx, h = '<div class="dm-work" data-tour="dispatch-working">';
  if(!crewMembers.length) return h + '<em>No crew members yet.</em></div>';
  crewMembers.forEach(function(m){
    var on = c.laneIds.indexOf(m.id) >= 0, busy = (c.byLane[m.id] || []).length;
    var cst = (typeof crewStatusForDate === 'function') ? crewStatusForDate(m.id, c.date) : {state: 'free', label: ''};
    var tip = busy ? escHtml(m.name) + ' has stops this day, so stays on. Move the stops first.' : (cst.state !== 'free' ? escHtml(cst.label || '') : 'Click to switch ' + escHtml(m.name) + (on ? ' off' : ' on') + ' for this day');
    h += '<button class="' + (on ? 'on' : '') + '" data-work="' + m.id + '" style="--c:' + colOf(m) + '" title="' + tip + '" aria-pressed="' + on + '"><span class="dm-av">' + escHtml(m.name.charAt(0)) + '</span>' + escHtml(m.name)
      + (cst.state === 'off' ? ' <small>off</small>' : cst.state === 'partial' ? ' <small>part day</small>' : '') + '<span class="dm-ck">' + (on ? '&#10003;' : '+') + '</span></button>';
  });
  return h + '</div>';
}
// Every working driver's day side by side; a row shows only that driver's run on the map.

// The day at a glance, and the one main action.
function drawPanel(){
  var c = S.ctx, n = c.jobs.length, drops = c.jobs.filter(function(j){ return !j._isPickup; }).length, un = c.unassigned.length;
  var ends = c.laneIds.map(function(id){ return S.sims[id] ? S.sims[id].endMins : null; }).filter(function(x){ return x != null; });
  var h = '<div class="dm-stat ' + (un ? 'hot' : n ? 'ok' : '') + '"><b>' + (n && !un ? '&#10003;' : un) + '</b><span>' + (un ? 'need a driver' : n ? 'all have a driver' : 'no stops') + '</span></div>'
    + '<div class="dm-stat" title="' + plural(drops, 'drop') + ', ' + plural(n - drops, 'pickup') + '"><b>' + n + '</b><span>' + plural(drops, 'drop') + ' &middot; ' + plural(n - drops, 'pickup') + '</span></div>'
    + '<div class="dm-stat"><b>' + c.laneIds.length + '</b><span>' + (c.laneIds.length === 1 ? 'driver on' : 'drivers on') + '</span></div>'
    + '<div class="dm-stat"><b>' + (ends.length ? dispatchFmtClock(Math.max.apply(null, ends)).replace(/[ap]m$/, '') : '&ndash;') + '</b><span>last truck home</span></div>';
  var tip = 'Gives every stop a driver: stops that go together stay on one truck, only ' + DISPATCH_BIG_TRUCK_DRIVER + ' gets a loaded 4 or 7 yd pickup, and the hours are shared out evenly. It shows the plan first; nothing saves until you press Use.';
  if(c.planning) h += '<button class="dm-go calm" disabled>A plan is on screen<small>Use it or cancel it, just below</small></button>';
  else if(n && c.laneIds.length) h += '<button class="dm-go' + (un ? '' : ' calm') + '" data-tour="dispatch-fill" onclick="dispatchMakePlans()" title="' + tip + '"><span>' + (un ? 'Assign drivers for me' : 'Even out the day for me')
    + '<small>You&rsquo;ll see the plan first. Nothing changes until you press Use.</small></span><span class="arr">&rarr;</span></button>';
  S.root.querySelector('.dm-panel').innerHTML = h;
  // Haul, and step 1
  S.root.querySelector('.dm-haulc').innerHTML = '<span class="dm-gslot" data-guy="' + GUIDE + '">' + mascotHTML('wheel', 76) + '</span>'
    + '<div class="dm-say2" aria-live="polite"><div class="who">Haul</div><p>' + haulSays() + '</p>'
    + (un && !c.planning && c.laneIds.length ? '<small>The green one is the best fit. Click a stop for more choices, and Undo takes back your last move.</small>' : '') + '</div>';
  var on = c.laneIds.length;
  S.root.querySelector('.dm-s1').innerHTML = '<div class="dm-sh"><span class="dm-step' + (on ? ' done' : ' todo') + '">1</span><div><h2>Who&rsquo;s driving today?</h2><p>Tap a name to switch them on or off for this day.</p></div></div>' + workRow();
}
function helpCard(){
  return '<div class="dm-note dm-help"><h4>How this page works</h4><div class="dm-hgrid">'
    + '<div><h5>Give out a stop</h5>Press a driver&rsquo;s name next to a stop that needs one. Each name shows that driver&rsquo;s day before &rarr; after, and the green one is the best fit. Click a stop (in the list or on the map) for more: move only one stop of a group, stack two 14s, take it off a driver. You can also drag a stop onto a driver&rsquo;s day.</div>'
    + '<div><h5>Assign drivers for me</h5>Gives every waiting stop to whoever is driving (switch people on or off under <i>Who&rsquo;s driving today</i>), keeping stops that go together on one truck and the hours even. It shows the plan first; nothing saves until you press Use. <i>Undo</i> puts back the last driver change you made.</div>'
    + '<div><h5>Times</h5>A truck carries one bin. After a pickup it goes to the <i>dump</i>; the empty bin then goes straight to the next drop if it is the same size, or back to the <i>yard</i>. Those trips sit between the cards. Pickups wait until 10 AM, except in towns ' + DISPATCH_FAR_TOWN_MINS + '+ minutes out. Leave by / back by come from the promised times.</div>'
    + '<div><h5>Stops that go together</h5>They sit clipped together and move as one. <b>Two bins, one trip</b>: two 14 yd drops near each other in a far-ish town go out on one truck, one bin inside the other (only 14s nest). One yard stop loads both. <i>Unstack</i> sends them out separately; a 14 yd drop&rsquo;s menu can stack it with another by hand. <b>Pair</b>: a drop and a pickup close together, one truck. <b>Swap-out</b>: drop and pickup at the same address. A stop&rsquo;s menu has <i>Move only this stop</i>.</div>'
    + '<div><h5>Words on a stop</h5>' + legHtml({_isPickup: false}) + legHtml({_isPickup: true}) + ' and the bin size. <span class="dm-t appt">There by 9:00am</span> = the time promised to the customer. <span class="dm-t warn">' + DISPATCH_BIG_TRUCK_DRIVER + ' only</span> = a loaded 4 or 7 yd needs his truck. <i>Pickup before 10 (far town)</i> is allowed out there. <i>Time is a guess</i> = the town is not in the drive-time list. <span class="dm-t plan">Plan: from Neil</span> = the plan on screen moves it.</div>'
    + '<div><h5>The strip under each name</h5>The driver&rsquo;s day on a clock: the bar runs from leaving the yard to getting back, a dot is a stop, a flag is a promised time (red when it would be missed), the dashed orange line is 10 AM, and the striped end is past 8 hours. <b>Things to check</b> lists anything that looks wrong, each with a fix button that says what it changes.</div>'
    + '<div><h5>Folder and map</h5>Tick a stop once its printed sheet is in that driver&rsquo;s folder; it turns orange if the stop moves to someone else. On the map: number = bin size, colour = driver, round = drop, square = pickup, dashed = needs a driver, K = ' + DISPATCH_BIG_TRUCK_DRIVER + ' only. Point at a driver&rsquo;s column to light up their run; click their name to keep it that way. Pins can be dragged onto a driver too. <i>Play the day</i> runs every truck on one clock; drag along its bar to see any moment.</div>'
    + '</div></div>';
}
// ─── Things to check: each problem in plain words, with a one-click fix ───
// How moving a stop (with the stops that go with it) changes the two drivers' days:
// {to, from, fb, fa, tb, ta, saved, missMore, missLess, big, longB, longA}. fb/fa: the
// driver it leaves, before and after (null for a waiting stop); tb/ta: the one it goes
// to; longB/longA: the longest day of anyone working, before and after.
function moveEffect(j, to){
  var moving = [j].concat(dispatchMovePartner(j) || []), from = curOf(j);
  function lane(id){ return (S.ctx.byLane[id] || []).slice(); }
  var fb = from ? dispatchLoadOf(from, lane(from)) : null;
  var fa = from ? dispatchLoadOf(from, lane(from).filter(function(x){ return moving.indexOf(x) < 0; })) : null;
  var tb = dispatchLoadOf(to, lane(to)), ta = dispatchLoadOf(to, lane(to).concat(moving));
  var longB = 0, longA = 0;
  S.ctx.laneIds.forEach(function(id){
    var m = S.sims[id] ? S.sims[id].endMins - S.sims[id].startMins : 0;
    longB = Math.max(longB, m);
    longA = Math.max(longA, id === to ? ta.mins : id === from ? fa.mins : m);
  });
  return {to: to, from: from, fb: fb, fa: fa, tb: tb, ta: ta, longB: longB, longA: longA,
          saved: (fb ? fb.mins - fa.mins : 0) + tb.mins - ta.mins,
          missMore: ta.misses + (fa ? fa.misses : 0) > tb.misses + (fb ? fb.misses : 0),
          missLess: ta.misses + (fa ? fa.misses : 0) < tb.misses + (fb ? fb.misses : 0),
          big: moving.some(dispatchNeedsBigTruck) && to !== dispatchBigTruckDriverId()};
}
// The driver a stop is best moved to: fewer missed times when `fewerMisses`, else a
// shorter longest day than `than` minutes. Null when no driver does better.
function bestMove(j, fewerMisses, than){
  var best = null;
  S.ctx.laneIds.forEach(function(id){
    if(id === curOf(j)) return;
    var e = moveEffect(j, id);
    if(e.big || e.missMore) return;
    if(fewerMisses ? !e.missLess : e.longA >= than) return;
    if(!best || e.longA < best.longA) best = e;
  });
  return best;
}
// What a fix costs, in words: the driver's day before and after, the driving saved,
// and a warning when it makes the longest day of the lot longer.
function effTxt(e){
  var h = escHtml(nameOf(e.to)) + ' ' + dispatchFmtTotal(e.tb.mins) + ' &rarr; ' + dispatchFmtTotal(e.ta.mins);
  if(e.from && e.saved > 2) h += ' &middot; saves ' + dispatchFmtTotal(e.saved) + ' of driving';
  else if(e.from && e.saved < -2) h += ' &middot; ' + dispatchFmtTotal(-e.saved) + ' more driving';
  if(e.longA > e.longB + 2) h += '<em> &middot; &#9888; longest day ' + dispatchFmtTotal(e.longB) + ' &rarr; ' + dispatchFmtTotal(e.longA) + '</em>';
  return h;
}
function fixBtn(j, e){
  var from = curOf(j), w = j.city ? escHtml(j.city) + ' ' + (j._isPickup ? 'pickup' : 'drop') : (j._isPickup ? 'pickup' : 'drop') + ' at ' + addrOf(j);
  return '<button type="button" class="dm-fix" data-fix="' + j.id + '|' + e.to + '">Give ' + (from ? escHtml(nameOf(from)) + '&rsquo;s ' : 'the ') + w + ' to ' + escHtml(nameOf(e.to)) + '<small>' + effTxt(e) + '</small></button>';
}
function buildTodo(){
  var c = S.ctx, items = [], covered = {}, offered = {}, bigId = dispatchBigTruckDriverId(), bigOn = c.laneIds.indexOf(bigId) >= 0;
  if(c.planning) return {items: items};
  // The same move offered twice says so instead of showing a second button.
  function add(lvl, title, sub, fix){
    var k = /data-fix="([^"]+)"/.exec(fix || '');
    if(k && offered[k[1]]){ sub += ' The fix above sorts this out too.'; fix = ''; }
    if(k) offered[k[1]] = true;
    items.push({lvl: lvl, title: title, sub: sub, fix: fix || ''});
  }
  var bigOnBtn = '<button type="button" class="dm-fix" data-work="' + bigId + '">Switch ' + DISPATCH_BIG_TRUCK_DRIVER + ' on for this day</button>';
  // promised times the day as planned will miss
  c.laneIds.forEach(function(id){
    var sim = S.sims[id]; if(!sim) return;
    sim.steps.forEach(function(s){
      var ap = dispatchApptOf(s.job);
      if(ap == null || s.arrive <= ap + 5) return;
      var e = bestMove(s.job, true);
      add('bad', escHtml(nameOf(id)) + ' would be late at ' + addrOf(s.job) + ', ' + escHtml(s.job.city || ''),
        'Promised ' + (s.job._isPickup ? 'pickup by ' : 'there by ') + dispatchFmtClock(ap) + ', but the run gets there at ' + dispatchFmtClock(s.arrive) + '.', e ? fixBtn(s.job, e) : '');
    });
  });
  // loaded 4 and 7 yd bins on a truck that cannot lift them, or waiting while Kevin is off
  c.jobs.forEach(function(j){
    if(!dispatchNeedsBigTruck(j)) return;
    var own = curOf(j);
    if(own && own !== bigId) add('bad', 'Only ' + DISPATCH_BIG_TRUCK_DRIVER + '&rsquo;s truck can pick up the loaded ' + sizeN(j) + ' yd at ' + addrOf(j),
      'It is on ' + escHtml(nameOf(own)) + ' now.', bigOn ? fixBtn(j, moveEffect(j, bigId)) : bigOnBtn);
    else if(!own && bigId && !bigOn) add('warn', 'Only ' + DISPATCH_BIG_TRUCK_DRIVER + ' can pick up the ' + sizeN(j) + ' yd at ' + addrOf(j) + ', and he is not on',
      'Nobody else&rsquo;s truck can lift a loaded 4 or 7 yd.', bigOnBtn);
  });
  // a far town two trucks go to: of every way to move one of its stops onto another
  // truck going there, the one that leaves the shortest longest day
  dispatchSplitTowns(c.byLane).forEach(function(s){
    var best = null;
    c.jobs.forEach(function(j){
      if(townOf(j) !== s.town || !curOf(j)) return;
      covered[j._unitIds.join()] = true;
      s.ids.forEach(function(to){
        if(to === curOf(j)) return;
        var e = moveEffect(j, to);
        if(e.big || e.missMore) return;
        if(!best || e.longA < best.e.longA) best = {j: j, e: e};
      });
    });
    add('warn', escHtml(dispatchSplitText(s)), 'One truck can usually do a far town&rsquo;s stops in one trip.', best ? fixBtn(best.j, best.e) : '');
  });
  // stops that belong together (two 14s on one trip, a pair, a swap-out) on different trucks
  var seen = {};
  c.jobs.forEach(function(j){
    var key = j._unitIds.join();
    if(j._unitIds.length < 2 || seen[key] || covered[key]) return;
    seen[key] = true;
    var ms = dispatchUnitOf(j), owners = ms.map(curOf), got = owners.filter(Boolean);
    if(!got.length || owners.every(function(o){ return o === owners[0]; })) return;
    var tally = {}; got.forEach(function(o){ tally[o] = (tally[o] || 0) + 1; });
    var keep = got[0]; Object.keys(tally).forEach(function(o){ if(tally[o] > tally[keep]) keep = o; });
    var stray = ms.find(function(m){ return curOf(m) !== keep; }), waiting = !curOf(stray), kw = escHtml(nameOf(keep));
    var k0 = String(ms[0]._kind), stack = k0.indexOf('stack') === 0, swap = k0.indexOf('swap') === 0;
    var t = stack ? (waiting ? 'The other 14 yd for ' + escHtml(ms[0].city || '') + ' has no driver yet' : 'The two 14 yd bins for ' + escHtml(ms[0].city || '') + ' go out on two trips')
          : swap ? (waiting ? 'Half of the swap-out at ' + addrOf(ms[0]) + ' has no driver yet' : 'The swap-out at ' + addrOf(ms[0]) + ' is split across two trucks')
          : waiting ? 'The ' + (stray._isPickup ? 'pickup' : 'drop') + ' at ' + addrOf(stray) + ' goes with ' + kw + '&rsquo;s ' + (stray._isPickup ? 'drop' : 'pickup') + ' nearby'
          : 'The drop and pickup near ' + escHtml(ms[0].city || '') + ' are on different trucks';
    var sub = stack ? 'Only 14s nest: one rides inside the other, so one trip takes both.' : swap ? 'It is one visit: new bin down, full one up.' : 'One truck can drop the new bin and pick up the full one nearby.';
    add('warn', t, sub, fixBtn(stray, moveEffect(stray, keep)));
  });
  // days over 8 hours
  c.laneIds.forEach(function(id){
    var sim = S.sims[id]; if(!sim) return;
    var span = Math.round(sim.endMins - sim.startMins), best = null;
    if(span <= DAY_MINS) return;
    (c.byLane[id] || []).forEach(function(j){ var e = bestMove(j, false, span); if(e && (!best || e.longA < best.e.longA)) best = {j: j, e: e}; });
    add('warn', escHtml(nameOf(id)) + '&rsquo;s day is ' + dispatchFmtTotal(span) + ', over 8 hours', best ? 'Moving one stop evens it out.' : 'No single move makes it shorter.', best ? fixBtn(best.j, best.e) : '');
  });
  // two promised times at the same minute on one run
  c.laneIds.forEach(function(id){
    var sim = S.sims[id]; if(!sim) return;
    sim.warnings.filter(function(w){ return w.indexOf('Two promised') === 0; }).forEach(function(w){ add('warn', escHtml(nameOf(id)) + ': ' + escHtml(w), 'One truck cannot be in two places at once.'); });
  });
  c.jobs.filter(function(j){ return j._cityUnknown; }).forEach(function(j){
    add('info', 'Time is a guess for ' + addrOf(j) + ' (' + escHtml(j.city || 'no town') + ')', 'The town is not in the drive-time list, so the drive counts as 20 minutes.');
  });
  return {items: items};
}
function todoHtml(){
  var it = S.todo.items;
  if(!it.length) return '';
  return '<section class="dm-todo"><h4>Things to check <span class="n">' + it.length + '</span><small>Each has a fix. Nothing changes until you click it.</small></h4><div class="dm-tlist">'
    + it.map(function(i){ return '<div class="dm-ti ' + i.lvl + '"><span><b>' + i.title + '</b><small>' + i.sub + '</small></span>' + i.fix + '</div>'; }).join('')
    + '</div></section>';
}
function drawNotes(){
  var c = S.ctx, h = '';
  if(c.planning) h += dispatchPreviewBannerHtml();
  if(S.help) h += helpCard();
  if(!c.planning) h += todoHtml() + dispatchMismatchBannerHtml();
  var el = S.root.querySelector('.dm-notes');
  el.innerHTML = h; el.hidden = !h;
}

// ─── the board: "Needs a driver", then a column per working driver ───
function partnerTag(j){
  if(!j._partnerId) return '';
  var k = String(j._kind), p = find(j._partnerId), where = p ? addrOf(p) : '';
  var po = p ? curOf(p) : '', note = p && po !== curOf(j) ? ' &middot; ' + (po ? 'on ' + escHtml(nameOf(po)) : 'needs a driver') : '';
  if(k.indexOf('swap') === 0) return '<span class="dm-t swap" title="Pickup and drop at the same address: one visit">Swap-out with the ' + (j._isPickup ? 'drop' : 'pickup') + note + '</span>';
  if(k.indexOf('stack') === 0){
    var third = j._unitIds.length === 3 ? find(j._unitIds[2]) : null;
    return '<span class="dm-t stack" title="Two 14 yd drops on one trip: one bin rides inside the other">Two bins, one trip (with ' + where + ')' + (third ? ', then pickup at ' + addrOf(third) : '') + note + '</span>';
  }
  if(j._unitIds.length === 3) return '<span class="dm-t pair" title="After the two-bin trip the truck is empty, so it picks this one up">Pickup after the two-bin trip (' + addrOf(find(j._unitIds[0])) + ', ' + addrOf(find(j._unitIds[1])) + ')' + note + '</span>';
  return '<span class="dm-t pair" title="A drop and a pickup close together: one truck drops the new bin, then picks up the full one">Pair: ' + (j._isPickup ? 'drop' : 'pickup') + ' at ' + where + note + '</span>';
}
// The tags on a stop: what a person needs to know, in words. A stop drawn inside its
// group leaves out the partner tag; the group says it.
function stopTags(j, step, crewId, solo){
  var out = '', real = (j._isPickup ? j.pickupCrewId : j.dropoffCrewId) || '';
  if(crewId !== real){
    var was = dispatchCrewById(real);
    out += '<span class="dm-t plan" title="The plan on screen moves it here. Nothing is saved until Use Plan.">' + (was ? 'Plan: from ' + escHtml(was.name) : 'Plan: was waiting for a driver') + '</span>';
  }
  var ap = dispatchApptOf(j);
  if(ap != null) out += '<span class="dm-t appt" title="The customer was promised this time">' + (j._isPickup ? 'Pick up by ' : 'There by ') + dispatchFmtClock(ap) + '</span>';
  if(solo) out += partnerTag(j);
  if(step && step.earlyPickup) out += '<span class="dm-t warn" title="Pickups wait for 10 AM, except in towns ' + DISPATCH_FAR_TOWN_MINS + '+ minutes out">Pickup before 10 (far town)</span>';
  if(dispatchNeedsBigTruck(j)) out += '<span class="dm-t warn" title="A loaded ' + binSizeLabel(j.binSize) + ' needs the big truck">' + (bigWarn(j, crewId) ? '&#9888; ' : '') + DISPATCH_BIG_TRUCK_DRIVER + ' only</span>';
  if(j._cityUnknown) out += '<span class="dm-t guess" title="The town is not in the drive-time list, so the drive is a 20 minute guess">Time is a guess</span>';
  return out;
}
function stopCard(j, step, crewId, solo){
  var tags = stopTags(j, step, crewId, solo), fold = crewId ? dispatchFolderBtnHtml(j, crewId) : '';
  var moved = crewId !== ((j._isPickup ? j.pickupCrewId : j.dropoffCrewId) || '');
  return '<div class="dm-stop' + (String(j.id) === String(S.newRow) ? ' new' : '') + (moved && S.ctx.planning ? ' plan' : '') + '" data-job="' + j.id + '" draggable="true" role="button" tabindex="0"'
    + ' title="' + escHtml((j.name || '—') + ' · ' + (j.address || '') + ', ' + (j.city || '') + ' · #' + j.id) + '. Click to give it to a driver, or drag it onto one.">'
    + sizeHtml(j) + '<div class="dm-sb"><div class="dm-sr1">' + (step ? '<span class="dm-time">' + dispatchFmtClock(step.arrive) + '</span>' : '') + legHtml(j)
    + '<span class="dm-ctown">' + escHtml(j.city || '—') + '</span></div><div class="dm-addr">' + addrOf(j) + '</div></div>'
    + (tags || fold ? '<div class="dm-tags">' + tags + fold + '</div>' : '') + '</div>';
}
function tripRows(trips){
  return trips.map(function(tr){
    var yard = tr.place === 'yard' || tr.place === 'carr';
    return '<div class="dm-trip"><i class="' + (yard ? 'yard' : 'dump') + '">' + (tr.place === 'carr' ? 'CARR' : yard ? 'YARD' : 'DUMP') + '</i><span class="t">' + dispatchFmtClock(tr.arrive) + '</span><span>' + dispatchTripText(tr).replace(/^(Dump|Yard|CARR): (.)/, function(m, w, c){ return c.toUpperCase(); }) + ' &middot; ' + dispatchFmtTotal(tr.leave - tr.arrive) + '</span></div>';
  }).join('');
}
// Stops that travel together, clipped into one group you drag as one.
// items: [{job, step, trips}] in driving order; trips are the ones between two members.
function unitHtml(items, crewId){
  var js = items.map(function(x){ return x.job; });
  var stk = js.filter(function(j){ return String(j._kind).indexOf('stack') === 0; });
  var kind = js.some(function(j){ return String(j._kind).indexOf('swap') === 0; }) ? 'swap' : stk.length === 2 ? 'stack' : 'pair';
  var head;
  if(kind === 'stack'){
    var key = stk[0].id + '|' + stk[1].id, hand = dispatchStackOverride(stk[0].id, stk[1].id);
    head = NEST_SVG + '<span>Two bins, one trip<small>Both 14 yd bins ride out together, one inside the other' + (js.length === 3 ? ', then the pickup nearby' : '') + (hand === true ? '. Stacked by hand.' : '') + '</small></span>'
      + (S.ctx.planning ? '' : '<span class="dm-ulink"><button class="dm-ubtn" data-stack="' + key + '|0" title="Send these two out on separate trips">Unstack</button>'
      + (hand === true ? '<button class="dm-ubtn lnk" data-stack="' + key + '|" title="Forget the hand setting; the page decides again">Let the page decide</button>' : '') + '</span>');
  } else if(kind === 'swap'){
    head = '<span class="dm-uicon">&#8645;</span><span>Swap-out<small>Same address, one visit: the new bin goes down, the full one comes away</small></span>';
  } else {
    head = '<span class="dm-uicon">&#8644;</span><span>Pair<small>One truck drops the new bin, then picks up the full one nearby</small></span>';
  }
  var h = '<div class="dm-unit ' + kind + '" data-unit="' + js[0].id + '" draggable="true" title="These stops move together. Drag the group, or click a stop for its menu."><div class="dm-uh">' + head + '</div>';
  items.forEach(function(x, i){
    if(i) h += tripRows(x.trips);
    h += stopCard(x.job, x.step, crewId, false);
  });
  return h + '</div>';
}
function unitKey(j){ return j._unitIds && j._unitIds.length > 1 ? j._unitIds.join('|') : ''; }
// The buttons beside a waiting stop (or group): one per driver, each with that driver's
// day before -> after; the shortest fair day is the "Best fit".
function giveRow(j, n){
  var opts = dispatchMoveOptions(j, dispatchMovePartner(j)), best = null;
  if(!opts.length) return '';
  opts.forEach(function(o){ if(!o.big && !o.missMore && (!best || o.after.mins < best.after.mins)) best = o; });
  var h = '<div class="dm-give"><small>' + (n > 1 ? 'Give all ' + n + ' to' : 'Give to') + '</small><div>';
  opts.forEach(function(o){
    var c = dispatchCrewById(o.id), over = o.after.mins > DAY_MINS;
    var sub = o.big ? 'can&rsquo;t lift it' : dispatchFmtTotal(o.before.mins) + ' &rarr; ' + dispatchFmtTotal(o.after.mins);
    var tip = o.big ? 'Only ' + DISPATCH_BIG_TRUCK_DRIVER + '&rsquo;s truck can pick up a loaded 4 or 7 yd'
      : escHtml(c.name) + '&rsquo;s day goes from ' + dispatchFmtTotal(o.before.mins) + ' to ' + dispatchFmtTotal(o.after.mins) + (o.missMore ? '. It would miss a promised time.' : over ? '. That is over 8 hours.' : '');
    h += '<button type="button" class="dm-gv' + (o === best ? ' best' : '') + (o.missMore || over ? ' warn' : '') + '" style="--c:' + colOf(c) + '" title="' + tip + '"'
      + (o.big ? ' disabled' : ' data-gv="' + j.id + '|' + o.id + '"') + '><span class="dm-av">' + escHtml(c.name.charAt(0)) + '</span><span><b>' + escHtml(c.name) + '</b><em>' + sub + (o.missMore && !o.big ? ' &middot; late' : '') + '</em></span></button>';
  });
  return h + '</div></div>';
}
function needLane(){
  var c = S.ctx, un = c.unassigned;
  var h = '<section class="dm-lane need' + (un.length ? '' : ' ok') + '" data-drop="" data-tour="dispatch-unassigned">';
  if(!c.jobs.length) return h + '<div class="dm-nh ok"><div class="dm-sh"><span class="dm-step done">2</span><div><h2>No bin stops on this day</h2><p>Pick another day with the arrows at the top.</p></div></div></div></section>';
  if(!un.length) return h + '<div class="dm-nh ok"><div class="dm-sh"><span class="dm-step done">2</span><div><h2>Every stop has a driver</h2><p>To take a stop off a driver, click it, or drag it here.</p></div><span class="dm-nguy">' + mascotHTML('sticker', 54) + '</span></div><div class="dm-pv" data-pv=""></div></div></section>';
  var drops = un.filter(function(j){ return !j._isPickup; }).length;
  h += '<div class="dm-nh"><div class="dm-sh"><span class="dm-step todo">2</span><div><h2>' + plural(un.length, 'stop') + ' ' + (un.length === 1 ? 'needs' : 'need') + ' a driver</h2><p>The hours under each name show what that driver&rsquo;s day becomes.</p></div>'
    + '<div class="r"><span class="dm-chip">' + plural(drops, 'drop off', 'drop offs') + '</span><span class="dm-chip">' + plural(un.length - drops, 'pick up', 'pick ups') + '</span></div></div><div class="dm-pv" data-pv=""></div></div>';
  var seen = {};
  h += '<div class="dm-nstops">';
  un.forEach(function(j){
    if(seen[j.id]) return;
    var ms = j._unitIds.map(find).filter(function(x){ return x && un.indexOf(x) >= 0; });
    if(ms.indexOf(j) < 0) ms = [j];
    ms.forEach(function(x){ seen[x.id] = true; });
    h += ms.length > 1
      ? '<div class="dm-wait unitw">' + unitHtml(ms.map(function(m){ return {job: m, step: null, trips: []}; }), '') + giveRow(ms[0], ms.length) + '</div>'
      : '<div class="dm-wait solo">' + stopCard(j, null, '', true) + giveRow(j, 1) + '</div>';
  });
  return h + '</div></section>';
}
// The hour ruler every driver's strip shares: from the earliest leave (8 AM at the
// latest) to the latest finish (4 PM at the earliest), in whole hours.
function stripScale(){
  var lo = DISPATCH_NOMINAL_START, hi = DISPATCH_NOMINAL_START + DAY_MINS;
  S.ctx.laneIds.forEach(function(id){ var s = S.sims[id]; if(s){ lo = Math.min(lo, s.startMins); hi = Math.max(hi, s.endMins); } });
  return {lo: Math.floor(lo / 60) * 60, hi: Math.ceil(hi / 60) * 60};
}
function hourWord(m){ var h = Math.floor(m / 60) % 24; return (h % 12 || 12) + (h < 12 ? 'am' : 'pm'); }
// A driver's day on the shared ruler: the run from leave to back (its colour is the
// load against 8 hours), a dot per stop, a flag per promised time (red when missed),
// the 10 AM pickup line, and the time past 8 hours hatched.
function dayStrip(id){
  var sim = S.sims[id], sc = S.scale, w = sc.hi - sc.lo, t;
  function at(m){ return ((Math.min(Math.max(m, sc.lo), sc.hi) - sc.lo) / w * 100).toFixed(2) + '%'; }
  var h = '<div class="dm-strip"><div class="dm-trk">';
  for(t = sc.lo + 60; t < sc.hi; t += 60) h += '<i class="hr" style="left:' + at(t) + '"></i>';
  if(sim){
    var len = sim.endMins - sim.startMins, pct = len / DAY_MINS * 100;
    var col = pct < 60 ? '#22c55e,#16a34a' : pct < 90 ? '#fbbf24,#f97316' : '#f87171,#dc2626';
    if(sim.startMins + DAY_MINS < sc.hi) h += '<i class="over" style="left:' + at(sim.startMins + DAY_MINS) + '" title="Past an 8-hour day"></i>';
    h += '<i class="run" style="left:' + at(sim.startMins) + ';width:' + (len / w * 100).toFixed(2) + '%;background:linear-gradient(90deg,' + col + ')" title="Leaves ' + dispatchFmtClock(sim.startMins) + ', back ' + dispatchFmtClock(sim.endMins) + '"></i>';
    sim.steps.forEach(function(s){ h += '<i class="st" style="left:' + at(s.arrive) + '" title="' + dispatchFmtClock(s.arrive) + ' ' + escHtml(s.job.address || '') + '"></i>'; });
    sim.steps.forEach(function(s){
      var ap = dispatchApptOf(s.job); if(ap == null) return;
      var late = s.arrive > ap + 5;
      h += '<i class="fl' + (late ? '' : ' ok') + '" style="left:' + at(ap) + '" title="Promised ' + (s.job._isPickup ? 'pickup by ' : 'there by ') + dispatchFmtClock(ap) + (late ? ', but the run gets there at ' + dispatchFmtClock(s.arrive) : ', on time') + '"></i>';
    });
  }
  if(sc.lo < DISPATCH_PICKUP_FROM) h += '<i class="ten" style="left:' + at(DISPATCH_PICKUP_FROM) + '" title="Pickups wait until 10 AM, except in towns ' + DISPATCH_FAR_TOWN_MINS + '+ minutes out"></i>';
  h += '</div><div class="dm-ticks">';
  for(t = sc.lo + 60; t < sc.hi; t += 60) if(t % 120 === 0) h += '<span style="left:' + at(t) + '">' + hourWord(t) + '</span>';
  var p = sim ? Math.round((sim.endMins - sim.startMins) / DAY_MINS * 100) : 0;
  return h + '</div><div class="dm-slbl"><span>' + (p > 100 ? '<b class="bad">Over an 8-hour day</b>' : '') + '</span><em>&#9482; pickups from 10</em></div></div>';
}
function driverLane(id){
  var c = dispatchCrewById(id); if(!c) return '';
  var sim = S.sims[id], jobs = S.ctx.byLane[id] || [], on = S.picked === id, nm = escHtml(c.name);
  var drops = jobs.filter(function(j){ return !j._isPickup; }).length, picks = jobs.length - drops;
  var span = sim ? Math.round(sim.endMins - sim.startMins) : 0;
  // A finish time is only claimed when a promised time anchors the clock.
  var when = !sim ? 'No stops yet' : sim.anchored ? 'Leave by <b>' + dispatchFmtClock(sim.startMins) + '</b> &middot; back ~<b>' + dispatchFmtClock(sim.endMins) + '</b>' : 'No promised times, so the clock starts at 8:00am';
  var url = sim ? dispatchMapsRouteUrl(sim.ordered) : null, d = S.delta[id];
  var h = '<section class="dm-lane' + (on ? ' on' : S.picked ? ' dim' : '') + '" data-drop="' + id + '" style="--c:' + colOf(c) + '">'
    + '<div class="dm-lh" data-focus="' + id + '" title="' + (on ? 'Show every driver on the map' : 'Show only ' + nm + '&rsquo;s run on the map') + '">'
    + '<span class="dm-gslot" data-guy="' + id + '">' + mascotHTML('truck', 44) + '</span>'
    + '<div class="dm-lhtop"><div class="dm-lname"><b>' + nm + '</b><span class="dm-hrs"><b>' + (sim ? dispatchFmtTotal(span) : '&ndash;') + '</b><small>' + (sim ? Math.round(span / DAY_MINS * 100) + '% of an 8-hour day' : 'on the road') + '</small></span></div>'
    + '<div class="dm-lsub">' + plural(jobs.length, 'stop') + ' &middot; ' + plural(drops, 'drop') + ', ' + plural(picks, 'pickup') + '</div>'
    + '<div class="dm-when">' + when + '</div></div>'
    + dayStrip(id)
    + '<div class="dm-lacts">' + (sim ? '<button class="dm-pill play" data-play="' + id + '" title="Watch the truck drive the run on the map">&#9654; Play ' + nm + '&rsquo;s run</button>' : '')
    + (url ? '<a class="dm-pill gm" href="' + url + '" target="_blank" rel="noopener" title="Open these stops in order in Google Maps">Google Maps &#8599;</a>' : '');
  if(jobs.length){
    var filed = jobs.filter(function(x){ return dispatchFolderState(x, id).state === 'filed'; }).length, allIn = filed === jobs.length;
    h += '<span class="dm-pill fold' + (allIn ? ' all' : '') + '" title="The office prints a sheet for every stop and puts it in the driver&rsquo;s folder. Tick each stop once its sheet is in.">&#128193; Printed sheets in ' + nm + '&rsquo;s folder: ' + filed + ' of ' + jobs.length + (allIn ? ' &#10003;' : '') + '</span>';
  }
  if(sim && sim.misses) h += '<span class="dm-pill miss">&#9888; Misses ' + plural(sim.misses, 'promised time') + '</span>';
  h += '</div>' + (d ? '<span class="dm-delta ' + (d > 0 ? 'up' : 'down') + '">' + (d > 0 ? '+' : '&minus;') + dispatchFmtTotal(Math.abs(d)) + '</span>' : '')
    + '<div class="dm-pv" data-pv="' + id + '"></div></div>';
  if(!sim) return h + '<div class="dm-empty">Drag a stop here, or click a stop and pick ' + nm + '.</div></section>';
  h += '<div class="dm-stops">';
  var steps = sim.steps;
  for(var i = 0; i < steps.length;){
    var s = steps[i], key = unitKey(s.job), grp = [s];
    while(key && i + grp.length < steps.length && unitKey(steps[i + grp.length].job) === key) grp.push(steps[i + grp.length]);
    h += tripRows(s.trips);
    h += grp.length > 1 ? unitHtml(grp.map(function(g, k){ return {job: g.job, step: g, trips: k ? g.trips : []}; }), id) : stopCard(s.job, s, id, true);
    i += grp.length;
  }
  h += tripRows(sim.homeTrips) + '<div class="dm-trip home"><i class="yard">YARD</i><span class="t">' + dispatchFmtClock(sim.endMins) + '</span><span>Back at the yard</span></div></div>';
  if(sim.warnings.length) h += '<div class="dm-lnote">&#9888; ' + sim.warnings.join('<br>&#9888; ') + '</div>';
  return h + '</section>';
}
function drawBoard(){
  var c = S.ctx, h = '';
  S.root.querySelector('.dm-needbox').innerHTML = needLane();
  if(!c.laneIds.length) h += '<section class="dm-lane"><div class="dm-empty">Nobody is driving this day yet.<br>Switch on who is, under <b>Who&rsquo;s driving today</b>.</div></section>';
  c.laneIds.forEach(function(id){ h += driverLane(id); });
  S.root.querySelector('.dm-board').innerHTML = h;
  S.hot = null;
}
function drawHint(){
  var c = S.picked && dispatchCrewById(S.picked), hint = S.root.querySelector('.dm-hint');
  hint.classList.toggle('on', !!c);
  hint.innerHTML = c ? 'Showing <b>' + escHtml(c.name) + '&rsquo;s</b> run. Click their name again to show everyone.' : '';
  var lost = S.ctx.jobs.filter(function(j){ return !dispatchJobCoord(j); }).length;
  var key = S.ctx.laneIds.map(function(id){ var m = dispatchCrewById(id); return m ? '<span><i style="background:' + colOf(m) + '"></i>' + escHtml(m.name) + '</span>' : ''; }).join('');
  S.root.querySelector('.dm-key').innerHTML = key + '<span title="Dashed pins have no driver yet. Number = bin size; round = drop, square = pickup."><i style="background:#fff;box-shadow:inset 0 0 0 2px #f59e0b"></i>No driver</span>'
    + (lost ? '<span class="lost">' + lost + ' still being found</span>' : '');
}

// ─── the stop menu: the one way to give out a stop ───
function openMenu(jobId, anchor){
  var j = find(jobId); if(!j) return;
  S.menu = {id: j.id, solo: S.menu && String(S.menu.id) === String(j.id) ? S.menu.solo : false, anchor: anchor};
  drawMenu();
}
function closeMenu(){
  if(!S.menu) return;
  S.menu = null;
  var m = S.root && S.root.querySelector('.dm-menu');
  if(m) m.remove();
}
function menuPartner(j){ return S.menu.solo ? null : dispatchMovePartner(j); }
// On a 14 yd drop: what it is stacked with, or the other 14 yd drops it could ride out with.
function stackMenu(j){
  if(j._isPickup || sizeN(j) !== 14 || String(j._kind).indexOf('swap') === 0) return '';
  var h = '<div class="dm-ml">Two 14s on one trip</div>';
  if(S.ctx.planning) return h + '<div class="dm-mnote">Use or cancel the plan on screen first, then stack or unstack.</div>';
  if(String(j._kind).indexOf('stack') === 0){
    var p = find(j._partnerId), hand = dispatchStackOverride(j.id, p.id), key = j.id + '|' + p.id;
    return h + '<div class="dm-mstack on"><span>Rides out with <b>' + addrOf(p) + '</b>, ' + escHtml(p.city || '') + '<small>' + (hand === true ? 'Stacked by hand' : 'The page matched them: near each other, far enough out') + '</small></span>'
      + '<button data-stack="' + key + '|0">Unstack</button>' + (hand !== null ? '<button class="lnk" data-stack="' + key + '|">Let the page decide</button>' : '') + '</div>';
  }
  var me = dispatchJobCoord(j);
  var others = S.ctx.jobs.filter(function(x){ return dispatchCanStack(j, x); })
    .map(function(x){ return {x: x, km: dispatchHaversineKm(me, dispatchJobCoord(x))}; })
    .filter(function(o){ return o.km <= STACK_NEAR_KM; })
    .sort(function(a, b){ return a.km - b.km; }).slice(0, 4);
  if(!others.length) return h + '<div class="dm-mnote">No other 14 yd drop within ' + STACK_NEAR_KM + ' km on this day to stack it with.</div>';
  others.forEach(function(o){
    var x = o.x, hand = dispatchStackOverride(j.id, x.id), key = j.id + '|' + x.id;
    var mate = String(x._kind).indexOf('stack') === 0 ? find(x._partnerId) : null;
    h += '<div class="dm-mstack"><span><b>' + addrOf(x) + '</b><small>' + escHtml(x.city || '') + (isFinite(o.km) ? ' &middot; ' + Math.round(o.km) + ' km away' : '') + '</small>'
      + (mate ? '<small>Now rides with ' + addrOf(mate) + '; stacking splits that pair</small>' : '') + (hand === false ? '<small>Kept apart by hand</small>' : '') + '</span>'
      + '<button data-stack="' + key + '|1" title="Send both out on one trip, one bin inside the other">Stack together</button>'
      + (hand === false ? '<button class="lnk" data-stack="' + key + '|">Let the page decide</button>' : '') + '</div>';
  });
  return h;
}
function drawMenu(){
  var j = find(S.menu.id);
  if(!j){ closeMenu(); return; }
  var partner = menuPartner(j), all = dispatchMovePartner(j), owner = curOf(j), ownerC = dispatchCrewById(owner);
  var ap = dispatchApptOf(j);
  var h = '<div class="dm-mh">' + sizeHtml(j) + '<div><b>' + (sizeN(j) ? sizeN(j) + ' yd ' : '') + (j._isPickup ? 'pickup' : 'drop') + ' &middot; ' + addrOf(j) + '</b>'
    + '<small>' + escHtml(j.city || '—') + ' &middot; ' + escHtml(j.name || '—') + ' &middot; #' + j.id + (ap != null ? ' &middot; <b style="color:#be123c;font-size:12px">' + (j._isPickup ? 'pick up by ' : 'there by ') + dispatchFmtClock(ap) + '</b>' : '')
    + '<br>' + (ownerC ? 'On ' + escHtml(ownerC.name) : 'Needs a driver') + '</small></div></div>';
  if(all){
    var names = all.map(function(p){ return 'its ' + (p._isPickup ? 'pickup' : 'drop') + ' at ' + addrOf(p); }).join(' and ');
    h += '<div class="dm-mnote">' + (partner ? 'Moves together with ' + names + '. <button data-solo>Move only this stop</button>'
      : 'Moving only this stop. <button data-solo>Move it with ' + (all.length === 1 ? 'its ' + (all[0]._isPickup ? 'pickup' : 'drop') : 'the ' + all.length + ' stops that go with it') + '</button>') + '</div>';
  }
  h += '<div class="dm-ml">Give it to</div>';
  var opts = dispatchMoveOptions(j, partner), best = null;
  opts.forEach(function(o){ if(!o.has && !o.big && !o.missMore && (!best || o.after.mins < best.after.mins)) best = o; });
  if(!opts.length) h += '<div class="dm-mnote">Nobody is working this day. Switch on who is, under Who&rsquo;s driving today.</div>';
  opts.forEach(function(o){
    var c = dispatchCrewById(o.id);
    var warn = o.big ? DISPATCH_BIG_TRUCK_DRIVER + ' only: a loaded 4 or 7 yd needs his truck' : o.missMore ? 'Would miss a promised time' : '';
    var hours = o.has ? 'has it<b>' + dispatchFmtTotal(o.after.mins) + '</b>'
      : dispatchFmtTotal(o.before.mins) + ' &rarr;<b class="' + (o.after.mins > DAY_MINS ? 'bad' : '') + '">' + dispatchFmtTotal(o.after.mins) + '</b>';
    var over = !o.has && o.after.mins > DAY_MINS;
    function pc(m){ return Math.min(100, m / DAY_MINS * 100).toFixed(1) + '%'; }
    h += '<button class="dm-mo' + (over ? ' over' : '') + '" style="--c:' + colOf(c) + '" ' + (o.has ? 'disabled' : 'data-give="' + o.id + '"') + '><span class="av">' + escHtml(c.name.charAt(0)) + '</span>'
      + '<span class="mid"><span class="nm">' + (o.has ? '&#10003; ' : '') + escHtml(c.name) + (o === best ? '<em class="best">Shortest day</em>' : '') + '</span>'
      + '<span class="bar" title="Their day against 8 hours"><u class="' + (over ? 'over' : '') + '" style="width:' + pc(o.after.mins) + '"></u><i style="width:' + pc(o.has ? o.after.mins : o.before.mins) + '"></i></span>'
      + (warn ? '<span class="w">&#9888; ' + warn + '</span>' : over ? '<span class="w">&#9888; Over an 8-hour day</span>' : '') + '</span><span class="h">' + hours + '</span></button>';
  });
  if(ownerC) h += '<button class="dm-mo off" data-give="">&#8617; Take it off ' + escHtml(ownerC.name) + ' (back to &ldquo;Needs a driver&rdquo;)</button>';
  h += stackMenu(j);
  var url = dispatchMapsRouteUrl([j]);
  if(url) h += '<a class="dm-mlink" href="' + url + '" target="_blank" rel="noopener">Open in Google Maps &#8599;</a>';
  var m = S.root.querySelector('.dm-menu');
  if(!m){ m = document.createElement('div'); m.className = 'dm-menu'; m.setAttribute('role', 'dialog'); S.root.appendChild(m); }
  m.innerHTML = h;
  // Beside what was clicked, kept inside the board and, where it fits, on screen.
  var rr = S.root.getBoundingClientRect(), ar = S.menu.anchor.getBoundingClientRect();
  var left = Math.min(Math.max(8, ar.left - rr.left), rr.width - m.offsetWidth - 8);
  var top = ar.bottom - rr.top + 6;
  if(ar.bottom + 6 + m.offsetHeight > window.innerHeight - 8 && ar.top - m.offsetHeight - 6 > 8) top = ar.top - rr.top - m.offsetHeight - 6;
  m.style.left = left + 'px'; m.style.top = top + 'px';
  var first = m.querySelector('[data-give]');
  if(first) first.focus({preventScroll: true});
}

// ─── the map ───
var DARK = [
  {elementType: 'geometry', stylers: [{color: '#1b2420'}]},
  {elementType: 'labels.text.fill', stylers: [{color: '#9aa49f'}]},
  {elementType: 'labels.text.stroke', stylers: [{color: '#111813'}]},
  {featureType: 'administrative', elementType: 'geometry', stylers: [{visibility: 'off'}]},
  {featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{color: '#dfe6e2'}]},
  {featureType: 'landscape.natural', elementType: 'geometry', stylers: [{color: '#1d2a22'}]},
  {featureType: 'poi', stylers: [{visibility: 'off'}]},
  {featureType: 'transit', stylers: [{visibility: 'off'}]},
  {featureType: 'road', elementType: 'geometry', stylers: [{color: '#2e3833'}]},
  {featureType: 'road', elementType: 'labels.icon', stylers: [{visibility: 'off'}]},
  {featureType: 'road.arterial', elementType: 'geometry', stylers: [{color: '#3a4640'}]},
  {featureType: 'road.highway', elementType: 'geometry', stylers: [{color: '#9c7c1c'}]},
  {featureType: 'road.highway', elementType: 'labels.text.fill', stylers: [{color: '#e8d9a8'}]},
  {featureType: 'water', elementType: 'geometry', stylers: [{color: '#0f2a36'}]},
  {featureType: 'water', elementType: 'labels.text.fill', stylers: [{color: '#4f7f96'}]}
];
function loadGoogle(){
  if(window.google && google.maps) return Promise.resolve();
  if(loadGoogle.p) return loadGoogle.p;
  loadGoogle.p = new Promise(function(res, rej){
    window.__dispatchMapReady = res;
    var s = document.createElement('script');
    s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(GMAPS_KEY) + '&v=weekly&loading=async&callback=__dispatchMapReady';
    s.async = true;
    s.onerror = function(){ loadGoogle.p = null; rej(new Error('Google Maps did not load')); };
    document.head.appendChild(s);
  });
  return loadGoogle.p;
}
async function ensureMap(){
  if(S.map){ drawMapData(); return; }
  if(S.mapLoading) return;
  S.mapLoading = true;
  try { await loadGoogle(); }
  catch(e){
    S.mapLoading = false;
    S.root.querySelector('.dm-map').innerHTML = '<div class="dm-maperr">The map could not load. Check the connection and open Dispatch again.</div>';
    throw e;
  }
  S.map = new google.maps.Map(S.root.querySelector('.dm-map'), {
    center: YARD_LATLNG, zoom: 10, mapTypeId: 'roadmap', styles: DARK, backgroundColor: '#141a17',
    disableDefaultUI: true, zoomControl: true, clickableIcons: false, gestureHandling: 'greedy', isFractionalZoomEnabled: true
  });
  // Creating the map is the one thing Google bills; counted into the same table as the TV and Winter routes.
  db.rpc('bump_google_api', {p_api: 'maps_dynamic'}).then(function(r){ if(r.error) console.warn('map load not counted', r.error.message); });
  var Layer = class extends google.maps.OverlayView {
    constructor(){ super(); this.div = document.createElement('div'); this.div.className = 'dm-layer'; }
    onAdd(){ this.getPanes().overlayMouseTarget.appendChild(this.div); google.maps.OverlayView.preventMapHitsAndGesturesFrom(this.div); }
    draw(){ placeAll(); }
    onRemove(){ this.div.remove(); }
  };
  S.layer = new Layer();
  // Pins swallow their own clicks (so the map does not drag), so they get the board's click handler directly.
  S.layer.div.addEventListener('click', onClick);
  S.layer.div.addEventListener('dragstart', startDrag);
  S.layer.div.addEventListener('dragend', endDrag);
  S.layer.setMap(S.map);
  S.map.addListener('bounds_changed', kick);
  S.map.addListener('dragstart', closeMenu);
  drawMapData();
}
function pinHtml(j){
  var owner = curOf(j), c = owner && dispatchCrewById(owner);
  var f = S.lit || S.picked;
  var cls = 'dm-pin ' + (j._isPickup ? 'pick' : 'drop') + (owner ? '' : ' un')
    + (f && owner !== f ? ' dim' : '')
    + (String(S.hidden) === String(j.id) ? ' wait' : '') + (String(S.pop) === String(j.id) ? ' pop' : '');
  var p = dispatchJobCoord(j);
  var tip = (sizeN(j) ? sizeN(j) + ' yd ' : '') + (j._isPickup ? 'pickup' : 'drop') + ' · ' + (j.address || '') + ', ' + (j.city || '') + ' · ' + (c ? c.name : 'needs a driver') + '. Click to give it to a driver.';
  return '<button type="button" draggable="true" class="' + cls + '" data-job="' + j.id + '" data-own="' + (owner || '') + '" data-lat="' + p.lat + '" data-lng="' + p.lng + '" style="--c:' + (c ? colOf(c) : '#64748b') + '" title="' + escHtml(tip) + '">'
    + (j._isMaterial ? '&#9968;&#65039;' : (sizeN(j) || '?')) + '<i>' + (j._isPickup ? '&uarr;' : '&darr;') + '</i>'
    + (dispatchNeedsBigTruck(j) ? '<b class="' + (bigWarn(j, owner) ? 'bad' : '') + '" title="' + DISPATCH_BIG_TRUCK_DRIVER + ' only">' + DISPATCH_BIG_TRUCK_DRIVER.charAt(0) + '</b>' : '') + '</button>';
}
// Two 14s on one trip, on the map: a green chip over the two drops.
function stackChips(jobs){
  var h = '', f = S.lit || S.picked;
  jobs.forEach(function(j){
    if(j._kind !== 'stack-first') return;
    var mem = dispatchUnitOf(j), drops = mem.filter(function(x){ return !x._isPickup && dispatchJobCoord(x); });
    if(drops.length < 2) return;
    var lat = Math.max.apply(null, drops.map(function(x){ return dispatchJobCoord(x).lat; }));
    var lng = drops.reduce(function(a, x){ return a + dispatchJobCoord(x).lng; }, 0) / drops.length, own = curOf(j);
    h += '<div class="dm-link' + (f && own !== f ? ' dim' : '') + '" data-own="' + (own || '') + '" data-lat="' + lat + '" data-lng="' + lng + '">' + NEST_SVG + '2 bins, 1 trip' + (mem.length === 3 ? ' + pickup' : '') + '</div>';
  });
  return h;
}
function drawMapData(){
  if(!S.map) return;
  var jobs = S.ctx.jobs.filter(function(j){ return dispatchJobCoord(j); });
  // big town names, under the town's stops so the pins never cover them
  var towns = {};
  jobs.forEach(function(j){
    var t = townOf(j), p = dispatchJobCoord(j); if(!t) return;
    var o = towns[t] = towns[t] || {n: 0, lng: 0, lat: 90};
    o.n++; o.lng += p.lng; o.lat = Math.min(o.lat, p.lat);
  });
  var h = Object.keys(towns).map(function(t){ var o = towns[t]; return '<div class="dm-town" data-lat="' + o.lat + '" data-lng="' + (o.lng / o.n) + '">' + escHtml(t) + '</div>'; }).join('')
    + '<div class="dm-base yard" data-lat="' + YARD_LATLNG.lat + '" data-lng="' + YARD_LATLNG.lng + '">YARD</div>'
    + '<div class="dm-base dump" data-lat="' + DUMP_LATLNG.lat + '" data-lng="' + DUMP_LATLNG.lng + '">DUMP</div>'
    + jobs.map(pinHtml).join('') + stackChips(jobs);
  S.layer.div.innerHTML = h;
  drawRuns();
  drawTrucks();
  placeAll();
  if(S.fitted !== S.ctx.date){
    S.fitted = S.ctx.date;
    var b = new google.maps.LatLngBounds(); b.extend(YARD_LATLNG);
    jobs.forEach(function(j){ b.extend(dispatchJobCoord(j)); });
    if(jobs.length) S.map.fitBounds(b, {top: 70, right: 50, bottom: 110, left: 50});   // clear of the key and the Play the day bar else { S.map.setCenter(YARD_LATLNG); S.map.setZoom(10); }
  }
}
// The points of a driver's day that are on the map, in order: [{p, place, arrive, leave}].
function runPoints(sim){
  var out = [];
  sim.timeline.forEach(function(ev){
    if(typeof ev.place !== 'string' && String(ev.place.id) === String(S.hidden)) return;
    var p = placePt(ev.place);
    if(!p) return;
    var last = out[out.length - 1];
    if(last && placeKey(last.place) === placeKey(ev.place)){ last.leave = ev.leave; return; }
    out.push({p: p, place: ev.place, arrive: ev.arrive, leave: ev.leave});
  });
  return out;
}
// Each driver's run as a line, through the dump and the yard the way the truck goes.
// The focused driver's is bold.
function drawRuns(){
  S.lines.forEach(function(l){ l.setMap(null); });
  S.lines = [];
  S.ctx.laneIds.forEach(function(id){
    var sim = S.sims[id], c = dispatchCrewById(id); if(!sim || !c) return;
    var path = runPoints(sim).map(function(x){ return x.p; });
    if(path.length < 3) return;
    var l = new google.maps.Polyline(Object.assign({map: S.map, path: path, clickable: false, strokeColor: colOf(c)}, runLook(id)));
    l.dmId = id;
    S.lines.push(l);
  });
}
// A run's line: bold for the driver in focus (pointed at, or picked), faint for the rest.
function runLook(id){
  var f = S.lit || S.picked, on = f === id;
  return {strokeOpacity: on ? .95 : (f ? .12 : .6), strokeWeight: on ? 5 : 3, zIndex: on ? 2 : 1,
    icons: [{icon: {path: google.maps.SymbolPath.FORWARD_OPEN_ARROW, scale: 2.2, strokeOpacity: on || !f ? .9 : .15}, offset: '60px', repeat: '140px'}]};
}
// Pointing at a driver's column (or their day bar) lights their run and fades the rest.
function lightRun(id){
  if(S.lit === id) return;
  S.lit = id;
  if(!S.map) return;
  var f = S.lit || S.picked;
  S.lines.forEach(function(l){ l.setOptions(runLook(l.dmId)); });
  S.layer.div.querySelectorAll('.dm-pin,.dm-link').forEach(function(el){ el.classList.toggle('dim', !!f && el.dataset.own !== f); });
}
// Pins closer than a pin's width fan out in a small ring around where they are, so
// every one of them can be seen and clicked (the Barrie pile).
var PIN_GAP = 26;
function spreadPins(){
  var pins = [].slice.call(S.layer.div.querySelectorAll('.dm-pin')).map(function(el){ return {el: el, x: parseFloat(el.style.left), y: parseFloat(el.style.top), g: null}; });
  pins.forEach(function(a){
    if(a.g) return;
    a.g = [a];
    pins.forEach(function(b){ if(!b.g && Math.hypot(b.x - a.x, b.y - a.y) < PIN_GAP){ b.g = a.g; a.g.push(b); } });
    var n = a.g.length;
    if(n < 2) return;
    var cx = a.g.reduce(function(s, q){ return s + q.x; }, 0) / n, cy = a.g.reduce(function(s, q){ return s + q.y; }, 0) / n, rad = Math.max(PIN_GAP * .75, PIN_GAP * n / (2 * Math.PI) * 1.15);
    a.g.forEach(function(q, i){
      var ang = -Math.PI / 2 + i / n * 2 * Math.PI;
      q.el.style.left = (cx + Math.cos(ang) * rad) + 'px'; q.el.style.top = (cy + Math.sin(ang) * rad) + 'px';
    });
  });
}
function placeAll(){
  var pr = S.layer && S.layer.getProjection(); if(!pr) return;
  S.layer.div.querySelectorAll('[data-lat]').forEach(function(el){
    var p = pr.fromLatLngToDivPixel(new google.maps.LatLng(+el.dataset.lat, +el.dataset.lng));
    el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
    if(el.classList.contains('dm-pin')) el.style.zIndex = String(Math.round(p.y + 20000));
  });
  spreadPins();
  kick();
}
// lat/lng -> pixels inside the board (the 3D layer's frame)
function toBoard(p, rr){
  var pr = S.layer && S.layer.getProjection(); if(!pr) return null;
  var q = pr.fromLatLngToContainerPixel(new google.maps.LatLng(p.lat, p.lng)), mr = S.mapRect;
  return {x: q.x + mr.left - rr.left, y: q.y + mr.top - rr.top};
}

// ─── clicks ───
function onClick(e){
  var el;
  if((el = e.target.closest('[data-playday]'))){ e.stopPropagation(); togglePlay(); return; }
  if((el = e.target.closest('[data-playstop]'))){ e.stopPropagation(); stopPlay(); return; }
  if((el = e.target.closest('[data-play]'))){ e.stopPropagation(); playRun(el.dataset.play); return; }
  if((el = e.target.closest('[data-help]'))){ S.help = !S.help; drawTop(); drawNotes(); kick(); return; }
  if((el = e.target.closest('[data-mapt]'))){ toggleMap(); return; }
  if((el = e.target.closest('[data-solo]'))){ e.stopPropagation(); S.menu.solo = !S.menu.solo; drawMenu(); return; }
  if((el = e.target.closest('[data-give]'))){ e.stopPropagation(); var id = S.menu.id, solo = S.menu.solo; closeMenu(); give(id, el.dataset.give, !solo); return; }
  if((el = e.target.closest('[data-stack]'))){ e.stopPropagation(); var p = el.dataset.stack.split('|'); closeMenu(); setStack(p[0], p[1], p[2] === '1' ? true : p[2] === '0' ? false : null); return; }
  if((el = e.target.closest('[data-gv]'))){ e.stopPropagation(); var gv = el.dataset.gv.split('|'); closeMenu(); give(gv[0], gv[1], true); return; }
  if((el = e.target.closest('[data-fix]'))){ e.stopPropagation(); var fx = el.dataset.fix.split('|'); give(fx[0], fx[1], true); return; }
  if((el = e.target.closest('[data-work]'))){ dispatchToggleWorking(el.dataset.work); return; }
  if((el = e.target.closest('[data-job]'))){ e.stopPropagation(); if(S.menu && String(S.menu.id) === String(el.dataset.job)) closeMenu(); else openMenu(el.dataset.job, el); return; }
  if((el = e.target.closest('[data-focus]'))){ focusDriver(el.dataset.focus); return; }
}
// Two 14s on one trip, or not, by hand; null hands it back to the rules.
function setStack(aId, bId, on){
  toast(on === true ? 'Stacked: both 14s go out on one trip.' : on === false ? 'Unstacked: they go out on separate trips.' : 'The page decides these two again.');
  dispatchSetStack(aId, bId, on);
}
function toggleMap(){
  S.mapOpen = !S.mapOpen;
  localStorage.setItem('dispatch_map_open', S.mapOpen ? '1' : '0');
  S.root.classList.toggle('nomap', !S.mapOpen);
  drawTop();
  if(S.mapOpen){ S.fitted = null; ensureMap(); }
  kick();
}
// Click a driver's name: the map shows only their run. Again: everyone.
function focusDriver(id){
  S.picked = S.picked === id ? null : id;
  drawPanel(); drawBoard(); drawHint();
  if(S.map) drawMapData();
  if(S.picked) guyPlay(id, 'wave', 2.2);
}
// The one move. withPartner: its partner follows when the two share a driver (a drag
// always; the menu unless "Move only this stop" was pressed).
async function give(jobId, to, withPartner){
  var j = find(jobId); if(!j) return;
  to = to || '';
  var from = curOf(j);
  if(from === to) return;
  var partner = withPartner ? dispatchMovePartner(j) : null;
  var before = S.ctx.unassigned.length;
  await dispatchAssignJob(j.id, to, j._isPickup ? 'pickup' : 'dropoff', partner);
  // dispatchAssignJob changes the job in place once it has saved (or the plan once
  // it is edited); its redraw lands after this, as it reloads the day first.
  if(curOf(j) === to) S.pending = {id: j.id, to: to, from: from, before: before};
}
// Runs inside render, with the day reloaded from the database: only a change that
// really saved gets its cheer and its drive.
function takePending(){
  var p = S.pending; S.pending = null;
  if(!p) return null;
  var j = find(p.id);
  if(!j || curOf(j) !== p.to) return null;
  return {p: p, j: j};
}
function celebrate(hit){
  var p = hit.p, j = hit.j;
  if(!p.to) return;
  guyPlay(p.to, 'cheer', 1.1);
  if(bigWarn(j, p.to)) toast('Heads up: only ' + DISPATCH_BIG_TRUCK_DRIVER + '\'s truck can pick up a loaded ' + binSizeLabel(j.binSize), 'warn');
  var sets = p.before && !S.ctx.unassigned.length;
  var dest = dispatchJobCoord(j);
  if(!dest || !S.map || !S.mapOpen){ if(sets) allSet(); return; }
  var sim = S.sims[p.to], k = sim ? sim.steps.findIndex(function(s){ return String(s.job.id) === String(j.id); }) : -1, start = YARD_LATLNG;
  for(var i = k - 1; i >= 0; i--){ var c = dispatchJobCoord(sim.steps[i].job); if(c){ start = c; break; } }
  S.hidden = j.id;
  drawMapData();   // the new stop waits for its truck
  drive(p.to, [start, dest], [j._isPickup ? null : {size: sizeN(j), loaded: false}], function(){
    S.hidden = null; S.pop = j.id; drawMapData();
    setTimeout(function(){ if(String(S.pop) === String(j.id)){ S.pop = null; drawMapData(); } }, 1400);
    if(sets) allSet();
  });
}
function allSet(){
  var s = document.createElement('div');
  s.className = 'dm-stamp'; s.textContent = 'ALL SET FOR ' + dayLabel().stamp;
  S.root.appendChild(s);
  setTimeout(function(){ s.remove(); }, 2900);
  S.ctx.laneIds.concat([GUIDE]).forEach(function(id, i){ setTimeout(function(){ guyPlay(id, 'cheer', 1.6); }, i * 120); });
}
// What the truck carries on the way to each point of its run (one bin at most):
// to a drop, that drop's empty bin; to a pickup, nothing; to the dump, the full bin;
// to the yard, whatever it still has.
function runCarries(pts){
  var bin = null, out = [];
  for(var i = 1; i < pts.length; i++){
    var pl = pts[i].place;
    if(typeof pl !== 'string'){
      out.push(pl._isPickup || pl._isMaterial ? null : {size: sizeN(pl), loaded: false});
      bin = pl._isPickup ? {size: sizeN(pl), loaded: true} : null;
    } else {
      out.push(bin);
      if(pl === 'dump' && bin) bin = {size: bin.size, loaded: false};
      if(pl === 'yard') bin = null;
    }
  }
  return out;
}
// Plays one driver's run on the map; a folded-away map opens first.
function playRun(id){
  if(!S.mapOpen) toggleMap();
  S.root.querySelector('.dm-mapc').scrollIntoView({behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest'});
  ensureMap().then(function(){
    var sim = S.sims[id]; if(!sim || !S.map) return;
    var rp = runPoints(sim);
    if(rp.length < 3) return;
    guyPlay(id, 'wave', 2.2);
    toast(nameOf(id) + '\'s run, start to finish, with the dump and yard trips');
    drive(id, rp.map(function(x){ return x.p; }), runCarries(rp), function(){ toast(nameOf(id) + ' back at the yard' + (sim.anchored ? ' about ' + dispatchFmtClock(sim.endMins) : '')); });
  });
}

// ─── Play the day (Jake, 2026-12-10; dump and yard trips 2026-12-17) ───
// Every truck on one clock: press Play and the day runs from the first truck out to
// the last one home, half an hour a second; drag the slider to any moment. Where a
// truck is comes from the same walk as the lists (the run's timeline): it sits at a
// stop, the dump or the yard from arrival to leaving, and goes in a straight line
// between them, along the lines the map draws. Its label says when it is at the dump
// or the yard. Stops already done fade. Nothing is saved.
var PLAY_MINS_PER_SEC = 30;
function playLanes(){ return S.ctx.laneIds.filter(function(id){ return S.sims[id] && S.sims[id].steps.length; }); }
function playRange(){
  var ids = playLanes();
  if(!ids.length) return null;
  var lo = Math.min.apply(null, ids.map(function(id){ return S.sims[id].startMins; }));
  var hi = Math.max.apply(null, ids.map(function(id){ return S.sims[id].endMins; }));
  return {lo: Math.floor(lo / 15) * 15, hi: Math.ceil(hi / 15) * 15};
}
function drawPlay(){
  var el = S.root.querySelector('.dm-play'), r = playRange();
  if(!r){ S.playing = false; S.clock = null; el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  if(S.clock != null) S.clock = Math.min(Math.max(S.clock, r.lo), r.hi);
  var w = r.hi - r.lo, hrs = '', t;
  function at(m){ return ((m - r.lo) / w * 100).toFixed(2) + '%'; }
  for(t = Math.ceil(r.lo / 60) * 60; t <= r.hi; t += 60) hrs += '<span style="left:' + at(t) + '">' + hourWord(t) + '</span>';
  // each driver's day as a coloured strip with a dot per stop
  var lanes = playLanes().map(function(id){
    var s = S.sims[id], c = dispatchCrewById(id);
    return '<div class="dm-pln" title="' + escHtml(c.name) + ': ' + dispatchFmtClock(s.startMins) + ' to ' + dispatchFmtClock(s.endMins) + '"><i style="left:' + at(s.startMins) + ';width:' + ((s.endMins - s.startMins) / w * 100).toFixed(2) + '%;background:' + colOf(c) + '"></i>'
      + s.steps.map(function(st){ return '<b style="left:' + at(st.arrive) + '"></b>'; }).join('') + '</div>';
  }).join('');
  el.innerHTML = '<button type="button" class="dm-pbtn" data-playday aria-label="Play the day"></button>'
    + '<div class="dm-plbl"><b data-plbl></b><span class="dm-clock"></span></div>'
    + '<div class="dm-ptrack" title="Drag along the bar to see any moment of the day"><div class="hrs">' + hrs + '</div><div class="dm-plns">' + lanes + '</div><div class="dm-needle" hidden></div>'
    + '<input type="range" min="' + r.lo + '" max="' + r.hi + '" step="1" aria-label="Time of day"></div>'
    + '<button type="button" class="dm-pstop" data-playstop title="Put the map back to the plan" aria-label="Stop playing">&#10005;</button>';
  el.querySelector('input').oninput = function(){
    S.playing = false; S.clock = +this.value;
    tick(); drawTrucks();
  };
  tick();
}
function togglePlay(){
  var r = playRange(); if(!r) return;
  if(!S.mapOpen) toggleMap();
  if(S.playing){ S.playing = false; tick(); return; }
  if(S.clock == null || S.clock >= r.hi) S.clock = r.lo;
  S.playing = true; tick();
  var last = performance.now();
  (function frame(){
    if(!S.playing) return;
    var now = performance.now(), end = playRange().hi;
    S.clock = Math.min(end, S.clock + (now - last) / 1000 * PLAY_MINS_PER_SEC); last = now;
    if(S.clock >= end) S.playing = false;
    tick(); drawTrucks();
    if(S.playing) requestAnimationFrame(frame);
  })();
}
function stopPlay(){ S.playing = false; S.clock = null; tick(); drawTrucks(); }
// Brings the bar in line with the clock: button, words, needle, slider, time, and the stop button.
function tick(){
  var el = S.root.querySelector('.dm-play'), inp = el.querySelector('input');
  if(!inp) return;
  var lo = +inp.min, hi = +inp.max, v = S.clock == null ? lo : S.clock;
  el.querySelector('[data-playday]').innerHTML = S.playing ? '&#10073;&#10073;' : '&#9654;';
  el.querySelector('[data-plbl]').textContent = S.playing ? 'Pause' : 'Play the day';
  inp.value = Math.round(v);
  var clk = el.querySelector('.dm-clock');
  clk.textContent = S.clock == null ? 'Every truck at once' : dispatchFmtClock(S.clock);
  clk.classList.toggle('idle', S.clock == null);
  var nd = el.querySelector('.dm-needle');
  nd.hidden = S.clock == null;
  nd.style.left = ((v - lo) / Math.max(1, hi - lo) * 100).toFixed(2) + '%';
  el.querySelector('[data-playstop]').hidden = S.clock == null || S.playing;
}
function lerp(a, b, f){ return {lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f}; }
// Where a driver's truck is at minute t of the day: {p, at} — `at` is 'dump' or
// 'yard' while it is sitting there, else ''.
function truckAt(id, t){
  var pts = runPoints(S.sims[id]);
  function sit(x){ return {p: x.p, at: typeof x.place === 'string' ? x.place : ''}; }
  if(t <= pts[0].leave) return sit(pts[0]);
  for(var i = 1; i < pts.length; i++){
    var a = pts[i - 1], b = pts[i];
    if(t < b.arrive) return {p: lerp(a.p, b.p, Math.max(0, t - a.leave) / Math.max(1, b.arrive - a.leave)), at: ''};
    if(t < b.leave) return sit(b);
  }
  return sit(pts[pts.length - 1]);
}
// The trucks and the faded stops for the clock; with the clock off, neither.
function drawTrucks(){
  if(!S.layer) return;
  var div = S.layer.div, on = S.clock != null, ids = on ? playLanes() : [];
  div.querySelectorAll('.dm-truck').forEach(function(el){ if(ids.indexOf(el.dataset.truck) < 0) el.remove(); });
  div.querySelectorAll('.dm-pin.done').forEach(function(el){ el.classList.remove('done'); });
  var pr = S.layer.getProjection();
  ids.forEach(function(id){
    var c = dispatchCrewById(id), el = div.querySelector('.dm-truck[data-truck="' + id + '"]');
    if(!el){
      el = document.createElement('div');
      el.className = 'dm-truck'; el.dataset.truck = id;
      el.style.setProperty('--c', colOf(c));
      div.appendChild(el);
    }
    var w = truckAt(id, S.clock), p = w.p;
    el.textContent = c.name + (w.at === 'dump' ? ' · at the dump' : w.at === 'yard' && S.clock > S.sims[id].startMins && S.clock < S.sims[id].endMins ? ' · at the yard' : '');
    el.dataset.lat = p.lat; el.dataset.lng = p.lng;
    if(pr){ var q = pr.fromLatLngToDivPixel(new google.maps.LatLng(p.lat, p.lng)); el.style.left = q.x + 'px'; el.style.top = q.y + 'px'; }
    S.sims[id].steps.forEach(function(s){
      if(S.clock < s.end) return;
      var pin = div.querySelector('.dm-pin[data-job="' + s.job.id + '"]');
      if(pin) pin.classList.add('done');
    });
  });
}

// ─── render: called by renderDispatch ───
function render(host, ctx){
  S.ctx = ctx;
  if(S.playDate !== ctx.date){ S.playDate = ctx.date; S.clock = null; S.playing = false; S.prevSpan = {}; }
  if(S.picked && ctx.laneIds.indexOf(S.picked) < 0) S.picked = null;
  S.sims = {};
  ctx.laneIds.forEach(function(id){ var l = ctx.byLane[id] || []; S.sims[id] = l.length ? dispatchSimulateLane(l) : null; });
  // A driver's hours that changed since the last draw show the change for a moment.
  S.delta = {};
  ctx.laneIds.forEach(function(id){
    var sp = S.sims[id] ? Math.round(S.sims[id].endMins - S.sims[id].startMins) : 0;
    if(S.prevSpan[id] != null && S.prevSpan[id] !== sp) S.delta[id] = sp - S.prevSpan[id];
    S.prevSpan[id] = sp;
  });
  S.scale = stripScale();
  S.todo = buildTodo();
  if(!S.root) buildRoot();
  if(S.root.parentNode !== host){ host.innerHTML = ''; host.appendChild(S.root); }
  closeMenu(); endDrag();
  var hit = takePending();
  S.newRow = hit ? hit.j.id : null;
  S.root.classList.toggle('nomap', !S.mapOpen);
  drawTop(); drawPanel(); drawNotes(); drawBoard(); drawHint(); drawPlay();
  if(S.mapOpen) ensureMap().then(function(){ if(hit) celebrate(hit); });
  else if(hit) celebrate(hit);
}

// ═══════════════════ the 3D layer ═══════════════════
// One see-through canvas, sized to the map, shown only while a truck is driving. The
// truck stands on a ground plane tipped toward the viewer, so placed at a pixel it keeps
// that pixel and still looks 3D. three.js loads the first time a truck drives.
var X = null;           // everything three.js, built once it has loaded
var raf = 0, drv = null, hideT = null;
var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function loadThree(){
  if(window.THREE) return Promise.resolve();
  if(loadThree.p) return loadThree.p;
  loadThree.p = new Promise(function(res, rej){
    var s = document.createElement('script');
    s.src = THREE_URL;
    s.onload = res;
    s.onerror = function(){ loadThree.p = null; rej(new Error('three.js did not load')); };
    document.head.appendChild(s);
  });
  return loadThree.p;
}
function ensure3d(){
  if(X) return Promise.resolve();
  return loadThree().then(function(){ if(!X) X = build3d(S.root.querySelector('.dm-fx')); });
}
function kick(){ if(!raf && X && X.renderer) raf = requestAnimationFrame(frame); }
// wave = picked; cheer = given a stop, or the day is set
function guyPlay(id, kind, secs){
  var el = S.root && S.root.querySelector('[data-guy="' + id + '"]');
  if(!el || reduceMotion) return;
  el.classList.remove('wave', 'cheer');
  void el.offsetWidth;   // restart the animation if it is already playing
  el.classList.add(kind);
  clearTimeout(el._dmT);
  el._dmT = setTimeout(function(){ el.classList.remove(kind); }, secs * 1000);
}

function build3d(canvas){
  var T = THREE, renderer;
  try { renderer = new T.WebGLRenderer({canvas: canvas, alpha: true, antialias: true}); }
  catch(e){ console.warn('Dispatch map: WebGL is off on this computer, so no 3D'); return {renderer: null}; }

  // ---- the truck and bin models (the office TV scene's, built in feet)
  var BIN_FT = {4: {L: 6, W: 6, H: 3}, 7: {L: 10, W: 6, H: 3.15}, 14: {L: 14, W: 7, H: 3.86}, 20: {L: 16, W: 7.5, H: 4.5}};
  var matCache = {};
  function M(c, o){ var k = c + (o ? JSON.stringify(o) : ''); return matCache[k] || (matCache[k] = new T.MeshStandardMaterial(Object.assign({color: c, roughness: 0.65, metalness: 0.05}, o || {}))); }
  var steel = M(0x2a2d32, {roughness: 0.6, metalness: 0.3}), chrome = M(0xd6d9dd, {roughness: 0.22, metalness: 0.85});
  var glass = M(0x1c2731, {roughness: 0.08, metalness: 0.6}), tire = M(0x18181a, {roughness: 0.92}), rim = M(0xc3c6ca, {roughness: 0.3, metalness: 0.7});
  var lift = M(0x33373d, {roughness: 0.5, metalness: 0.35}), cabMat = M(0xf3f2ee, {roughness: 0.35});
  var amber = M(0xf59e0b, {emissive: 0x6b3f00}), red = M(0xdc2626, {emissive: 0x500000}), lamp = M(0xfff6dc, {emissive: 0x7a7050});
  function add(m, p, x, y, z){ m.position.set(x, y, z); p.add(m); return m; }
  function box(w, h, d, mat, x, y, z, p){ return add(new T.Mesh(new T.BoxGeometry(w, h, d), mat), p, x, y, z); }
  function cyl(r, len, mat, x, y, z, p, axis, seg){
    var m = add(new T.Mesh(new T.CylinderGeometry(r, r, len, seg || 24), mat), p, x, y, z);
    if(axis === 'z') m.rotation.x = Math.PI / 2; if(axis === 'x') m.rotation.z = Math.PI / 2; return m;
  }
  var UP = new T.Vector3(0, 1, 0);
  function rod(a, b, r, mat, p){
    var m = add(new T.Mesh(new T.CylinderGeometry(r, r, 1, 12), mat), p, 0, 0, 0);
    var d = new T.Vector3().subVectors(b, a); m.scale.set(1, d.length(), 1);
    m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(UP, d.normalize()); return m;
  }
  function wheel(p, x, z, w, outer){
    cyl(1.65, w, tire, x, 1.65, z, p, 'z', 32);
    var s = outer > 0 ? 1 : -1;
    cyl(1.02, 0.08, rim, x, 1.65, z + s * (w / 2 + 0.01), p, 'z', 28);
    cyl(0.42, 0.22, chrome, x, 1.65, z + s * (w / 2 + 0.08), p, 'z', 16);
    for(var i = 0; i < 8; i++){ var a = i / 8 * Math.PI * 2; cyl(0.06, 0.12, chrome, x + Math.cos(a) * 0.62, 1.65 + Math.sin(a) * 0.62, z + s * (w / 2 + 0.07), p, 'z', 6); }
  }
  var decals = {};
  function decal(text, sub, wFt, hFt, col){
    var k = [text, sub, wFt, hFt, col].join('|');
    if(!decals[k]){
      var c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * hFt / wFt); var g = c.getContext('2d');
      g.fillStyle = col; g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '800 ' + Math.round(c.height * 0.46) + 'px Arial Black, Arial, sans-serif'; g.fillText(text, c.width / 2, c.height * (sub ? 0.4 : 0.52));
      if(sub){ g.font = '700 ' + Math.round(c.height * 0.24) + 'px Arial, sans-serif'; g.fillText(sub, c.width / 2, c.height * 0.8); }
      var t = new T.CanvasTexture(c); t.anisotropy = 4;
      decals[k] = new T.MeshStandardMaterial({map: t, roughness: 0.5});
    }
    return new T.Mesh(new T.PlaneGeometry(wFt, hFt), decals[k]);
  }
  // fold a model's many small parts into one mesh per material, so it draws fast
  function bake(root){
    root.updateMatrixWorld(true);
    var by = new Map();
    root.traverse(function(o){
      if(!o.isMesh) return;
      var g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld);
      if(!by.has(o.material)) by.set(o.material, []);
      by.get(o.material).push(g);
    });
    var out = new T.Group();
    by.forEach(function(list, mat){
      var merged = new T.BufferGeometry();
      ['position', 'normal', 'uv'].forEach(function(name){
        if(!list.every(function(g){ return g.attributes[name]; })) return;
        var arr = new Float32Array(list.reduce(function(n, g){ return n + g.attributes[name].array.length; }, 0)), off = 0;
        list.forEach(function(g){ arr.set(g.attributes[name].array, off); off += g.attributes[name].array.length; });
        merged.setAttribute(name, new T.BufferAttribute(arr, list[0].attributes[name].itemSize));
      });
      list.forEach(function(g){ g.dispose(); });
      out.add(new T.Mesh(merged, mat));
    });
    return out;
  }
  function seeded(s){ return function(){ return (s = (s * 16807) % 2147483647) / 2147483647; }; }
  // a roll-off bin: door end at x = 0, hook end at +x, rim in the app's size colour
  function buildBin(size, loaded){
    var dim = BIN_FT[size], L = dim.L, Wd = dim.W, Ht = dim.H, g = new T.Group(), body = M(0x24493a, {roughness: 0.55, metalness: 0.2});
    var dark = M(0x1a3529, {roughness: 0.6, metalness: 0.2}), rimM = M(binSizeColor(size), {roughness: 0.45, metalness: 0.2}), y0 = 0.45, hw = Wd / 2;
    [-1, 1].forEach(function(z){ box(L, 0.45, 0.4, steel, L / 2, 0.225, z * (hw - 0.7), g); cyl(0.36, 0.42, steel, 0.35, 0.36, z * (hw - 0.7), g, 'z', 16); });
    box(L, 0.2, Wd, dark, L / 2, y0 + 0.1, 0, g);
    [-1, 1].forEach(function(z){ box(L, Ht, 0.12, body, L / 2, y0 + Ht / 2, z * hw, g); });
    box(0.12, Ht, Wd, body, L - 0.06, y0 + Ht / 2, 0, g);
    box(0.14, Ht - 0.1, Wd - 0.1, body, 0.07, y0 + Ht / 2, 0, g);
    [-1, 1].forEach(function(z){
      for(var x = 1; x < L - 0.5; x += 2) box(0.28, Ht, 0.24, dark, x, y0 + Ht / 2, z * (hw + 0.13), g);
      box(L + 0.3, 0.36, 0.42, rimM, L / 2, y0 + Ht + 0.06, z * (hw + 0.05), g);
      box(L, 0.32, 0.32, dark, L / 2, y0 + 0.2, z * (hw + 0.12), g);
    });
    [-0.05, L + 0.05].forEach(function(x){ box(0.42, 0.36, Wd + 0.5, rimM, x, y0 + Ht + 0.06, 0, g); });
    for(var i = 0; i < 3; i++) cyl(0.11, 0.45, chrome, -0.12, y0 + 0.5 + i * (Ht - 1) / 2, hw - 0.2, g, 'y', 10);
    [-hw / 2, hw / 2].forEach(function(z){ cyl(0.07, Ht - 0.3, chrome, -0.16, y0 + Ht / 2, z, g, 'y', 8); box(0.12, 0.12, 0.6, chrome, -0.22, y0 + Ht * 0.45, z + 0.25, g); });
    var ax = L + 1.3, ay = y0 + Ht + 0.85;
    [-1, 1].forEach(function(z){
      rod(new T.Vector3(L, 0.5, z * 1.5), new T.Vector3(ax, ay, z * 0.65), 0.17, steel, g);
      rod(new T.Vector3(L, y0 + Ht, z * 0.9), new T.Vector3(ax, ay, z * 0.65), 0.12, steel, g);
    });
    cyl(0.16, 1.7, chrome, ax, ay, 0, g, 'z', 14);
    var d = decal("JEFF'S JUNK", size + ' YARD', Math.min(5.5, L * 0.42), Math.min(1.7, Ht * 0.44), '#16a34a');
    [-1, 1].forEach(function(z){ var m = d.clone(); m.position.set(L * 0.5, y0 + Ht * 0.55, z * (hw + 0.27)); if(z < 0) m.rotation.y = Math.PI; g.add(m); });
    if(loaded){     // a pickup: full of junk, with a sofa on top in the bigger bins
      var r = seeded(size * 977 + 13), cols = [0x8b6b4a, 0xa98a62, 0x6f7378, 0x4b5563, 0xb45309, 0x7c2d12, 0x9ca3af, 0x3f6212, 0xd6d3d1, 0x57534e];
      var n = Math.round(L * Wd * 0.9);
      for(var q = 0; q < n; q++){
        var x = 0.6 + r() * (L - 1.2), z = (r() - 0.5) * (Wd - 1.2), heap = 1 - Math.pow(Math.abs(x - L * 0.55) / (L * 0.55), 2) * 0.6;
        var s = 0.5 + r() * 1.6, m = box(s * (0.8 + r()), s * (0.4 + r() * 0.6), s * (0.6 + r() * 0.8), M(cols[(r() * cols.length) | 0], {roughness: 0.85}), x, y0 + 0.3 + r() * Ht * heap * 0.95, z, g);
        m.rotation.set((r() - 0.5) * 0.8, r() * 3, (r() - 0.5) * 0.8);
      }
      if(L >= 10){
        var sofa = new T.Group(), cloth = M(0x7f1d1d, {roughness: 0.95});
        box(5.5, 1.1, 2.4, cloth, 0, 0, 0, sofa); box(5.5, 1.6, 0.7, cloth, 0, 0.8, -0.9, sofa);
        [-2.6, 2.6].forEach(function(x2){ box(0.5, 1.4, 2.4, M(0x6b1818, {roughness: 0.95}), x2, 0.4, 0, sofa); });
        sofa.position.set(L * 0.4, y0 + Ht * 0.85, 0.4); sofa.rotation.set(0.25, 0.3, -0.15); g.add(sofa);
      }
    }
    return g;
  }
  var binTpl = {};
  function binModel(size, loaded){
    var k = size + (loaded ? 'L' : 'E');
    if(!binTpl[k]) binTpl[k] = bake(buildBin(size, loaded));
    return binTpl[k].clone();
  }
  // the hook-lift truck, about 27 ft long; cab faces +x; the cab stripe is the driver's colour
  function buildTruckModel(stripeCol){
    var g = new T.Group(), stripe = M(stripeCol, {roughness: 0.4});
    [-1, 1].forEach(function(z){ box(25, 0.7, 0.35, steel, -1.5, 2.85, z * 1.45, g); });
    [-12, -7, -2, 3, 8].forEach(function(x){ box(0.35, 0.5, 2.6, steel, x, 2.85, 0, g); });
    cyl(0.28, 6.8, steel, 8.2, 1.65, 0, g, 'z'); cyl(0.32, 7.6, steel, -6.4, 1.65, 0, g, 'z');
    box(1.6, 1.0, 1.4, steel, -6.4, 1.9, 0, g);
    [-1, 1].forEach(function(s){ wheel(g, 8.2, s * 3.35, 1.05, s); wheel(g, -6.4, s * 2.75, 0.95, -s); wheel(g, -6.4, s * 3.75, 0.95, s); });
    box(5.3, 6.3, 7.4, cabMat, 6.4, 6.45, 0, g);
    box(0.6, 0.35, 7.5, cabMat, 8.85, 9.55, 0, g);
    box(0.1, 2.6, 6.5, glass, 9.06, 8.0, 0, g);
    box(0.12, 0.18, 6.9, chrome, 9.1, 9.35, 0, g);
    [-1, 1].forEach(function(s){
      box(2.8, 2.3, 0.06, glass, 7.3, 8.05, s * 3.72, g);
      box(1.4, 1.6, 0.06, glass, 4.7, 8.25, s * 3.72, g);
      box(0.06, 5.0, 0.04, steel, 5.75, 6.4, s * 3.73, g);
      box(0.5, 0.12, 0.12, chrome, 6.2, 6.6, s * 3.78, g);
      box(5.32, 0.55, 0.04, stripe, 6.4, 4.6, s * 3.72, g);
      box(0.18, 0.18, 1.1, steel, 8.7, 8.4, s * 4.25, g);
      box(0.25, 1.5, 0.65, steel, 8.6, 8.2, s * 4.85, g);
      box(0.06, 1.3, 0.5, glass, 8.46, 8.2, s * 4.85, g);
      box(4.2, 0.3, 1.5, cabMat, 8.3, 3.75, s * 3.4, g);
      box(0.9, 0.3, 1.5, cabMat, 10.2, 3.45, s * 3.4, g);
      box(1.3, 0.14, 0.75, chrome, 5.0, 2.3, s * 3.95, g); box(1.3, 0.14, 0.75, chrome, 5.0, 3.3, s * 3.95, g);
      box(0.16, 0.6, 1.0, lamp, 12.67, 5.65, s * 2.45, g);
      box(0.14, 0.3, 0.5, amber, 12.67, 4.95, s * 2.6, g);
      box(0.3, 0.35, 0.35, red, -14.0, 3.0, s * 1.4, g);
      box(0.08, 1.7, 1.9, tire, -8.6, 1.45, s * 3.3, g);
    });
    for(var i = -2; i <= 2; i++) box(0.3, 0.16, 0.5, amber, 8.85, 9.78, i * 1.2, g);
    box(3.7, 3.0, 6.4, cabMat, 10.8, 5.1, 0, g);
    box(3.7, 0.08, 1.2, stripe, 10.8, 6.62, 0, g);
    box(0.12, 2.5, 3.8, steel, 12.66, 5.05, 0, g);
    for(var k = 0; k < 6; k++) box(0.08, 0.1, 3.7, chrome, 12.74, 4.0 + k * 0.42, 0, g);
    [3.75, 6.35].forEach(function(y){ box(0.14, 0.14, 4.0, chrome, 12.74, y, 0, g); });
    [-2.0, 2.0].forEach(function(z){ box(0.14, 2.7, 0.14, chrome, 12.74, 5.05, z, g); });
    box(0.8, 0.85, 7.8, chrome, 13.05, 3.4, 0, g);
    cyl(0.85, 3.4, chrome, 1.4, 2.55, 3.0, g, 'x');
    box(2.0, 1.4, 1.2, steel, 1.4, 2.6, -3.0, g);
    cyl(0.24, 7.0, chrome, 3.55, 7.8, -3.95, g, 'y'); cyl(0.3, 0.6, steel, 3.55, 11.2, -3.95, g, 'y');
    box(0.25, 5.4, 0.25, steel, 3.4, 5.9, -3.4, g); box(0.25, 5.4, 0.25, steel, 3.4, 5.9, 3.4, g); box(0.25, 0.25, 7.0, steel, 3.4, 8.5, 0, g);
    for(var z2 = -2.6; z2 <= 2.7; z2 += 0.65) box(0.1, 5.2, 0.1, steel, 3.4, 5.9, z2, g);
    var A = new T.Group(); A.position.set(-13.6, 3.25, 0); g.add(A);     // the hook-lift arm, lowered
    [-1, 1].forEach(function(z){ box(16.2, 0.5, 0.4, lift, 8.1, 0.25, z * 1.2, A); });
    [2, 6, 10, 14].forEach(function(x){ box(0.3, 0.4, 2.4, lift, x, 0.25, 0, A); });
    cyl(0.45, 3.2, chrome, 0, 0.05, 0, A, 'z', 20);
    box(0.85, 6.6, 1.1, lift, 16.4, 3.3, 0, A);
    box(1.2, 0.6, 0.9, lift, 15.9, 6.4, 0, A);
    var hook = add(new T.Mesh(new T.TorusGeometry(0.45, 0.15, 10, 20, Math.PI * 1.3), chrome), A, 15.45, 5.75, 0); hook.rotation.z = Math.PI * 0.35;
    [-0.75, 0.75].forEach(function(z){ rod(new T.Vector3(12.5, 0.5, z), new T.Vector3(16.0, 4.6, z), 0.16, chrome, A); });
    rod(new T.Vector3(-3.0, 2.9, 0), new T.Vector3(-4.1, 3.25, 0), 0.28, chrome, g);   // lift ram, at rest
    return g;
  }

  // ---- the scene: trucks on the map
  var mapScene = new T.Scene();
  var cam = new T.OrthographicCamera(0, 1, 0, -1, -2000, 2000);
  mapScene.add(new T.HemisphereLight(0xf2f7ff, 0x3a4a3f, 0.95));
  var sun = new T.DirectionalLight(0xfff4e0, 0.85); sun.position.set(-0.5, 0.9, 1.2); mapScene.add(sun);
  var rimL = new T.DirectionalLight(0xbfe9ff, 0.35); rimL.position.set(1, 0.4, -0.6); mapScene.add(rimL);
  var TIP = 52 * Math.PI / 180;
  function holder(tip, parent){ var h = new T.Group(), yaw = new T.Group(); h.rotation.x = tip; h.add(yaw); parent.add(h); return {h: h, yaw: yaw}; }

  // ---- trucks: about 75 px long on the map
  var PX_FT = 3.3, truckTpl = {}, trucks = {}, shTex = null;
  function shadowTex(){
    if(shTex) return shTex;
    var c = document.createElement('canvas'); c.width = 128; c.height = 64; var g = c.getContext('2d');
    var gr = g.createRadialGradient(64, 32, 4, 64, 32, 62); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 64);
    return (shTex = new T.CanvasTexture(c));
  }
  function truck(id){
    if(trucks[id]) return trucks[id];
    var c = dispatchCrewById(id), hd = holder(TIP, mapScene);
    var body = (truckTpl[id] = truckTpl[id] || bake(buildTruckModel(colOf(c)))).clone(); body.scale.setScalar(PX_FT); hd.yaw.add(body);
    var slot = new T.Group(); slot.position.set(-13.4 * PX_FT, 3.75 * PX_FT, 0); hd.yaw.add(slot);
    var shadow = new T.Mesh(new T.PlaneGeometry(34 * PX_FT, 11 * PX_FT), new T.MeshBasicMaterial({map: shadowTex(), transparent: true, depthWrite: false}));
    shadow.rotation.x = -Math.PI / 2; shadow.position.set(-1 * PX_FT, 0.05, 0); hd.yaw.add(shadow);
    hd.h.visible = false;
    return (trucks[id] = {hd: hd, slot: slot, carry: null, pos: null, heading: 0});
  }
  // bin = {size, loaded} or null: what is on the back of the truck
  function setCarry(t, bin){
    if(t.carry){ t.slot.remove(t.carry); t.carry = null; }
    if(!bin || !BIN_FT[bin.size]) return;
    t.carry = binModel(bin.size, bin.loaded); t.carry.scale.setScalar(PX_FT); t.slot.add(t.carry);
  }
  function hideTrucks(){ Object.keys(trucks).forEach(function(k){ trucks[k].hd.h.visible = false; }); }

  return {renderer: renderer, mapScene: mapScene, cam: cam, TIP: TIP, trucks: trucks, truck: truck,
          setCarry: setCarry, hideTrucks: hideTrucks};
}

// ─── a drive: along real roads, with what the truck carries on each leg (one bin at most) ───
function metres(a, b){
  var k = Math.cos(a.lat * Math.PI / 180) * 111320;
  return Math.hypot((b.lng - a.lng) * k, (b.lat - a.lat) * 110574);
}
// One OSRM route through every point; the line is cut back into legs at each point.
async function roadLegs(pts){
  var url = 'https://router.project-osrm.org/route/v1/driving/' + pts.map(function(p){ return p.lng + ',' + p.lat; }).join(';') + '?overview=full&geometries=geojson';
  var r = await fetch(url), json = await r.json();
  if(json.code !== 'Ok') throw new Error('OSRM route: ' + json.code);
  var line = json.routes[0].geometry.coordinates.map(function(c){ return {lat: c[1], lng: c[0]}; });
  var legs = [], at = 0;
  for(var i = 1; i < pts.length; i++){
    var w = {lat: json.waypoints[i].location[1], lng: json.waypoints[i].location[0]}, best = at, bd = Infinity;
    for(var k = at; k < line.length; k++){ var d = metres(line[k], w); if(d < bd){ bd = d; best = k; } }
    var path = line.slice(at, best + 1);
    if(path.length < 2) path = [pts[i - 1], pts[i]];
    var cum = [0];
    for(var q = 1; q < path.length; q++) cum.push(cum[q - 1] + metres(path[q - 1], path[q]));
    legs.push({path: path, cum: cum, len: cum[cum.length - 1]});
    at = best;
  }
  return legs;
}
async function drive(id, pts, carries, done){
  if(reduceMotion){ done(); return; }
  var legs;
  try { await ensure3d(); }
  catch(e){ console.warn('Dispatch map: no 3D truck —', e.message); done(); return; }
  if(!X.renderer){ done(); return; }
  try { legs = await roadLegs(pts); }
  catch(e){ console.warn('Dispatch map: no road for the truck —', e.message); done(); return; }
  if(drv) endDrive();
  clearTimeout(hideT);
  X.hideTrucks();
  var t = X.truck(id);
  legs.forEach(function(l, i){ l.carry = carries[i]; });
  // keep the drive in view without jumping the map around
  var b = new google.maps.LatLngBounds(); pts.forEach(function(p){ b.extend(p); });
  S.map.panToBounds(b, 70);
  t.pos = pts[0]; t.hd.h.visible = true;
  drv = {id: id, t: t, legs: legs, i: 0, done: done};
  beginLeg();
  kick();
}
function beginLeg(){
  var l = drv.legs[drv.i];
  X.setCarry(drv.t, l.carry);
  l.ms = Math.max(1100, Math.min(3200, l.len / 1000 * 90));
  drv.t0 = performance.now(); drv.fresh = true;
}
function stepDrive(now, rr){
  var l = drv.legs[drv.i], t = drv.t, k = Math.min(1, (now - drv.t0) / l.ms), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
  var want = e * l.len, i = 0;
  while(i < l.path.length - 2 && l.cum[i + 1] < want) i++;
  var a = l.path[i], b = l.path[i + 1], seg = (l.cum[i + 1] - l.cum[i]) || 1, f = Math.min(1, Math.max(0, (want - l.cum[i]) / seg));
  t.pos = {lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f};
  var sa = toBoard(a, rr), sb = toBoard(b, rr);
  if(sa && sb && Math.hypot(sb.x - sa.x, sb.y - sa.y) > 0.5){
    var hd = Math.atan2(-(sb.y - sa.y) / Math.sin(X.TIP), sb.x - sa.x), dh = hd - t.heading;
    while(dh > Math.PI) dh -= 2 * Math.PI; while(dh < -Math.PI) dh += 2 * Math.PI;
    t.heading += dh * (drv.fresh ? 1 : 0.35); drv.fresh = false;
  }
  if(k >= 1){
    drv.i++;
    if(drv.i < drv.legs.length) beginLeg(); else endDrive();
  }
}
function endDrive(){
  if(!drv) return;
  var d = drv; drv = null;
  d.done();
  hideT = setTimeout(function(){ d.t.hd.h.visible = false; kick(); }, 1600);
}

// ─── drawing: only while something moves ───
function rel(el, rr){ var r = el.getBoundingClientRect(); return {left: r.left - rr.left, top: r.top - rr.top, right: r.right - rr.left, bottom: r.bottom - rr.top, width: r.width, height: r.height}; }
function frame(){
  raf = 0;
  if(!S.root || !S.root.isConnected || !S.root.offsetParent) return;   // the board is not on screen
  var R = X.renderer, canvas = R.domElement, mapEl = S.root.querySelector('.dm-map');
  var on = Object.keys(X.trucks).filter(function(id){ return X.trucks[id].hd.h.visible && X.trucks[id].pos; });
  if(!on.length || !S.mapOpen){ canvas.style.display = 'none'; return; }   // nothing drives: no canvas at all
  var now = performance.now(), rr = S.root.getBoundingClientRect(), mr = rel(mapEl, rr), pr = Math.min(2, window.devicePixelRatio || 1);
  // the canvas covers the map only; the camera keeps the board's pixels, so toBoard still places the truck
  canvas.style.display = 'block';
  canvas.style.left = mr.left + 'px'; canvas.style.top = mr.top + 'px'; canvas.style.width = mr.width + 'px'; canvas.style.height = mr.height + 'px';
  if(canvas.width !== Math.round(mr.width * pr) || canvas.height !== Math.round(mr.height * pr)){ R.setPixelRatio(pr); R.setSize(mr.width, mr.height, false); }
  X.cam.left = mr.left; X.cam.right = mr.right; X.cam.top = -mr.top; X.cam.bottom = -mr.bottom; X.cam.updateProjectionMatrix();
  S.mapRect = mapEl.getBoundingClientRect();
  if(drv) stepDrive(now, rr);
  on.forEach(function(id){
    var t = X.trucks[id], s = toBoard(t.pos, rr); if(!s) return;
    t.hd.h.position.set(s.x, -s.y, 0); t.hd.yaw.rotation.y = t.heading;
  });
  R.render(X.mapScene, X.cam);
  kick();   // keep drawing while a truck is on the map; it is hidden 1.6 s after its drive ends
}

window.DispatchMap = {render: render};
})();

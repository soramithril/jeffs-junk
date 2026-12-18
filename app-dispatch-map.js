// ─── DISPATCH: the page (Jake, 2026-11-09; one page since 2026-12-17) ───
// The day's bin stops on a dark Google map, and every working driver's stop list
// beside it. There is ONE way to give out a stop: click it (a pin on the map or a row
// in a list) and pick a driver from its menu, which shows what the move does to each
// driver's day. Dragging a row onto a driver does the same. Nothing is taken off a
// driver by a stray click: "Take it off" is a worded button in the menu.
// Every write goes through dispatchAssignJob, and every time comes from
// dispatchSimulateLane, including the dump and yard trips between stops.
// The 3D layer (three.js, loaded only here) is decoration: a crew guy on each card who
// waves and cheers, and a truck that drives a new stop's leg along real roads.
(function(){
'use strict';

// The site's browser map key, the same one the office TV and Winter routes use. It is
// public by design: locked to soramithril.github.io and to the Maps JavaScript API.
var GMAPS_KEY = 'AIzaSyDP9mUAQ0DCWBt8GRQN6649senq4hIDIG8';
var THREE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
// Hats tell the guys apart (same skin for everyone; shirt = the driver's own colour).
var HATS = {jordan: ['cap', '#1e3a8a'], kevin: ['hard', '#facc15'], neil: ['toque', '#7f1d1d'], max: ['bucket', '#57534e']};
var DEFAULT_HAT = ['cap', '#374151'];
var DAY_MINS = DISPATCH_DAY_MINS;   // the 8-hour day the load bar measures against

var S = {ctx: null, sims: {}, root: null, picked: null, pending: null, hidden: null, pop: null, newRow: null,
         map: null, layer: null, lines: [], fitted: null, mapLoading: false,
         clock: null, playing: false, playDate: null, menu: null, help: false};

// ─── small helpers ───
function find(id){ return S.ctx.jobs.find(function(j){ return String(j.id) === String(id); }); }
// While plans are up this is the chosen plan's driver, so the page draws (and plays) that plan.
function curOf(j){ return dispatchProposedCrewId(j); }
function colOf(c){ return c.color || crewAvatarColor(c.id); }
function nameOf(id){ var c = dispatchCrewById(id); return c ? c.name : ''; }
function hatOf(c){ return HATS[String(c.name || '').trim().toLowerCase()] || DEFAULT_HAT; }
function sizeN(j){ var n = parseInt(j.binSize, 10); return isNaN(n) ? null : n; }
function tagHtml(j){ return '<span class="dm-tag" style="background:' + binSizeColor(j.binSize) + '">' + (sizeN(j) || 'BIN') + '</span>'; }
function legHtml(j){ return '<span class="dm-leg ' + (j._isPickup ? 'pick' : 'drop') + '">' + (j._isPickup ? 'Pickup' : 'Drop') + '</span>'; }
function stopTxt(j){ return escHtml(j.address || j.name || ('#' + j.id)) + ' <small>&middot; ' + escHtml(j.city || '—') + '</small>'; }
function bigWarn(j, crewId){ return dispatchNeedsBigTruck(j) && crewId && crewId !== dispatchBigTruckDriverId(); }
function townOf(j){ return dispatchCityResolve(j.city) || String(j.city || '').trim(); }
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

// ─── styles (kept in this file so the page stays out of style.css) ───
var CSS = ''
+ '.dm{position:relative;display:flex;flex-direction:column;gap:12px;min-height:560px}'
+ '.dm-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}'
+ '.dm-head h1{margin:0;font-size:22px;font-weight:700;letter-spacing:-.3px;color:var(--text)}'
+ '.dm-day{display:inline-flex;align-items:center;border:1px solid var(--border);border-radius:999px;background:var(--surface);padding:2px}'
+ '.dm-day button{border:0;background:none;width:30px;height:30px;border-radius:50%;color:var(--text);font-size:19px;line-height:1;cursor:pointer;font-family:inherit}'
+ '.dm-day button:hover{background:var(--surface2)}'
+ '.dm-day span{padding:0 8px;font-weight:600;font-size:13.5px;color:var(--text);white-space:nowrap}'
+ '.dm-day small{color:var(--accent);font-weight:700;margin-left:6px;font-size:12px}'
+ '.dm-chips{display:inline-flex;gap:6px;flex-wrap:wrap}'
+ '.dm-chip{display:inline-flex;align-items:center;gap:5px;border-radius:999px;padding:5px 11px;font-weight:600;font-size:12.5px;background:var(--surface);border:1px solid var(--border);color:var(--muted);white-space:nowrap}'
+ '.dm-chip b{color:var(--text);font-size:14px}'
+ '.dm-chip.warn{background:rgba(245,158,11,.14);border-color:rgba(245,158,11,.5);color:#d97706}.dm-chip.warn b{color:#d97706}'
+ '.dm-chip.good{background:rgba(34,197,94,.13);border-color:rgba(34,197,94,.45);color:var(--accent)}'
+ '.dm-acts-top{margin-left:auto;display:inline-flex;gap:6px;align-items:center}'
+ '.dm-btn{border:1px solid var(--border);background:var(--surface);color:var(--text);border-radius:10px;padding:7px 13px;font-weight:600;font-size:12.5px;cursor:pointer;font-family:inherit;white-space:nowrap}'
+ '.dm-btn:hover{background:var(--surface2)}'
+ '.dm-btn.on{background:var(--surface2)}'
+ '.dm-btn.go{background:var(--accent);border-color:transparent;color:#fff;font-weight:700}.dm-btn.go:hover{filter:brightness(1.08);background:var(--accent)}'
+ '.dm-play{position:absolute;right:12px;top:12px;z-index:4;display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:12px;background:rgba(14,20,17,.9);border:1px solid rgba(255,255,255,.14);color:#fff}'
+ '.dm-play[hidden]{display:none}'
+ '@container (max-width:860px){.dm-hint{display:none}}'   // a narrow map has no room for the hint beside the Play bar
+ '.dm-play button{border:0;background:#16a34a;color:#fff;border-radius:8px;padding:6px 11px;font:700 12.5px Inter,system-ui,sans-serif;cursor:pointer;white-space:nowrap}'
+ '.dm-play button[data-playstop]{background:transparent;border:1px solid rgba(255,255,255,.25);padding:5px 9px}'
+ '.dm-play input{width:190px;accent-color:#22c55e;cursor:pointer}'
+ '.dm-clock{font:700 15px Inter,system-ui,sans-serif;min-width:64px;text-align:right;font-variant-numeric:tabular-nums}'
+ '.dm-truck{transform:translate(-50%,-50%);z-index:60000;pointer-events:none;padding:4px 9px;border-radius:999px;background:var(--c);color:#fff;font:700 12px/1 Inter,system-ui,sans-serif;border:2px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.55);white-space:nowrap}'
+ '.dm-pin.done{opacity:.25}'
+ '.dm-body{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) 460px;gap:14px}'
+ '.dm-mapc{container-type:inline-size;position:relative;isolation:isolate;border-radius:18px;overflow:hidden;background:#141a17;border:1px solid var(--border);min-height:0}'
+ '.dm-map{position:absolute;inset:0}'
+ '.dm-maperr{position:absolute;inset:0;display:grid;place-items:center;color:#c3cbc6;font-size:14px;padding:20px;text-align:center}'
+ '.dm-hint{position:absolute;left:12px;top:12px;z-index:3;max-width:340px;padding:9px 12px;border-radius:12px;background:rgba(14,20,17,.86);border:1px solid rgba(255,255,255,.12);font-size:12.5px;line-height:1.45;color:#d3d9d5;pointer-events:none}'
+ '.dm-hint b{color:#fff}'
+ '.dm-key{position:absolute;left:12px;bottom:12px;z-index:3;display:flex;flex-wrap:wrap;gap:12px;align-items:center;padding:8px 12px;border-radius:12px;background:rgba(14,20,17,.86);border:1px solid rgba(255,255,255,.12);font-size:11.5px;color:#d3d9d5;pointer-events:none;max-width:calc(100% - 24px)}'
+ '.dm-key span{display:inline-flex;gap:6px;align-items:center}'
+ '.dm-key i{display:inline-block;width:15px;height:15px;background:#64748b;border:1.5px solid #fff;border-radius:50%}'
+ '.dm-key i.sq{border-radius:4px}.dm-key i.un{background:transparent;border:1.5px dashed #fbbf24}'
+ '.dm-key i.ln{width:22px;height:0;border:0;border-top:3px solid #94a3b8;border-radius:0;background:none}'
+ '.dm-key .lost{color:#fbbf24;font-weight:600}'
// pins and labels live inside Google's overlay pane
+ '.dm-layer>*{position:absolute}'
+ '.dm-pin{transform:translate(-50%,-50%);width:30px;height:30px;padding:0;margin:0;display:grid;place-items:center;font-family:"Bebas Neue",Impact,sans-serif;font-size:17px;line-height:1;color:#fff;background:var(--c);border:2px solid rgba(255,255,255,.92);border-radius:50%;box-shadow:0 4px 12px rgba(0,0,0,.5);cursor:pointer;transition:opacity .25s}'
+ '.dm-pin.pick{border-radius:9px}'
+ '.dm-pin:hover{filter:brightness(1.2)}'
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
+ '.dm-base{transform:translate(-50%,-50%);font:700 10px/1 Inter,system-ui,sans-serif;letter-spacing:1px;padding:4px 8px;border-radius:999px;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.5);pointer-events:none}'
+ '.dm-base.yard{background:#16a34a}.dm-base.dump{background:#57534e}'
// the column
+ '.dm-col{overflow:auto;display:flex;flex-direction:column;gap:10px;min-height:0;padding:2px 4px 8px 2px}'
+ '.dm-card{background:var(--surface);border:1px solid var(--border);border-radius:16px;color:var(--text)}'
+ '.dm-note{padding:10px 14px;font-size:12.5px;line-height:1.5;flex:none}'
+ '.dm-note.warn{border-left:4px solid #f59e0b}'
+ '.dm-note h4{margin:0 0 4px;font-size:13.5px;font-weight:800}'
+ '.dm-work{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:12px;color:var(--muted);padding:2px 4px;flex:none}'
+ '.dm-work button{border:1px solid var(--border);background:var(--surface);color:var(--muted);border-radius:999px;padding:4px 11px;font-weight:600;font-size:12px;cursor:pointer;font-family:inherit}'
+ '.dm-work button.on{border-color:var(--c);background:color-mix(in srgb,var(--c) 14%,transparent);color:var(--c)}'
+ '.dm-wait{padding:12px 14px;flex:none;border-color:rgba(245,158,11,.45);background:linear-gradient(180deg,rgba(245,158,11,.12),rgba(245,158,11,.04))}'
+ '.dm-wait.done{border-color:rgba(34,197,94,.45);background:linear-gradient(180deg,rgba(34,197,94,.13),rgba(34,197,94,.04))}'
+ '.dm-wait h3{margin:0 0 6px;font-size:14px;font-weight:700;display:flex;align-items:center;gap:8px;color:#d97706}'
+ '.dm-wait.done h3{color:var(--accent);margin:0}'
+ '.dm-wait h3 .n{background:#f59e0b;color:#1a1405;border-radius:999px;padding:0 8px;font-size:12px}'
+ '.dm-wait small.how{display:block;font-size:11.5px;color:var(--muted);font-weight:500;margin:-2px 0 4px}'
+ '.dm-tag{display:inline-block;min-width:30px;text-align:center;font-family:"Bebas Neue",Impact,sans-serif;font-size:15px;letter-spacing:.5px;line-height:1.3;color:#fff;border-radius:4px;padding:0 5px}'
+ '.dm-leg{display:inline-block;text-align:center;border-radius:5px;font-size:10.5px;font-weight:800;padding:1px 0;width:46px}'
+ '.dm-leg.drop{background:#eab308;color:#111}.dm-leg.pick{background:#3b82f6;color:#fff}'
+ '.dm-crew{padding:10px 14px 12px 8px;flex:none;transition:border-color .2s,box-shadow .2s}'
+ '.dm-crew.on{border-color:var(--c);box-shadow:0 0 0 1px var(--c),0 0 26px color-mix(in srgb,var(--c) 22%,transparent)}'
+ '.dm-over{outline:3px dashed var(--accent);outline-offset:-3px}'
+ '.dm-ch{display:flex;align-items:center;gap:8px;cursor:pointer}'
+ '.dm-gslot{width:62px;height:76px;flex:none;margin:-14px 0 -8px;position:relative}'
+ '.dm-gslot::after{content:"";position:absolute;left:12px;right:12px;bottom:4px;height:8px;border-radius:50%;background:radial-gradient(rgba(0,0,0,.4),transparent 70%)}'
+ '.dm-nm{font-weight:700;font-size:15px;display:flex;align-items:center;gap:6px}'
+ '.dm-nm i{width:10px;height:10px;border-radius:50%;background:var(--c);display:inline-block}'
+ '.dm-sub{color:var(--muted);font-size:11.5px}'
+ '.dm-big{margin-left:auto;text-align:right;line-height:1.05}'
+ '.dm-big b{font-size:22px;font-weight:700}'
+ '.dm-big small{display:block;color:var(--muted);font-size:11px}'
+ '.dm-cl{display:flex;justify-content:space-between;align-items:center;gap:8px;color:var(--muted);font-size:11.5px;margin:8px 0 5px 6px}'
+ '.dm-cl b{color:var(--text);font-weight:600}'
+ '.dm-cl a{font-size:11px;font-weight:600;color:#0d6efd;background:rgba(13,110,253,.08);border:1px solid rgba(13,110,253,.35);border-radius:6px;padding:2px 7px;white-space:nowrap;text-decoration:none}'
+ '.dm-load{height:7px;border-radius:9px;background:var(--surface2);overflow:hidden;margin-left:6px}'
+ '.dm-load i{display:block;height:100%;border-radius:9px;transition:width .5s}'
+ '.dm-miss{margin:7px 0 0 6px;font-size:11.5px;color:#d97706;font-weight:600}'
+ '.dm-folder{margin:7px 0 0 6px;font-size:11.5px;font-weight:600;border-radius:999px;padding:1px 9px;display:inline-block}'
+ '.dm-stops{margin:8px 0 0 6px;display:flex;flex-direction:column}'
+ '.dm-srow{display:grid;grid-template-columns:54px 46px 34px minmax(0,1fr) 16px;gap:7px;align-items:center;padding:4px 4px;margin:0 -4px;font-size:12px;border-radius:7px;cursor:pointer;border-top:1px solid var(--border)}'
+ '.dm-srow:hover,.dm-srow:focus-visible{background:var(--surface2);outline:none}'
+ '.dm-srow[draggable="true"]{cursor:grab}'
+ '.dm-srow .t{color:var(--muted);font-variant-numeric:tabular-nums;font-size:11.5px}'
+ '.dm-srow .st{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
+ '.dm-srow .st small{color:var(--muted)}'
+ '.dm-srow .dots{color:var(--muted);font-size:14px;line-height:1;text-align:center}'
+ '.dm-srow .tags{grid-column:2/-1;display:flex;flex-wrap:wrap;gap:4px 6px;align-items:center}'
+ '.dm-srow.new{animation:dmRow .9s ease}'
+ '.dm-t{font-size:10.5px;font-weight:700;border-radius:5px;padding:1px 6px;white-space:nowrap}'
+ '.dm-trip{display:grid;grid-template-columns:54px minmax(0,1fr);gap:7px;padding:2px 4px;margin:0 -4px;font-size:11.5px;color:var(--muted)}'
+ '.dm-trip .t{font-variant-numeric:tabular-nums}'
+ '.dm-trip span+span::before{content:"\\21B3  ";opacity:.7}'
+ '@keyframes dmRow{from{background:rgba(134,239,172,.3)}to{background:transparent}}'
+ '.dm-acts{display:flex;gap:6px;margin:10px 0 0 6px;flex-wrap:wrap}'
+ '.dm-acts button{border:1px solid var(--border);background:var(--surface2);color:var(--text);border-radius:9px;padding:5px 11px;font-weight:600;font-size:12px;cursor:pointer;font-family:inherit}'
+ '.dm-empty{padding:10px 6px 2px;font-size:12.5px;color:var(--muted)}'
// the stop menu
+ '.dm-menu{position:absolute;z-index:20;width:330px;max-width:calc(100% - 16px);background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:14px;box-shadow:0 18px 40px rgba(0,0,0,.35);overflow:hidden;font-size:12.5px}'
+ '.dm-mh{padding:10px 12px 8px;border-bottom:1px solid var(--border);line-height:1.4}'
+ '.dm-mh small{display:block;color:var(--muted);font-size:11.5px}'
+ '.dm-ml{padding:8px 12px 2px;font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.6px}'
+ '.dm-mo{display:flex;width:100%;align-items:center;gap:8px;padding:8px 12px;border:0;border-bottom:1px solid var(--border);background:var(--surface);color:var(--text);font:inherit;font-size:12.5px;cursor:pointer;text-align:left}'
+ '.dm-mo:hover{background:var(--surface2)}'
+ '.dm-mo i{width:10px;height:10px;border-radius:50%;flex:none}'
+ '.dm-mo .h{margin-left:auto;font-family:ui-monospace,monospace;font-size:11px;color:var(--muted);white-space:nowrap}'
+ '.dm-mo .h b{color:var(--text)}.dm-mo .h b.bad{color:var(--bad)}'
+ '.dm-mo .w{display:block;font-size:11px;color:#b45309;font-weight:600}'
+ '.dm-mo[disabled]{cursor:default;background:rgba(34,197,94,.08)}'
+ '.dm-mo.off{color:var(--muted)}'
+ '.dm-mnote{padding:7px 12px;font-size:11.5px;color:var(--muted);border-bottom:1px solid var(--border);line-height:1.4}'
+ '.dm-mnote button{border:0;background:none;padding:0;color:#0d6efd;font:inherit;font-weight:600;cursor:pointer}'
+ '.dm-mlink{display:block;padding:8px 12px;color:#0d6efd;text-decoration:none;font-weight:600}'
// the 3D layer: see-through, clicks pass straight through it
+ '.dm-fx{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:6}'
+ '.dm-stamp{position:absolute;left:calc(50% - 230px);top:50%;z-index:9;font-family:"Bebas Neue",Impact,sans-serif;font-size:54px;letter-spacing:4px;color:#86efac;border:4px solid #86efac;border-radius:14px;padding:4px 22px 0;background:rgba(14,20,17,.78);transform:translate(-50%,-50%) rotate(-6deg);pointer-events:none;animation:dmStamp 2.8s ease forwards;white-space:nowrap}'
+ '@keyframes dmStamp{0%{opacity:0;transform:translate(-50%,-50%) rotate(-6deg) scale(2)}12%{opacity:1;transform:translate(-50%,-50%) rotate(-6deg) scale(1)}80%{opacity:1}100%{opacity:0}}'
+ '@media (max-width:900px){.dm-play input{width:110px}.dm{min-height:0}.dm-body{display:flex;flex-direction:column}.dm-mapc{height:58vh;flex:none}.dm-col{overflow:visible}.dm-hint{display:none}.dm-acts-top{margin-left:0}.dm-stamp{left:50%;font-size:32px}}'
+ '@media (prefers-reduced-motion:reduce){.dm-pin.pop,.dm-pin.un,.dm-srow.new,.dm-stamp{animation-duration:.01s;animation-iteration-count:1}}';

// ─── the page ───
function buildRoot(){
  var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  var r = document.createElement('div');
  r.className = 'dm';
  r.innerHTML = '<div class="dm-head"></div>'
    + '<div class="dm-body"><section class="dm-mapc"><div class="dm-map"></div><div class="dm-hint"></div><div class="dm-key"></div><div class="dm-play" hidden></div></section>'
    + '<section class="dm-col"></section></div><canvas class="dm-fx" aria-hidden="true"></canvas>';
  r.addEventListener('click', onClick);
  r.addEventListener('keydown', function(e){
    if(e.key === 'Escape' && S.menu){ closeMenu(); return; }
    var el = e.target.closest && e.target.closest('.dm-srow[data-job]');
    if(el && (e.key === 'Enter' || e.key === ' ')){ e.preventDefault(); openMenu(el.dataset.job, el); }
  });
  // Dragging a row onto a driver card (or onto "Needs a driver") is the same move as the menu.
  r.addEventListener('dragstart', function(e){
    var el = e.target.closest && e.target.closest('.dm-srow[data-job]');
    if(!el) return;
    closeMenu();
    e.dataTransfer.setData('text/plain', el.dataset.job);
    e.dataTransfer.effectAllowed = 'move';
  });
  r.addEventListener('dragover', function(e){
    var t = e.target.closest && e.target.closest('[data-drop]');
    if(!t) return;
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
    r.querySelectorAll('.dm-over').forEach(function(x){ x.classList.remove('dm-over'); });
    if(!t) return;
    e.preventDefault();
    var id = e.dataTransfer.getData('text/plain');
    if(id) give(id, t.dataset.drop, true);
  });
  r.querySelector('.dm-col').addEventListener('scroll', function(){ closeMenu(); kick(); });
  window.addEventListener('resize', function(){ fitHeight(); kick(); });
  window.addEventListener('scroll', kick, {passive: true});
  document.addEventListener('mousedown', function(e){ if(S.menu && !e.target.closest('.dm-menu')) closeMenu(); });
  S.root = r;
}
// The board fills the window under the app's header, so the map is as big as it can be.
function fitHeight(){
  if(!S.root || !S.root.isConnected || isMobileView()){ if(S.root) S.root.style.height = ''; return; }
  var top = S.root.getBoundingClientRect().top + window.scrollY;
  S.root.style.height = Math.max(560, window.innerHeight - top - 16) + 'px';
}

function drawHead(){
  var c = S.ctx, n = c.jobs.length, drops = c.jobs.filter(function(j){ return !j._isPickup; }).length, un = c.unassigned.length, d = dayLabel();
  var h = '<h1>Dispatch</h1>'
    + '<div class="dm-day"><button onclick="dispatchShiftDate(-1)" title="Previous day" aria-label="Previous day">&lsaquo;</button>'
    + '<span>' + d.long + (d.rel ? '<small>' + d.rel + '</small>' : '') + '</span>'
    + '<button onclick="dispatchShiftDate(1)" title="Next day" aria-label="Next day">&rsaquo;</button></div>'
    + (d.today ? '' : '<button class="dm-btn" onclick="_dispatchDate=null;renderDispatch()">Back to today</button>')
    + '<span class="dm-chips" data-tour="dispatch-summary">';
  if(n) h += un ? '<span class="dm-chip warn"><b>' + un + '</b> need' + (un === 1 ? 's' : '') + ' a driver</span>' : '<span class="dm-chip good">Every stop has a driver</span>';
  h += '<span class="dm-chip"><b>' + n + '</b> stop' + (n === 1 ? '' : 's') + '</span>'
    + (n ? '<span class="dm-chip"><b>' + drops + '</b> drop' + (drops === 1 ? '' : 's') + ' &middot; <b>' + (n - drops) + '</b> pickup' + (n - drops === 1 ? '' : 's') + '</span>' : '')
    + '</span>'
    + '<span class="dm-acts-top">'
    + '<button class="dm-btn go" data-tour="dispatch-fill" onclick="dispatchMakePlans()" title="Works out an even day for the drivers who are working and shows it on the map. Nothing saves until you press Use.">Suggest a plan</button>'
    + '<button class="dm-btn" onclick="dispatchUndoLastChange()" title="Puts back the last driver change YOU made on this day. It shows what it will undo first.">Undo my last change</button>'
    + '<button class="dm-btn' + (S.help ? ' on' : '') + '" data-help data-tour="dispatch-combo-info" title="What the words and colours mean, and how the times are worked out">How it works</button>'
    + '</span>';
  S.root.querySelector('.dm-head').innerHTML = h;
}

// The tags on a stop row: what a person needs to know, in words.
function stopTags(j, step, crewId){
  var out = '', real = (j._isPickup ? j.pickupCrewId : j.dropoffCrewId) || '';
  if(crewId !== real){
    var was = dispatchCrewById(real);
    out += '<span class="dm-t" style="color:#b45309;background:#f59e0b22" title="The plan on screen moves it here. Nothing is saved until Use Plan.">' + (was ? 'Plan: from ' + escHtml(was.name) : 'Plan: was waiting for a driver') + '</span>';
  }
  var ap = dispatchApptOf(j);
  if(ap != null) out += '<span class="dm-t" style="color:#fff;background:#be123c" title="The customer was promised this time">' + (j._isPickup ? 'Pick up by ' : 'There by ') + dispatchFmtClock(ap) + '</span>';
  if(j._partnerId){
    var p = find(j._partnerId), where = p ? escHtml(p.address || p.city || '') : '';
    var k = String(j._kind);
    if(k.indexOf('swap') === 0) out += '<span class="dm-t" style="color:#15803d;background:rgba(34,197,94,.12)" title="Pickup and drop at the same address: one visit">Swap-out</span>';
    else if(k.indexOf('stack') === 0) out += '<span class="dm-t" style="color:#7c3aed;background:rgba(124,58,237,.12)" title="Two 14 yd drops on one trip: the regular bin rides inside the low-wide">Two bins, one trip (' + where + ')</span>';
    else out += '<span class="dm-t" style="color:#0369a1;background:rgba(14,165,233,.12)" title="A drop and a pickup close together: one truck drops the new bin, then picks up the full one">Pair: ' + (j._isPickup ? 'drop' : 'pickup') + ' at ' + where + '</span>';
  }
  if(step && step.earlyPickup) out += '<span class="dm-t" style="color:#92400e;background:#f59e0b22" title="Pickups wait for 10 AM, except in towns ' + DISPATCH_FAR_TOWN_MINS + '+ minutes out">Pickup before 10 (far town)</span>';
  if(bigWarn(j, crewId)) out += '<span class="dm-t" style="color:#92400e;background:#f59e0b22" title="A loaded ' + binSizeLabel(j.binSize) + ' needs the big truck">&#9888; ' + DISPATCH_BIG_TRUCK_DRIVER + ' only</span>';
  if(j._cityUnknown) out += '<span class="dm-t" style="color:#d97706;background:#f59e0b18" title="The town is not in the drive-time list, so the drive is a 20 minute guess">Time is a guess</span>';
  return out;
}
function stopRow(j, step, crewId){
  var t = step ? dispatchFmtClock(step.arrive) : '';
  var tags = stopTags(j, step, crewId) + (crewId ? dispatchFolderBtnHtml(j, crewId) : '');
  return '<div class="dm-srow' + (String(j.id) === String(S.newRow) ? ' new' : '') + '" data-job="' + j.id + '" draggable="true" role="button" tabindex="0"'
    + ' title="' + escHtml((j.name || '—') + ' · ' + (j.address || '') + ', ' + (j.city || '') + ' · #' + j.id) + '. Click to give it to a driver, or drag it.">'
    + '<span class="t">' + t + '</span>' + legHtml(j) + tagHtml(j) + '<span class="st">' + stopTxt(j) + '</span><span class="dots" aria-hidden="true">&#8943;</span>'
    + (tags ? '<span class="tags">' + tags + '</span>' : '') + '</div>';
}
function tripRows(trips){
  return trips.map(function(tr){ return '<div class="dm-trip"><span class="t">' + dispatchFmtClock(tr.arrive) + '</span><span>' + dispatchTripText(tr) + ' &middot; ' + dispatchFmtTotal(tr.leave - tr.arrive) + '</span></div>'; }).join('');
}
function crewCard(id){
  var c = dispatchCrewById(id); if(!c) return '';
  var sim = S.sims[id], jobs = S.ctx.byLane[id] || [], on = S.picked === id;
  var drops = jobs.filter(function(j){ return !j._isPickup; }).length, picks = jobs.length - drops;
  var span = sim ? Math.round(sim.endMins - sim.startMins) : 0, pct = Math.min(100, Math.round(span / DAY_MINS * 100));
  var bar = pct < 60 ? 'var(--accent)' : pct < 90 ? '#f59e0b' : '#ef4444';
  // A finish time is only claimed when a promised time anchors the clock.
  var when = !sim ? 'No stops yet' : sim.anchored ? 'Leave by <b>' + dispatchFmtClock(sim.startMins) + '</b> &middot; back ~<b>' + dispatchFmtClock(sim.endMins) + '</b>' : 'No promised times, so times are shown from 8:00am';
  var url = sim ? dispatchMapsRouteUrl(sim.ordered) : null;
  var h = '<div class="dm-card dm-crew' + (on ? ' on' : '') + '" data-drop="' + id + '" style="--c:' + colOf(c) + '">'
    + '<div class="dm-ch" data-focus="' + id + '" title="' + (on ? 'Show every driver on the map' : 'Show only ' + escHtml(c.name) + '&rsquo;s run on the map') + '"><span class="dm-gslot" data-guy="' + id + '"></span><div><div class="dm-nm"><i></i>' + escHtml(c.name) + '</div>'
    + '<div class="dm-sub">' + jobs.length + ' stop' + (jobs.length === 1 ? '' : 's') + ' &middot; ' + drops + ' drop' + (drops === 1 ? '' : 's') + ', ' + picks + ' pickup' + (picks === 1 ? '' : 's') + '</div></div>'
    + '<div class="dm-big"><b>' + (sim ? dispatchFmtTotal(span) : '&ndash;') + '</b><small>on the road</small></div></div>'
    + '<div class="dm-cl"><span>' + when + '</span>' + (url ? '<a href="' + url + '" target="_blank" rel="noopener" title="Open these stops in order in Google Maps">Google Maps</a>' : '') + '</div>'
    + '<div class="dm-load" title="' + pct + '% of an 8-hour day"><i style="width:' + pct + '%;background:' + bar + '"></i></div>';
  if(sim && sim.misses) h += '<div class="dm-miss">&#9888; Misses ' + sim.misses + ' promised time' + (sim.misses === 1 ? '' : 's') + '</div>';
  if(jobs.length){
    var filed = jobs.filter(function(x){ return dispatchFolderState(x, id).state === 'filed'; }).length, allIn = filed === jobs.length;
    h += '<span class="dm-folder" title="The office prints a sheet for every stop and puts it in the driver&rsquo;s folder. Tick each stop once its sheet is in." style="' + (allIn ? 'background:rgba(22,163,74,.12);color:#15803d' : 'background:#fdf1dc;color:#854d0e') + '">&#128193; Printed sheets in ' + escHtml(c.name) + '&rsquo;s folder: ' + filed + ' of ' + jobs.length + (allIn ? ' &#10003;' : '') + '</span>';
  }
  if(!sim){
    h += '<div class="dm-empty">Drag a stop here, or click a stop and pick ' + escHtml(c.name) + '.</div>';
  } else {
    h += '<div class="dm-stops">';
    sim.steps.forEach(function(s){ h += tripRows(s.trips) + stopRow(s.job, s, id); });
    h += tripRows(sim.homeTrips) + '<div class="dm-trip"><span class="t">' + dispatchFmtClock(sim.endMins) + '</span><span>Back at the yard</span></div>';
    h += '</div>';
    if(sim.warnings.length) h += '<div class="dm-miss">&#9888; ' + sim.warnings.join('; ') + '</div>';
    h += '<div class="dm-acts"><button data-play="' + id + '">&#9654; Play ' + escHtml(c.name) + '&rsquo;s run</button></div>';
  }
  return h + '</div>';
}
function helpCard(){
  return '<div class="dm-card dm-note"><h4>How this page works</h4>'
    + '<b>Give out a stop:</b> click it, on the map or in a list, and pick a driver. The menu shows each driver&rsquo;s day before and after. You can also drag a stop onto a driver, or back onto &ldquo;Needs a driver&rdquo;. Stops that belong together (a pair, a swap-out, two bins on one trip) move together.<br>'
    + '<b>Suggest a plan</b> works out an even day for whoever is working. Nothing saves until you press Use.<br>'
    + '<b>Times:</b> a truck carries one bin. After a pickup it goes to the dump; the empty bin then goes straight to the next drop if it is the same size, or back to the yard. Those trips are listed between the stops. Pickups wait until 10 AM, except in towns ' + DISPATCH_FAR_TOWN_MINS + '+ minutes out.<br>'
    + '<b>Words on a stop:</b> <i>Pair</i> = a drop and a pickup close together, done by one truck. <i>Swap-out</i> = drop and pickup at the same address. <i>Two bins, one trip</i> = two 14 yd drops ride out together. <i>' + DISPATCH_BIG_TRUCK_DRIVER + ' only</i> = a loaded 4 or 7 yd needs his truck. <i>Time is a guess</i> = the town is not in the drive-time list.<br>'
    + '<b>Folder:</b> tick a stop once its printed sheet is in that driver&rsquo;s folder. It turns orange if the stop moves to someone else.</div>';
}
function workRow(){
  var c = S.ctx, h = '<div class="dm-work" data-tour="dispatch-working"><span>Working this day:</span>';
  if(!crewMembers.length) return h + '<span>No crew members yet.</span></div>';
  crewMembers.forEach(function(m){
    var on = c.laneIds.indexOf(m.id) >= 0, busy = (c.byLane[m.id] || []).length;
    var cst = (typeof crewStatusForDate === 'function') ? crewStatusForDate(m.id, c.date) : {state: 'free', label: ''};
    var tip = busy ? escHtml(m.name) + ' has stops this day, so stays on. Move the stops first.' : (cst.state !== 'free' ? escHtml(cst.label || '') : 'Click to switch ' + escHtml(m.name) + (on ? ' off' : ' on') + ' for this day');
    h += '<button class="' + (on ? 'on' : '') + '" data-work="' + m.id + '" style="--c:' + colOf(m) + '" title="' + tip + '">' + (on ? '&#10003; ' : '+ ') + escHtml(m.name)
      + (cst.state === 'off' ? ' &middot; off' : cst.state === 'partial' ? ' &middot; part day' : '') + '</button>';
  });
  return h + '</div>';
}
function drawCol(){
  var c = S.ctx, un = c.unassigned, h = '';
  if(c.planning) h += dispatchPreviewBannerHtml();
  if(S.help) h += helpCard();
  if(!c.planning){
    var splits = dispatchSplitTowns(c.byLane);
    if(splits.length) h += '<div class="dm-card dm-note warn"><h4>&#9888; ' + splits.map(function(s){ return escHtml(dispatchSplitText(s)); }).join('<br>&#9888; ') + '</h4>One truck can usually do a far town&rsquo;s stops in one trip. Click a stop to move it.</div>';
    h += dispatchMismatchBannerHtml();
  }
  h += workRow();
  if(!c.jobs.length) h += '<div class="dm-card dm-wait done"><h3>No bin stops on this day</h3></div>';
  else if(un.length) h += '<div class="dm-card dm-wait" data-drop="" data-tour="dispatch-unassigned"><h3>Needs a driver <span class="n">' + un.length + '</span></h3><small class="how">Click a stop to pick a driver, or drag it onto one.</small><div>' + un.map(function(j){ return stopRow(j, null, ''); }).join('') + '</div></div>';
  else h += '<div class="dm-card dm-wait done" data-drop="" data-tour="dispatch-unassigned"><h3>Every stop has a driver</h3><small class="how">Drag a stop here to take it off its driver.</small></div>';
  h += '<div data-tour="dispatch-lanes" style="display:flex;flex-direction:column;gap:10px">';
  if(!c.laneIds.length) h += '<div class="dm-card dm-note">Nobody is working this day yet. Switch on who is, above.</div>';
  c.laneIds.forEach(function(id){ h += crewCard(id); });
  h += '</div>';
  var col = S.root.querySelector('.dm-col'), top = col.scrollTop;
  col.innerHTML = h;
  col.scrollTop = top;
}
function drawHint(){
  var c = S.picked && dispatchCrewById(S.picked);
  S.root.querySelector('.dm-hint').innerHTML = c
    ? 'Showing <b>' + escHtml(c.name) + '&rsquo;s</b> run. Click their name again to show everyone.'
    : '<b>Click a stop</b> to give it to a driver. The lines show each truck&rsquo;s day, dump and yard trips included.';
  var lost = S.ctx.jobs.filter(function(j){ return !dispatchJobCoord(j); }).length;
  S.root.querySelector('.dm-key').innerHTML = '<span><i></i>Drop</span><span><i class="sq"></i>Pickup</span><span><i class="un"></i>Needs a driver</span><span><i class="ln"></i>Truck&rsquo;s run, via dump and yard</span><span>Number = bin size &middot; colour = driver</span>'
    + (lost ? '<span class="lost">' + lost + ' stop' + (lost === 1 ? ' is' : 's are') + ' still being found on the map</span>' : '');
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
function drawMenu(){
  var j = find(S.menu.id);
  if(!j){ closeMenu(); return; }
  var partner = menuPartner(j), hasPartner = !!dispatchMovePartner(j), owner = curOf(j), ownerC = dispatchCrewById(owner);
  var ap = dispatchApptOf(j);
  var h = '<div class="dm-mh"><b>' + (sizeN(j) ? sizeN(j) + ' yd ' : '') + (j._isPickup ? 'pickup' : 'drop') + '</b> &middot; ' + stopTxt(j)
    + '<small>' + escHtml(j.name || '—') + ' &middot; #' + j.id + (ap != null ? ' &middot; <b style="color:var(--bad)">' + (j._isPickup ? 'pick up by ' : 'there by ') + dispatchFmtClock(ap) + '</b>' : '')
    + ' &middot; ' + (ownerC ? 'on ' + escHtml(ownerC.name) : 'needs a driver') + '</small></div>';
  if(hasPartner){
    var p = find(j._partnerId);
    h += '<div class="dm-mnote">' + (partner ? 'Moves together with its ' + (p._isPickup ? 'pickup' : 'drop') + ' at ' + escHtml(p.address || p.city || '') + '. <button data-solo>Move only this stop</button>'
      : 'Moving only this stop. <button data-solo>Move it with its ' + (p._isPickup ? 'pickup' : 'drop') + '</button>') + '</div>';
  }
  h += '<div class="dm-ml">Give it to</div>';
  var opts = dispatchMoveOptions(j, partner);
  if(!opts.length) h += '<div class="dm-mnote">Nobody is working this day. Switch on who is, at the top of the list.</div>';
  opts.forEach(function(o){
    var c = dispatchCrewById(o.id);
    var warn = o.big ? DISPATCH_BIG_TRUCK_DRIVER + ' only: a loaded 4 or 7 yd needs his truck' : o.missMore ? 'Would miss a promised time' : '';
    var hours = o.has ? 'has it &middot; <b>' + dispatchFmtTotal(o.after.mins) + '</b>'
      : dispatchFmtTotal(o.before.mins) + ' &rarr; <b class="' + (o.after.mins > DAY_MINS ? 'bad' : '') + '">' + dispatchFmtTotal(o.after.mins) + '</b>';
    h += '<button class="dm-mo" ' + (o.has ? 'disabled' : 'data-give="' + o.id + '"') + '><i style="background:' + colOf(c) + '"></i><span>' + (o.has ? '&#10003; ' : '') + escHtml(c.name)
      + (warn ? '<span class="w">&#9888; ' + warn + '</span>' : '') + '</span><span class="h">' + hours + '</span></button>';
  });
  if(ownerC) h += '<button class="dm-mo off" data-give="">&#8617; Take it off ' + escHtml(ownerC.name) + ' (back to &ldquo;Needs a driver&rdquo;)</button>';
  var url = dispatchMapsRouteUrl([j]);
  if(url) h += '<a class="dm-mlink" href="' + url + '" target="_blank" rel="noopener">Open in Google Maps</a>';
  var m = S.root.querySelector('.dm-menu');
  if(!m){ m = document.createElement('div'); m.className = 'dm-menu'; m.setAttribute('role', 'dialog'); S.root.appendChild(m); }
  m.innerHTML = h;
  // Beside what was clicked, kept inside the board.
  var rr = S.root.getBoundingClientRect(), ar = S.menu.anchor.getBoundingClientRect();
  var left = Math.min(Math.max(8, ar.left - rr.left), rr.width - m.offsetWidth - 8);
  var top = ar.bottom - rr.top + 4;
  if(top + m.offsetHeight > rr.height - 8) top = Math.max(8, ar.top - rr.top - m.offsetHeight - 4);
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
  S.layer.setMap(S.map);
  S.map.addListener('bounds_changed', kick);
  S.map.addListener('dragstart', closeMenu);
  drawMapData();
}
function pinHtml(j){
  var owner = curOf(j), c = owner && dispatchCrewById(owner);
  var cls = 'dm-pin ' + (j._isPickup ? 'pick' : 'drop') + (owner ? '' : ' un')
    + (S.picked && owner !== S.picked ? ' dim' : '')
    + (String(S.hidden) === String(j.id) ? ' wait' : '') + (String(S.pop) === String(j.id) ? ' pop' : '');
  var p = dispatchJobCoord(j);
  var tip = (sizeN(j) ? sizeN(j) + ' yd ' : '') + (j._isPickup ? 'pickup' : 'drop') + ' · ' + (j.address || '') + ', ' + (j.city || '') + ' · ' + (c ? c.name : 'needs a driver') + '. Click to give it to a driver.';
  return '<button type="button" class="' + cls + '" data-job="' + j.id + '" data-lat="' + p.lat + '" data-lng="' + p.lng + '" style="--c:' + (c ? colOf(c) : '#64748b') + '" title="' + escHtml(tip) + '">'
    + (sizeN(j) || '?') + '<i>' + (j._isPickup ? '&uarr;' : '&darr;') + '</i>'
    + (dispatchNeedsBigTruck(j) ? '<b class="' + (bigWarn(j, owner) ? 'bad' : '') + '" title="' + DISPATCH_BIG_TRUCK_DRIVER + ' only">' + DISPATCH_BIG_TRUCK_DRIVER.charAt(0) + '</b>' : '') + '</button>';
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
    + jobs.map(pinHtml).join('');
  S.layer.div.innerHTML = h;
  drawRuns();
  drawTrucks();
  placeAll();
  if(S.fitted !== S.ctx.date){
    S.fitted = S.ctx.date;
    var b = new google.maps.LatLngBounds(); b.extend(YARD_LATLNG);
    jobs.forEach(function(j){ b.extend(dispatchJobCoord(j)); });
    if(jobs.length) S.map.fitBounds(b, 60); else { S.map.setCenter(YARD_LATLNG); S.map.setZoom(10); }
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
    var on = S.picked === id;
    S.lines.push(new google.maps.Polyline({map: S.map, path: path, clickable: false, strokeColor: colOf(c),
      strokeOpacity: on ? .95 : (S.picked ? .15 : .6), strokeWeight: on ? 4 : 3, zIndex: on ? 2 : 1,
      icons: [{icon: {path: google.maps.SymbolPath.FORWARD_OPEN_ARROW, scale: 2.2, strokeOpacity: on || !S.picked ? .9 : .2}, offset: '60px', repeat: '140px'}]}));
  });
}
function placeAll(){
  var pr = S.layer && S.layer.getProjection(); if(!pr) return;
  S.layer.div.querySelectorAll('[data-lat]').forEach(function(el){
    var p = pr.fromLatLngToDivPixel(new google.maps.LatLng(+el.dataset.lat, +el.dataset.lng));
    el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
    if(el.classList.contains('dm-pin')) el.style.zIndex = String(Math.round(p.y + 20000));
  });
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
  if((el = e.target.closest('[data-help]'))){ S.help = !S.help; drawHead(); drawCol(); return; }
  if((el = e.target.closest('[data-solo]'))){ e.stopPropagation(); S.menu.solo = !S.menu.solo; drawMenu(); return; }
  if((el = e.target.closest('[data-give]'))){ e.stopPropagation(); var id = S.menu.id, solo = S.menu.solo; closeMenu(); give(id, el.dataset.give, !solo); return; }
  if((el = e.target.closest('[data-work]'))){ dispatchToggleWorking(el.dataset.work); return; }
  if((el = e.target.closest('[data-job]'))){ e.stopPropagation(); if(S.menu && String(S.menu.id) === String(el.dataset.job)) closeMenu(); else openMenu(el.dataset.job, el); return; }
  if((el = e.target.closest('[data-focus]'))){ focusDriver(el.dataset.focus); return; }
}
// Click a driver's name: the map shows only their run. Again: everyone.
function focusDriver(id){
  S.picked = S.picked === id ? null : id;
  drawCol(); drawHint();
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
  S.newRow = j.id;
  guyPlay(p.to, 'cheer', 1.1);
  if(bigWarn(j, p.to)) toast('Heads up: only ' + DISPATCH_BIG_TRUCK_DRIVER + '\'s truck can pick up a loaded ' + binSizeLabel(j.binSize), 'warn');
  var sets = p.before && !S.ctx.unassigned.length;
  var dest = dispatchJobCoord(j);
  if(!dest || !S.map){ if(sets) allSet(); return; }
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
  S.ctx.laneIds.forEach(function(id, i){ setTimeout(function(){ guyPlay(id, 'cheer', 1.6); }, i * 120); });
}
// What the truck carries on the way to each point of its run (one bin at most):
// to a drop, that drop's empty bin; to a pickup, nothing; to the dump, the full bin;
// to the yard, whatever it still has.
function runCarries(pts){
  var bin = null, out = [];
  for(var i = 1; i < pts.length; i++){
    var pl = pts[i].place;
    if(typeof pl !== 'string'){
      out.push(pl._isPickup ? null : {size: sizeN(pl), loaded: false});
      bin = pl._isPickup ? {size: sizeN(pl), loaded: true} : null;
    } else {
      out.push(bin);
      if(pl === 'dump' && bin) bin = {size: bin.size, loaded: false};
      if(pl === 'yard') bin = null;
    }
  }
  return out;
}
function playRun(id){
  var sim = S.sims[id]; if(!sim || !S.map) return;
  var rp = runPoints(sim);
  if(rp.length < 3) return;
  toast(nameOf(id) + '\'s run, start to finish, with the dump and yard trips');
  drive(id, rp.map(function(x){ return x.p; }), runCarries(rp), function(){ toast(nameOf(id) + ' back at the yard' + (sim.anchored ? ' about ' + dispatchFmtClock(sim.endMins) : '')); });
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
  el.innerHTML = '<button type="button" data-playday></button>'
    + '<input type="range" min="' + r.lo + '" max="' + r.hi + '" step="1" aria-label="Time of day">'
    + '<b class="dm-clock"></b>'
    + '<button type="button" data-playstop title="Put the map back to the plan" aria-label="Stop playing">&#10005;</button>';
  el.querySelector('input').oninput = function(){
    S.playing = false; S.clock = +this.value;
    tick(); drawTrucks();
  };
  tick();
}
function togglePlay(){
  var r = playRange(); if(!r) return;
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
// Brings the bar in line with the clock: button label, slider, time, and the stop button.
function tick(){
  var el = S.root.querySelector('.dm-play'), inp = el.querySelector('input');
  if(!inp) return;
  el.querySelector('[data-playday]').innerHTML = S.playing ? '&#10073;&#10073; Pause' : '&#9654; Play the day';
  inp.value = Math.round(S.clock == null ? +inp.min : S.clock);
  el.querySelector('.dm-clock').textContent = S.clock == null ? '' : dispatchFmtClock(S.clock);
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
  if(S.playDate !== ctx.date){ S.playDate = ctx.date; S.clock = null; S.playing = false; }
  if(S.picked && ctx.laneIds.indexOf(S.picked) < 0) S.picked = null;
  S.sims = {};
  ctx.laneIds.forEach(function(id){ var l = ctx.byLane[id] || []; S.sims[id] = l.length ? dispatchSimulateLane(l) : null; });
  if(!S.root) buildRoot();
  if(S.root.parentNode !== host){ host.innerHTML = ''; host.appendChild(S.root); }
  closeMenu();
  var hit = takePending();
  if(!hit) S.newRow = null;
  drawHead(); drawCol(); drawHint(); drawPlay();
  fitHeight();
  ensureMap().then(function(){ if(hit) celebrate(hit); });
  ensure3d();
}

// ═══════════════════ the 3D layer ═══════════════════
// One see-through canvas over the board. Models stand on a ground plane tipped toward
// the viewer, so a model placed at a pixel keeps that pixel and still looks 3D. It
// draws only while something moves; the guys stand still until a person does something.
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
  if(X){ kick(); return; }
  loadThree().then(function(){ if(!X) X = build3d(S.root.querySelector('.dm-fx')); kick(); })
    .catch(function(e){ console.warn('Dispatch map: no 3D layer —', e.message); });
}
function kick(){ if(!raf && X && X.renderer) raf = requestAnimationFrame(frame); }
function guyPlay(id, kind, secs){ if(!X || !X.renderer) return; X.guy(id).play(kind, secs); }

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

  // ---- scenes: crew guys on the cards, trucks on the map
  var scene = new T.Scene(), mapScene = new T.Scene();
  var cam = new T.OrthographicCamera(0, 1, 0, -1, -2000, 2000);
  [scene, mapScene].forEach(function(sc){
    sc.add(new T.HemisphereLight(0xf2f7ff, 0x3a4a3f, 0.95));
    var sun = new T.DirectionalLight(0xfff4e0, 0.85); sun.position.set(-0.5, 0.9, 1.2); sc.add(sun);
    var rimL = new T.DirectionalLight(0xbfe9ff, 0.35); rimL.position.set(1, 0.4, -0.6); sc.add(rimL);
  });
  var TIP = 52 * Math.PI / 180, GUY_TIP = 14 * Math.PI / 180;
  function holder(tip, parent){ var h = new T.Group(), yaw = new T.Group(); h.rotation.x = tip; h.add(yaw); parent.add(h); return {h: h, yaw: yaw}; }

  // ---- a little crew guy, built in code
  var SKIN = 0xf1c9a5;
  function soft(c, o){ return new T.MeshStandardMaterial(Object.assign({color: c, roughness: 0.62, metalness: 0}, o || {})); }
  function sph(r, mat, x, y, z, p, sx, sy, sz){ var m = new T.Mesh(new T.SphereGeometry(r, 24, 18), mat); m.position.set(x, y, z); if(sx) m.scale.set(sx, sy, sz); p.add(m); return m; }
  function cyl2(rt, rb, h, mat, x, y, z, p){ var m = new T.Mesh(new T.CylinderGeometry(rt, rb, h, 24), mat); m.position.set(x, y, z); p.add(m); return m; }
  function buildGuy(c){
    var hat = hatOf(c), g = new T.Group(), skin = soft(SKIN), shirt = soft(colOf(c)), pants = soft(0x2f3a48), boot = soft(0x3b2a1e), dark = soft(0x1f2937, {roughness: 0.3});
    var hi = soft(0xe5e7eb, {roughness: 0.35, emissive: 0x222222});
    var body = new T.Group(); g.add(body);
    var legs = [], arms = [];
    [-1, 1].forEach(function(s){ var L = new T.Group(); L.position.set(s * 0.17, 0.62, 0); body.add(L);
      cyl2(0.13, 0.12, 0.44, pants, 0, -0.22, 0, L); sph(0.16, boot, 0, -0.48, 0.05, L, 1, 0.7, 1.35); legs.push(L); });
    cyl2(0.34, 0.39, 0.62, shirt, 0, 0.98, 0, body); sph(0.39, shirt, 0, 0.7, 0, body, 1, 0.55, 1);
    sph(0.34, shirt, 0, 1.28, 0, body, 1, 0.45, 1);
    cyl2(0.352, 0.37, 0.07, hi, 0, 0.92, 0, body);
    [-1, 1].forEach(function(s){ var A = new T.Group(); A.position.set(s * 0.4, 1.22, 0); body.add(A);
      cyl2(0.1, 0.09, 0.44, shirt, 0, -0.2, 0, A); sph(0.11, skin, 0, -0.45, 0, A); A.rotation.z = s * 0.18; arms.push(A); });
    var headG = new T.Group(); headG.position.set(0, 1.86, 0); body.add(headG);
    sph(0.5, skin, 0, 0, 0, headG, 1, 0.94, 0.96);
    [-1, 1].forEach(function(s){ sph(0.1, skin, s * 0.49, -0.02, 0, headG, 0.6, 1, 1);
      sph(0.065, dark, s * 0.17, 0.02, 0.45, headG, 1, 1.25, 0.6); sph(0.02, soft(0xffffff), s * 0.17 + 0.02, 0.06, 0.48, headG);
      sph(0.075, soft(0xf87171, {transparent: true, opacity: 0.5}), s * 0.27, -0.13, 0.4, headG, 1, 0.7, 0.4); });
    var smile = new T.Mesh(new T.TorusGeometry(0.11, 0.022, 8, 20, Math.PI), dark); smile.position.set(0, -0.12, 0.45); smile.rotation.z = Math.PI; headG.add(smile);
    var hc = soft(hat[1]);
    if(hat[0] === 'cap'){ var d1 = new T.Mesh(new T.SphereGeometry(0.52, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), hc); d1.position.y = 0.06; headG.add(d1);
      var brim = new T.Mesh(new T.CylinderGeometry(0.3, 0.3, 0.04, 24, 1, false, -Math.PI / 2, Math.PI), hc); brim.position.set(0, 0.07, 0.42); brim.scale.set(1.2, 1, 1); headG.add(brim);
      sph(0.06, soft(0xffffff), 0, 0.57, 0, headG); }
    if(hat[0] === 'hard'){ var d2 = new T.Mesh(new T.SphereGeometry(0.54, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), hc); d2.position.y = 0.08; headG.add(d2);
      cyl2(0.66, 0.66, 0.05, soft(0xeab308), 0, 0.09, 0.04, headG); cyl2(0.06, 0.06, 0.06, soft(0xeab308), 0, 0.6, 0, headG).scale.set(1, 1, 5); }
    if(hat[0] === 'toque'){ var d3 = new T.Mesh(new T.SphereGeometry(0.53, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), hc); d3.position.y = 0.06; d3.scale.set(1, 1.15, 1); headG.add(d3);
      cyl2(0.54, 0.54, 0.16, hc, 0, 0.1, 0, headG); sph(0.15, soft(0xffffff), 0, 0.68, 0, headG); }
    if(hat[0] === 'bucket'){ cyl2(0.38, 0.5, 0.36, hc, 0, 0.3, 0, headG); cyl2(0.72, 0.72, 0.04, hc, 0, 0.12, 0, headG); }
    g.userData = {body: body, arms: arms, legs: legs, head: headG};
    return g;
  }
  // wave = picked; cheer = given a stop, or the day is set
  function animGuy(u, kind, t, k){
    var L = u.arms[0], R = u.arms[1], f = Math.min(1, t * 4) * Math.min(1, (k - t) * 4 + 0.001);
    u.body.position.y = 0; u.head.rotation.z = 0; L.rotation.z = -0.18; R.rotation.z = 0.18;
    if(kind === 'wave'){ R.rotation.z = 0.18 + f * (2.15 + Math.sin(t * 14) * 0.4); u.head.rotation.z = Math.sin(t * 7) * 0.08 * f; u.body.position.y = Math.abs(Math.sin(t * 7)) * 0.05 * f; }
    if(kind === 'cheer'){ var hop = Math.abs(Math.sin(t * Math.PI * 2.2)); u.body.position.y = hop * 0.35 * f;
      L.rotation.z = -0.18 - f * 2.2; R.rotation.z = 0.18 + f * 2.2; u.head.rotation.z = Math.sin(t * 9) * 0.1 * f; }
  }
  var guys = {};
  function guy(id){
    if(guys[id]) return guys[id];
    var c = dispatchCrewById(id);
    if(!c) return {play: function(){}};
    var hd = holder(GUY_TIP, scene), m = buildGuy(c); m.scale.setScalar(27); hd.yaw.add(m);
    var a = {id: id, hd: hd, m: m, anim: null, play: function(kind, secs){ a.anim = {kind: kind, t0: performance.now(), k: secs}; kick(); }};
    return (guys[id] = a);
  }

  // ---- trucks: about 75 px long on the map, the driver popping out of the roof to wave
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
    var RS = 4.4 * PX_FT, rider = buildGuy(c); rider.scale.setScalar(RS); rider.position.set(6.2 * PX_FT, 9.6 * PX_FT - 1.15 * RS, 0);
    rider.userData.legs.forEach(function(l){ l.visible = false; });
    rider.rotation.order = 'YXZ'; rider.rotation.x = -(TIP - GUY_TIP);   // head and shoulders out of the roof, tipped toward you
    hd.yaw.add(rider);
    var shadow = new T.Mesh(new T.PlaneGeometry(34 * PX_FT, 11 * PX_FT), new T.MeshBasicMaterial({map: shadowTex(), transparent: true, depthWrite: false}));
    shadow.rotation.x = -Math.PI / 2; shadow.position.set(-1 * PX_FT, 0.05, 0); hd.yaw.add(shadow);
    hd.h.visible = false;
    return (trucks[id] = {hd: hd, slot: slot, riderObj: rider, rider: rider.userData, carry: null, pos: null, heading: 0});
  }
  // bin = {size, loaded} or null: what is on the back of the truck
  function setCarry(t, bin){
    if(t.carry){ t.slot.remove(t.carry); t.carry = null; }
    if(!bin || !BIN_FT[bin.size]) return;
    t.carry = binModel(bin.size, bin.loaded); t.carry.scale.setScalar(PX_FT); t.slot.add(t.carry);
  }
  function hideTrucks(){ Object.keys(trucks).forEach(function(k){ trucks[k].hd.h.visible = false; }); }

  return {renderer: renderer, scene: scene, mapScene: mapScene, cam: cam, TIP: TIP, guys: guys, guy: guy, trucks: trucks, truck: truck,
          setCarry: setCarry, hideTrucks: hideTrucks, animGuy: animGuy};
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
  if(!X || !X.renderer || reduceMotion){ done(); return; }
  var legs;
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
  var R = t.rider.arms[1]; R.rotation.z = 2.2 + Math.sin(now / 70) * 0.45; t.rider.head.rotation.z = Math.sin(now / 140) * 0.1;   // waving the whole way
  if(k >= 1){
    drv.i++;
    if(drv.i < drv.legs.length) beginLeg(); else endDrive();
  }
}
function endDrive(){
  if(!drv) return;
  var d = drv; drv = null;
  d.t.rider.arms[1].rotation.z = 0.18;
  d.done();
  hideT = setTimeout(function(){ d.t.hd.h.visible = false; kick(); }, 1600);
}

// ─── drawing: only while something moves ───
function rel(el, rr){ var r = el.getBoundingClientRect(); return {left: r.left - rr.left, top: r.top - rr.top, right: r.right - rr.left, bottom: r.bottom - rr.top, width: r.width, height: r.height}; }
function frame(){
  raf = 0;
  if(!S.root || !S.root.isConnected || !S.root.offsetParent) return;   // the board is not on screen
  var now = performance.now(), rr = S.root.getBoundingClientRect(), W = rr.width, H = rr.height, R = X.renderer, pr = Math.min(2, window.devicePixelRatio || 1);
  var canvas = R.domElement;
  if(canvas.width !== Math.round(W * pr) || canvas.height !== Math.round(H * pr)){ R.setPixelRatio(pr); R.setSize(W, H, false); }
  X.cam.left = 0; X.cam.right = W; X.cam.top = 0; X.cam.bottom = -H; X.cam.updateProjectionMatrix();
  S.mapRect = S.root.querySelector('.dm-map').getBoundingClientRect();
  var busy = false, col = rel(S.root.querySelector('.dm-col'), rr), mr = rel(S.root.querySelector('.dm-map'), rr);
  Object.keys(X.guys).forEach(function(id){
    var g = X.guys[id], el = S.root.querySelector('[data-guy="' + id + '"]');
    if(!el){ g.hd.h.visible = false; return; }
    var r = rel(el, rr);
    g.hd.h.visible = r.bottom > col.top && r.top < col.bottom;
    g.hd.h.position.set(r.left + r.width / 2, -(r.bottom - 8), 0);
    if(g.anim){
      var t = (now - g.anim.t0) / 1000;
      if(t >= g.anim.k || reduceMotion){ X.animGuy(g.m.userData, g.anim.kind, 0, 1); g.anim = null; }
      else { X.animGuy(g.m.userData, g.anim.kind, t, g.anim.k); busy = true; }
    }
  });
  // every card's guy exists, even before he first moves
  S.root.querySelectorAll('[data-guy]').forEach(function(el){ if(!X.guys[el.dataset.guy]){ X.guy(el.dataset.guy); busy = true; } });
  if(drv){ stepDrive(now, rr); busy = true; }
  Object.keys(X.trucks).forEach(function(id){
    var t = X.trucks[id]; if(!t.hd.h.visible || !t.pos) return;
    var s = toBoard(t.pos, rr); if(!s) return;
    t.hd.h.position.set(s.x, -s.y, 0); t.hd.yaw.rotation.y = t.heading; t.riderObj.rotation.y = -t.heading;   // the driver always turns to wave at you
  });
  R.setScissorTest(false); R.clear();
  R.autoClear = false;
  R.setScissorTest(true);
  R.setScissor(mr.left, H - mr.bottom, mr.width, mr.height); R.render(X.mapScene, X.cam);
  R.setScissor(col.left, H - col.bottom, col.width + 40, col.height); R.render(X.scene, X.cam);
  R.setScissorTest(false);
  R.autoClear = true;
  if(busy) kick();
}

window.DispatchMap = {render: render};
})();

/* app-jwg-scheduler.js -- JWG Staff Scheduler. Edited directly (the old
   build_jwg_js.py bundler and its source files are retired). */
(function(){
/* ===== config.js ===== */
// ── CONFIG.JS ──────────────────────────────────────────
// Part of JWG Staff Scheduler

const SUPABASE_URL=window.SUPABASE_URL,SUPABASE_ANON_KEY=window.SUPABASE_KEY;
const DAYS=["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
const WEEKDAYS=["Monday","Tuesday","Wednesday","Thursday","Friday"];
const WEEKEND=["Saturday","Sunday"];

// ── APP SETTINGS (Supabase-backed) ──
async function saveSetting(key,value){
  localStorage.setItem("ss_"+key,JSON.stringify(value));
  try{await sbF("POST","jwg_app_settings?on_conflict=key",{key,value,updated_at:new Date().toISOString()});}catch(e){console.warn("Setting save failed:",e);}
}
async function loadSettings(){
  try{
    const rows=await sbF("GET","jwg_app_settings?select=*");
    if(!Array.isArray(rows))return;
    rows.forEach(row=>{
      if(row.key==="tasks"){
        const t=row.value;
        if(Array.isArray(t)&&t.length){
          // Only override if remote has custom tasks (more than defaults or different labels)
          tasks=t;localStorage.setItem("ss_tasks",JSON.stringify(t));
        }
      } else if(row.key==="crew_groups"){
        localStorage.setItem("ss_crew_groups",JSON.stringify(row.value));
      } else if(row.key==="emp_order"){
        localStorage.setItem("ss_emp_order",JSON.stringify(row.value));
      } else if(row.key==="holidays_open"){
        S.holidaysOpen=row.value;
      }
    });
  }catch(e){console.warn("Settings load failed:",e);}
}

function fmtHour(h,m=0){const ap=h<12?"AM":"PM",hh=h===0?12:h>12?h-12:h;return m===0?`${hh}${ap}`:`${hh}:${String(m).padStart(2,"0")}${ap}`;}
function fmtKey(k){if(!k)return"";const[h,m]=k.split(":").map(Number);return fmtHour(h,m);}
function fmtRange(s,e){return s&&e?`${fmtKey(s)}–${fmtKey(e)}`:""}

// Every half hour of the day. The list used to stop at the "Day hours" setting (7 AM–7 PM),
// so nobody could be booked early or late; the crews work around the clock now (Jake,
// 2026-12-10). An end at or before the start is an overnight shift — see shiftSpan().
function buildTimeOpts(sel){
  let h="";
  for(let hr=0;hr<24;hr++){
    const k0=`${hr}:00`,k30=`${hr}:30`;
    h+=`<option value="${k0}"${sel===k0?" selected":""}>${fmtHour(hr,0)}</option>`;
    h+=`<option value="${k30}"${sel===k30?" selected":""}>${fmtHour(hr,30)}</option>`;
  }
  return h;
}

// Tasks — jobs and time away share ONE list (Jake, 2026-10-20). An away:true type (Day off,
// Sick, No work, Vacation, Office closed, Personal, Appointment) is grey and striped, counts
// no hours, and with no times on it lasts all day. The three built-in away types are fixed;
// every other type is Barb's to rename, recolour or remove.
function taskColours(hex){const[r,g,b]=hex2rgb(hex);return{bg:`rgba(${r},${g},${b},0.12)`,text:darken(hex),dot:hex};}
const AWAY_GREY="#64748b";
const DEFAULT_TASKS=[
  {id:"off",label:"Day off",...taskColours(AWAY_GREY),builtIn:true,away:true},
  {id:"sick",label:"Sick",...taskColours(AWAY_GREY),builtIn:true,away:true},
  {id:"nowork",label:"No work",...taskColours(AWAY_GREY),builtIn:true,away:true},
  {id:"bins",label:"Bins",...taskColours("#0d9488")},
  {id:"junk",label:"Junk Removals",...taskColours("#ea580c")},
  {id:"furniture",label:"Furniture Bank",...taskColours("#dc2626")},
  {id:"garbage",label:"Garbage",...taskColours("#7c3aed")},
  {id:"shop",label:"Shop",...taskColours("#ca8a04")},
];
let tasks=JSON.parse(localStorage.getItem("ss_tasks")||"null")||DEFAULT_TASKS;
const TM=()=>Object.fromEntries(tasks.map(t=>[t.id,t]));
// ── Icon set (handoff "Emboss"): task/status id -> emboss tile. Built-in ids
// (bins/junk/furniture/off/sick/shop) get the 3-D tile; custom tasks & 'garbage'
// fall back to a colour dot. JWGIcons is loaded in index.html BEFORE this file.
function schTile(id,size){
  if(id&&window.JWGIcons&&JWGIcons.PATHS[id]) return JWGIcons.embossTile(id,{size:size||20});
  return "";
}
function schChip(t,size){                 // tile if known, else the legacy colour dot
  var tile=schTile(t&&t.id,size); if(tile) return tile;
  var d=Math.max(7,Math.round((size||20)*0.4));
  return '<span style="width:'+d+'px;height:'+d+'px;border-radius:50%;background:'+((t&&t.dot)||"#ccc")+';display:inline-block;flex-shrink:0"></span>';
}
function saveTasks(){localStorage.setItem("ss_tasks",JSON.stringify(tasks));saveSetting("tasks",tasks);}
function hex2rgb(h){try{return[parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)];}catch{return[94,106,210];}}
function darken(h){try{const[r,g,b]=hex2rgb(h);return`rgb(${Math.round(r*.55)},${Math.round(g*.55)},${Math.round(b*.55)})`;}catch{return h;}}

const AVC=[
  ["#15803d","#fff"],["#1d4ed8","#fff"],["#7c3aed","#fff"],
  ["#dc2626","#fff"],["#a16207","#fff"],["#0369a1","#fff"],
  ["#c2410c","#fff"],["#0f766e","#fff"]
];
// Person avatar colour: prefer each person's MASTER colour (crew_members, shared
// across the whole app via teamColorByName) so the same person is the same colour
// everywhere; fall back to the local name-hash palette if the master isn't loaded.
const ac=n=>{
  if(typeof teamColorByName==="function"){
    const col=teamColorByName(n||"");
    if(col) return [col, (typeof teamInk==="function"?teamInk(col):"#fff")];
  }
  const s=n||"?";const h=([...s]).reduce((a,c)=>a+c.charCodeAt(0),0);return AVC[h%AVC.length];
};
function empInitials(name){if(window.crewAvatarInitials)return crewAvatarInitials(name);const p=(name||"?").trim().split(/\s+/);if(p.length>=2)return(p[0][0]+p[1][0]).toUpperCase();if(name.length>=2)return(name[0]+name[1]).toUpperCase();return name[0].toUpperCase();}
function esc(s){const d=document.createElement("div");d.textContent=s;return d.innerHTML;}

/* ===== state.js ===== */
// ── STATE.JS ──────────────────────────────────────────
// Part of JWG Staff Scheduler

function defSched(){const s={};DAYS.forEach(d=>{s[d]={status:"off",shifts:[]};});return s;}
// The built-in away types count as away even before the saved task list has caught up.
const AWAY_BUILTIN=["off","sick","nowork"];
function taskOf(id){return TM()[id]||DEFAULT_TASKS.find(t=>t.id===id)||null;}
function taskLabel(id){const t=taskOf(id);return t?t.label:String(id);}
function isAwayTask(id){if(AWAY_BUILTIN.includes(id))return true;const t=TM()[id];return!!(t&&t.away);}
function shiftIsAway(sh){const ids=getShiftTasks(sh);return ids.length>0&&ids.every(isAwayTask);}
function awayTypes(){return[...AWAY_BUILTIN.map(taskOf),...tasks.filter(t=>t.away&&!AWAY_BUILTIN.includes(t.id))];}
function jobTypes(){return tasks.filter(t=>!isAwayTask(t.id));}
// The one place a day's status is decided: "work" when a job is on it, "away" when it only
// holds time away, "off" when empty. Before 2026-10-20 time away was a STATUS of its own
// (dayoff / sick / nonworking, no shifts); a day still saved that way reads as the away
// entry it is now. The office TV counts "work" days, so away days must never say "work".
function normDay(v){
  if(!v)return{status:"off",shifts:[]};
  let shifts=Array.isArray(v.shifts)?v.shifts:[];
  const legacy={dayoff:"off",sick:"sick",nonworking:"nowork"}[v.status];
  if(legacy&&!shifts.length)shifts=[{tasks:[legacy]}];
  const status=!shifts.length?"off":shifts.some(sh=>!shiftIsAway(sh))?"work":"away";
  return{...v,status,shifts};
}
// Migrate old format (single shift object) to new format (status+shifts array)
function migrateSched(s){
  if(!s)return defSched();
  const out={};
  DAYS.forEach(d=>{
    const v=s[d];
    if(!v){out[d]={status:"off",shifts:[]};return;}
    if(v.status!==undefined){out[d]=normDay(v);return;}
    // Old format: {task, start, end}
    if(v.task==="off"||!v.task){out[d]={status:"off",shifts:[]};}
    else if(v.task==="sick"){out[d]=normDay({status:"sick",shifts:[]});}
    else{out[d]=normDay({status:"work",shifts:[{task:v.task,start:v.start,end:v.end}]});}
  });
  return out;
}
function toHrs(k){const[h,m]=k.split(":").map(Number);return h+(m||0)/60;}
// How long a shift runs. An end at or before the start means it runs past midnight
// (10 PM–6 AM is 8 hours; 7 AM–7 AM is a full 24), and all of it counts on the day it
// starts (Jake, 2026-12-10: "we now work 24 hours sometimes overnight").
function shiftSpan(s,e){const d=toHrs(e)-toHrs(s);return d>0?d:d+24;}
function isOvernight(s,e){return toHrs(e)<=toHrs(s);}
// Time away counts no hours, timed or not (Jake: vacation and office closed are not paid).
function shiftHours(sh){return shiftIsAway(sh)||!sh.start||!sh.end?0:shiftSpan(sh.start,sh.end);}
function dayHours(day){return(day&&day.shifts||[]).reduce((t,sh)=>t+shiftHours(sh),0);}
// The plan for one person's day on the week showing. A start set on the Time Clock is part of it, so both pages say the same.
function planDay(empId,d){
  const dd=normDay((S.schedule[empId]||{})[d]),t=JWGClock.start(empId,getWS(S.weekOffset),DAYS.indexOf(d));
  if(t===undefined)return dd;
  if(t===null)return normDay({...dd,shifts:[{tasks:["off"]}]});
  const jobs=dd.shifts.filter(sh=>!shiftIsAway(sh)),first=jobs[0]||{tasks:[]},out={...first,start:t};
  if(first.end&&!isOvernight(first.start,first.end)&&isOvernight(t,first.end))delete out.end;
  return normDay({...dd,shifts:[out,...jobs.slice(1)]});
}
function dateOf(d){const x=new Date(getWS(S.weekOffset));x.setDate(x.getDate()+DAYS.indexOf(d));return localDateStr(x);}
// Planned, over, and never clocked in: "No-show". Snow and salt are only when called, so those say "Not called in",
// unless a start was set for them on the Time Clock.
const isCallIn=sh=>getShiftTasks(sh).every(id=>/snow|salt/i.test(taskLabel(id)));
function noShow(empId,d,dd){
  const ws=getWS(S.weekOffset),i=DAYS.indexOf(d),jobs=dd.shifts.filter(sh=>!shiftIsAway(sh));
  if(!JWGClock.noShow(empId,ws,i,jobs))return"";
  return jobs.every(isCallIn)&&!JWGClock.start(empId,ws,i)?"Not called in":"No-show";
}
function countH(s){if(!s)return 0;return Math.round(DAYS.reduce((t,d)=>t+dayHours(s[d]),0)*10)/10;}
function hShort(k){const[h,m]=k.split(":").map(Number);const hh=h>12?h-12:(h===0?12:h);return m?`${hh}:${String(m).padStart(2,"0")}`:`${hh}`;}
// "7–4" is enough for a day shift; an overnight one keeps its AM/PM ("10PM–6AM"), or it
// would read as 10 in the morning to 6 at night.
function rangeShort(s,e){if(!s||!e)return"";return isOvernight(s,e)?fmtRange(s,e):`${hShort(s)}–${hShort(e)}`;}

// ── TYPE ICONS ── one plain glyph per job or away type: white on the job's colour, grey for away.
const GLYPH={
  scissors:"M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12",
  leaf:"M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10zM2 21c0-3 1.85-5.36 5.08-6",
  monitor:"M3 4h18v12H3zM8 20h8M12 16v4",
  truck:"M1 4h14v12H1zM15 8h4l3 3v5h-7zM5.5 20.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18.5 20.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  trash:"M3 6h18M19 6l-1 14H6L5 6M10 11v6M14 11v6M9 6V3h6v3",
  sofa:"M4 11V8a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v3M2 13a2 2 0 0 1 4 0v2h12v-2a2 2 0 0 1 4 0v5H2zM5 18v2M19 18v2",
  wrench:"M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z",
  mountain:"M3 20l6-10 4 6 3-4 5 8z",
  sun:"M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4",
  thermo:"M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z",
  moon:"M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z",
  lock:"M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4",
  clock:"M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2",
  user:"M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  pause:"M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM10 9v6M14 9v6",
  snow:"M12 2v20M4.9 4.9l14.2 14.2M2 12h20M4.9 19.1 19.1 4.9",
  clip:"M9 2h6v4H9zM15 4h3v18H6V4h3M9 12h6M9 16h4",
  people:"M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  gift:"M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8C10 4 6 4 7 7M12 8c2-4 6-4 5-1",
  dot:"M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"
};
const GLYPH_BY_ID={off:"moon",sick:"thermo",nowork:"pause",bins:"truck",junk:"trash",furniture:"sofa",garbage:"trash",shop:"wrench"};
const GLYPH_BY_WORD=[["closed","lock"],["cut","scissors"],["mow","scissors"],["garden","leaf"],["office","monitor"],["admin","monitor"],
  ["vacation","sun"],["holiday","sun"],["personal","user"],["out of office","user"],["appoint","clock"],["snow","snow"],["salt","snow"],
  ["quote","clip"],["meeting","people"],["training","people"],["landscap","mountain"],["extra","mountain"],["birthday","gift"],
  ["bin","truck"],["junk","trash"],["garbage","trash"],["furniture","sofa"],["shop","wrench"]];
function glyphOf(t){
  if(!t)return GLYPH.dot;
  if(GLYPH_BY_ID[t.id])return GLYPH[GLYPH_BY_ID[t.id]];
  const l=String(t.label||"").toLowerCase();
  const w=GLYPH_BY_WORD.find(([k])=>l.includes(k));
  return GLYPH[w?w[1]:(t.away?"user":"dot")];
}
function typeTile(t,size){
  const bg=t&&isAwayTask(t.id)?AWAY_GREY:((t&&t.dot)||"#94a3b8");
  return`<span class="ty-tile" style="background:${bg};width:${size}px;height:${size}px"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${glyphOf(t)}"/></svg></span>`;
}
// The picture for a job or away type. Types the office made up get theirs by name; one with no picture keeps its plain tile.
const PIC_BY_WORD=[["snow","menu-tiles/snow.webp"],["salt","menu-tiles/snow.webp"],["office closed",""],["office","menu-tiles/documents.webp"],["cut","menu-tiles/lawn.webp"],["mow","menu-tiles/lawn.webp"],
  ["landscap","icons-3d/landscaping.png"],["garden","icons-3d/landscaping.png"],["quote","icons-3d/junkQuote.png"],["meeting","icons-3d/clients.png"],["appoint","icons-3d/schedule.png"],["vacation","icons-3d/summerWinter.png"],
  ["bin","icons-3d/binDrop.png"],["junk","icons-3d/junk.png"],["furniture","icons-3d/furniture.png"],["garbage","icons-3d/garbage.png"],["shop","icons-3d/shop.png"],["day off","icons-3d/off.png"],["sick","icons-3d/sick.png"]];
function typePic(t,size){
  const l=String((t&&t.label)||"").toLowerCase(),w=PIC_BY_WORD.find(([k])=>l.includes(k));
  return w&&w[1]?`<img class="ty-pic" src="assets/${w[1]}" width="${size}" height="${size}" alt="">`:typeTile(t,Math.round(size*.8));
}
function typeIcon(t){return`<svg class="ty-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${glyphOf(t)}"/></svg>`;}

// Default working days: Monday–Saturday
let S={tab:"schedule",weekOffset:0,employees:[],allSchedules:[],schedule:{},activeDays:[...WEEKDAYS,"Saturday"],saving:false,aPeriod:"4w",hFilter:"all",hOpen:{},mView:"week",mDay:null,mPerson:null,sortAlpha:false,holidaysOpen:[]};

function getWS(off=0){const n=new Date(),d=n.getDay(),r=new Date(n);r.setDate(n.getDate()-d+(d===0?-6:1)+off*7);r.setHours(0,0,0,0);return r;}
// Use local date (Eastern) not UTC – avoids midnight-UTC rollover mismatching week keys
function localDateStr(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
function wkey(off){return localDateStr(getWS(off));}
function fmtW(d){const e=new Date(d);e.setDate(e.getDate()+6);const o={month:"short",day:"numeric"};return`${d.toLocaleDateString("en-US",o)} – ${e.toLocaleDateString("en-US",{...o,year:"numeric"})}`;}
function wlbl(o){return o===0?"This Week":o===1?"Next Week":o===-1?"Last Week":`Week ${o>0?"+":""}${o}`;}

/* ===== utils.js ===== */
// ── UTILS.JS ──────────────────────────────────────────
// Part of JWG Staff Scheduler

async function sbF(m,p,b){
  let token=SUPABASE_ANON_KEY;
  try{const _s=await db.auth.getSession();if(_s&&_s.data&&_s.data.session&&_s.data.session.access_token)token=_s.data.session.access_token;}catch(e){}
  const isUpsert=m==="POST"&&p.includes("on_conflict");
  const prefer=isUpsert?"return=representation,resolution=merge-duplicates":m==="POST"?"return=representation":"";
  const r=await fetch(`${SUPABASE_URL}/rest/v1/${p}`,{method:m,headers:{apikey:SUPABASE_ANON_KEY,Authorization:`Bearer ${token}`,"Content-Type":"application/json",...(prefer?{Prefer:prefer}:{})},body:b?JSON.stringify(b):undefined});
  if(!r.ok)throw new Error(await r.text());
  return r.status===204?null:r.json();
}
async function loadEmps(){return sbF("GET","jwg_employees?select=*&order=name");}
// The dashboard Team page is the master roster (crew_members). Someone soft-
// removed there (active=false) — or taken off the JWG side — stays in
// jwg_employees so their history keeps rendering, but must stop being offered
// anywhere new (v559, Jake: Beth was still assignable after removal).
async function loadCrewFlags(){try{return await sbF("GET","crew_members?select=jwg_id,active,on_jwg,crew_group,is_manager");}catch(e){return[];}}
function applyCrewFlags(crew){
  const m={};(crew||[]).forEach(c=>{if(c.jwg_id)m[c.jwg_id]=c;});
  S.employees.forEach(e=>{
    const c=m[e.id];
    e.hidden=!!(c&&(c.active===false||c.on_jwg===false));
    // Which crew someone is on rides along with the hidden flag — same master
    // table (crew_members), same cross-read, so the grid groups and the Team page
    // can never disagree about who is where.
    e.group=(c&&c.crew_group)||"";
    e.manager=!!(c&&c.is_manager);
  });
}
// The group ORDER is a setting, not a hardcoded list (Jake, 2026-10-02: official
// group names are coming later, so renaming must not need a deploy). Anyone whose
// group is missing from it — or who has none — falls to the end under "Everyone
// else", which is also what a brand-new hire looks like until someone files them.
const UNGROUPED="Everyone else";
function crewGroupOrder(){
  try{const v=JSON.parse(localStorage.getItem("ss_crew_groups")||"null");if(Array.isArray(v))return v;}catch(e){}
  return [];
}

// ── REPEATING WEEKS ───────────────────────────────────────────────────────
// Someone whose week never changes (the cutting crew) can be set to repeat.
// Their week is then filled in by ONE BUTTON on the grid, writing real shifts.
//
// It was briefly built as a read-only "ghost" overlay instead — dashed shifts
// drawn on blank days, never written. That was wrong for two measured reasons:
// Past schedules and Insights read saved rows, and so does office-tv.html
// (workingTodayCount), so the wall would have under-reported the crew by four
// people every day while the office screen showed them booked. A shift that is
// on screen has to be a shift in the database.
//
// It is still not the v559 auto-seed: nothing happens until someone presses the
// button, and it only ever fills a day that is empty.
function usualDay(emp,day){
  if(!emp||!emp.repeats_weekly||!emp.usual_week)return null;
  const d=emp.usual_week[day];
  return dayHasData(d)?d:null;
}
// How long ago a usual week was stored, in whole months. Null when unknown.
// The repeat deliberately never expires — see usual_week_saved_at in the database
// — but a pattern saved two seasons ago is probably wrong now, so the bar says so.
function usualAgeMonths(emp){
  if(!emp||!emp.usual_week_saved_at)return null;
  const t=Date.parse(emp.usual_week_saved_at);
  if(isNaN(t))return null;
  return Math.floor((Date.now()-t)/(30.44*86400000));
}
const USUAL_STALE_MONTHS=3;
// Does this person's usual week hold anything at all?
function usualDayAny(emp){return DAYS.some(d=>usualDay(emp,d));}
// People set to repeat who still have blank days in the week on screen. Only
// blank days count: a shift, a day off or a sick day already set is not "missing".
function pendingUsual(){
  // Never offer to fill a week that has already happened. Backfilling old weeks
  // would rewrite history and throw off hours and Insights — and the repeat is
  // a plan for work still to come, not a record of work already done.
  if(S.weekOffset<0)return[];
  return visEmps().map(e=>{
    if(!e.repeats_weekly)return null;
    const sc=S.schedule[e.id]||{};
    const days=DAYS.filter(d=>usualDay(e,d)&&!dayHasData(sc[d]));
    return days.length?{emp:e,days:days}:null;
  }).filter(Boolean);
}
// The one button. Writes real shifts into empty days only, for everyone set to
// repeat — so the hours badge, Insights, Past schedules and the office TV all
// see the same week the grid shows.
async function fillWeekFromUsual(){
  const pend=pendingUsual();
  if(!pend.length)return;
  const names=pend.map(x=>x.emp.name);
  const whoStr=names.length<=4?names.join(", "):names.slice(0,3).join(", ")+` and ${names.length-3} more`;
  const dayN=pend.reduce((n,x)=>n+x.days.length,0);
  if(!(await jwgConfirm({
    title:"Fill in this week",
    target:whoStr,
    message:`${dayN} day${dayN===1?"":"s"} will be filled in from their usual week, for ${wlbl(S.weekOffset).toLowerCase()}. Days that already have something on them are left alone.`,
    confirmLabel:`Fill ${dayN} day${dayN===1?"":"s"}`
  })))return;
  let filled=0;
  pend.forEach(({emp,days})=>{
    if(!S.schedule[emp.id])S.schedule[emp.id]=defSched();
    days.forEach(d=>{S.schedule[emp.id][d]=normDay(JSON.parse(JSON.stringify(usualDay(emp,d))));filled++;});
    updBadge(emp.id);
  });
  autoSave(null);
  refreshGrid();
  toast(`Filled ${filled} day${filled===1?"":"s"} for ${pend.length} ${pend.length===1?"person":"people"} — ${wlbl(S.weekOffset)} is set`);
}
function visEmps(){return S.employees.filter(e=>!e.hidden);}
// Does this week's schedule hold anything worth showing for a hidden person?
function dayHasData(dd){return !!(dd&&((dd.status&&dd.status!=="off")||(dd.shifts&&dd.shifts.length)||dd.note));}
function empHasWeekData(sc){if(!sc)return false;return DAYS.some(d=>dayHasData(sc[d]));}
async function loadScheds(){const since=new Date();since.setFullYear(since.getFullYear()-1);return sbF("GET","jwg_schedules?select=*&week_start=gte."+localDateStr(since));}
async function upsertSched(eid,ws,data){const w=localDateStr(ws);return sbF("POST","jwg_schedules?on_conflict=employee_id,week_start",{employee_id:eid,week_start:w,schedule_data:data,updated_at:new Date().toISOString()});}

// ── ROSTER CLEAN-UP — called by the Team page when someone is removed ──
// Going inactive on the Team page used to only HIDE the person here, so their
// booked shifts sat on the grid and the office kept seeing them (Jake, Aug 2026:
// "staff scheduler still has jack on it" — inactive for weeks and still down
// Mon–Fri, with rows out to December). Removal now clears them from today on.
// Everything before today is left exactly as it is: history has to keep
// rendering, badged REMOVED.
function todayDayIdx(){return(new Date().getDay()+6)%7;}   // DAYS is Monday-first; Date#getDay is Sunday-first
// Removal empties today and the rest of the week; the days before today stay put.
function blankFromToday(sc){for(let i=todayDayIdx();i<DAYS.length;i++)sc[DAYS[i]]={status:"off",shifts:[]};return sc;}
// What a removal would wipe, so the Team page can say it out loud beforehand.
async function rosterForwardSummary(empId){
  const cur=wkey(0),from=todayDayIdx();
  const rows=await sbF("GET","jwg_schedules?select=week_start,schedule_data&employee_id=eq."+empId+"&week_start=gte."+cur)||[];
  const who=await sbF("GET","jwg_employees?select=usual_week&id=eq."+empId);
  const weeks=rows.filter(r=>{
    const sc=migrateSched(r.schedule_data);
    return (r.week_start===cur?DAYS.slice(from):DAYS).some(d=>dayHasData(sc[d]));
  }).length;
  return {weeks:weeks,saved:!!(who&&who[0]&&who[0].usual_week)};
}
async function rosterClearForward(empId){
  const cur=wkey(0);
  await sbF("DELETE","jwg_schedules?employee_id=eq."+empId+"&week_start=gt."+cur);
  // This week keeps the days already worked; today and the rest of it go.
  const rows=await sbF("GET","jwg_schedules?select=schedule_data&employee_id=eq."+empId+"&week_start=eq."+cur);
  if(rows&&rows.length)await upsertSched(empId,getWS(0),blankFromToday(migrateSched(rows[0].schedule_data)));
  await sbF("PATCH","jwg_employees?id=eq."+empId,{usual_week:null});
  rosterPruneLocal(empId);
}
// Keep a scheduler already loaded in this tab honest without a reload: forget the
// future weeks and blank this week from today on. Called after the database work
// above, and also straight off the roster event in every OTHER open tab — the
// jwg_schedules delete event carries only the row id, never whose row it was, so
// it can't do this job itself.
function rosterPruneLocal(empId){
  const cur=wkey(0);
  S.allSchedules=S.allSchedules.filter(s=>!(s.employee_id===empId&&s.week_start>cur));
  const held=S.allSchedules.find(s=>s.employee_id===empId&&s.week_start===cur);
  let curData=null;
  if(held){curData=blankFromToday(migrateSched(held.schedule_data));held.schedule_data=curData;}
  const emp=S.employees.find(e=>e.id===empId);
  if(emp)emp.usual_week=null;
  const viewed=wkey(S.weekOffset);
  if(viewed===cur)S.schedule[empId]=curData?JSON.parse(JSON.stringify(curData)):defSched();
  else if(viewed>cur)S.schedule[empId]=defSched();
}

let toastT;
const TOAST_ICONS={success:"✓",error:"✕",info:"ℹ"};
function toast(msg,type="success"){
  const el=document.getElementById("jwg-toast");
  if(!el) return;
  el.className=type+" show";
  el.innerHTML=`<span class="t-icon">${TOAST_ICONS[type]||"✓"}</span><span class="t-msg">${msg}</span><span class="t-close" onclick="JWG.dismissToast()">✕</span>`;
  clearTimeout(toastT);
  // A success can slide away on its own; a failure waits to be dismissed. At the
  // kiosk a missed error means the stock counts are wrong and nobody knows.
  if(type!=="error") toastT=setTimeout(()=>dismissToast(),3200);
}
function dismissToast(){
  const el=document.getElementById("jwg-toast");
  el.classList.remove("show");el.classList.add("hide");
  setTimeout(()=>{el.className="";el.innerHTML="";},280);
}

// A full-page modal covers the viewport but the page underneath keeps its own
// scrollbar, so you end up looking at two. Freeze the page while one is open.
function closeModal(){const o=document.getElementById("moverlay");if(o)o.remove();document.body.classList.remove("jwg-modal-open");}
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeModal();});
// fullpage=true renders the modal as a full page (day editor, assign/clear
// multiple, usual weeks, locations) with a floating ✕; small dialogs stay cards.
const FP_CLOSE='<button class="mfp-close" onclick="JWG.closeModal()" aria-label="Close">✕</button>';
function updateModal(html,width,fullpage){
  // Update existing modal content in-place (preserves scroll, no flicker)
  const m=document.querySelector("#moverlay .modal");
  if(m){
    const scrollTop=m.scrollTop;
    m.innerHTML=(fullpage?FP_CLOSE:"")+html;
    if(width&&!fullpage)m.style.width=width;
    m.scrollTop=scrollTop;
  } else {
    openModal(html,width,fullpage);
  }
}
function openModal(html,width,fullpage){
  closeModal();
  const ov=document.createElement("div");ov.className="moverlay open"+(fullpage?" fullpage":"");ov.id="moverlay";
  ov.onmousedown=e=>{if(e.target===ov)closeModal();};
  const m=document.createElement("div");m.className="modal";
  if(width&&!fullpage)m.style.width=width;
  m.innerHTML=(fullpage?FP_CLOSE:"")+html;ov.appendChild(m);(document.getElementById("view-jwgscheduler")||document.body).appendChild(ov);
  if(fullpage)document.body.classList.add("jwg-modal-open");
}
// Shared confirm dialog (branded, named target + consequence). Returns Promise<boolean>.
function jwgConfirm(opts){
  opts=opts||{};
  const title=opts.title||"Are you sure?";
  const message=opts.message||"";
  const target=opts.target||"";
  const consequence=opts.consequence||"";
  const confirmLabel=opts.confirmLabel||"Delete";
  return new Promise(resolve=>{
    const ov=document.createElement("div");ov.className="moverlay open";ov.id="jwg-confirm";ov.style.zIndex="3000";
    const m=document.createElement("div");m.className="modal";m.style.maxWidth="400px";
    m.innerHTML=`<div style="font-size:17px;font-weight:700;color:var(--fg);margin-bottom:10px">${esc(title)}</div>`
      +(target?`<div style="font-size:15px;font-weight:600;color:var(--fg);background:var(--bg-deep);border-radius:8px;padding:9px 12px;margin-bottom:10px">${esc(target)}</div>`:"")
      +(message?`<div style="font-size:13px;color:var(--fg-muted);margin-bottom:8px">${esc(message)}</div>`:"")
      +(consequence?`<div style="font-size:13px;color:#c2410c;font-weight:600;margin-bottom:6px">${esc(consequence)}</div>`:"")
      +`<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:18px"><button class="modal-cancel" id="jc-cancel">Cancel</button><button class="modal-done" id="jc-ok" style="background:${opts.good?"#1b6440":"#dc2626"}">${esc(confirmLabel)}</button></div>`;
    ov.appendChild(m);(document.getElementById("view-jwgscheduler")||document.body).appendChild(ov);
    function done(val){document.removeEventListener("keydown",onKey,true);ov.remove();resolve(val);}
    function onKey(e){if(e.key==="Escape"){e.stopImmediatePropagation();done(false);}}
    document.addEventListener("keydown",onKey,true);
    ov.onmousedown=e=>{if(e.target===ov)done(false);};
    m.querySelector("#jc-cancel").onclick=()=>done(false);
    m.querySelector("#jc-ok").onclick=()=>done(true);
    setTimeout(()=>{const b=m.querySelector("#jc-cancel");if(b)b.focus();},30);
  });
}

/* ===== ui.js ===== */
// ── UI.JS ──────────────────────────────────────────
// Part of JWG Staff Scheduler

// ── GLOBAL ERROR HANDLER ──
window.onerror=function(msg,src,line,col,err){
  console.error("Unhandled error:",msg,src,line,col,err);
  toast("Something went wrong — check console for details","error");
};
window.addEventListener("unhandledrejection",function(e){
  console.error("Unhandled promise rejection:",e.reason);
  toast("A background operation failed","error");
});

// ── BROWSER HISTORY FOR TAB NAVIGATION ──
/* popstate disabled: host owns routing */

function switchTab(t){
  const app=document.getElementById("app");
  if(S.tab===t){render();return;}
  app.classList.add("tab-out");
  setTimeout(()=>{
    S.tab=t;
    // Show skeleton for async tabs while data loads
    if(["summer","winter","inventory"].includes(t)){
      showSkeleton();
    }
    render();
    app.classList.remove("tab-out");
    app.classList.add("tab-in");
    setTimeout(()=>app.classList.remove("tab-in"),300);
  },150);
}

// ── SKELETON LOADER ──
function showSkeleton(){
  const app=document.getElementById("app");
  if(!app)return;
  const rows=Array.from({length:5},(_,i)=>`
    <div class="skel-row">
      <div class="skeleton skel-avatar"></div>
      <div class="skeleton skel-name" style="width:${70+i*15}px"></div>
      <div style="flex:1;display:flex;gap:8px;padding-left:12px">
        ${Array.from({length:5},()=>`<div class="skeleton skel-bar" style="flex:1"></div>`).join("")}
      </div>
    </div>`).join("");
  app.innerHTML=`<div class="card"><div class="skel-wrap">
    <div class="skeleton skel-hdr" style="width:180px;height:16px;margin-bottom:22px"></div>
    ${rows}
  </div></div>`;
}

// ── SCROLL-TO-TOP VISIBILITY ──
// The floating 👥 button that sat beside this repeated "Assign shifts" and went with the
// 2026-10-20 rebuild; Assign lives under More now.
function updateFAB(){
  const stt=document.getElementById("scroll-top");
  // Scroll to top — show when scrolled >300px on history tab
  if(stt){
    if(window.scrollY>300&&S.tab==="history"){
      stt.classList.add("stt-show");
    } else {
      stt.classList.remove("stt-show");
      stt.style.display="none";
    }
  }
}
window.addEventListener("scroll",updateFAB,{passive:true});
window.addEventListener("resize",updateFAB);

// ── SAVE STATUS SHIMMER ──
function setSaveStatus(state,msg){
  const bar=document.getElementById("save-bar");
  const el=document.getElementById("save-status");
  if(!el)return;
  if(state==="saving"){
    bar?.classList.add("saving");
    el.className="saving-txt";el.textContent="⟳ Saving…";
  } else if(state==="saved"){
    bar?.classList.remove("saving");
    el.className="saved";el.textContent="✓ Saved";
    setTimeout(()=>{if(el)el.textContent="";},2500);
  } else if(state==="error"){
    bar?.classList.remove("saving");
    el.className="error-txt";el.textContent="✕ "+(msg||"Save failed");
  }
}
function animateCounters(){
  document.querySelectorAll(".stat-num[data-count]").forEach(el=>{
    const target=parseFloat(el.dataset.count)||0;
    const suffix=el.dataset.suffix||"";
    const isFloat=String(target).includes(".");
    const dur=900,steps=50,step=dur/steps;
    let i=0;
    el.classList.add("counting");
    const t=setInterval(()=>{
      i++;
      const progress=1-Math.pow(1-(i/steps),3); // ease-out cubic
      const val=target*progress;
      el.textContent=(isFloat?Math.round(val*10)/10:Math.round(val))+suffix;
      if(i>=steps){clearInterval(t);el.textContent=target+suffix;}
    },step);
  });
}
function playSplitReveal(cb){
  const ov=document.getElementById("split-overlay");
  if(!ov){cb&&cb();return;}
  ov.classList.remove("reveal","done");
  ov.style.display="";
  // Hold logo visible briefly, then split apart
  setTimeout(()=>{
    ov.classList.add("reveal");
    setTimeout(()=>{
      ov.classList.add("done");
      cb&&cb();
    },950);
  },650);
}

// ── WORKSHOP TASKS ──────────────────────────────────────────────────────────────
/* ===== settings.js ===== */
// ── SETTINGS.JS ──────────────────────────────────────────
// Part of JWG Staff Scheduler


// ── TASK MANAGER ──
function openTaskMgr(){openModal(buildTMHtml(),"480px");}
// Jobs first, then time away. Time away is always grey, so it has no colour to pick. Rows
// carry their index into `tasks` (data-i): tmLC / tmCC / tmDel address tasks by index, and
// grouping the list means the screen order is no longer the array order.
function tmRow(t,i){
  const away=isAwayTask(t.id);
  return`<div class="titem">
    ${away?`<span class="tswatch tswatch-away">${typeIcon(t)}</span>`:`<div class="tswatch" data-i="${i}" style="background:${t.dot}"><input type="color" value="${t.dot}" oninput="JWG.tmCC(${i},this.value)"></div>`}
    <input class="tname" value="${esc(t.label)}" oninput="JWG.tmLC(${i},this.value)"${t.builtIn?' title="Built-in"':''}>
    ${!t.builtIn?`<button class="tdelbtn" onclick="JWG.tmDel(${i})">Remove</button>`:`<span style="font-size:10px;color:rgba(0,0,0,0.38);flex-shrink:0;font-style:italic">default</span>`}
  </div>`;
}
function tmListHtml(){
  const idx=tasks.map((t,i)=>[t,i]);
  return`<div class="sect-label">Jobs</div>${idx.filter(([t])=>!isAwayTask(t.id)).map(([t,i])=>tmRow(t,i)).join("")}
    <div class="sect-label" style="margin-top:14px">Time away · counts no hours</div>${idx.filter(([t])=>isAwayTask(t.id)).map(([t,i])=>tmRow(t,i)).join("")}`;
}
function buildTMHtml(){
  return`<div class="modal-title">Job types &amp; time away</div>
  <div class="modal-sub">Rename, recolour, or add your own.</div>
  <div id="tmList">${tmListHtml()}</div>
  <div class="modal-divider"></div>
  <div class="sect-label">Add new</div>
  <div class="add-task-row">
    <div class="new-color-wrap" id="ncw" style="background:#1a7a3c"><input type="color" id="ncol" value="#1a7a3c" oninput="document.getElementById('ncw').style.background=this.value"></div>
    <input class="new-tname" id="nname" placeholder="e.g. Showing, Training, Open House…" onkeydown="if(event.key==='Enter')JWG.tmAdd()">
    <button class="add-tbtn" onclick="JWG.tmAdd()">Add</button>
  </div>
  <label class="tm-away-opt"><input type="checkbox" id="naway"> Time away, not a job (grey, no hours)</label>
  <div style="display:flex;justify-content:flex-end;margin-top:20px"><button class="modal-done" onclick="JWG.closeModal()">Done</button></div>`;
}
function reTMList(){const el=document.getElementById("tmList");if(el)el.innerHTML=tmListHtml();}
function tmLC(i,v){tasks[i].label=v;saveTasks();}
function tmCC(i,hex){
  Object.assign(tasks[i],taskColours(hex));
  const sw=document.querySelector(`.tswatch[data-i="${i}"]`);if(sw)sw.style.background=hex;
  saveTasks();
}
// Removing a job type does not just remove the type: it strips that job off
// every shift in the week on screen, deletes any shift left with nothing, and
// flips any day left empty back to "off". That used to happen on one click with
// no warning — pressing Remove beside "Cutting Crew" quietly emptied three
// people's whole week, and the next bulk save wrote it. Now it counts the damage
// first and says it out loud (Jake, 2026-10-05: big changes should double check).
async function tmDel(i){
  if(tasks[i].builtIn){toast("Can't delete default tasks","error");return;}
  const id=tasks[i].id,label=tasks[i].label;
  // What this would take off the week currently loaded.
  let hitShifts=0;const hitPeople=new Set();
  Object.keys(S.schedule).forEach(empId=>DAYS.forEach(d=>{
    const dd=S.schedule[empId][d];
    (dd&&dd.shifts||[]).forEach(sh=>{
      if(getShiftTasks(sh).includes(id)){hitShifts++;hitPeople.add(empId);}
    });
  }));
  const who=[...hitPeople].map(x=>(S.employees.find(e=>e.id===x)||{}).name).filter(Boolean);
  const whoStr=who.length<=3?who.join(", "):who.slice(0,3).join(", ")+` and ${who.length-3} more`;
  const impact=hitShifts
    ? `It is also taken off ${hitShifts} shift${hitShifts===1?"":"s"} in ${wlbl(S.weekOffset).toLowerCase()} — ${whoStr}. Any day left with nothing on it goes back to off.`
    : `Nothing in ${wlbl(S.weekOffset).toLowerCase()} is using it.`;
  if(!(await jwgConfirm({
    title:"Remove job type",
    target:label,
    message:impact,
    consequence:hitShifts?"This can't be undone.":"",
    confirmLabel:"Remove"
  })))return;
  tasks.splice(i,1);
  const touched=[...hitPeople];
  Object.values(S.schedule).forEach(emp=>DAYS.forEach(d=>{
    if(emp[d]?.shifts){
      emp[d].shifts=emp[d].shifts.map(sh=>{const t=getShiftTasks(sh).filter(t=>t!==id);return{...sh,tasks:t};}).filter(sh=>sh.tasks.length>0);
    }
    if(emp[d])emp[d]=normDay(emp[d]);
  }));
  saveTasks();
  // The schedule really changed, so save it now rather than leaving a wiped week
  // in memory for some later edit to write.
  if(touched.length){touched.forEach(id2=>autoSave(id2));refreshGrid();}
  reTMList();
  toast(hitShifts?`"${label}" removed, and taken off ${hitShifts} shift${hitShifts===1?"":"s"}`:`"${label}" removed`);
}
function tmAdd(){const n=document.getElementById("nname"),c=document.getElementById("ncol"),aw=document.getElementById("naway");const nm=(n?.value||"").trim();if(!nm){toast("Enter a name","error");return;}const away=!!(aw&&aw.checked);tasks.push({id:"c"+Date.now(),label:nm,...taskColours(away?AWAY_GREY:(c?.value||"#1a7a3c")),...(away?{away:true}:{})});saveTasks();if(n)n.value="";if(aw)aw.checked=false;reTMList();toast(`"${nm}" added`);}

// ── RENDER ──
/* ===== shifts.js ===== */
// ── SHIFTS.JS ──────────────────────────────────────────
// Part of JWG Staff Scheduler

// ── OVERLAP CHECK ──
function shiftsOverlap(a,b){
  if(!a.start||!a.end||!b.start||!b.end)return false;
  // Measured from the start of the day, so an overnight shift runs on past 24.
  const as2=toHrs(a.start),ae=as2+shiftSpan(a.start,a.end);
  const bs=toHrs(b.start),be=bs+shiftSpan(b.start,b.end);
  return as2<be&&ae>bs;
}
function hasOverlap(shifts,newShift,skipIdx){
  return shifts.some((sh,i)=>i!==skipIdx&&shiftsOverlap(newShift,sh));
}
// Returns an array of task IDs for a shift (handles both new {tasks:[]} and legacy {task:""} format)
function getShiftTasks(sh){if(!sh)return[];return sh.tasks&&sh.tasks.length?sh.tasks:(sh.task?[sh.task]:[]);}
// Returns display label for shift tasks, joining with " + "
function shiftTaskLabel(sh,tm){return getShiftTasks(sh).map(id=>(tm[id]?.label||id)).join(" + ")||"(no task)";}

// ── SHIFT MODAL ──
// ── DAY EDITOR ──────────────────────────────────────────
// Clicking a day opens its editor: a panel beside the grid on a computer, a sheet that slides
// up on a phone (Barb picked the tidy grid, and liked the person cards for phones — 2026-10-20).
// Every tap saves. The old full-page box held a pick until "Add shift" and threw it away on
// Close; now a job, a time-away type or an hour button writes the day straight away.
// _ed.idx is the entry the hour buttons act on; -1 means the next pick adds another entry.
const HOUR_PRESETS=[["7:00","16:00"],["7:00","17:00"],["8:30","16:30"],["10:00","16:00"],["15:00","19:00"]];
let _ed=null;
function isPhone(){return window.innerWidth<=900;}
function openShiftModal(empId,day){
  if(!S.schedule[empId])S.schedule[empId]=defSched();
  const n=((S.schedule[empId][day]||{}).shifts||[]).length;
  _ed={empId,day,idx:n?n-1:-1,custom:false};
  if(!n&&edDay().shifts.length)_ed.idx=0;
  paintEditor();
}
function closeEditor(){_ed=null;paintEditor();}
function edDay(){return planDay(_ed.empId,_ed.day);}
function edWrite(shifts,more){
  S.schedule[_ed.empId][_ed.day]=normDay({...edDay(),shifts,...more});
  JWGClock.edited(_ed.empId,dateOf(_ed.day));
  if(_ed.idx>=shifts.length)_ed.idx=shifts.length-1;
  updBadge(_ed.empId);autoSave(_ed.empId);paintEditor();
}
// A new job lands on the hours this person last worked it, so office staff get 8:30–4:30 and
// the cutting crew 7–4 without touching an hour button.
function lastHoursFor(empId,taskId){
  const sc=S.schedule[empId]||{};let any=null;
  for(const d of DAYS){
    for(const sh of((sc[d]||{}).shifts||[])){
      if(!sh.start||!sh.end||shiftIsAway(sh))continue;
      if(getShiftTasks(sh).includes(taskId))return[sh.start,sh.end];
      any=any||[sh.start,sh.end];
    }
  }
  return any||HOUR_PRESETS[0];
}
// A second entry starts where the last timed one ends.
function nextHours(shifts){
  const timed=shifts.filter(sh=>sh.start&&sh.end);
  if(!timed.length)return HOUR_PRESETS[0];
  const last=timed[timed.length-1].end,e=(toHrs(last)+2)%24;
  return[last,`${Math.floor(e)}:${e%1?"30":"00"}`];
}
function edJob(id){
  const shifts=[...edDay().shifts],cur=_ed.idx>=0?shifts[_ed.idx]:null;
  if(cur&&!shiftIsAway(cur)){shifts[_ed.idx]={...cur,tasks:[id]};}
  else if(_ed.idx===-1&&shifts.length){
    const[s,e]=nextHours(shifts),entry={tasks:[id],start:s,end:e};
    if(hasOverlap(shifts,entry,-1)){toast("That overlaps another entry — set its hours after adding","error");return;}
    shifts.push(entry);_ed.idx=_ed.fresh=shifts.length-1;
  }
  else if(cur&&shifts.length>1){const[s,e]=lastHoursFor(_ed.empId,id);shifts[_ed.idx]={tasks:[id],start:cur.start||s,end:cur.end||e};}
  else{const[s,e]=lastHoursFor(_ed.empId,id);shifts.splice(0,shifts.length,{tasks:[id],start:s,end:e});_ed.idx=_ed.fresh=0;}
  edWrite(shifts,{noshow:undefined});
}
// Changing or taking off something already planned asks first. A job added a moment ago doesn't: its hours are still being picked.
const edWho=()=>`${S.employees.find(e=>e.id===_ed.empId).name}, ${_ed.day}`;
const shiftText=sh=>`${getShiftTasks(sh).map(taskLabel).join(" + ")||"Working"}${whenText(sh)?" "+whenText(sh):""}`;
async function edAway(id){
  const dd=edDay(),missed=noShow(_ed.empId,_ed.day,dd)==="No-show"||!!dd.noshow;
  const shifts=[...dd.shifts],cur=_ed.idx>=0?shifts[_ed.idx]:null,jobs=shifts.filter(sh=>!shiftIsAway(sh));
  if(cur&&shiftIsAway(cur)){shifts[_ed.idx]={...cur,tasks:[id]};}
  else if(_ed.idx===-1&&shifts.length){shifts.push({tasks:[id]});_ed.idx=shifts.length-1;}
  else{
    if(jobs.length&&!missed&&_ed.fresh===undefined&&!(await jwgConfirm({title:`Change this to ${taskLabel(id)}?`,target:edWho(),message:`This takes off ${jobs.map(shiftText).join(" and ")}.`,confirmLabel:"Yes, change it",good:true})))return;
    shifts.splice(0,shifts.length,{tasks:[id]});_ed.idx=0;
  }
  edWrite(shifts,{noshow:missed||undefined});
}
function edNotNoShow(){edWrite(edDay().shifts,{noshow:undefined});}
async function edHrs(s,e){
  const shifts=[...edDay().shifts],cur=_ed.idx>=0?shifts[_ed.idx]:null;
  if(!cur){toast("Pick a job first, then its hours","error");return;}
  const next={...cur,start:s,end:e};
  if(hasOverlap(shifts,next,_ed.idx)){toast("Those hours overlap another entry on this day","error");return;}
  if(cur.start===s&&cur.end===e)return;
  if(_ed.fresh!==_ed.idx&&!(await jwgConfirm({title:"Change this time?",target:edWho(),message:`${whenText(cur)||"All day"} becomes ${JWGClock.plan(s,e)}.`,confirmLabel:"Yes, change it",good:true})))return;
  shifts[_ed.idx]=next;_ed.custom=false;
  edWrite(shifts);
}
function edAllDay(){
  const shifts=[...edDay().shifts],cur=shifts[_ed.idx];
  if(!cur||!shiftIsAway(cur))return;
  const{start,end,...rest}=cur;shifts[_ed.idx]=rest;
  edWrite(shifts);
}
function edCustom(){_ed.custom=!_ed.custom;paintEditor();}
function edCustomSet(){edHrs(document.getElementById("dp_s").value,document.getElementById("dp_e").value);}
function edSel(i){_ed.idx=i;_ed.custom=false;paintEditor();}
function edAdd(){_ed.idx=-1;_ed.custom=false;paintEditor();}
async function edRemove(i){
  const shifts=[...edDay().shifts];
  if(_ed.fresh!==i&&!(await jwgConfirm({title:"Take this off?",target:edWho(),message:shiftText(shifts[i]),confirmLabel:"Take it off"})))return;
  shifts.splice(i,1);_ed.fresh=undefined;_ed.idx=shifts.length-1;edWrite(shifts);
}
async function edClear(){
  if(!(await jwgConfirm({title:"Clear this day?",target:edWho(),message:edDay().shifts.map(shiftText).join(", "),confirmLabel:"Clear it"})))return;
  _ed.idx=-1;_ed.fresh=undefined;edWrite([],{noshow:undefined});
}
function edNote(val){
  const dd=normDay(S.schedule[_ed.empId][_ed.day]);
  S.schedule[_ed.empId][_ed.day]=normDay({...dd,note:val.trim()});
  autoSave(_ed.empId);
}
// The Jeff's Junk strip's "Use this" (app-jwg-feed.js): put a booking on the day as a job.
function edApply(id,s,e){
  const shifts=[...edDay().shifts],entry={tasks:[id],start:s,end:e};
  if(!shifts.length||shifts.every(shiftIsAway)){shifts.splice(0,shifts.length,entry);_ed.idx=0;}
  else if(hasOverlap(shifts,entry,-1)){toast("That booking overlaps a shift already on this day","error");return;}
  else{shifts.push(entry);_ed.idx=shifts.length-1;}
  edWrite(shifts);
}
function paintEditor(){
  refreshGrid();
  const phone=isPhone();
  const panel=document.getElementById("day-panel");
  if(panel){panel.innerHTML=!phone&&_ed?editorHtml():"";placePanel(panel);}
  const sheet=document.getElementById("day-sheet");
  if(sheet){
    sheet.classList.toggle("open",phone&&!!_ed);
    sheet.innerHTML=phone&&_ed?sheetHtml():"";
  }
  if(_ed)document.dispatchEvent(new CustomEvent("jwg:editor",{detail:{empId:_ed.empId,day:_ed.day}}));
}
function sheetHtml(){return`<button class="ds-scrim" onclick="JWG.closeEditor()" aria-label="Close"></button><div class="ds-sheet"><div class="ds-grab"></div>${editorHtml()}</div>`;}
// On a computer the editor floats beside the day that was clicked, on whichever side has room.
function placePanel(panel){
  const cell=document.querySelector("#gw td.is-sel");
  panel.classList.toggle("open",!!panel.innerHTML&&!!cell);
  if(!panel.innerHTML||!cell)return;
  const r=cell.getBoundingClientRect(),w=panel.offsetWidth,h=panel.offsetHeight,gap=12;
  const x=r.right+gap+w<=innerWidth-gap?r.right+gap:Math.max(gap,r.left-gap-w);
  panel.style.left=x+"px";
  panel.style.top=Math.max(gap,Math.min(r.top-60,innerHeight-h-gap))+"px";
}
document.addEventListener("click",e=>{
  if(_ed&&!isPhone()&&e.target.isConnected&&!e.target.closest("#day-panel,td.day-cell,.moverlay,#jwg-toast"))closeEditor();
});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&_ed&&!isModalOpen())closeEditor();});
function editorHtml(){
  const emp=S.employees.find(e=>e.id===_ed.empId)||{name:""};
  const dd=edDay(),shifts=dd.shifts,cur=_ed.idx>=0?shifts[_ed.idx]:null;
  const curAway=!!cur&&shiftIsAway(cur),curIds=cur?getShiftTasks(cur):[];
  const[abg,afg]=ac(emp.name);
  const dt=new Date(getWS(S.weekOffset));dt.setDate(dt.getDate()+DAYS.indexOf(_ed.day));
  const dLbl=`${_ed.day} · ${dt.toLocaleDateString("en-US",{month:"short",day:"numeric"})}`;
  const X=`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>`;

  const entries=shifts.length?shifts.map((sh,i)=>{
    const t=taskOf(getShiftTasks(sh)[0]),away=shiftIsAway(sh);
    const lbl=getShiftTasks(sh).map(taskLabel).join(" + ");
    const when=whenText(sh)||(away?"All day":"");
    return`<div class="dp-entry${i===_ed.idx?" on":""}${away?" away":""}"${away?"":` style="--tb:${t?t.bg:"#f1f5f9"};--tt:${t?t.text:"#334155"}"`}>
      <button class="dp-entry-main" onclick="JWG.edSel(${i})">${typePic(t,34)}<span class="dp-entry-nm">${esc(lbl||"Working")}</span><span class="dp-entry-t">${when}</span></button>
      <button class="dp-x" onclick="JWG.edRemove(${i})" aria-label="Remove ${esc(lbl)}">${X}</button>
    </div>`;
  }).join(""):`<div class="dp-none">Not working yet</div>`;
  const adding=_ed.idx===-1&&shifts.length;

  const jobs=jobTypes().map(t=>{
    const on=!curAway&&curIds.includes(t.id);
    return`<button class="task-opt dp-job${on?" sel":""}" id="topt_${t.id}" onclick="JWG.edJob('${t.id}')"${on?` style="border-color:${t.dot};background:${t.bg}"`:""}>${typePic(t,38)}<span>${esc(t.label).replace("/","/<wbr>")}</span></button>`;
  }).join("");

  let hours="";
  if(cur){
    const timed=cur.start&&cur.end;
    if(curAway)hours+=`<button class="dp-hc${timed?"":" on"}" onclick="JWG.edAllDay()">All day</button>`;
    const inPreset=HOUR_PRESETS.some(([s,e])=>s===cur.start&&e===cur.end);
    HOUR_PRESETS.forEach(([s,e])=>{hours+=`<button class="dp-hc${cur.start===s&&cur.end===e?" on":""}" onclick="JWG.edHrs('${s}','${e}')">${JWGClock.plan(s,e)}</button>`;});
    if(timed&&!inPreset)hours+=`<button class="dp-hc on" onclick="JWG.edCustom()">${JWGClock.plan(cur.start,cur.end)}</button>`;
    hours+=`<button class="dp-hc${_ed.custom?" on":""}" onclick="JWG.edCustom()">Other…</button>`;
    if(_ed.custom){
      const[ds,de]=timed?[cur.start,cur.end]:HOUR_PRESETS[0];
      hours+=`<div class="dp-custom"><select id="dp_s" class="sf-select">${buildTimeOpts(ds)}</select><span>to</span><select id="dp_e" class="sf-select">${buildTimeOpts(de)}</select><button class="dp-set" onclick="JWG.edCustomSet()">Set</button></div>`;
    }
  }else{
    hours=`<div class="dp-hint">Pick a job or time away first</div>`;
  }

  const aways=awayTypes().map(t=>{
    const on=curAway&&curIds.includes(t.id);
    return`<button class="dp-ac${on?" on":""}" onclick="JWG.edAway('${t.id}')">${typePic(t,26)}${esc(t.label)}</button>`;
  }).join("");

  const clk=JWGClock.day(_ed.empId,getWS(S.weekOffset),DAYS.indexOf(_ed.day));
  const miss=noShow(_ed.empId,_ed.day,dd);
  const clkRow=clk&&clk.state!=="plan"?`<div class="dp-clk is-${clk.state}"><div>Time clock<b>${clk.lines.join(", ")}</b>${clk.state==="missing"?"":JWGClock.hm(clk.hours)}</div><button onclick="JWGClock.fix('${_ed.empId}','${clk.date}')">Fix times</button></div>`
    :miss==="No-show"?`<div class="dp-clk is-noshow"><div><b>No-show</b>Planned, but never clocked in. When you know why, pick it below. It still says they were a no-show.</div><button onclick="JWGClock.fix('${_ed.empId}','${dateOf(_ed.day)}')">They did work</button></div>`
    :miss?`<div class="dp-clk is-quiet"><div><b>Not called in</b>Snow was planned, and they never clocked in.</div><button onclick="JWGClock.fix('${_ed.empId}','${dateOf(_ed.day)}')">They did work</button></div>`
    :dd.noshow&&dd.status==="away"?`<div class="dp-clk is-noshow"><div><b>Was a no-show</b>The reason was added after.</div><button onclick="JWG.edNotNoShow()">Not a no-show</button></div>`:"";

  return`<div class="dp-editor">
    <div class="dp-head">
      <span class="dp-av" style="background:${abg};color:${afg}">${empInitials(emp.name)}</span>
      <div class="dp-who"><b>${esc(emp.name)}</b><span>${dLbl}</span></div>
      <button class="dp-close" onclick="JWG.closeEditor()" aria-label="Close">${X}</button>
    </div>
    ${JWGClock.askCard(_ed.empId,dateOf(_ed.day))}
    ${clkRow}
    <div class="dp-q"></div>
    <div class="dp-entries">${entries}
      ${adding?`<div class="dp-adding">Pick a job or time away to add <button onclick="JWG.edSel(${shifts.length-1})">Cancel</button></div>`:(shifts.length?`<button class="dp-add" onclick="JWG.edAdd()">+ Add another</button>`:"")}
    </div>
    <div class="dp-sec"><div class="dp-lab">What are they doing?</div><div class="dp-jobs">${jobs}</div></div>
    <div class="dp-sec"><div class="dp-lab">What time?</div><div class="dp-hours">${hours}</div></div>
    <div class="dp-sec"><div class="dp-lab">Not working?</div><div class="dp-aways">${aways}</div></div>
    <textarea class="dp-note" rows="2" placeholder="Note (optional)" oninput="JWG.edNote(this.value)">${esc(dd.note||"")}</textarea>
    ${shifts.length?`<div class="dp-foot"><button class="dp-clear" onclick="JWG.edClear()">Clear this day</button></div>`:""}
  </div>`;
}
// Redraw only when the screen crosses between phone and computer layout. A phone keyboard
// opening is a resize too, and redrawing then would wipe a note half-typed.
let _edPhone=isPhone();
window.addEventListener("resize",()=>{
  const p=isPhone();if(p===_edPhone)return;_edPhone=p;
  if(_ed&&document.getElementById("day-panel"))paintEditor();
});

/* ===== multi.js ===== */
// ── MULTI.JS ──────────────────────────────────────────
// Part of JWG Staff Scheduler

// ── MULTI-ASSIGN ──
let _ma={tasks:[],days:[],empIds:[],start:null,end:null};

function openMultiAssign(){
  _ma={tasks:[],days:[],empIds:[],start:null,end:null};
  renderMultiAssign();
}

function renderMultiAssign(){
  const tm=TM();
  const[defStart,defEnd]=HOUR_PRESETS[0];
  // Preserve any time the user has already selected before re-rendering
  const curStart=document.getElementById("ma_start");
  const curEnd=document.getElementById("ma_end");
  if(curStart)_ma.start=curStart.value;
  if(curEnd)_ma.end=curEnd.value;
  const selStart=_ma.start||defStart;
  const selEnd=_ma.end||defEnd;

  // Task grid
  let taskHtml='<div class="task-grid">';
  [...jobTypes(),...awayTypes()].forEach(t=>{
    const sel=_ma.tasks.includes(t.id);
    taskHtml+=`<button class="task-opt${sel?" sel":""}" id="matopt_${t.id}"
      style="background:${t.bg};color:${t.text};border-color:${sel?t.dot:"transparent"}"
      onclick="JWG.maPick('${t.id}')">
      ${schChip(t,24)}
      ${esc(t.label)}
    </button>`;
  });
  taskHtml+='</div>';

  // Day picker
  let dayHtml='<div class="ma-day-list">';
  S.activeDays.forEach(d=>{
    const on=_ma.days.includes(d);
    dayHtml+=`<button class="ma-day-btn${on?" on":""}" onclick="JWG.maToggleDay('${d}')">${d.slice(0,3)}</button>`;
  });
  // Add "All Days" shortcut
  const allDaysOn=S.activeDays.every(d=>_ma.days.includes(d));
  dayHtml+=`<button class="ma-day-btn${allDaysOn?" on":""}" onclick="JWG.maToggleAllDays()" style="font-style:italic">All</button>`;
  dayHtml+='</div>';

  // Employee list — visible people only (soft-removed stay out of new work)
  const maEmps=visEmps();
  const allOn=maEmps.length>0&&maEmps.every(e=>_ma.empIds.includes(e.id));
  let empHtml=`<button class="ma-everyone-btn${allOn?" all-on":""}" onclick="JWG.maToggleEveryone()">
    ${allOn?"✓ Everyone selected":"👥 Select Everyone"}
  </button>
  <div class="ma-emp-list">`;
  maEmps.forEach(e=>{
    const checked=_ma.empIds.includes(e.id);
    const[abg,afg]=ac(e.name);
    empHtml+=`<div class="ma-emp-row${checked?" checked":""}" onclick="JWG.maToggleEmp('${e.id}')">
      <span class="ma-chk">${checked?`<svg width="14" height="14" viewBox="0 0 14 14"><circle cx="7" cy="7" r="7" fill="var(--accent)"/><path d="M4 7l2 2 4-4" stroke="white" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`:`<span style="width:14px;height:14px;border-radius:50%;border:2px solid var(--border);display:inline-block;"></span>`}</span>
      <div class="avatar" style="background:${abg};color:${afg};width:26px;height:26px;font-size:11px;flex-shrink:0">${empInitials(e.name)}</div>
      <span class="ma-emp-name">${esc(e.name)}</span>
    </div>`;
  });
  empHtml+='</div>';

  const selCount=_ma.empIds.length;
  const readyToAssign=_ma.tasks.length>0&&_ma.days.length>0&&selCount>0;

  const h=`
  <div class="modal-title">➕ Assign shifts</div>
  <div class="modal-sub">Four quick picks — everyone you choose gets the same shift on each chosen day.</div>

  <div class="sect-label"><span class="step-n">1</span> Job</div>
  ${taskHtml}

  <div class="modal-divider"></div>
  <div class="sect-label"><span class="step-n">2</span> Time</div>
  <div class="shift-form">
    <div><div class="sf-label">Start</div><select class="sf-select" id="ma_start">${buildTimeOpts(selStart)}</select></div>
    <div><div class="sf-label">End</div><select class="sf-select" id="ma_end">${buildTimeOpts(selEnd)}</select></div>
  </div>

  <div class="modal-divider"></div>
  <div class="sect-label"><span class="step-n">3</span> Days</div>
  ${dayHtml}

  <div class="modal-divider"></div>
  <div class="sect-label"><span class="step-n">4</span> People <span style="font-weight:500;opacity:.6;text-transform:none;letter-spacing:0">${selCount>0?`(${selCount} selected)`:""}</span></div>
  ${maEmps.length?empHtml:'<div style="font-size:12px;color:var(--fg-muted);padding:8px 0">No employees yet — add them on the Team page.</div>'}

  <div class="ma-actions">
    <button class="modal-cancel" onclick="JWG.closeModal()">Cancel</button>
    <button class="modal-done" onclick="JWG.applyMultiAssign()" ${readyToAssign?"":'disabled style="opacity:.45;cursor:not-allowed"'}>
      Assign${(selCount>0&&_ma.days.length>0)?" to "+selCount+" \xD7 "+_ma.days.length+" day"+(_ma.days.length!==1?"s":""):""}
    </button>
  </div>`;

  updateModal(h,null,true);
}

function maPick(id){
  const i=_ma.tasks.indexOf(id);
  if(i>=0) _ma.tasks.splice(i,1); else _ma.tasks.push(id);
  // Update button styles in-place (no full re-render = no scroll reset)
  const tm=TM();
  document.querySelectorAll(".task-opt[id^='matopt_']").forEach(b=>{b.classList.remove("sel");b.style.borderColor="transparent";});
  _ma.tasks.forEach(tid=>{
    const el=document.getElementById("matopt_"+tid);
    if(el){el.classList.add("sel");const t=tm[tid];if(t)el.style.borderColor=t.dot;}
  });
  // Update the Assign button label/state
  const btn=document.querySelector(".modal-done");
  if(btn){
    const ready=_ma.tasks.length>0&&_ma.days.length>0&&_ma.empIds.length>0;
    btn.disabled=!ready;btn.style.opacity=ready?"1":"0.45";btn.style.cursor=ready?"pointer":"not-allowed";
    if(_ma.empIds.length>0&&_ma.days.length>0)
      btn.textContent=`Assign to ${_ma.empIds.length} × ${_ma.days.length} day${_ma.days.length!==1?"s":""}`;
    else btn.textContent="Assign";
  }
}
function maToggleDay(d){
  const i=_ma.days.indexOf(d);
  if(i>=0)_ma.days.splice(i,1);else _ma.days.push(d);
  renderMultiAssign();
}
function maToggleAllDays(){
  const allOn=S.activeDays.every(d=>_ma.days.includes(d));
  _ma.days=allOn?[]:[...S.activeDays];
  renderMultiAssign();
}
function maToggleEmp(id){
  const i=_ma.empIds.indexOf(id);
  if(i>=0)_ma.empIds.splice(i,1);else _ma.empIds.push(id);
  renderMultiAssign();
}
function maToggleEveryone(){
  const emps=visEmps();
  const allOn=emps.every(e=>_ma.empIds.includes(e.id));
  _ma.empIds=allOn?[]:emps.map(e=>e.id);
  renderMultiAssign();
}

async function applyMultiAssign(){
  const s=document.getElementById("ma_start")?.value||_ma.start;
  const e=document.getElementById("ma_end")?.value||_ma.end;
  if(!_ma.tasks.length){toast("Select at least one task first","error");return;}
  if(!_ma.days.length){toast("Select at least one day","error");return;}
  if(!_ma.empIds.length){toast("Select at least one employee","error");return;}
  // Time away is a whole day: it replaces what is there. A job is added alongside, and skips
  // anyone away that day rather than writing over their vacation.
  const awayPick=_ma.tasks.every(isAwayTask);
  if(!awayPick&&_ma.tasks.some(isAwayTask)){toast("Pick jobs or time away, not both","error");return;}
  // A bulk write across people and days deserves a beat, the same as Clear does.
  const _tmA=TM();
  const _taskStr=_ma.tasks.map(id=>_tmA[id]?.label||id).join(" + ");
  const _names=_ma.empIds.map(id=>(S.employees.find(x=>x.id===id)||{}).name).filter(Boolean);
  const _whoStr=_names.length<=4?_names.join(", "):_names.slice(0,3).join(", ")+` and ${_names.length-3} more`;
  if(_ma.empIds.length*_ma.days.length>1&&!(await jwgConfirm({
    title:"Assign shifts",
    target:_whoStr,
    message:awayPick?`"${_taskStr}" (all day) replaces whatever is on ${_ma.days.length} day${_ma.days.length===1?"":"s"} for ${_ma.empIds.length} ${_ma.empIds.length===1?"person":"people"}.`:`"${_taskStr}" ${s&&e?fmtRange(s,e)+" ":""}goes on ${_ma.days.length} day${_ma.days.length===1?"":"s"} for ${_ma.empIds.length} ${_ma.empIds.length===1?"person":"people"}. Days with time away or an overlapping shift are skipped.`,
    confirmLabel:`Assign ${_ma.empIds.length*_ma.days.length} day${_ma.empIds.length*_ma.days.length===1?"":"s"}`
  })))return;
  let skipped=0;
  const newShift=awayPick?{tasks:[..._ma.tasks]}:{tasks:[..._ma.tasks],start:s,end:e};
  _ma.empIds.forEach(empId=>{
    if(!S.schedule[empId])S.schedule[empId]=defSched();
    _ma.days.forEach(day=>{
      const dayData=planDay(empId,day);
      if(awayPick||(dayData.status!=="away"&&!hasOverlap(dayData.shifts,newShift,-1)))JWGClock.edited(empId,dateOf(day));
      if(awayPick){S.schedule[empId][day]=normDay({...dayData,shifts:[{tasks:[...newShift.tasks]}]});return;}
      if(dayData.status==="away"||hasOverlap(dayData.shifts,newShift,-1)){skipped++;return;}
      S.schedule[empId][day]=normDay({...dayData,shifts:[...dayData.shifts,{...newShift,tasks:[...newShift.tasks]}]});
    });
    updBadge(empId);
  });
  // Use autoSave(null) which snapshots ALL employees at once right now
  autoSave(null);
  closeModal();
  refreshGrid();
  const tm=TM();
  const tLabel=_ma.tasks.map(id=>tm[id]?.label||id).join(" + ");
  const skipNote=skipped>0?` (${skipped} skipped — overlap)`:"";
  toast(`✓ "${tLabel}" assigned to ${_ma.empIds.length} employee${_ma.empIds.length!==1?"s":""} across ${_ma.days.length} day${_ma.days.length!==1?"s":""}${skipNote}`);
  _ma={tasks:[],days:[],empIds:[]};
}
// ── CHANGE TIMES ── new hours for several people at once. What they are doing stays the same.
let _ct={days:[],empIds:[],start:"",end:""};
function openTimes(){
  const next=DAYS[new Date().getDay()];   // tomorrow, when it is in the week showing
  _ct={days:S.weekOffset===0&&next!=="Monday"&&S.activeDays.includes(next)?[next]:[],empIds:[],start:"",end:""};
  renderTimes();
}
const ctShift=(empId,d)=>{const jobs=planDay(empId,d).shifts.filter(sh=>!shiftIsAway(sh));return jobs.length===1?jobs[0]:null;};
const ctNext=sh=>({...sh,start:_ct.start||sh.start,end:_ct.end||sh.end});
function renderTimes(){
  const opts=sel=>`<option value="">Keep as it is</option>${buildTimeOpts(sel)}`;
  const can=e=>_ct.days.some(d=>ctShift(e.id,d)),emps=visEmps().filter(can);
  _ct.empIds=_ct.empIds.filter(id=>emps.some(e=>e.id===id));
  const allOn=emps.length>0&&_ct.empIds.length===emps.length,n=_ct.empIds.length,ready=n&&(_ct.start||_ct.end);
  updateModal(`<div class="modal-title">Change times</div>
  <div class="modal-sub">For several people at once. What they are doing stays the same.</div>
  <div class="sect-label"><span class="step-n">1</span> Which days?</div>
  <div class="ma-day-list">${S.activeDays.map(d=>`<button class="ma-day-btn${_ct.days.includes(d)?" on":""}" onclick="JWG.ctDay('${d}')">${d.slice(0,3)}</button>`).join("")}</div>
  <div class="modal-divider"></div>
  <div class="sect-label"><span class="step-n">2</span> New times</div>
  <div class="shift-form"><div><div class="sf-label">Start</div><select class="sf-select" onchange="JWG.ctTime('start',this.value)">${opts(_ct.start)}</select></div>
    <div><div class="sf-label">End</div><select class="sf-select" onchange="JWG.ctTime('end',this.value)">${opts(_ct.end)}</select></div></div>
  <div class="modal-divider"></div>
  <div class="sect-label"><span class="step-n">3</span> Who?</div>
  ${!_ct.days.length?'<div class="modal-sub">Pick a day first.</div>':!emps.length?'<div class="modal-sub">Nobody has a job on that day yet.</div>':`<button class="ma-everyone-btn${allOn?" all-on":""}" onclick="JWG.ctAll()">${allOn?"Everyone is picked":"Pick everyone"}</button>
  <div class="ma-emp-list">${emps.map(e=>{const on=_ct.empIds.includes(e.id),sh=_ct.days.length===1?ctShift(e.id,_ct.days[0]):null;
    return`<button type="button" class="ma-emp-row ct-row${on?" checked":""}" aria-pressed="${on}" onclick="JWG.ctEmp('${e.id}')"><span class="ct-box">${on?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>':""}</span><span class="ma-emp-name">${esc(e.name)}</span>${sh?`<span class="ct-now">${whenText(sh)||"No time"}</span>`:""}</button>`;}).join("")}</div>`}
  <div class="ma-actions"><button class="modal-cancel" onclick="JWG.closeModal()">Cancel</button>
    <button class="modal-done" onclick="JWG.applyTimes()" ${ready?"":'disabled style="opacity:.45;cursor:not-allowed"'}>${n?`Change ${n} ${n===1?"person":"people"}`:"Change times"}</button></div>`,null,true);
}
function ctDay(d){_ct.days=_ct.days.includes(d)?_ct.days.filter(x=>x!==d):[..._ct.days,d];renderTimes();}
function ctEmp(id){_ct.empIds=_ct.empIds.includes(id)?_ct.empIds.filter(x=>x!==id):[..._ct.empIds,id];renderTimes();}
function ctAll(){const all=visEmps().filter(e=>_ct.days.some(d=>ctShift(e.id,d))).map(e=>e.id);_ct.empIds=_ct.empIds.length===all.length?[]:all;renderTimes();}
function ctTime(k,v){_ct[k]=v;renderTimes();}
const ctSay=k=>{const[h,m]=k.split(":").map(Number);return`${h%12||12}:${String(m).padStart(2,"0")} ${h<12?"am":"pm"}`;};
async function applyTimes(){
  const days=DAYS.filter(d=>_ct.days.includes(d)),names=_ct.empIds.map(id=>S.employees.find(e=>e.id===id).name);
  const todo=_ct.empIds.flatMap(id=>days.filter(d=>ctShift(id,d)).map(d=>({id,d,sh:ctNext(ctShift(id,d))})));
  const half=todo.find(x=>!x.sh.start||!x.sh.end||x.sh.start===x.sh.end);
  if(half){toast(`${S.employees.find(e=>e.id===half.id).name} needs a start and an end on ${half.d}. Pick both.`,"error");return;}
  if(!(await jwgConfirm({title:"Change these times?",target:names.length<=4?names.join(", "):`${names.slice(0,3).join(", ")} and ${names.length-3} more`,
    message:`${days.join(", ")}: ${[_ct.start&&`start ${ctSay(_ct.start)}`,_ct.end&&`end ${ctSay(_ct.end)}`].filter(Boolean).join(", ")}. This is the plan only. Real clock times don’t change.`,confirmLabel:"Yes, change them",good:true})))return;
  todo.forEach(({id,d,sh})=>{
    const dd=planDay(id,d);
    S.schedule[id][d]=normDay({...dd,shifts:dd.shifts.map(x=>shiftIsAway(x)?x:sh)});
    JWGClock.edited(id,dateOf(d));updBadge(id);
  });
  autoSave(null);closeModal();refreshGrid();
  toast(`Times changed for ${names.length} ${names.length===1?"person":"people"}`);
}

// ── MULTI-CLEAR ──
let _mc={task:"__all__",days:[],empIds:[]};

function openMultiClear(){
  _mc={task:"__all__",days:[],empIds:[]};
  renderMultiClear();
}

function renderMultiClear(){
  // Task filter — "__all__" means clear every task on that day/person
  let taskHtml=`<div class="task-grid">`;
  const allTaskSel=_mc.task==="__all__";
  taskHtml+=`<button class="task-opt${allTaskSel?" sel":""}" style="background:rgba(239,68,68,0.08);color:#dc2626;border-color:${allTaskSel?"#dc2626":"transparent"}" onclick="JWG.mcPickTask('__all__')">
    <span style="width:7px;height:7px;border-radius:50%;background:#dc2626;flex-shrink:0;display:inline-block"></span>
    All Tasks
  </button>`;
  [...jobTypes(),...awayTypes()].forEach(t=>{
    const sel=_mc.task===t.id;
    taskHtml+=`<button class="task-opt${sel?" sel":""}" style="background:${t.bg};color:${t.text};border-color:${sel?t.dot:"transparent"}" onclick="JWG.mcPickTask('${t.id}')">
      ${schChip(t,24)}
      ${esc(t.label)}
    </button>`;
  });
  taskHtml+=`</div>`;

  let dayHtml=`<div class="ma-day-list">`;
  S.activeDays.forEach(d=>{
    const on=_mc.days.includes(d);
    dayHtml+=`<button class="ma-day-btn${on?" on":""}" onclick="JWG.mcToggleDay('${d}')">${d.slice(0,3)}</button>`;
  });
  const allDaysOn=S.activeDays.every(d=>_mc.days.includes(d));
  dayHtml+=`<button class="ma-day-btn${allDaysOn?" on":""}" onclick="JWG.mcToggleAllDays()" style="font-style:italic">All</button>`;
  dayHtml+=`</div>`;

  const mcEmps=visEmps();
  const allEmpOn=mcEmps.length>0&&mcEmps.every(e=>_mc.empIds.includes(e.id));
  let empHtml=`<button class="ma-everyone-btn${allEmpOn?" all-on":""}" onclick="JWG.mcToggleEveryone()">
    ${allEmpOn?"✓ Everyone selected":"👥 Select Everyone"}
  </button><div class="ma-emp-list">`;
  mcEmps.forEach(e=>{
    const checked=_mc.empIds.includes(e.id);
    const[abg,afg]=ac(e.name);
    empHtml+=`<div class="ma-emp-row${checked?" checked":""}" onclick="JWG.mcToggleEmp('${e.id}')">
      <span class="ma-chk">${checked?`<svg width="14" height="14" viewBox="0 0 14 14"><circle cx="7" cy="7" r="7" fill="var(--accent)"/><path d="M4 7l2 2 4-4" stroke="white" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`:`<span style="width:14px;height:14px;border-radius:50%;border:2px solid var(--border);display:inline-block;"></span>`}</span>
      <div class="avatar" style="background:${abg};color:${afg};width:26px;height:26px;font-size:11px;flex-shrink:0">${empInitials(e.name)}</div>
      <span class="ma-emp-name">${esc(e.name)}</span>
    </div>`;
  });
  empHtml+=`</div>`;

  const selCount=_mc.empIds.length;
  const ready=_mc.days.length>0&&selCount>0;
  const taskLabel=_mc.task==="__all__"?"all tasks":(TM()[_mc.task]?.label||_mc.task);

  const h=`
  <div class="modal-title">🗑 Clear shifts</div>
  <div class="modal-sub">Remove shifts from the people and days you pick — it asks before deleting anything.</div>
  <div class="sect-label"><span class="step-n">1</span> What to clear</div>
  ${taskHtml}
  <div class="modal-divider"></div>
  <div class="sect-label"><span class="step-n">2</span> Days</div>
  ${dayHtml}
  <div class="modal-divider"></div>
  <div class="sect-label"><span class="step-n">3</span> People <span style="font-weight:500;opacity:.6;text-transform:none;letter-spacing:0">${selCount>0?"("+selCount+" selected)":""}</span></div>
  ${mcEmps.length?empHtml:'<div style="font-size:12px;color:var(--fg-muted);padding:8px 0">No employees yet.</div>'}
  <div class="ma-actions">
    <button class="modal-cancel" onclick="JWG.closeModal()">Cancel</button>
    <button class="modal-done modal-done-danger" style="opacity:${ready?1:0.45};pointer-events:${ready?"auto":"none"}" onclick="JWG.applyMultiClear()">
      Clear${ready?" "+selCount+" × "+_mc.days.length+" day"+(_mc.days.length!==1?"s":""):""}
    </button>
  </div>`;
  updateModal(h,null,true);
}

function mcPickTask(id){_mc.task=id;renderMultiClear();}
function mcToggleDay(d){const i=_mc.days.indexOf(d);if(i>=0)_mc.days.splice(i,1);else _mc.days.push(d);renderMultiClear();}
function mcToggleAllDays(){const allOn=S.activeDays.every(d=>_mc.days.includes(d));_mc.days=allOn?[]:[...S.activeDays];renderMultiClear();}
function mcToggleEmp(id){const i=_mc.empIds.indexOf(id);if(i>=0)_mc.empIds.splice(i,1);else _mc.empIds.push(id);renderMultiClear();}
function mcToggleEveryone(){const emps=visEmps();const allOn=emps.every(e=>_mc.empIds.includes(e.id));_mc.empIds=allOn?[]:emps.map(e=>e.id);renderMultiClear();}

async function applyMultiClear(){
  // Was a silent return — the user pressed Clear and nothing at all happened.
  // Assign already says why it won't go; this now matches it.
  if(!_mc.empIds.length){toast("Select at least one employee","error");return;}
  if(!_mc.days.length){toast("Select at least one day","error");return;}
  const taskLabel=_mc.task==="__all__"?"all tasks":(TM()[_mc.task]?.label||_mc.task);
  const empN=_mc.empIds.length,dayN=_mc.days.length;

  // Count what would ACTUALLY go before asking. "16 people across 5 days" tells
  // you the size of the selection, not the size of the damage — those are very
  // different numbers when most of the selection is already empty.
  let willClear=0;
  _mc.empIds.forEach(empId=>{
    const sc=S.schedule[empId];if(!sc)return;
    _mc.days.forEach(day=>{
      const dd=sc[day];if(!dd)return;
      if(_mc.task==="__all__"){if(dayHasData(dd))willClear++;}
      else willClear+=(dd.shifts||[]).filter(sh=>getShiftTasks(sh).includes(_mc.task)).length;
    });
  });
  if(!willClear){
    toast(`Nothing to clear — no ${taskLabel} on those days for those people.`,"error");
    return;
  }
  // Name them. A bulk delete should say who it is about.
  const names=_mc.empIds.map(id=>(S.employees.find(e=>e.id===id)||{}).name).filter(Boolean);
  const whoStr=names.length<=4?names.join(", "):names.slice(0,3).join(", ")+` and ${names.length-3} more`;
  // Clearing a repeating person's day does not leave it blank — their usual week
  // shows again as a dashed plan. Without saying so, the clear looks like it failed.
  const repNames=_mc.empIds.map(id=>S.employees.find(e=>e.id===id)).filter(e=>e&&e.repeats_weekly&&usualDayAny(e)).map(e=>e.name);
  const repNote=repNames.length?` ${repNames.join(", ")} ${repNames.length===1?"works":"work"} the same week every week, so once cleared ${repNames.length===1?"their":"those"} day${repNames.length===1?"":"s"} can be put back with the Fill in this week button.`:"";
  if(!(await jwgConfirm({
    title:"Clear shifts",
    target:whoStr,
    message:`${willClear} ${_mc.task==="__all__"?(willClear===1?"day":"days"):(willClear===1?"shift":"shifts")} will be removed — ${taskLabel}, across ${dayN} ${dayN!==1?"days":"day"} for ${empN} ${empN!==1?"people":"person"}.${repNote}`,
    consequence:"This can't be undone.",
    confirmLabel:`Clear ${willClear}`
  })))return;
  let cleared=0;
  _mc.empIds.forEach(empId=>{
    if(!S.schedule[empId])return;
    _mc.days.forEach(day=>{
      const dayData=S.schedule[empId][day];
      if(!dayData)return;
      if(_mc.task==="__all__"){
        JWGClock.edited(empId,dateOf(day));
        // Wipe entire day
        S.schedule[empId][day]={status:"off",shifts:[]};
        cleared++;
      } else {
        // Remove only shifts matching this task (handles both legacy {task} and new {tasks:[]} format)
        const before=dayData.shifts.length;
        dayData.shifts=dayData.shifts.filter(sh=>!getShiftTasks(sh).includes(_mc.task));
        S.schedule[empId][day]=normDay(dayData);
        cleared+=before-dayData.shifts.length;
      }
    });
    updBadge(empId);
  });
  autoSave(null);
  closeModal();
  refreshGrid();
  toast(`Cleared ${taskLabel} for ${_mc.empIds.length} employee${_mc.empIds.length!==1?"s":""} across ${_mc.days.length} day${_mc.days.length!==1?"s":""}`);
  _mc={task:"__all__",days:[],empIds:[]};
}

function updBadge(empId){
  const el=document.getElementById(`hbadge_${empId}`);
  if(!el)return;
  const wh=weekHrs(empId);
  const pct=wh.n/40;
  el.textContent=wh.sub;
  el.className="emp-hrs "+(pct>0.6?"hrs-high":pct>0.3?"hrs-mid":"hrs-low");
}
function refreshGrid(){
  const gw=document.getElementById("gw");if(gw)gw.innerHTML=buildGrid();
  const ms=document.getElementById("msched");if(ms)ms.innerHTML=buildMobileSched();
}

// ── WORK HOURS ──
/* ===== schedule.js ===== */
// ── SCHEDULE.JS ──────────────────────────────────────────
// Part of JWG Staff Scheduler

function render(){
  const app=document.getElementById("app");
  const labelMap={schedule:"Schedule",insights:"Insights",history:"History",analytics:"Analytics",summer:"Summer",winter:"Winter",inventory:"Inventory",clothing:"Clothing"};
  // tell the host which tab-group is active so the header shows the right sub-tabs
  const _tg={summer:"svc",winter:"svc",inventory:"inv",clothing:"cloth"}[S.tab]||"sched";
  const _v=document.getElementById("view-jwgscheduler");if(_v)_v.setAttribute("data-tabgroup",_tg);
  // Sync desktop nav
  document.querySelectorAll(".tab-btn").forEach(b=>{b.classList.toggle("active",b.textContent.trim()===labelMap[S.tab]);});
  // Sync mobile nav
  ["schedule","summer","winter","inventory","clothing"].forEach(t=>{
    const el=document.getElementById("mnav-"+t);
    if(el)el.classList.toggle("active",S.tab===t);
  });
  document.getElementById("empCount").textContent=`${S.employees.length} employee${S.employees.length!==1?"s":""}`;
  if(S.tab==="schedule")app.innerHTML=buildSched();
  else if(S.tab==="history")app.innerHTML=buildHistory();
  else if(S.tab==="analytics"){app.innerHTML=buildAnalytics();requestAnimationFrame(()=>animateCounters());}
  else if(S.tab==="insights"){app.innerHTML=buildInsights();requestAnimationFrame(()=>animateCounters());}
  // Both seasons open with the big Lawn / Snow switch (app-season.js).
  else if(S.tab==="summer"){app.innerHTML=JJSeason.bar("summer")+buildSummerPage();JJSeason.start();initSummerPage();}
  else if(S.tab==="winter"){app.innerHTML=JJSeason.bar("winter")+buildWinterPage();JJSeason.start();initWinterPage();}
  else if(S.tab==="inventory"){
    // Inventory lives in app-jwg-inventory.js. Fail loudly if it is missing
    // rather than showing a silently blank tab.
    if(!window.JWGInv)throw new Error("app-jwg-inventory.js is not loaded");
    app.innerHTML=window.JWGInv.buildInventoryPage();window.JWGInv.initInventoryPage();
  }
  else if(S.tab==="clothing"){app.innerHTML=buildClothingPage();initClothingPage();}
  else{S.tab="schedule";app.innerHTML=buildSched();}  // people are managed on the main Team page
  updateFAB();
}

// ── SCHEDULE ──
// One bar: the week, which days show, and the tools. Assign / Clear / Job types / Hours live
// under More — they used to be five equal buttons plus a floating one that repeated Assign,
// and nobody could tell which mattered (2026-10-20 rebuild). The grid and the day editor sit
// side by side; under 900px the grid gives way to one card per person (see buildMobileSched).
function buildSched(){
  const ws=getWS(S.weekOffset);
  const dayBtns=DAYS.map(d=>`<button class="day-toggle${WEEKEND.includes(d)?" weekend":""}${S.activeDays.includes(d)?" on":""}" onclick="JWG.toggleDay('${d}')">${d.slice(0,3)}</button>`).join("");
  let h=`<div class="card sc-card">
  <div class="sc-top">
    <div class="sc-week">
      <button class="sc-nav" onclick="JWG.prevW()" aria-label="Last week"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg></button>
      <div class="sc-wk"><b>${wlbl(S.weekOffset)}</b><span>${fmtW(ws)}</span></div>
      <button class="sc-nav" onclick="JWG.nextW()" aria-label="Next week"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg></button>
      ${S.weekOffset!==0?`<button class="sc-today" onclick="JWG.goToday()">Back to this week</button>`:""}
    </div>
    <span id="save-status"></span>
    <div class="ctrl-bar"><div class="ctrl-actions">
      <details class="sc-more"><summary class="ctrl-btn">More</summary><div class="sc-more-menu">
        <button onclick="JWG.openMultiClear()">Clear shifts</button>
        <button onclick="JWG.openTaskMgr()">Job types and time away</button>
        <div class="sc-days"><span>Days showing</span>${dayBtns}</div>
      </div></details>
      <button class="ctrl-btn sc-uw" onclick="JWG.openUsualWeeks()">Usual weeks</button>
      <button class="ctrl-btn" onclick="JWG.openTimes()">Change times</button>
      <button class="ctrl-btn sc-go" onclick="JWG.openMultiAssign()">Put someone on</button>
    </div></div>
  </div>${holidayBar()}`;
  if(!S.employees.length){
    h+=`<div class="empty" style="padding:52px 24px;display:flex;flex-direction:column;align-items:center;gap:16px">
      <div style="width:72px;height:72px;border-radius:50%;background:var(--accent-light);display:flex;align-items:center;justify-content:center;font-size:32px;">👥</div>
      <div style="text-align:center">
        <div style="font-size:16px;font-weight:700;color:var(--fg);margin-bottom:6px">No employees yet</div>
        <div style="font-size:13px;color:var(--fg-muted);max-width:260px;line-height:1.5">Add your staff on the <strong>Team</strong> page, then come back to start scheduling.</div>
      </div>
    </div>`;
  } else {
    if(S.employees.every(e=>!empHasWeekData(S.schedule[e.id]))){
      h+=`<div class="wk-hint">🗓️ <b>${wlbl(S.weekOffset)} is empty.</b>&nbsp;Click any day to fill it in, or use <b>Usual weeks</b>.</div>`;
    }
    // Anyone on "same every week" whose week is still empty. The bar only shows
    // while there is something to do, and says exactly who and how many days.
    const _pend=pendingUsual();
    if(_pend.length){
      const _names=_pend.map(x=>esc(x.emp.name)).join(", ");
      const _days=_pend.reduce((n,x)=>n+x.days.length,0);
      // Seasonal drift is the real risk, so call out anyone whose pattern is old
      // rather than quietly writing a summer week into a winter one.
      const _stale=_pend.filter(x=>{const m=usualAgeMonths(x.emp);return m!==null&&m>=USUAL_STALE_MONTHS;});
      const _staleNote=_stale.length?`<span class="wkf-stale">⚠ ${_stale.map(x=>esc(x.emp.name)+"'s").join(" and ")} usual week ${_stale.length===1?"was":"were"} set up a while ago — check ${_stale.length===1?"it":"they"} still fit${_stale.length===1?"s":""} the season before filling.</span>`:"";
      h+=`<div class="wk-fill">
        <span class="wkf-txt">🔁 <b>${_pend.length} ${_pend.length===1?"person works":"people work"} the same week every week</b>, and ${wlbl(S.weekOffset).toLowerCase()} is still empty for them.
          <span class="wkf-who">${_names} · ${_days} day${_days===1?"":"s"} to fill</span>${_staleNote}</span>
        <button class="wkf-btn" onclick="JWG.fillWeekFromUsual()">Fill in this week</button>
      </div>`;
    }
    h+=`<div class="sc-main"><div class="grid-wrap" id="gw">${buildGrid()}</div></div>`;
    h+=`<div class="msched" id="msched">${buildMobileSched()}</div>`;
    h+=`<div class="sc-key">${JWGClock.on()?`<span>${CLK_TICK}Real clock times</span><span><i class="clk-dot"></i>Working now</span><span><i class="k-box k-miss"></i>Forgot to clock out</span><span><i class="k-box k-no"></i>No-show</span><span><i class="k-box k-plan"></i>Only planned</span>`:""}<span><i class="k-box k-book"></i>Booked job, not on the schedule yet</span></div>`;
  }
  // The phone sheet sits OUTSIDE the card: a card lifts on hover with a transform, and a
  // transformed ancestor pins a position:fixed child to itself instead of to the screen.
  const sheet=S.employees.length?`<div id="day-sheet" class="day-sheet${_ed&&isPhone()?" open":""}">${_ed&&isPhone()?sheetHtml():""}</div>`:"";
  const result=h+`</div>`+sheet+`<aside class="day-panel" id="day-panel">${_ed&&!isPhone()?editorHtml():""}</aside>`;
  // After HTML is set, init grid drag and land the grid on today's column
  setTimeout(()=>{const p=document.getElementById("day-panel");if(p)placePanel(p);initGridDrag();scrollGridToToday();if(_ed)document.dispatchEvent(new CustomEvent("jwg:editor",{detail:{empId:_ed.empId,day:_ed.day}}));},0);
  return result;
}

// ── HOLIDAYS ── Ontario's nine public holidays. The page suggests closing on each one; somebody always says yes or no.
function holidaysIn(y){
  const nth=(m,dow,n)=>{const d=new Date(y,m,1);d.setDate(1+(dow-d.getDay()+7)%7+(n-1)*7);return d;};
  const a=y%19,b=Math.floor(y/100),c=y%100,h=(19*a+b-Math.floor(b/4)-Math.floor((b-Math.floor((b+8)/25)+1)/3)+15)%30;
  const l=(32+2*(b%4)+2*Math.floor(c/4)-h-c%4)%7,m=Math.floor((a+11*h+22*l)/451),k=h+l-7*m+114;
  const vic=new Date(y,4,24);vic.setDate(24-(vic.getDay()+6)%7);
  return[[new Date(y,0,1),"New Year's Day"],[nth(1,1,3),"Family Day"],[new Date(y,Math.floor(k/31)-1,k%31-1),"Good Friday"],[vic,"Victoria Day"],[new Date(y,6,1),"Canada Day"],
    [nth(8,1,1),"Labour Day"],[nth(9,1,2),"Thanksgiving"],[new Date(y,11,25),"Christmas Day"],[new Date(y,11,26),"Boxing Day"]].map(([d,name])=>({d,date:localDateStr(d),name}));
}
function holidayName(date){const h=holidaysIn(+date.slice(0,4)).find(x=>x.date===date);return h?h.name:"";}
const dayNameOf=d=>DAYS[(d.getDay()+6)%7];
function weekOf(d){const m=new Date(d);m.setDate(m.getDate()-(m.getDay()+6)%7);m.setHours(0,0,0,0);return m;}
// Everyone's day on a date, from the week showing or from what is saved.
function dayOn(empId,d){
  const w=localDateStr(weekOf(d));
  if(w===wkey(S.weekOffset))return planDay(empId,dayNameOf(d));
  const row=S.allSchedules.find(x=>x.employee_id===empId&&x.week_start===w);
  return normDay(row&&migrateSched(row.schedule_data)[dayNameOf(d)]);
}
function closedOn(d){
  const st=visEmps().map(e=>dayOn(e.id,d).status);
  return !st.includes("work")&&st.filter(x=>x==="away").length*2>=st.length;
}
function holidayBar(){
  const today=new Date();today.setHours(0,0,0,0);
  const soon=new Date(today);soon.setDate(soon.getDate()+14);
  const ws=getWS(S.weekOffset),we=new Date(ws);we.setDate(we.getDate()+6);
  const h=[today.getFullYear(),today.getFullYear()+1].flatMap(holidaysIn).concat(ws.getFullYear()>today.getFullYear()+1?holidaysIn(ws.getFullYear()):[])
    .find(x=>x.d>=today&&(x.d<=soon||(x.d>=ws&&x.d<=we))&&S.activeDays.includes(dayNameOf(x.d))&&!S.holidaysOpen.includes(x.date)&&!closedOn(x.d));
  if(!h||!S.employees.length)return"";
  return`<div class="sc-hol"><span><b>${h.name} is ${h.d.toLocaleDateString("en-US",{weekday:"long",month:"short",day:"numeric"})}.</b> Are you closed that day?</span>
    <button class="sc-hol-yes" onclick="JWG.closeDay('${h.date}')">Yes, close it</button><button onclick="JWG.stayOpen('${h.date}')">No, we’re open</button></div>`;
}
function stayOpen(date){S.holidaysOpen=[...S.holidaysOpen,date];saveSetting("holidays_open",S.holidaysOpen);render();}
async function closeDay(date){
  const d=new Date(date+"T00:00:00"),name=dayNameOf(d),ws=weekOf(d),w=localDateStr(ws);
  const type=awayTypes().find(t=>/closed/i.test(t.label))||taskOf("nowork");
  const free=visEmps().filter(e=>dayOn(e.id,d).status!=="away"),on=free.filter(e=>dayOn(e.id,d).status==="work").map(e=>e.name);
  if(!(await jwgConfirm({title:`Close ${name}`,target:holidayName(date),
    message:`${free.length} ${free.length===1?"person gets":"people get"} "${type.label}" on ${d.toLocaleDateString("en-US",{month:"long",day:"numeric"})}. Anyone already away stays as they are.${on.length?` This takes off what is planned for ${on.length<=4?on.join(", "):on.slice(0,3).join(", ")+" and "+(on.length-3)+" more"}.`:""}`,
    confirmLabel:"Close the day",good:true})))return;
  try{
    await flushSave();
    await Promise.all(free.map(async e=>{
      const row=S.allSchedules.find(x=>x.employee_id===e.id&&x.week_start===w),data=row?migrateSched(JSON.parse(JSON.stringify(row.schedule_data))):defSched();
      data[name]=normDay({...data[name],shifts:[{tasks:[type.id]}]});
      await upsertSched(e.id,ws,data);
      if(row)row.schedule_data=data;else S.allSchedules.push({id:`${e.id}_${w}`,employee_id:e.id,week_start:w,schedule_data:data});
      JWGClock.edited(e.id,date);
    }));
    await JWGClock.saved();
    loadWeekSched();render();toast(`${holidayName(date)}: closed`);
  }catch(e){toast("Closing the day failed: "+e.message,"error");}
}

// ── INSIGHTS (Analytics + History merged into one page) ──
function buildInsights(){
  if(!S.employees.length)return buildAnalytics()+buildHistory();
  const period=S.aPeriod||"4w";
  const empFilter=S.hFilter||"all";
  let bar=`<div class="card" style="padding-bottom:12px"><div class="period-selector">`;
  PERIODS.forEach(p=>{bar+=`<button class="period-btn${period===p.id?" on":""}" onclick="JWG.S.aPeriod='${p.id}';JWG.render()">${p.label}</button>`;});
  bar+=`</div><div class="h-filter-bar" style="margin-top:10px"><span class="h-filter-label">Show person</span><button class="h-emp-chip${empFilter==="all"?" on":""}" onclick="JWG.S.hFilter='all';JWG.render()">All</button>`;
  S.employees.forEach(e=>{bar+=`<button class="h-emp-chip${empFilter===e.id?" on":""}" onclick="JWG.S.hFilter='${e.id}';JWG.render()">${esc(e.name.split(" ")[0])}</button>`;});
  bar+=`</div></div>`;
  return bar+buildAnalytics()+buildHistory();
}

// ── GRID ──
// Rows cluster by crew so the people who work together read as a block (Jake, 2026-10-02:
// bins was two people four rows apart). A-Z sort is the explicit "one flat alphabetical list"
// escape hatch, so it skips the banding. Within a band people keep the hand-dragged emp_order,
// managers first. Shared by the grid and the phone cards.
function crewBands(list){
  if(S.sortAlpha)return[{name:"",emps:[...list].sort((a,b)=>a.name.localeCompare(b.name))}];
  const bands=[],seen=new Set(),order=crewGroupOrder();
  order.forEach(g=>{
    const inG=list.filter(e=>e.group===g);
    const ordered=inG.filter(e=>e.manager).concat(inG.filter(e=>!e.manager));
    ordered.forEach(e=>seen.add(e.id));
    if(ordered.length)bands.push({name:g,emps:ordered});
  });
  const rest=list.filter(e=>!seen.has(e.id));
  if(rest.length)bands.push({name:order.length?UNGROUPED:"",emps:rest});
  return bands;
}
// One entry inside a grid cell. Jobs are a tinted block with the type's icon and the hours;
// time away is grey and striped. The job's name stays in the markup (.shift-label) for screen
// readers and for the Jeff's Junk overlay, which matches bookings to shifts by it.
function whenText(sh){return sh.start&&sh.end?JWGClock.plan(sh.start,sh.end):sh.start?JWGClock.from(sh.start):"";}
function cellEntry(sh,plan,no){
  const ids=getShiftTasks(sh),t=taskOf(ids[0]),lbl=ids.map(taskLabel).join(" + ")||"Working",when=whenText(sh);
  if(shiftIsAway(sh))return`<div class="status-label ce-away${no?" was-noshow":""}" title="${esc(lbl)}${when?" "+when:""}">${typePic(t,30)}<span class="shift-txt"><span>${esc(lbl)}</span>${no?`<span class="ce-t">${no}</span>`:when?`<span class="ce-t">${when}</span>`:""}</span></div>`;
  return`<div class="shift-bar ce-job${no==="No-show"?" clk-noshow":plan||no?" clk-plan":""}" style="--tb:${t?t.bg:"#eceff3"};--tt:${t?t.text:"#334155"}" title="${esc(lbl)}${when?" "+when:""}">${typePic(t,34)}<span class="shift-txt"><span class="shift-label">${esc(lbl)}</span><span class="shift-times">${no||when}</span></span></div>`;
}
// A day somebody clocked (app-clock-schedule.js): one block, what they were on and their real times.
// Time away planned that day stays above it.
const CLK_TICK='<svg class="clk-tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5.2 5.2L20 7"/></svg>';
function clockedCell(dd,clk){
  const jobs=dd.shifts.filter(sh=>!shiftIsAway(sh)),ids=[...new Set(jobs.flatMap(getShiftTasks))],t=taskOf(ids[0]);
  const lbl=ids.length?ids.map(taskLabel).join(" + "):clk.state==="now"?"Working":"Worked";
  const mark=clk.state==="done"?CLK_TICK:clk.state==="now"?'<i class="clk-dot"></i>':"";
  const plan=jobs.map(whenText).filter(Boolean).join(", ");
  return dd.shifts.filter(shiftIsAway).map(sh=>cellEntry(sh)).join("")+`<div class="shift-bar ce-job clk-${clk.state}" style="--tb:${t?t.bg:"#eceff3"};--tt:${t?t.text:"#334155"}" title="${esc(lbl)} ${clk.lines.join(", ")}${plan?` (planned ${plan})`:""}">${t?typePic(t,34):""}<span class="shift-txt"><span class="shift-label">${esc(lbl)}</span>${clk.lines.map((x,i)=>`<span class="shift-times">${i===clk.lines.length-1||clk.state==="done"?mark:CLK_TICK}${x}</span>`).join("")}</span></div>`;
}
// Hours for one person's week: the real ones once they have clocked in that week, the plan until then. A no-show counts nothing.
function weekHrs(empId){
  const real=JWGClock.week(empId,getWS(S.weekOffset));
  const plan=Math.round(DAYS.reduce((n,d)=>{const dd=planDay(empId,d);return n+(noShow(empId,d,dd)?0:dayHours(dd));},0)*10)/10;
  return real===null?{n:plan,txt:plan+"h",sub:plan?plan+"h planned":"Nothing yet",tip:plan>0?`${plan}h planned this week`:"No hours this week"}
    :{n:real,txt:JWGClock.hm(real),sub:JWGClock.hm(real),short:Math.round(real*10)/10+"h",tip:`${JWGClock.hm(real)} worked so far, ${plan}h planned`};
}
function buildGrid(){
  const ws=getWS(S.weekOffset);
  const todayName=mTodayName();
  const isCurrentWeek=S.weekOffset===0;

  let h=`<table class="sched-grid sc-grid"><thead><tr><th class="name-col"><div style="display:flex;align-items:center;justify-content:flex-start;gap:4px"><button onclick="event.stopPropagation();JWG.toggleAlphaSort()" title="${S.sortAlpha?"Sorted A–Z (click for crews)":"Sort A–Z"}" class="az-btn${S.sortAlpha?" on":""}">A–Z</button></div></th>`;
  S.activeDays.forEach(d=>{
    const dt=new Date(ws);dt.setDate(dt.getDate()+DAYS.indexOf(d));
    const isToday=isCurrentWeek&&d===todayName;
    h+=`<th class="day-col${isToday?" is-today":""}${WEEKEND.includes(d)?" is-wknd":""}">
      <div class="th-day-wrap${isToday?" is-today":""}">
        <div class="th-date${isToday?" is-today":""}">${d.slice(0,3)} ${dt.getDate()}${isToday?" · Today":""}</div>
        ${holidayName(localDateStr(dt))?`<div class="th-hol">${holidayName(localDateStr(dt))}</div>`:""}
      </div>
    </th>`;
  });
  h+=`</tr></thead><tbody>`;

  // Soft-removed people only keep a row while this week still holds their shifts
  // (badged, so nothing vanishes silently) — otherwise they're gone from the grid.
  const gridEmps=S.employees.filter(e=>!e.hidden||empHasWeekData(S.schedule[e.id]));
  const bands=crewBands(gridEmps);
  const _nCols=S.activeDays.length+1;
  let empIdx=-1;
  bands.forEach(band=>{
    if(band.name){
      const onNow=band.emps.filter(e=>isCurrentWeek&&planDay(e.id,todayName).status==="work").length;
      h+=`<tr class="crew-band"><td colspan="${_nCols}">
        <span class="cb-name">${esc(band.name)}</span>
        <span class="cb-count">${band.emps.length}</span>
        ${isCurrentWeek?`<span class="cb-today">${onNow} on today</span>`:""}
      </td></tr>`;
    }
    band.emps.forEach(emp=>{
      empIdx++;
      const wh=weekHrs(emp.id),tipText=wh.tip;
      h+=`<tr class="emp-row" draggable="${S.sortAlpha?"false":"true"}" data-empid="${emp.id}" data-empidx="${empIdx}">
        <td class="name-col">
          <div class="emp-cell-inner">
            ${S.sortAlpha?"":`<span class="drag-handle" data-tip="Drag to reorder" title="Drag to reorder">⠿</span>`}
            <div class="emp-who"><div class="emp-name">${esc(emp.name)}${emp.manager?` <span class="emp-mgr" title="Manager of this crew — a label, not a permission">MGR</span>`:""}${emp.hidden?` <span class="emp-removed" title="Removed on the Team page — row stays while this week still has their shifts">REMOVED</span>`:""}</div>
              <div class="emp-hrs" id="hbadge_${emp.id}" title="${tipText}">${wh.sub}</div></div>
          </div>
        </td>`;
      S.activeDays.forEach(d=>{
        const dd=planDay(emp.id,d),no=noShow(emp.id,d,dd)||(dd.noshow&&dd.status==="away"?"Was a no-show":""),ask=JWGClock.asks(emp.id,dateOf(d));
        const clk=JWGClock.day(emp.id,ws,DAYS.indexOf(d)),clocked=clk&&clk.state!=="plan";
        const inner=(clocked?clockedCell(dd,clk):dd.shifts.map(sh=>cellEntry(sh,!!clk,no)).join(""))+(ask?`<div class="ce-ask">Wants this day off</div>`:"");
        const content=inner?`<div class="shift-stack">${inner}</div>`:"";
        const isTodayCell=isCurrentWeek&&d===todayName;
        const sel=_ed&&_ed.empId===emp.id&&_ed.day===d;
        const noteIndicator=dd.note?`<span class="cell-note" title="${esc(dd.note)}" data-tip="${esc(dd.note)}"></span>`:"";
        h+=`<td class="day-cell${isTodayCell?" is-today":""}${WEEKEND.includes(d)?" is-wknd":""}${clocked?" is-clocked":""}${content?"":" empty-cell"}${sel?" is-sel":""}" onclick="JWG.openShiftModal('${emp.id}','${d}')">${content}${noteIndicator}</td>`;
      });
      h+=`</tr>`;
    });
  });
  let footCells="";
  S.activeDays.forEach(d=>{
    let cnt=0,hsum=0;
    gridEmps.forEach(emp=>{const dd=planDay(emp.id,d);if(noShow(emp.id,d,dd))return;const clk=JWGClock.day(emp.id,ws,DAYS.indexOf(d));
      if(clk&&clk.state!=="plan"){cnt++;hsum+=clk.hours;}else if(dd.status==="work"){cnt++;hsum+=dayHours(dd);}});
    footCells+=`<td class="foot-cell"><b>${cnt} ${cnt===1?"person":"people"}</b> ${Math.round(hsum)}h</td>`;
  });
  h+=`</tbody><tfoot><tr class="sched-foot"><td class="name-col foot-name">Total</td>${footCells}</tr></tfoot></table>`;
  return h;
}

// ── PHONE (≤900px): one card per person ──
// Barb liked the person cards for phones (2026-10-20). The grid hides below 900px and these
// take over: each card is one person's week, one square per day. Tapping a square opens the
// same day editor as the grid, as a sheet from the bottom.
function mTodayName(){return["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"][new Date().getDay()];}
function mSetCrew(i){S.mCrew=S._mCrews[i];render();}
function mDaySquare(emp,d,dd,isToday){
  const sel=_ed&&_ed.empId===emp.id&&_ed.day===d;
  const cls=`pc-day${isToday?" is-today":""}${sel?" is-sel":""}`;
  const attrs=`data-empid="${emp.id}" data-day="${d}" onclick="JWG.openShiftModal('${emp.id}','${d}')" aria-label="${esc(emp.name)}, ${d}"`;
  const clk=JWGClock.day(emp.id,getWS(S.weekOffset),DAYS.indexOf(d));
  const ask=JWGClock.asks(emp.id,dateOf(d))?'<i class="pc-ask" title="Wants this day off">?</i>':"";
  const tint=t=>`style="--tb:${t?t.bg:"#eceff3"}"`;
  if(clk&&clk.state!=="plan"){
    const job=dd.shifts.find(x=>!shiftIsAway(x)),jt=job?taskOf(getShiftTasks(job)[0]):null;
    return`<button class="${cls} clk-${clk.state}" title="${clk.lines.join(", ")}" ${tint(jt)} ${attrs}>${jt?typePic(jt,22):""}${clk.short.map(x=>`<span>${x}</span>`).join("")}${ask}</button>`;
  }
  if(!dd.shifts.length)return`<button class="${cls} is-empty" ${attrs}>+${ask}</button>`;
  const sh=dd.shifts[0],t=taskOf(getShiftTasks(sh)[0]),more=dd.shifts.length>1?`<i class="pc-more">+${dd.shifts.length-1}</i>`:"";
  const no=noShow(emp.id,d,dd);
  if(no)return`<button class="${cls} ${no==="No-show"?"clk-noshow":"clk-plan"}" ${attrs}>${typePic(t,22)}${no==="No-show"?"<span>No-</span><span>show</span>":'<span class="pc-aw">Not called in</span>'}</button>`;
  const hhmm=x=>(x.split(":")[0]%12||12)+":"+x.split(":")[1];
  const when=sh.start?`<span>${hhmm(sh.start)}</span>`+(sh.end?`<span>${hhmm(sh.end)}</span>`:""):"";
  if(shiftIsAway(sh))return`<button class="${cls} is-away${dd.noshow?" was-noshow":""}" ${attrs}>${typePic(t,22)}${when||`<span class="pc-aw">${esc(taskLabel(t?t.id:""))}</span>`}${more}</button>`;
  return`<button class="${cls}${clk?" clk-plan":""}" ${tint(t)} ${attrs}>${typePic(t,22)}${when}${more}${ask}</button>`;
}
function buildMobileSched(){
  const isCur=S.weekOffset===0,todayName=mTodayName();
  const list=S.employees.filter(e=>!e.hidden||empHasWeekData(S.schedule[e.id]));
  const bands=crewBands(list);
  const crew=S.mCrew&&bands.some(b=>b.name===S.mCrew)?S.mCrew:"All";
  const circ=2*Math.PI*19;
  // Crew names come from the Team page, so the buttons pass a position, never the name itself.
  S._mCrews=["All",...bands.map(b=>b.name).filter(Boolean)];
  let h=`<div class="pc-filters">${S._mCrews.map((n,i)=>`<button class="pc-f${crew===n?" on":""}" onclick="JWG.mSetCrew(${i})">${esc(n)}</button>`).join("")}</div>`;
  bands.forEach(band=>{
    if(crew!=="All"&&band.name!==crew)return;
    if(band.name)h+=`<div class="pc-crew">${esc(band.name)}</div>`;
    band.emps.forEach(emp=>{
      const wh=weekHrs(emp.id),hrs=wh.n;
      const[abg,afg]=ac(emp.name);
      const ring=hrs>=40?"#16a34a":hrs>=24?"#ca8a04":"#cbd5e1";
      const dash=(Math.min(1,hrs/45)*circ).toFixed(1)+" "+circ.toFixed(1);
      h+=`<div class="pc-card">
        <div class="pc-head">
          <span class="pc-av" style="background:${abg};color:${afg}">${empInitials(emp.name)}</span>
          <div class="pc-name"><b>${esc(emp.name)}</b>${emp.manager?`<span class="emp-mgr">MGR</span>`:""}</div>
          <span class="pc-ring"><svg viewBox="0 0 46 46" aria-hidden="true"><circle cx="23" cy="23" r="19" fill="none" stroke="#eef1f0" stroke-width="5"/><circle cx="23" cy="23" r="19" fill="none" stroke="${ring}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${dash}" transform="rotate(-90 23 23)"/></svg><b title="${wh.tip}">${wh.short||wh.txt}</b></span>
        </div>
        <div class="pc-week" style="grid-template-columns:repeat(${S.activeDays.length},minmax(0,1fr))">
          ${S.activeDays.map(d=>`<span class="pc-dl${isCur&&d===todayName?" is-today":""}">${d.slice(0,3)}</span>`).join("")}
          ${S.activeDays.map(d=>mDaySquare(emp,d,planDay(emp.id,d),isCur&&d===todayName)).join("")}
        </div>
      </div>`;
    });
  });
  return h;
}

function scrollGridToToday(){
  if(S.weekOffset!==0||S._todayScrolled)return;
  const gw=document.getElementById("gw");if(!gw)return;
  const col=gw.querySelector("th.day-col.is-today");if(!col)return;
  if(gw.scrollWidth>gw.clientWidth+8)gw.scrollLeft=Math.max(0,col.offsetLeft-220);
  S._todayScrolled=true;
}

// A different week closes the day editor: the day it was showing is not on screen any more.
function prevW(){S.weekOffset--;_ed=null;loadWeekSched();render();}
function nextW(){S.weekOffset++;_ed=null;loadWeekSched();render();}
function goToday(){S.weekOffset=0;_ed=null;loadWeekSched();render();}
function toggleDay(d){
  const i=S.activeDays.indexOf(d);
  if(i>=0)S.activeDays.splice(i,1);
  else S.activeDays=[...DAYS.filter(x=>[...S.activeDays,d].includes(x))];
  render();
}
function toggleAlphaSort(){S.sortAlpha=!S.sortAlpha;render();}
// A week with no saved row starts EMPTY. It used to silently pre-fill from the
// person's "usual week" (and auto-write rows on boot) — schedules appeared that
// nobody had put there, which confused the office. Copy-last-week was removed
// the same day (Jake: dangerous). A saved week is now either applied EXPLICITLY
// from the Same every week modal, or — if that person is set to repeat — drawn as a
// written by the "Fill in this week" button, which is still someone pressing
// something. loadWeekSched stays honest: what it puts in S.schedule is only
// ever what the database holds.
function loadWeekSched(){const w=wkey(S.weekOffset);S.employees.forEach(e=>{const f=S.allSchedules.find(s=>s.employee_id===e.id&&s.week_start===w);S.schedule[e.id]=f?migrateSched(JSON.parse(JSON.stringify(f.schedule_data))):defSched();});}

// ── SAVED SCHEDULES ──
// A per-person template week (jwg_employees.usual_week). Save someone's typical
// week once, then apply it to any week with one tap — nothing happens on its own.
function openUsualWeeks(){renderUsualWeeks(true);}
function renderUsualWeeks(fresh){
  const tm=TM();
  let rows="";
  visEmps().forEach(e=>{
    const[abg,afg]=ac(e.name);
    const tpl=e.usual_week;
    // "Has a template" and "has anything IN it" are different questions, and the
    // list used to ask only the first — so an empty template still offered Apply.
    const tplHasData=!!tpl&&DAYS.some(d=>dayHasData(tpl[d]));
    let summary;
    if(tpl&&!tplHasData){
      summary=`<div style="font-size:11.5px;color:var(--warn-ink,#9a3412);background:#fff7ed;border:1px solid rgba(249,115,22,0.28);border-radius:7px;padding:6px 9px;margin-top:6px;display:inline-block;font-weight:650">⚠ This saved schedule is empty — it holds no shifts, so there is nothing to apply. Build their week on the grid, then save it again.</div>`;
    } else if(tpl){
      const chips=DAYS.filter(d=>normDay(tpl[d]).shifts.length).map(d=>{
        const day=normDay(tpl[d]);
        const sh=day.shifts[0];
        const tid=getShiftTasks(sh)[0];
        const t=taskOf(tid);
        const lbl=taskLabel(tid)+(sh.start&&sh.end?" "+fmtRange(sh.start,sh.end):"")+(day.shifts.length>1?" +"+(day.shifts.length-1):"");
        const style=shiftIsAway(sh)?"background:#eef1f0;color:#475569":`background:${t?t.bg:"var(--surface-sm)"};color:${t?t.text:"var(--fg-muted)"}`;
        return `<span style="${style};padding:3px 8px;border-radius:12px;font-size:10.5px;font-weight:700;display:inline-flex;gap:5px;align-items:center;white-space:nowrap"><b style="opacity:.55;font-weight:800">${d.slice(0,3).toUpperCase()}</b>${esc(lbl)}</span>`;
      });
      summary=chips.length?`<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:7px">${chips.join("")}</div>`:`<div style="font-size:11.5px;color:var(--fg-muted);margin-top:5px">Saved schedule is empty</div>`;
    } else {
      summary=`<div style="font-size:11.5px;color:var(--fg-muted);margin-top:5px">No schedule saved yet — set up their week on the grid, then hit "Save this week"</div>`;
    }
    rows+=`<div style="padding:12px 0;border-bottom:1px solid var(--border)">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div class="avatar" style="background:${abg};color:${afg};width:32px;height:32px;font-size:11px;flex-shrink:0">${empInitials(e.name)}</div>
        <div style="flex:1;min-width:0;font-weight:700;font-size:13.5px">${esc(e.name)}</div>
        ${tplHasData?`<div class="uw-rep" title="On: ${esc(e.name)} appears in the Fill in this week button whenever their week is still empty.">
          <button class="${e.repeats_weekly?"":"on"}" onclick="JWG.setRepeats('${e.id}',false)">Different each week</button>
          <button class="${e.repeats_weekly?"on":""}" onclick="JWG.setRepeats('${e.id}',true)">🔁 Same every week</button>
        </div>`:""}
        ${tplHasData?`<button class="ctrl-btn" onclick="JWG.applyUsualWeek('${e.id}')" title="Fill in ${esc(e.name)}'s week now, without waiting for the button on the schedule">▸ Fill in their week</button>`:""}
        <button class="ctrl-btn" onclick="JWG.saveUsualWeek('${e.id}')" title="Store the week you are looking at as ${esc(e.name)}'s normal week">💾 Save this week</button>
        ${tpl?`<button class="ctrl-btn ctrl-btn-danger" onclick="JWG.clearUsualWeek('${e.id}')">✕ Clear</button>`:""}
      </div>
      ${summary}
    </div>`;
  });
  const _repN=visEmps().filter(e=>e.repeats_weekly).length;
  const h=`<div class="modal-title">🔁 Same every week</div>
  <div class="modal-sub">Some people work the exact same week, every week. Set theirs up once here and you stop re-entering it.<br><br><b>1.</b> Build their week on the schedule, then press <b>Save this week</b> — that stores it as their normal week.<br><b>2.</b> Switch them to <b>Same every week</b>.<br><br>From then on, any week that is still empty for them shows a <b>Fill in this week</b> button at the top of the schedule. One press and their week is in — <b>real shifts, the same as any other</b>. It only ever fills <b>empty</b> days, so a shift, a day off or a sick day you have already set is never touched.${_repN?`<br><br><b>${_repN}</b> ${_repN===1?"person is":"people are"} set to the same week every week.`:""}</div>
  <div class="uw-list">${rows}</div>
  <div class="ma-actions"><button class="ctrl-btn" onclick="JWG.closeModal()">Done</button></div>`;
  if(fresh)openModal(h,null,true);else updateModal(h,null,true);
}
async function applyUsualWeek(empId){
  const emp=S.employees.find(e=>e.id===empId);
  if(!emp||!emp.usual_week)return;
  // A template can exist and still hold nothing — see saveUsualWeek. Applying one
  // of those replaced a real week with seven blank days, which is how a saved
  // schedule became a way to lose shifts. The button is hidden for these now; this
  // is the belt to that braces, because the cost of getting it wrong is deleted work.
  if(!DAYS.some(d=>dayHasData(emp.usual_week[d]))){
    toast(`${emp.name}'s saved schedule is empty — nothing to apply. Build their week, then save it again.`,"error");
    return;
  }
  const w=wlbl(S.weekOffset);
  if(empHasWeekData(S.schedule[empId])&&!(await jwgConfirm({title:"Apply saved schedule",target:emp.name,message:`${w} already has shifts for ${emp.name}. Replace them with the saved schedule?`,confirmLabel:"Replace"})))return;
  S.schedule[empId]=migrateSched(JSON.parse(JSON.stringify(emp.usual_week)));
  autoSave(empId);
  toast(`Applied ${emp.name}'s saved schedule to ${w}`);
  renderUsualWeeks(false);
}
async function saveUsualWeek(empId){
  const emp=S.employees.find(e=>e.id===empId);if(!emp)return;
  const sc=S.schedule[empId]||defSched();
  // This saves the week you happen to be LOOKING at. Open it on a week someone has
  // not been filled in on and the old code stored seven blank days — then said
  // "Saved — apply it to any week with one tap". Four people ended up with empty
  // templates that offered an Apply which did nothing visible, and applying one
  // OVER a real week cleared the row (Jake, 2026-10-02: "it didnt work for me").
  // Fail loudly instead of saving nothing and claiming success.
  if(!empHasWeekData(sc)){
    toast(`Nothing to save — ${emp.name} has no shifts in ${wlbl(S.weekOffset)}. Build their week on the grid first.`,"error");
    return;
  }
  const tpl=JSON.parse(JSON.stringify(sc));
  DAYS.forEach(d=>{if(tpl[d])delete tpl[d].note;});  // notes are week-specific
  try{
    const _now=new Date().toISOString();
    await sbF("PATCH",`jwg_employees?id=eq.${empId}`,{usual_week:tpl,usual_week_saved_at:_now});
    emp.usual_week=tpl;emp.usual_week_saved_at=_now;
    toast(`Saved ${emp.name}'s schedule — apply it to any week with one tap`);
    renderUsualWeeks(false);
  }catch(e){toast("Couldn't save the schedule: "+e.message,"error");}
}
async function setRepeats(empId,on){
  const emp=S.employees.find(e=>e.id===empId);if(!emp)return;
  // Only a week with something in it can repeat — otherwise the flag would be a
  // promise to show nothing, which is how the blank-template mess read.
  if(on&&!DAYS.some(d=>dayHasData((emp.usual_week||{})[d]))){
    toast(`${emp.name} has no normal week saved yet — build their week, then press Save this week.`,"error");
    return;
  }
  const prev=!!emp.repeats_weekly;
  emp.repeats_weekly=!!on;
  renderUsualWeeks(false);
  try{
    await sbF("PATCH",`jwg_employees?id=eq.${empId}`,{repeats_weekly:!!on});
    // Turning it OFF leaves every week already written exactly as it is — only
    // the ghosts stop appearing.
    toast(on?`${emp.name} is now set to the same week every week — an empty week offers a Fill in this week button`:`${emp.name} is back to a different week each time (weeks already filled in are untouched)`);
    refreshGrid();
  }catch(e){
    emp.repeats_weekly=prev;renderUsualWeeks(false);
    toast("Couldn't change that: "+e.message,"error");
  }
}
async function clearUsualWeek(empId){
  const emp=S.employees.find(e=>e.id===empId);if(!emp)return;
  if(!(await jwgConfirm({title:"Clear saved schedule",target:emp.name,message:"Their saved template is deleted. Weeks already scheduled are not touched.",confirmLabel:"Clear"})))return;
  try{
    await sbF("PATCH",`jwg_employees?id=eq.${empId}`,{usual_week:null});
    emp.usual_week=null;
    toast(`Cleared ${emp.name}'s saved schedule`);
    renderUsualWeeks(false);
  }catch(e){toast("Couldn't clear the schedule: "+e.message,"error");}
}

// ── AUTO-SAVE (debounced) ──
let _autoSaveTimer=null;
// Snapshot: {weekKey, ws, snapshot[]} captured at call time so navigation can't corrupt the save
let _pendingSave=null;
function autoSave(empId){
  const ws=getWS(S.weekOffset);
  const w=localDateStr(ws);
  // Set cooldown so realtime doesn't overwrite our local edits with stale echo
  const cooldownIds=empId?[empId]:S.employees.map(e=>e.id);
  cooldownIds.forEach(id=>{
    _schedSaveCooldown[id]=true;
    clearTimeout(_schedSaveCooldown["_t_"+id]);
    _schedSaveCooldown["_t_"+id]=setTimeout(()=>{delete _schedSaveCooldown[id];delete _schedSaveCooldown["_t_"+id];},3000);
  });
  // Snapshot the changed employee(s) RIGHT NOW
  // A blanket save must never touch someone who has been removed. Their rows were
  // deleted on the Team page, but a tab open at the time still holds the old grid
  // in memory — and upserting it would put every one of their shifts straight back.
  // The pickers that trigger a blanket save only offer visEmps() anyway, so nobody
  // loses an edit they could actually have made.
  const toSave=empId?S.employees.filter(e=>e.id===empId):S.employees.filter(e=>!e.hidden);
  const newEntries=toSave.map(e=>({emp:e,data:JSON.parse(JSON.stringify(S.schedule[e.id]||defSched()))}));
  if(_pendingSave&&_pendingSave.w===w){
    // Merge: update existing entries for same week, add any new ones
    newEntries.forEach(ne=>{const idx=_pendingSave.snapshot.findIndex(s=>s.emp.id===ne.emp.id);if(idx>=0)_pendingSave.snapshot[idx]=ne;else _pendingSave.snapshot.push(ne);});
  } else {
    // A save still waiting for ANOTHER week goes out now. Replacing it dropped that
    // week's edit while the status still said saved.
    if(_pendingSave)_doAutoSave();
    _pendingSave={w,ws,snapshot:newEntries};
  }
  showSaveStatus("saving");
  clearTimeout(_autoSaveTimer);
  _autoSaveTimer=setTimeout(()=>_doAutoSave(),800);
}
// Anything still waiting to be saved goes out now, and any save on its way finishes first.
let _saving=Promise.resolve();
async function flushSave(){clearTimeout(_autoSaveTimer);await _doAutoSave();await _saving;}
// One person's weeks, fresh from the database.
async function pullPerson(empId){
  const rows=await sbF("GET",`jwg_schedules?select=*&employee_id=eq.${empId}&week_start=gte.${wkey(-52)}`);
  S.allSchedules=S.allSchedules.filter(x=>x.employee_id!==empId).concat(rows);
  loadWeekSched();
}
function _doAutoSave(){return _saving=_saveNow();}
async function _saveNow(){
  if(!_pendingSave)return;
  const{w,ws,snapshot}=_pendingSave;
  _pendingSave=null;
  try{
    await Promise.all(snapshot.map(({emp,data})=>upsertSched(emp.id,ws,data)));
    snapshot.forEach(({emp,data})=>{const i=S.allSchedules.findIndex(s=>s.employee_id===emp.id&&s.week_start===w);const en={id:`${emp.id}_${w}`,employee_id:emp.id,week_start:w,schedule_data:data};if(i>=0)S.allSchedules[i]=en;else S.allSchedules.push(en);});
    await JWGClock.saved();
    showSaveStatus("saved");
  }catch(e){showSaveStatus("error");toast("Auto-save failed: "+e.message,"error");}
}
function showSaveStatus(state){setSaveStatus(state);}

// Analytics
function getPeriodWeeks(period){
  // Returns array of {key, label} for weeks in the selected period, most recent first
  const thisMonday=getWS(0);
  const weeks=[];
  const addW=(off,lbl)=>{
    const k=localDateStr(getWS(off));
    weeks.push({key:k,label:lbl||( off===0?"This Week":off===-1?"Last Week":`${-off} Weeks Ago`),offset:off});
  };
  if(period==="this_week"){addW(0,"This Week");}
  else if(period==="last_week"){addW(-1,"Last Week");}
  else if(period==="2w"){addW(0);addW(-1);}
  else if(period==="4w"){for(let i=0;i<4;i++)addW(-i);}
  else if(period==="this_month"){
    // Weeks whose Monday falls in current calendar month
    const m=thisMonday.getMonth(),y=thisMonday.getFullYear();
    for(let i=0;i<6;i++){const d=getWS(-i);if(d.getFullYear()===y&&d.getMonth()===m)addW(-i);}
  }
  else if(period==="last_month"){
    const ref=new Date(thisMonday);ref.setDate(1);ref.setMonth(ref.getMonth()-1);
    const lm=ref.getMonth(),ly=ref.getFullYear();
    for(let i=1;i<9;i++){const d=getWS(-i);if(d.getFullYear()===ly&&d.getMonth()===lm)addW(-i);}
  }
  else if(period==="3m"){for(let i=0;i<13;i++)addW(-i);}
  else if(period==="6m"){for(let i=0;i<26;i++)addW(-i);}
  else if(period==="year"){for(let i=0;i<52;i++)addW(-i);}
  else if(period==="all"){
    // Use all saved schedule weeks, sorted descending
    const allKeys=[...new Set(S.allSchedules.map(s=>s.week_start))].sort((a,b)=>b.localeCompare(a));
    allKeys.forEach((k,i)=>{const ws=new Date(k+"T12:00:00");weeks.push({key:k,label:i===0?"Most Recent":`${ws.toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"})}`,offset:null});});
  }
  return weeks;
}

const PERIODS=[
  {id:"this_week",label:"This Week"},
  {id:"last_week",label:"Last Week"},
  {id:"2w",label:"2 Weeks"},
  {id:"4w",label:"4 Weeks"},
  {id:"this_month",label:"This Month"},
  {id:"last_month",label:"Last Month"},
  {id:"3m",label:"3 Months"},
  {id:"6m",label:"6 Months"},
  {id:"year",label:"1 Year"},
  {id:"all",label:"All Time"},
];

/* ===== analytics.js ===== */
// ── ANALYTICS.JS ──────────────────────────────────────────
// Part of JWG Staff Scheduler

function buildAnalytics(){
  const tm=TM();
  const period=S.aPeriod||"4w";
  const weeks=getPeriodWeeks(period);
  const allWks=weeks.map(w=>w.key);
  const periodLabel=PERIODS.find(p=>p.id===period)?.label||period;

  let h=`<div class="card"><div class="awrap">
  <div class="shdr">
    <div><div class="stitle">Hours &amp; coverage</div><div class="ssub">Totals for the selected period</div></div>
  </div>`;

  if(!S.employees.length){h+=`<div class="empty">No data yet.</div></div></div>`;return h;}

  // Aggregate stats across period
  const empFilter=S.hFilter||"all";
  const empData=(empFilter==="all"?S.employees:S.employees.filter(e=>e.id===empFilter)).map(emp=>{
    const ss=S.allSchedules.filter(s=>s.employee_id===emp.id&&allWks.includes(s.week_start));
    const totalH=ss.reduce((n,s)=>n+countH(migrateSched(s.schedule_data)),0);
    // Days per type, jobs and time away alike: a type counts once on a day however many
    // entries it has there.
    const tally={};
    ss.forEach(s=>{
      const sched=migrateSched(s.schedule_data);
      DAYS.forEach(d=>{new Set(sched[d].shifts.flatMap(getShiftTasks)).forEach(tid=>{tally[tid]=(tally[tid]||0)+1;});});
    });
    const daysSick=tally.sick||0,daysNonwork=tally.nowork||0;
    const daysOff=Object.keys(tally).filter(k=>isAwayTask(k)&&k!=="sick"&&k!=="nowork").reduce((n,k)=>n+tally[k],0);
    return{...emp,totalH:Math.round(totalH*10)/10,tally,daysOff,daysSick,daysNonwork};
  }).sort((a,b)=>a.name.localeCompare(b.name));

  const mxH=Math.max(...empData.map(d=>d.totalH),1);
  const totH=Math.round(empData.reduce((n,e)=>n+e.totalH,0)*10)/10;
  const totSick=empData.reduce((n,e)=>n+e.daysSick,0);
  const totOff=empData.reduce((n,e)=>n+e.daysOff,0);
  const totNonwork=empData.reduce((n,e)=>n+e.daysNonwork,0);

  // Summary stat tiles
  h+=`<div class="stat-grid-3" style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:22px">
    <div class="stat-tile green">
      <div class="stat-num" data-count="${totH}" data-suffix="h">0h</div>
      <div class="stat-label">Total Hours</div>
    </div>
    <div class="stat-tile orange">
      <div class="stat-num" data-count="${totSick}">0</div>
      <div class="stat-label">Sick Days</div>
    </div>
    <div class="stat-tile grey">
      <div class="stat-num" data-count="${totOff}">0</div>
      <div class="stat-label">Days off &amp; vacation</div>
    </div>
    <div class="stat-tile grey">
      <div class="stat-num" data-count="${totNonwork}">0</div>
      <div class="stat-label">No work</div>
    </div>
  </div>`;

  // Employee totals
  h+=`<div class="sect-label" style="margin-bottom:10px">Employee Totals — ${periodLabel}</div>`;
  empData.forEach(emp=>{
    const[abg,afg]=ac(emp.name);
    const top=Object.entries(emp.tally).filter(([k])=>!isAwayTask(k)).sort((a,b)=>b[1]-a[1])[0];
    h+=`<div class="acard"><div style="display:flex;align-items:center;gap:12px">
      <div class="avatar" style="background:${abg};color:${afg}">${empInitials(emp.name)}</div>
      <div style="flex:1">
        <div style="display:flex;justify-content:space-between;align-items:baseline">
          <span style="font-weight:600;font-size:14px;color:var(--fg)">${esc(emp.name)}</span>
          <div style="display:flex;gap:8px;align-items:center">
            ${top?`<span class="chip" style="background:${tm[top[0]]?.bg};color:${tm[top[0]]?.text}">${tm[top[0]]?.label}</span>`:""}
            <span style="font-weight:700;font-size:15px;color:var(--accent)">${emp.totalH}h</span>
          </div>
        </div>
      </div></div>
    <div class="ptrack"><div class="pbar" style="width:${(emp.totalH/mxH*100).toFixed(1)}%"></div></div>
    <div class="chips">`;
    jobTypes().filter(t=>emp.tally[t.id]>0).forEach(t=>{h+=`<span class="chip" style="background:${t.bg};color:${t.text}">${esc(t.label)}: ${emp.tally[t.id]}d</span>`;});
    awayTypes().filter(t=>emp.tally[t.id]>0).forEach(t=>{h+=`<span class="chip" style="background:#eef1f0;color:#475569;border:1px solid rgba(71,85,105,0.2);display:inline-flex;align-items:center;gap:5px">${typeIcon(t)}${esc(t.label)}: ${emp.tally[t.id]}d</span>`;});
    h+=`</div></div>`;
  });

  h+=`<div class="legbox" style="margin-top:18px"><div class="sect-label" style="margin-bottom:12px">Task Legend</div><div class="chips">`;
  jobTypes().forEach(t=>{h+=`<div style="display:flex;align-items:center;gap:6px;background:${t.bg};color:${t.text};padding:5px 11px;border-radius:20px;font-size:11px;font-weight:600;border:1px solid ${t.dot}30"><span style="width:6px;height:6px;border-radius:50%;background:${t.dot};display:inline-block"></span>${esc(t.label)}</div>`;});
  h+=`</div></div></div></div>`;return h;
}

// History
function getHistoryWeekKeys(period){
  const thisMonday=getWS(0);
  const keys=[];
  const addK=(off)=>{const k=localDateStr(getWS(off));if(!keys.includes(k))keys.push(k);};
  if(period==="this_week"){addK(0);}
  else if(period==="last_week"){addK(-1);}
  else if(period==="2w"){addK(0);addK(-1);}
  else if(period==="4w"){for(let i=0;i<4;i++)addK(-i);}
  else if(period==="this_month"){const m=thisMonday.getMonth(),y=thisMonday.getFullYear();for(let i=0;i<6;i++){const d=getWS(-i);if(d.getFullYear()===y&&d.getMonth()===m)addK(-i);}}
  else if(period==="last_month"){const ref=new Date(thisMonday);ref.setDate(1);ref.setMonth(ref.getMonth()-1);const lm=ref.getMonth(),ly=ref.getFullYear();for(let i=1;i<9;i++){const d=getWS(-i);if(d.getFullYear()===ly&&d.getMonth()===lm)addK(-i);}}
  else if(period==="3m"){for(let i=0;i<13;i++)addK(-i);}
  else if(period==="6m"){for(let i=0;i<26;i++)addK(-i);}
  else if(period==="year"){for(let i=0;i<52;i++)addK(-i);}
  else if(period==="all"){[...new Set(S.allSchedules.map(s=>s.week_start))].sort((a,b)=>b.localeCompare(a)).forEach(k=>keys.push(k));}
  return keys;
}
function toggleHistoryWeek(wk){
  S.hOpen[wk]=!S.hOpen[wk];
  // just toggle DOM, no full re-render
  const grp=document.getElementById("wkg_"+wk);
  if(grp)grp.classList.toggle("open",!!S.hOpen[wk]);
}
/* ===== history.js ===== */
// ── HISTORY.JS ──────────────────────────────────────────
// Part of JWG Staff Scheduler

function buildHistory(){
  const tm=TM();
  const period=S.aPeriod||"4w";
  const empFilter=S.hFilter||"all";
  const weekKeys=getHistoryWeekKeys(period);
  // Only weeks that have at least one saved schedule in that period
  const activeKeys=weekKeys.filter(k=>S.allSchedules.some(s=>s.week_start===k));

  let h=`<div class="card"><div class="hwrap">
  <div class="shdr"><div><div class="stitle">Past schedules</div><div class="ssub">Grouped by week — click any week to expand</div></div></div>`;

  if(!activeKeys.length){h+=`<div class="empty">No history for this period.</div></div></div>`;return h;}

  activeKeys.forEach(wk=>{
    const ws=new Date(wk+"T12:00:00"),we=new Date(ws);we.setDate(we.getDate()+6);
    const thisWk=wkey(0);
    const isCurrent=wk===thisWk;
    // label
    const wkOff=Math.round((new Date(thisWk+"T12:00:00")-ws)/(7*86400000));
    const wkLabel=isCurrent?"This Week":wkOff===1?"Last Week":wkOff===2?"2 Weeks Ago":wkOff===3?"3 Weeks Ago":`${ws.toLocaleDateString("en-US",{month:"short",day:"numeric"})}`;

    // Employees to show
    const empsToShow=empFilter==="all"?S.employees:S.employees.filter(e=>e.id===empFilter);
    const rows=empsToShow.filter(e=>S.allSchedules.some(s=>s.employee_id===e.id&&s.week_start===wk));
    if(!rows.length)return;

    // Stats
    let totalH=0,sickCount=0;
    rows.forEach(e=>{
      const s=S.allSchedules.find(sc=>sc.employee_id===e.id&&sc.week_start===wk);
      if(!s)return;
      const sched=migrateSched(s.schedule_data);
      totalH+=countH(sched);
      DAYS.forEach(d=>{if(sched[d].shifts.some(sh=>getShiftTasks(sh).includes("sick")))sickCount++;});
    });
    totalH=Math.round(totalH*10)/10;

    // Auto-open current week on first render
    if(isCurrent&&S.hOpen[wk]===undefined)S.hOpen[wk]=true;
    const isOpen=!!S.hOpen[wk];

    h+=`<div class="wk-group${isOpen?" open":""}" id="wkg_${wk}">
      <div class="wk-hdr${isCurrent?" is-current":""}" onclick="JWG.toggleHistoryWeek('${wk}')">
        <div class="wk-hdr-left">
          <span class="wk-badge ${isCurrent?"curr":"past"}">${wkLabel}</span>
          <span class="wk-date-str">${ws.toLocaleDateString("en-US",{month:"short",day:"numeric"})} – ${we.toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"})}<span>${rows.length} employee${rows.length!==1?"s":""} · ${totalH}h</span></span>
        </div>
        <div class="wk-hdr-right">
          <div class="wk-stat"><div class="wk-stat-v">${totalH}h</div><div class="wk-stat-l">scheduled</div></div>
          ${sickCount>0?`<div class="wk-stat"><div class="wk-stat-v" style="color:#c2410c">${sickCount}</div><div class="wk-stat-l">sick day${sickCount!==1?"s":""}</div></div>`:`<div class="wk-stat"><div class="wk-stat-v" style="color:var(--fg-muted)">—</div><div class="wk-stat-l">sick days</div></div>`}
          <div class="wk-chevron">▼</div>
        </div>
      </div>
      <div class="wk-body">`;

    // Collect tasks used this week for legend
    const usedTaskIds=new Set();

    rows.forEach(emp=>{
      const s=S.allSchedules.find(sc=>sc.employee_id===emp.id&&sc.week_start===wk);
      if(!s)return;
      const sched=migrateSched(s.schedule_data);
      const empH=countH(sched);
      const[abg,afg]=ac(emp.name);
      h+=`<div class="wk-emp-row">
        <div class="wk-name-col">
          <div class="avatar" style="background:${abg};color:${afg};width:28px;height:28px;font-size:11px;flex-shrink:0">${empInitials(emp.name)}</div>
          <div><div class="emp-name">${esc(emp.name)}</div><div class="emp-hrs">${empH}h</div></div>
        </div>
        <div class="wk-days-col">`;
      DAYS.forEach(d=>{
        const day=normDay(sched[d]);
        const note=day.note||"";
        if(day.shifts.length){
          const sh=day.shifts[0],firstTask=getShiftTasks(sh)[0],t=taskOf(firstTask),away=shiftIsAway(sh);
          if(t&&!away)usedTaskIds.add(firstTask);
          const multiLabel=day.shifts.length>1?`+${day.shifts.length-1}`:"";
          const look=away?"background:#eef1f0;color:#475569;border-color:rgba(71,85,105,0.15)":`background:${t?t.bg:"var(--surface-sm)"};color:${t?t.text:"var(--fg-subtle)"};border-color:${t?t.dot+"40":"var(--border)"}`;
          const full=day.shifts.map(x=>getShiftTasks(x).map(taskLabel).join(" + ")+(x.start?` ${fmtRange(x.start,x.end)}`:"")).join(", ");
          h+=`<div class="dc2" style="${look}" title="${d}: ${esc(full)}${note?" · "+esc(note):""}">
            <span class="dc-d">${d.slice(0,3).toUpperCase()}</span>
            <span class="dc-t">${esc(taskLabel(firstTask))}${multiLabel?`<span style="font-size:8px;opacity:.7"> ${multiLabel}</span>`:""}</span>
            ${sh.start?`<span class="dc-r">${fmtRange(sh.start,sh.end)}</span>`:""}
            ${note?`<span class="dc-n">${esc(note)}</span>`:""}
          </div>`;
        } else {
          h+=`<div class="dc2" style="background:transparent;color:rgba(0,0,0,0.18);border-color:transparent"><span class="dc-d">${d.slice(0,3).toUpperCase()}</span><span class="dc-t">—</span></div>`;
        }
      });
      h+=`</div>
        <div class="wk-total-col"><div class="wk-total-v">${empH}h</div><div class="wk-total-l">total</div></div>
      </div>`;
    });

    // Legend
    const legendTasks=tasks.filter(t=>usedTaskIds.has(t.id));
    if(legendTasks.length){
      h+=`<div class="wk-legend"><span class="wk-legend-lbl">Tasks</span>`;
      legendTasks.forEach(t=>{h+=`<div style="display:flex;align-items:center;gap:5px;background:${t.bg};color:${t.text};padding:3px 8px;border-radius:20px;font-size:10px;font-weight:600;border:1px solid ${t.dot}30"><span style="width:5px;height:5px;border-radius:50%;background:${t.dot};display:inline-block"></span>${esc(t.label)}</div>`;});
      h+=`</div>`;
    }
    h+=`</div></div>`;
  });

  h+=`</div></div>`;return h;
}

// Team
/* ===== drag helpers (the old Team tab was retired — people are managed on
   the main Team page, which mirrors into jwg_employees automatically) ===== */

// ── DRAG & DROP — shared helpers ──
function saveEmpOrder(){const ids=S.employees.map(e=>e.id);localStorage.setItem("ss_emp_order",JSON.stringify(ids));saveSetting("emp_order",ids);}
function applyStoredOrder(){
  const stored=localStorage.getItem("ss_emp_order");
  if(!stored)return;
  try{
    const ids=JSON.parse(stored);
    S.employees.sort((a,b)=>{const ai=ids.indexOf(a.id),bi=ids.indexOf(b.id);if(ai<0)return 1;if(bi<0)return-1;return ai-bi;});
  }catch(e){}
}

// ── DRAG — Schedule Grid rows ──
function initGridDrag(){
  if(S.sortAlpha)return;
  const rows=document.querySelectorAll(".emp-row[data-empid]");
  let dragId=null;
  rows.forEach(row=>{
    row.addEventListener("dragstart",e=>{
      dragId=row.dataset.empid;
      row.classList.add("is-dragging");
      e.dataTransfer.effectAllowed="move";
    });
    row.addEventListener("dragend",()=>{
      dragId=null;
      rows.forEach(r=>r.classList.remove("is-dragging","drag-over-above","drag-over-below"));
    });
    row.addEventListener("dragover",e=>{
      if(!dragId||dragId===row.dataset.empid)return;
      e.preventDefault();
      rows.forEach(r=>r.classList.remove("drag-over-above","drag-over-below"));
      const rect=row.getBoundingClientRect();
      const mid=rect.top+rect.height/2;
      row.classList.add(e.clientY<mid?"drag-over-above":"drag-over-below");
    });
    row.addEventListener("dragleave",()=>{
      row.classList.remove("drag-over-above","drag-over-below");
    });
    row.addEventListener("drop",e=>{
      e.preventDefault();
      if(!dragId||dragId===row.dataset.empid)return;
      const rect=row.getBoundingClientRect();
      const mid=rect.top+rect.height/2;
      const insertBefore=e.clientY<mid;
      const fromIdx=S.employees.findIndex(em=>em.id===dragId);
      let toIdx=S.employees.findIndex(em=>em.id===row.dataset.empid);
      if(fromIdx<0||toIdx<0)return;
      const [moved]=S.employees.splice(fromIdx,1);
      toIdx=S.employees.findIndex(em=>em.id===row.dataset.empid);
      S.employees.splice(insertBefore?toIdx:toIdx+1,0,moved);
      saveEmpOrder();
      render();
    });
  });
}

// ── AUTH (Supabase) ──
let _currentUser=null;

// On load — check session then boot app
/* ===== summer.js ===== */
// ── SUMMER.JS ──────────────────────────────────────────
// Part of JWG Staff Scheduler

let SUM={locations:[],serviceTypes:[],locationServices:[],filter:"",sortBy:"name",serviceFilter:"",view:"locations"};

async function loadSummerData(){
  try{
    const[locs,types,ls]=await Promise.all([
      sbF("GET","jwg_service_locations?has_summer_service=eq.true&is_archived=eq.false&order=client_name"),
      sbF("GET","jwg_service_types?season=eq.summer&is_active=eq.true&order=sort_order"),
      sbF("GET","jwg_location_services?select=*,jwg_service_types!inner(season)&jwg_service_types.season=eq.summer")
    ]);
    SUM.locations=locs||[];
    SUM.serviceTypes=types||[];
    SUM.locationServices=ls||[];
  }catch(e){console.error("Load summer data failed:",e);toast("Failed to load summer services","error");}
}

function buildSummerPage(){
  return`<div id="sum-ban"></div><div class="card" id="sum-page"><div style="padding:20px;text-align:center;color:var(--fg-muted)">Loading…</div></div>`;
}

async function initSummerPage(){
  await loadSummerData();
  renderSummerPage();
}

// The Summer page carries two views: the lawn & grounds location list and the
// Cut Times tracker (app-cuttimes.js). This is the JWG landscaping side — not
// to be confused with the junk-side Extra Jobs page.
function summerViewSwitch(){
  return`<div class="sum-view-switch">
    <button class="sum-view-btn ${SUM.view==="locations"?"active":""}" onclick="JWG.setSummerView('locations')">Lawn &amp; grounds locations</button>
    <button class="sum-view-btn ${SUM.view==="cuts"?"active":""}" onclick="JWG.setSummerView('cuts')">Cut Times</button>
  </div>`;
}

function setSummerView(v){SUM.view=v;renderSummerPage();}

// The banner over the page (app-season.js): the numbers, and the buttons for the location list.
function summerBanner(){
  const el=document.getElementById("sum-ban");
  const acts=SUM.view==="cuts"?"":`<button type="button" class="go" onclick="JWG.openAddSummerLocation()">Add location</button>`
    +`<button type="button" onclick="JWG.SUM.filtersOpen=!JWG.SUM.filtersOpen;var b=document.getElementById('sum-filter-bar');if(b)b.style.display=JWG.SUM.filtersOpen?'':'none'">Filters</button>`
    +`<button type="button" onclick="JWG.openManageSummerServiceTypes()">Edit service list</button>`
    +`<button type="button" onclick="window.print()">Print</button>`;
  el.innerHTML=JJSeason.banner({tab:"summer",title:"Lawn &amp; Grounds",eyebrow:"Summer · weekly cut days",acts});
  const perDay={};
  SUM.locations.forEach(l=>{if(l.service_day)perDay[l.service_day]=(perDay[l.service_day]||0)+1;});
  const days=Object.keys(perDay), busiest=days.sort((a,b)=>perDay[b]-perDay[a])[0];
  const stats=[{n:SUM.locations.length,label:SUM.locations.length===1?"Site":"Sites"},{n:days.length,label:days.length===1?"Cut day a week":"Cut days a week"}];
  if(busiest)stats.push({n:perDay[busiest],label:busiest+", busiest"});
  const ban=el.firstElementChild;
  JJSeason.stats(ban,stats);
  JJSeason.paint(ban);
}

function renderSummerPage(){
  const root=document.getElementById("sum-page");
  if(!root)return;
  summerBanner();
  if(SUM.view==="cuts"){
    root.innerHTML=summerViewSwitch()+`<div id="sum-cuts"></div>`;
    CutTimes.mount(document.getElementById("sum-cuts"));
    return;
  }
  const DAY_ORDER=["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday",""];
  let h=summerViewSwitch()+`
  <div class="si-filter-bar" id="sum-filter-bar" style="${SUM.filtersOpen?"":"display:none"}">
    <input type="text" class="si-filter-input" placeholder="Search location…" id="sum-search" oninput="JWG.SUM.filter=this.value;JWG.filterAndSortSummer()">
    <select class="si-filter-select" id="sum-sort" onchange="JWG.SUM.sortBy=this.value;JWG.filterAndSortSummer()">
      <option value="name">Sort: A–Z</option>
      <option value="city">Sort: by City</option>
      <option value="day">Sort: by Day</option>
      <option value="services">Sort: by # Services</option>
    </select>
    <select class="si-filter-select" id="sum-svc" onchange="JWG.SUM.serviceFilter=this.value;JWG.filterAndSortSummer()">
      <option value="">All Services</option>
      ${SUM.serviceTypes.map(t=>`<option value="${t.id}">${esc(t.name)}</option>`).join("")}
    </select>
    <select class="si-filter-select" id="sum-day-filter" onchange="JWG.SUM.dayFilter=this.value;JWG.filterAndSortSummer()">
      <option value="">All Days</option>
      <option value="Monday">Monday</option>
      <option value="Tuesday">Tuesday</option>
      <option value="Wednesday">Wednesday</option>
      <option value="Thursday">Thursday</option>
      <option value="Friday">Friday</option>
      <option value="Saturday">Saturday</option>
    </select>
  </div>
  <div style="padding:0 0 14px 0;overflow-x:auto;">`;

  let filtered=SUM.locations.filter(loc=>{
    if(SUM.filter&&!loc.client_name.toLowerCase().includes(SUM.filter.toLowerCase())&&!loc.address.toLowerCase().includes(SUM.filter.toLowerCase()))return false;
    if(SUM.serviceFilter){
      const hasService=SUM.locationServices.some(ls=>ls.location_id===loc.id&&ls.service_type_id===SUM.serviceFilter);
      if(!hasService)return false;
    }
    if(SUM.dayFilter&&(loc.service_day||"")!==SUM.dayFilter)return false;
    return true;
  });

  if(SUM.sortBy==="city")filtered.sort((a,b)=>a.city.localeCompare(b.city));
  else if(SUM.sortBy==="day")filtered.sort((a,b)=>DAY_ORDER.indexOf(a.service_day||"")-DAY_ORDER.indexOf(b.service_day||""));
  else if(SUM.sortBy==="services")filtered.sort((a,b)=>{
    const countA=SUM.locationServices.filter(ls=>ls.location_id===a.id).length;
    const countB=SUM.locationServices.filter(ls=>ls.location_id===b.id).length;
    return countB-countA;
  });

  // The weekly schedule sits above the site list (Jake, 2026-07-28), so the two
  // are built separately and joined in that order at the end.
  let tableHtml="";
  if(!filtered.length){
    tableHtml+=`<div style="padding:24px;"><div class="si-empty"><div class="si-empty-icon">🌱</div><div class="si-empty-text">No summer service locations</div><div class="si-empty-sub">Track lawn &amp; grounds clients and service schedules</div></div></div>`;
  }else{
    tableHtml+=`<div style="font-size:12px;color:var(--fg-muted);margin:0 0 10px;padding:0 2px">Showing ${filtered.length} of ${SUM.locations.length} location${SUM.locations.length!==1?"s":""}</div>`;
    tableHtml+=`<table class="sum-table">
      <thead><tr>
        <th class="sum-th">Day</th>
        <th class="sum-th">Client</th>
        <th class="sum-th">Address</th>
        <th class="sum-th">City</th>
        <th class="sum-th">Services</th>
        <th class="sum-th">Notes</th>
        <th class="sum-th sum-th-actions">Actions</th>
      </tr></thead><tbody>`;
    filtered.forEach(loc=>{
      const services=SUM.locationServices.filter(ls=>ls.location_id===loc.id);
      const dayShort=(loc.service_day||"—").substring(0,3);
      const dayFull=loc.service_day||"—";
      const dayClass=loc.service_day?`sum-day-${loc.service_day.toLowerCase()}`:"sum-day-none";
      tableHtml+=`<tr class="sum-row">
        <td class="sum-td" data-label="Day"><span class="sum-day-badge ${dayClass}">${esc(dayShort)}</span></td>
        <td class="sum-td sum-td-client">${esc(loc.client_name)}</td>
        <td class="sum-td" data-label="Address">${esc(loc.address)}</td>
        <td class="sum-td" data-label="City">${esc(loc.city)}</td>
        <td class="sum-td" data-label="Services"><div class="loc-services">${services.map(s=>{
          const type=SUM.serviceTypes.find(t=>t.id===s.service_type_id);
          const ci=SUM.serviceTypes.findIndex(t=>t.id===s.service_type_id)%8;
          const freq=s.frequency?` · ${esc(s.frequency)}`:"";
          return`<span class="service-badge svc-color-${ci}">${type?esc(type.name):"?"}${freq}</span>`;
        }).join("")}</div></td>
        <td class="sum-td sum-td-notes" data-label="Notes">${esc(loc.notes||"")}</td>
        <td class="sum-td card-actions">
          <button class="loc-action-btn" onclick="JWG.editSummerLocation('${loc.id}')">Edit</button>
          <button class="loc-action-btn delete" onclick="JWG.deleteSummerLocation('${loc.id}')">Delete</button>
        </td>
      </tr>`;
    });
    tableHtml+=`</tbody></table>`;
  }

  // Weekly calendar view
  const DAYS_WEEK=["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
  let calHtml=`<div class="sum-cal-wrap">
    <div class="sum-cal-header">
      <h3 class="sum-cal-title">Weekly Schedule</h3>
      <span class="sum-cal-sub">Locations grouped by service day</span>
    </div>
    <div class="sum-cal-grid">`;
  DAYS_WEEK.forEach(day=>{
    const dayLocs=filtered.filter(l=>l.service_day===day);
    const dayClass=`sum-cal-col sum-day-${day.toLowerCase()}`;
    calHtml+=`<div class="${dayClass}">
      <div class="sum-cal-day-header">${day}<span class="sum-cal-count">${dayLocs.length}</span></div>
      <div class="sum-cal-day-body">`;
    if(!dayLocs.length){
      calHtml+=`<div class="sum-cal-empty">No sites</div>`;
    }else{
      dayLocs.forEach(loc=>{
        const services=SUM.locationServices.filter(ls=>ls.location_id===loc.id);
        calHtml+=`<div class="sum-cal-item" onclick="JWG.editSummerLocation('${loc.id}')">
          <div class="sum-cal-item-name">${esc(loc.client_name)}</div>
          <div class="sum-cal-item-addr">${esc(loc.address)}</div>
          ${services.length?`<div class="sum-cal-item-svcs">${services.slice(0,3).map(s=>{
            const type=SUM.serviceTypes.find(t=>t.id===s.service_type_id);
            const ci=SUM.serviceTypes.findIndex(t=>t.id===s.service_type_id)%8;
            return`<span class="service-badge svc-color-${ci}" style="padding:2px 6px;font-size:10px;">${type?esc(type.name):"?"}</span>`;
          }).join("")}${services.length>3?`<span class="sum-cal-more">+${services.length-3}</span>`:""}</div>`:""}
        </div>`;
      });
    }
    calHtml+=`</div></div>`;
  });
  calHtml+=`</div></div>`;

  h+=calHtml+tableHtml;
  h+=`</div></div>`;
  root.innerHTML=h;
}

function filterAndSortSummer(){renderSummerPage();}

function openAddSummerLocation(){
  let svcToggles=SUM.serviceTypes.map(t=>{
    return`<div class="loc-svc-card">
      <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
        <input type="checkbox" class="sum-svc-toggle-add" data-type="${t.id}" style="accent-color:var(--accent);width:16px;height:16px;">
        ${esc(t.name)}
      </label>
      <div class="svc-detail" style="margin-top:6px;display:none;gap:8px;flex-wrap:wrap;">
        <select class="si-form-input" data-freq-add="${t.id}" style="flex:1;min-width:120px;padding:5px 8px;font-size:12px;">
          <option value="">Frequency…</option>
          <option value="Weekly">Weekly</option>
          <option value="Bi-weekly">Bi-weekly</option>
          <option value="Monthly">Monthly</option>
          <option value="One-time">One-time</option>
          <option value="As needed">As needed</option>
        </select>
        <input type="text" class="si-form-input" data-snotes-add="${t.id}" placeholder="Notes for this service…" style="flex:2;min-width:140px;padding:5px 8px;font-size:12px;">
      </div>
    </div>`;
  }).join("");
  const html=`<div class="loc-form">
    <h3 class="loc-form-title">Add lawn &amp; grounds location</h3>
    <div class="loc-form-col">
    <div class="si-form-group">
      <label class="si-form-label">Client Name</label>
      <input type="text" class="si-form-input" id="sum-name" placeholder="Client name">
    </div>
    <div class="si-form-group">
      <label class="si-form-label">Address</label>
      <input type="text" class="si-form-input" id="sum-addr" placeholder="Street address">
    </div>
    <div class="si-form-group">
      <label class="si-form-label">City</label>
      <input type="text" class="si-form-input" id="sum-city" placeholder="City">
    </div>
    <div class="si-form-group">
      <label class="si-form-label">Service Day</label>
      <select class="si-form-input" id="sum-day">
        <option value="">Select day…</option>
        <option value="Monday">Monday</option>
        <option value="Tuesday">Tuesday</option>
        <option value="Wednesday">Wednesday</option>
        <option value="Thursday">Thursday</option>
        <option value="Friday">Friday</option>
        <option value="Saturday">Saturday</option>
      </select>
    </div>
    <div class="si-form-group">
      <label class="si-form-label">Notes</label>
      <textarea class="si-form-textarea" id="sum-notes" placeholder="Optional notes…"></textarea>
    </div>
    </div>
    ${SUM.serviceTypes.length?`<div class="loc-form-col">
      <label class="si-form-label">Services</label>
      <div class="loc-svc-grid" id="sum-svc-toggles-add">${svcToggles}</div>
    </div>`:""}
    <div class="si-modal-actions">
      <button class="modal-done" onclick="JWG.saveSummerLocation()">Save Location</button>
      <button class="modal-cancel" onclick="JWG.closeModal()">Cancel</button>
    </div>
  </div>`;
  openModal(html,null,true);
  setTimeout(()=>{
    document.querySelectorAll('.sum-svc-toggle-add').forEach(cb=>{
      cb.addEventListener('change',()=>{
        const detail=cb.closest('div').querySelector('.svc-detail');
        if(detail)detail.style.display=cb.checked?'flex':'none';
      });
    });
  },50);
}

async function saveSummerLocation(){
  const name=(document.getElementById("sum-name")?.value||"").trim();
  const addr=(document.getElementById("sum-addr")?.value||"").trim();
  const city=(document.getElementById("sum-city")?.value||"").trim();
  const day=(document.getElementById("sum-day")?.value||"");
  const notes=(document.getElementById("sum-notes")?.value||"").trim();
  if(!name||!addr||!city){toast("Please fill in required fields","error");return;}
  try{
    const result=await sbF("POST","jwg_service_locations",{client_name:name,address:addr,city,notes,service_day:day,has_summer_service:true,has_winter_service:false,is_archived:false});
    // Save service toggles if any were selected
    const checkboxes=document.querySelectorAll('.sum-svc-toggle-add');
    if(result&&result.length>0){
      const locId=result[0].id;
      for(const cb of checkboxes){
        if(!cb.checked)continue;
        const typeId=cb.dataset.type;
        const freqEl=document.querySelector(`[data-freq-add="${typeId}"]`);
        const notesEl=document.querySelector(`[data-snotes-add="${typeId}"]`);
        const freq=freqEl?.value||'';
        const svcNotes=notesEl?.value||'';
        await sbF("POST","jwg_location_services",{location_id:locId,service_type_id:typeId,frequency:freq,notes:svcNotes,is_active:true});
      }
    }
    toast("Location added");
    closeModal();
    await loadSummerData();
    renderSummerPage();
  }catch(e){toast("Failed to save location","error");console.error(e);}
}

function editSummerLocation(locId){
  const loc=SUM.locations.find(l=>l.id===locId);
  if(!loc)return;
  const locServices=SUM.locationServices.filter(ls=>ls.location_id===locId);
  let svcToggles=SUM.serviceTypes.map(t=>{
    const ls=locServices.find(s=>s.service_type_id===t.id);
    const checked=!!ls;
    const freq=ls?.frequency||'';
    const sNotes=ls?.notes||'';
    return`<div class="loc-svc-card">
      <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
        <input type="checkbox" class="sum-svc-toggle" data-type="${t.id}" ${checked?"checked":""} style="accent-color:var(--accent);width:16px;height:16px;">
        ${esc(t.name)}
      </label>
      <div class="svc-detail" style="margin-top:6px;display:${checked?"flex":"none"};gap:8px;flex-wrap:wrap;">
        <select class="si-form-input" data-freq="${t.id}" style="flex:1;min-width:120px;padding:5px 8px;font-size:12px;">
          <option value=""${!freq?" selected":""}>Frequency…</option>
          <option value="Weekly"${freq==="Weekly"?" selected":""}>Weekly</option>
          <option value="Bi-weekly"${freq==="Bi-weekly"?" selected":""}>Bi-weekly</option>
          <option value="Monthly"${freq==="Monthly"?" selected":""}>Monthly</option>
          <option value="One-time"${freq==="One-time"?" selected":""}>One-time</option>
          <option value="As needed"${freq==="As needed"?" selected":""}>As needed</option>
        </select>
        <input type="text" class="si-form-input" data-snotes="${t.id}" value="${esc(sNotes)}" placeholder="Notes for this service…" style="flex:2;min-width:140px;padding:5px 8px;font-size:12px;">
      </div>
    </div>`;
  }).join("");
  const html=`<div class="loc-form">
    <h3 class="loc-form-title">Edit lawn &amp; grounds location</h3>
    <div class="loc-form-col">
    <div class="si-form-group">
      <label class="si-form-label">Client Name</label>
      <input type="text" class="si-form-input" id="sum-name" value="${esc(loc.client_name)}">
    </div>
    <div class="si-form-group">
      <label class="si-form-label">Address</label>
      <input type="text" class="si-form-input" id="sum-addr" value="${esc(loc.address)}">
    </div>
    <div class="si-form-group">
      <label class="si-form-label">City</label>
      <input type="text" class="si-form-input" id="sum-city" value="${esc(loc.city)}">
    </div>
    <div class="si-form-group">
      <label class="si-form-label">Service Day</label>
      <select class="si-form-input" id="sum-day">
        <option value=""${!loc.service_day?" selected":""}>Select day…</option>
        <option value="Monday"${loc.service_day==="Monday"?" selected":""}>Monday</option>
        <option value="Tuesday"${loc.service_day==="Tuesday"?" selected":""}>Tuesday</option>
        <option value="Wednesday"${loc.service_day==="Wednesday"?" selected":""}>Wednesday</option>
        <option value="Thursday"${loc.service_day==="Thursday"?" selected":""}>Thursday</option>
        <option value="Friday"${loc.service_day==="Friday"?" selected":""}>Friday</option>
        <option value="Saturday"${loc.service_day==="Saturday"?" selected":""}>Saturday</option>
      </select>
    </div>
    <div class="si-form-group">
      <label class="si-form-label">Notes</label>
      <textarea class="si-form-textarea" id="sum-notes">${esc(loc.notes||"")}</textarea>
    </div>
    </div>
    <div class="loc-form-col">
      <label class="si-form-label">Services</label>
      <div class="loc-svc-grid" id="sum-svc-toggles">${svcToggles}</div>
    </div>
    <div class="si-modal-actions">
      <button class="modal-done" onclick="JWG.updateSummerLocation('${locId}')">Update</button>
      <button class="modal-cancel" onclick="JWG.closeModal()">Cancel</button>
    </div>
  </div>`;
  openModal(html,null,true);
  // Wire up checkbox show/hide for detail rows
  setTimeout(()=>{
    document.querySelectorAll('.sum-svc-toggle').forEach(cb=>{
      cb.addEventListener('change',()=>{
        const detail=cb.closest('div').querySelector('.svc-detail');
        if(detail)detail.style.display=cb.checked?'flex':'none';
      });
    });
  },50);
}

async function updateSummerLocation(locId){
  const name=(document.getElementById("sum-name")?.value||"").trim();
  const addr=(document.getElementById("sum-addr")?.value||"").trim();
  const city=(document.getElementById("sum-city")?.value||"").trim();
  const day=(document.getElementById("sum-day")?.value||"");
  const notes=(document.getElementById("sum-notes")?.value||"").trim();
  if(!name||!addr||!city){toast("Please fill in required fields","error");return;}
  try{
    await sbF("PATCH",`jwg_service_locations?id=eq.${locId}`,{client_name:name,address:addr,city,notes,service_day:day,updated_at:new Date().toISOString()});
    // Save service toggles
    const checkboxes=document.querySelectorAll('.sum-svc-toggle');
    const existing=SUM.locationServices.filter(ls=>ls.location_id===locId);
    for(const cb of checkboxes){
      const typeId=cb.dataset.type;
      const wasActive=existing.some(ls=>ls.service_type_id===typeId);
      const freqEl=document.querySelector(`[data-freq="${typeId}"]`);
      const notesEl=document.querySelector(`[data-snotes="${typeId}"]`);
      const freq=freqEl?.value||'';
      const svcNotes=notesEl?.value||'';
      if(cb.checked&&!wasActive){
        await sbF("POST","jwg_location_services",{location_id:locId,service_type_id:typeId,frequency:freq,notes:svcNotes,is_active:true});
      }else if(cb.checked&&wasActive){
        await sbF("PATCH",`jwg_location_services?location_id=eq.${locId}&service_type_id=eq.${typeId}`,{frequency:freq,notes:svcNotes,updated_at:new Date().toISOString()});
      }else if(!cb.checked&&wasActive){
        await sbF("DELETE",`jwg_location_services?location_id=eq.${locId}&service_type_id=eq.${typeId}`);
      }
    }
    toast("Location updated");
    closeModal();
    await loadSummerData();
    renderSummerPage();
  }catch(e){toast("Failed to update location","error");console.error(e);}
}

async function deleteSummerLocation(locId){
  const loc=SUM.locations.find(l=>l.id===locId);
  if(!(await jwgConfirm({title:"Delete location",target:loc?loc.client_name:"",message:"This also removes its services.",consequence:"This can't be undone.",confirmLabel:"Delete"})))return;
  try{
    await sbF("DELETE",`jwg_service_locations?id=eq.${locId}`);
    toast("Location deleted");
    await loadSummerData();
    renderSummerPage();
  }catch(e){toast("Failed to delete location","error");console.error(e);}
}

function openManageSummerServiceTypes(){
  const html=`<div style="flex-direction:column;">
    <h3 style="margin-bottom:14px;">Summer Service Types</h3>
    <div id="sum-types-list" style="margin-bottom:14px;">
      ${SUM.serviceTypes.map(t=>`<div style="display:flex;align-items:center;justify-content:space-between;padding:8px;background:var(--bg-deep);border-radius:6px;margin-bottom:6px;">
        <span>${esc(t.name)}</span>
        <button class="loc-action-btn delete" onclick="JWG.deleteSummerServiceType('${t.id}')">Remove</button>
      </div>`).join("")}
    </div>
    <div style="border-top:1px solid var(--border);padding-top:14px;">
      <input type="text" class="si-form-input" id="new-sum-type" placeholder="New service type…" style="margin-bottom:8px;">
      <button class="si-action-btn" onclick="JWG.addSummerServiceType()" style="width:100%;">Add Type</button>
    </div>
    <button class="modal-cancel" onclick="JWG.closeModal()" style="margin-top:14px;width:100%;">Done</button>
  </div>`;
  openModal(html,"480px");
}

async function addSummerServiceType(){
  const input=document.getElementById("new-sum-type");
  const name=(input?.value||"").trim();
  if(!name){toast("Enter a service type name","error");return;}
  try{
    const maxSort=Math.max(...SUM.serviceTypes.map(t=>t.sort_order||0),0);
    await sbF("POST","jwg_service_types",{season:"summer",name,sort_order:maxSort+1,is_active:true});
    toast("Service type added");
    await loadSummerData();
    openManageSummerServiceTypes();
  }catch(e){toast("Failed to add type","error");console.error(e);}
}

async function deleteSummerServiceType(typeId){
  const t=SUM.serviceTypes.find(x=>x.id===typeId);
  if(!(await jwgConfirm({title:"Remove service type",target:t?t.name:"",confirmLabel:"Remove"})))return;
  try{
    await sbF("PATCH",`jwg_service_types?id=eq.${typeId}`,{is_active:false});
    toast("Service type removed");
    await loadSummerData();
    openManageSummerServiceTypes();
  }catch(e){toast("Failed to remove type","error");console.error(e);}
}

// ─── WINTER SERVICES ───────────────────────────────────────────────────────
/* ===== winter.js ===== */
// ── WINTER.JS ──────────────────────────────────────────
// Part of JWG Staff Scheduler

// The page itself is drawn by app-snow.js (window.SnowDesk); route groups and the map
// live in app-winter-routes.js (window.WinterRoutes).
// Snow Times (app-snowtimes.js) is one of that page's tabs.
let WIN={locations:[],serviceTypes:[],locationServices:[],saltBins:[],groups:[]};
const DEFAULT_SALT_THRESHOLD=5;

async function loadWinterData(){
  try{
    const[locs,types,ls,salt,groups]=await Promise.all([
      sbF("GET","jwg_service_locations?has_winter_service=eq.true&is_archived=eq.false&order=client_name"),
      sbF("GET","jwg_service_types?season=eq.winter&is_active=eq.true&order=sort_order"),
      sbF("GET","jwg_location_services?select=*,jwg_service_types!inner(season)&jwg_service_types.season=eq.winter"),
      sbF("GET","jwg_salt_bins?select=*"),
      sbF("GET","jwg_winter_groups?order=sort_order")
    ]);
    WIN.locations=locs||[];
    WIN.serviceTypes=types||[];
    WIN.locationServices=ls||[];
    WIN.saltBins=salt||[];
    WIN.groups=groups||[];
  }catch(e){console.error("Load winter data failed:",e);toast("Failed to load winter services","error");}
}

function buildWinterPage(){
  return`<div id="win-page"><div style="padding:20px;text-align:center;color:var(--fg-muted)">Loading…</div></div>`;
}

async function initWinterPage(){
  await loadWinterData();
  renderWinterPage();
}

function renderWinterPage(){
  const root=document.getElementById("win-page");
  if(!root)return;
  SnowDesk.render(root,WIN);
}

// Route order: group order from jwg_winter_groups, then stop; sites with no code yet go last.
function winterRouteSort(a,b){
  const gi=c=>{const i=WIN.groups.findIndex(g=>g.code===c);return i<0?999:i;};
  return gi(a.winter_group)-gi(b.winter_group)||(a.winter_stop||999)-(b.winter_stop||999);
}


async function adjustWinterSalt(locId,delta){
  const salt=WIN.saltBins.find(s=>s.location_id===locId);
  if(!salt)return;
  await writeSalt(salt,Math.max(0,salt.current_bags+delta));
}
async function setWinterSalt(locId,val){
  const salt=WIN.saltBins.find(s=>s.location_id===locId);
  if(!salt)return;
  await writeSalt(salt,Math.max(0,parseInt(val,10)||0));
}
async function writeSalt(salt,newCount){
  try{
    await sbF("PATCH",`jwg_salt_bins?id=eq.${salt.id}`,{current_bags:newCount,updated_at:new Date().toISOString()});
    salt.current_bags=newCount;
    renderWinterPage();
  }catch(e){toast("Failed to update salt count","error");console.error(e);}
}

// One click on a service tag in the list turns that service on or off for the site,
// the same as ticking or unticking it in Edit.
async function toggleWinterService(locId,typeId){
  const on=WIN.locationServices.some(ls=>ls.location_id===locId&&ls.service_type_id===typeId);
  try{
    if(on){
      await sbF("DELETE",`jwg_location_services?location_id=eq.${locId}&service_type_id=eq.${typeId}`);
      WIN.locationServices=WIN.locationServices.filter(ls=>!(ls.location_id===locId&&ls.service_type_id===typeId));
    }else{
      const row=await sbF("POST","jwg_location_services",{location_id:locId,service_type_id:typeId,notes:"",is_active:true});
      WIN.locationServices.push(row[0]);
    }
  }catch(e){toast("Failed to update service","error");console.error(e);}
  renderWinterPage();
}

async function reloadWinter(){await loadWinterData();renderWinterPage();}

// Contract status is 'confirmed' or 'pending' (database check constraint).
async function setWinterContract(locId,status){
  if(status!=="confirmed"&&status!=="pending")throw new Error("Unknown winter contract status: "+status);
  try{
    await sbF("PATCH",`jwg_service_locations?id=eq.${locId}`,{winter_contract:status,updated_at:new Date().toISOString()});
    WIN.locations.find(l=>l.id===locId).winter_contract=status;
    renderWinterPage();
  }catch(e){toast("Could not save the contract status","error");console.error(e);}
}
function winterContractField(current){
  return`<div class="si-form-group">
      <label class="si-form-label">Contract</label>
      <select class="si-form-input" id="win-contract">
        <option value="pending"${current==="pending"?" selected":""}>Pending</option>
        <option value="confirmed"${current==="confirmed"?" selected":""}>Confirmed</option>
      </select>
    </div>`;
}

// The route group picker in the Add and Edit forms. Blank lets the app choose the
// group whose sites are the shortest drive from this address.
// locId is the site being edited ("" when adding); changing the group refills the stops.
function winterGroupField(current,locId){
  return`<div class="si-form-group">
      <label class="si-form-label">Route group</label>
      <select class="si-form-input" id="win-group" onchange="document.getElementById('win-stop').innerHTML=JWG.winterStopOptions(this.value,'${locId}')">
        <option value=""${current?"":" selected"}>Pick for me from the address</option>
        ${WIN.groups.map(g=>`<option value="${g.code}"${g.code===current?" selected":""}>${g.code} · ${esc(g.name)}</option>`).join("")}
      </select>
    </div>
    <div class="si-form-group">
      <label class="si-form-label">Page in the book</label>
      <select class="si-form-input" id="win-stop">${winterStopOptions(current,locId)}</select>
    </div>`;
}
// The stops a site can take in a group's run: before each site already there, or at
// the end. A site being edited in its own group starts on the stop it has.
function winterStopOptions(group,locId){
  const best=`<option value="">Pick for me</option>`;
  if(!group)return best;
  const self=WIN.locations.find(l=>l.id===locId);
  const run=WIN.locations.filter(l=>l.winter_group===group&&l.winter_stop&&l.id!==locId).sort((a,b)=>a.winter_stop-b.winter_stop);
  const cur=self&&self.winter_group===group?self.winter_stop:null;
  return best+run.concat([null]).map((l,k)=>`<option value="${k+1}"${cur===k+1?" selected":""}>${group}-${String(k+1).padStart(2,"0")} · ${l?"before "+esc(l.client_name):"at the end"}</option>`).join("");
}

// The numbering works on its own copy of the sites. WIN.locations is swapped out by
// every live-sync reload (one per row just written), so a run order built on it can
// come from a copy taken before this site was placed — that left Bell Farm Plaza
// with no code (2026-11-03).
async function freshWinterSites(){
  return await sbF("GET","jwg_service_locations?has_winter_service=eq.true&is_archived=eq.false");
}

// After a site is saved: put it on the map, settle its group, close the gap in a
// group it left, and slot it into its run at stop `want` (null = best spot by
// driving). pt is the address lookup (null = not found, undefined = address
// unchanged, keep the spot it has). A site that cannot be found waits under
// "Not on the map yet" on the Route map, with no stop.
async function routeAfterSave(locId,pt,group,oldGroup,want){
  const locs=await freshWinterSites();
  const loc=locs.find(l=>l.id===locId);
  if(pt!==undefined){loc.lat=pt?pt.lat:null;loc.lng=pt?pt.lng:null;}
  if(!group&&WinterRoutes.located(loc))group=await WinterRoutes.suggestGroup(loc,locs.filter(l=>l.id!==locId),WIN.groups);
  loc.winter_group=group||null;
  await sbF("PATCH",`jwg_service_locations?id=eq.${locId}`,{lat:loc.lat,lng:loc.lng,winter_group:loc.winter_group,updated_at:new Date().toISOString()});
  if(oldGroup&&oldGroup!==loc.winter_group)await WinterRoutes.closeGap(oldGroup,locs);
  if(loc.winter_group){
    if(WinterRoutes.located(loc))await WinterRoutes.placeInGroup(loc.winter_group,locs,loc,want);
    else await WinterRoutes.closeGap(loc.winter_group,locs);
  }
  if(!WinterRoutes.located(loc))toast("Saved, but the address wasn't found on the map. Place its pin on the Route map.","error");
}

// The winter site form, for adding a site and for editing one. One screen, no
// scrolling (Jake, 2026-11-20: the edit form was a single tall column down the
// middle of a full page, "lots of space wasted, we shouldn't have to scroll at all").
// The fields pair up on the left and the services sit beside them, the way the lawn
// & grounds form has since 2026-07-28. o.loc is the site being edited (none when
// adding); o.cls and o.notes name the service inputs, which the two save functions
// read by different names.
function winterSiteForm(o){
  const loc=o.loc||{},mine=o.services||[];
  const svc=WIN.serviceTypes.map(t=>{
    const ls=mine.find(x=>x.service_type_id===t.id);
    return`<div class="loc-svc-card">
      <label><input type="checkbox" class="${o.cls}" data-type="${t.id}"${ls?" checked":""}> ${esc(t.name)}</label>
      <div class="svc-detail" style="display:${ls?"flex":"none"};">
        <input type="text" class="si-form-input" data-${o.notes}="${t.id}" value="${esc(ls?.notes||"")}" placeholder="Notes for this service…">
      </div>
    </div>`;
  }).join("");
  return`<div class="loc-form win-form">
    <h3 class="loc-form-title">${o.title}</h3>
    <div class="loc-form-col">
      <div class="si-form-group">
        <label class="si-form-label">Name or nickname</label>
        <input type="text" class="si-form-input" id="win-name" value="${esc(loc.client_name||"")}" placeholder="What the crew call it">
      </div>
      <div class="win-row">
        <div class="si-form-group">
          <label class="si-form-label">Address</label>
          <input type="text" class="si-form-input" id="win-addr" value="${esc(loc.address||"")}" placeholder="Street address">
        </div>
        <div class="si-form-group">
          <label class="si-form-label">City</label>
          <input type="text" class="si-form-input" id="win-city" value="${esc(loc.city||"")}" placeholder="City">
        </div>
      </div>
      <div class="win-row">${winterGroupField(loc.winter_group||"",loc.id||"")}</div>
      <div class="win-row">
        ${winterContractField(loc.winter_contract||"pending")}
        ${o.salt?`<div class="si-form-group">
          <label class="si-form-label">Refill salt bin at</label>
          <div class="win-salt"><input type="number" class="si-form-input" id="win-salt-min" value="${o.salt.min_threshold||DEFAULT_SALT_THRESHOLD}" min="0"><span>bags · ${o.salt.current_bags||0} in it now</span></div>
        </div>`:""}
      </div>
      <div class="si-form-group">
        <label class="si-form-label">Notes</label>
        <textarea class="si-form-textarea" id="win-notes" placeholder="Optional notes…">${esc(loc.notes||"")}</textarea>
      </div>
    </div>
    <div class="loc-form-col">
      <label class="si-form-label">What we do here</label>
      ${WIN.serviceTypes.length?`<div class="win-svcs">${svc}</div>`:`<div class="win-none">No services yet. Add them from Service list on the Snow &amp; Ice page.</div>`}
    </div>
    <div class="si-modal-actions">
      <button class="modal-done" onclick="${o.save}">${o.saveLabel}</button>
      <button class="modal-cancel" onclick="JWG.closeModal()">Cancel</button>
    </div>
  </div>`;
}
// A service's note box shows only while that service is ticked.
function wireWinterServices(cls){
  document.querySelectorAll('.'+cls).forEach(cb=>{
    cb.addEventListener('change',()=>{
      cb.closest('.loc-svc-card').querySelector('.svc-detail').style.display=cb.checked?'flex':'none';
    });
  });
}

function openAddWinterLocation(){
  openModal(winterSiteForm({title:"Add a winter site",cls:"win-svc-toggle-add",notes:"wsnotes-add",save:"JWG.saveWinterLocation()",saveLabel:"Add site"}),null,true);
  wireWinterServices("win-svc-toggle-add");
}

async function saveWinterLocation(){
  const name=(document.getElementById("win-name")?.value||"").trim();
  const addr=(document.getElementById("win-addr")?.value||"").trim();
  const city=(document.getElementById("win-city")?.value||"").trim();
  const notes=(document.getElementById("win-notes")?.value||"").trim();
  const group=document.getElementById("win-group")?.value||"";
  const contract=document.getElementById("win-contract").value;
  const want=parseInt(document.getElementById("win-stop").value,10)||null;
  if(!name||!addr||!city){toast("Please fill in required fields","error");return;}
  try{
    const result=await sbF("POST","jwg_service_locations",{client_name:name,address:addr,city,notes,winter_contract:contract,has_winter_service:true,has_summer_service:false,is_archived:false});
    const locId=result[0].id;
    await sbF("POST","jwg_salt_bins",{location_id:locId,current_bags:0,min_threshold:DEFAULT_SALT_THRESHOLD});
    // Save service toggles
    const checkboxes=document.querySelectorAll('.win-svc-toggle-add');
    for(const cb of checkboxes){
      if(!cb.checked)continue;
      const typeId=cb.dataset.type;
      const notesEl=document.querySelector(`[data-wsnotes-add="${typeId}"]`);
      const svcNotes=notesEl?.value||'';
      await sbF("POST","jwg_location_services",{location_id:locId,service_type_id:typeId,notes:svcNotes,is_active:true});
    }
    closeModal();
    toast("Location added");
    const pt=await WinterRoutes.findAddress(addr,city);
    try{await routeAfterSave(locId,pt,group,null,want);}
    catch(e){toast("Saved, but the run order couldn't be worked out: "+e.message,"error");console.error(e);}
    await reloadWinter();
  }catch(e){toast("Failed to save location","error");console.error(e);}
}

function editWinterLocation(locId){
  const loc=WIN.locations.find(l=>l.id===locId);
  if(!loc)return;
  openModal(winterSiteForm({title:"Edit winter site",loc,services:WIN.locationServices.filter(ls=>ls.location_id===locId),
    salt:WIN.saltBins.find(s=>s.location_id===locId),cls:"win-svc-toggle",notes:"wsnotes",save:`JWG.updateWinterLocation('${locId}')`,saveLabel:"Save changes"}),null,true);
  wireWinterServices("win-svc-toggle");
}

async function updateWinterLocation(locId){
  const name=(document.getElementById("win-name")?.value||"").trim();
  const addr=(document.getElementById("win-addr")?.value||"").trim();
  const city=(document.getElementById("win-city")?.value||"").trim();
  const notes=(document.getElementById("win-notes")?.value||"").trim();
  const group=document.getElementById("win-group")?.value||"";
  const contract=document.getElementById("win-contract").value;
  const want=parseInt(document.getElementById("win-stop").value,10)||null;
  if(!name||!addr||!city){toast("Please fill in required fields","error");return;}
  const before=WIN.locations.find(l=>l.id===locId);
  const moved=before.address!==addr||before.city!==city;
  const oldGroup=before.winter_group;
  try{
    await sbF("PATCH",`jwg_service_locations?id=eq.${locId}`,{client_name:name,address:addr,city,notes,winter_contract:contract,updated_at:new Date().toISOString()});
    // Save service toggles
    const checkboxes=document.querySelectorAll('.win-svc-toggle');
    const existing=WIN.locationServices.filter(ls=>ls.location_id===locId);
    for(const cb of checkboxes){
      const typeId=cb.dataset.type;
      const wasActive=existing.some(ls=>ls.service_type_id===typeId);
      const notesEl=document.querySelector(`[data-wsnotes="${typeId}"]`);
      const svcNotes=notesEl?.value||'';
      if(cb.checked&&!wasActive){
        await sbF("POST","jwg_location_services",{location_id:locId,service_type_id:typeId,notes:svcNotes,is_active:true});
      }else if(cb.checked&&wasActive){
        await sbF("PATCH",`jwg_location_services?location_id=eq.${locId}&service_type_id=eq.${typeId}`,{notes:svcNotes,updated_at:new Date().toISOString()});
      }else if(!cb.checked&&wasActive){
        await sbF("DELETE",`jwg_location_services?location_id=eq.${locId}&service_type_id=eq.${typeId}`);
      }
    }
    // Update salt bin threshold
    const minEl=document.getElementById("win-salt-min");
    if(minEl){
      const newMin=parseInt(minEl.value)||DEFAULT_SALT_THRESHOLD;
      const salt=WIN.saltBins.find(s=>s.location_id===locId);
      if(salt)await sbF("PATCH",`jwg_salt_bins?id=eq.${salt.id}`,{min_threshold:newMin,updated_at:new Date().toISOString()});
    }
    closeModal();
    toast("Location updated");
    // Only a new address, a different group or a different stop changes the run;
    // anything else leaves the map and the codes alone.
    if(moved||group!==(oldGroup||"")||want!==before.winter_stop){
      const pt=moved?await WinterRoutes.findAddress(addr,city):undefined;
      try{await routeAfterSave(locId,pt,group,oldGroup,want);}
      catch(e){toast("Saved, but the run order couldn't be worked out: "+e.message,"error");console.error(e);}
    }
    await reloadWinter();
  }catch(e){toast("Failed to update location","error");console.error(e);}
}

async function deleteWinterLocation(locId){
  const loc=WIN.locations.find(l=>l.id===locId);
  if(!(await jwgConfirm({title:"Delete location",target:loc?loc.client_name:"",message:"This also removes its salt bin and services.",consequence:"This can't be undone.",confirmLabel:"Delete"})))return;
  try{
    await sbF("DELETE",`jwg_service_locations?id=eq.${locId}`);
    toast("Location deleted");
    // Close the gap it left in its group's run.
    if(loc&&loc.winter_group){
      try{await WinterRoutes.closeGap(loc.winter_group,await freshWinterSites());}
      catch(e){toast("Deleted, but the run order couldn't be worked out: "+e.message,"error");console.error(e);}
    }
    await reloadWinter();
  }catch(e){toast("Failed to delete location","error");console.error(e);}
}

// The winter service list is a small panel on Snow & Ice, drawn by app-snow.js. Adding and
// removing below both come back through here to redraw it.
function openManageWinterServiceTypes(){
  SnowDesk.openTypes();
}

async function addWinterServiceType(){
  const input=document.getElementById("new-win-type");
  const name=(input?.value||"").trim();
  if(!name){toast("Enter a service type name","error");return;}
  try{
    const maxSort=Math.max(...WIN.serviceTypes.map(t=>t.sort_order||0),0);
    await sbF("POST","jwg_service_types",{season:"winter",name,sort_order:maxSort+1,is_active:true});
    toast("Service type added");
    await loadWinterData();
    openManageWinterServiceTypes();
  }catch(e){toast("Failed to add type","error");console.error(e);}
}

async function deleteWinterServiceType(typeId){
  const t=WIN.serviceTypes.find(x=>x.id===typeId);
  if(!(await jwgConfirm({title:"Remove service type",target:t?t.name:"",confirmLabel:"Remove"})))return;
  try{
    await sbF("PATCH",`jwg_service_types?id=eq.${typeId}`,{is_active:false});
    toast("Service type removed");
    await loadWinterData();
    openManageWinterServiceTypes();
  }catch(e){toast("Failed to remove type","error");console.error(e);}
}

// ─── INVENTORY ───────────────────────────────────────────────────────────────
/* ===== inventory.js -> app-jwg-inventory.js (v682) =====
   Moved out so Darrin's kiosk can load the inventory WITHOUT the scheduler
   (Jake, 2026-10-05). index.html loads both files; the Inventory tab below
   delegates to window.JWGInv.  ===== */

/* ===== clothing.js ===== */
// ── CLOTHING ─────────────────────────────────────────────
// The design shelf (Jake picked mockup B, 2026-11-03). Every garment the shop hands out
// is a DESIGN with a photo, taken once ("Hoodie, grey, back logo"); a handout is "this
// design, to these people". Which company it is for is set on the design, so there is no
// company switch on the page.
// Sizes are kept per person PER KIND OF ITEM (Kevin is XL in tees, 2XL in hoodies). A
// person's size for a kind is the size on their newest record of that kind, so there is
// no size list to keep up. Prices are not shown or written: all 8 records were $0 and the
// money side lives in QuickBooks.

const CLOTHING_TYPES=["T-Shirt","Long Sleeve","Crewneck Sweater","Hoodie","Coat","Toque","Cap","Windbreaker"];
const CLOTHING_SHORT={"T-Shirt":"tee","Long Sleeve":"long sleeve","Crewneck Sweater":"crewneck","Hoodie":"hoodie","Coat":"coat","Toque":"toque","Cap":"cap","Windbreaker":"windbreaker"};
const CLOTHING_SIZES=["XS","S","M","L","XL","2XL","3XL","One Size"];
const CLOTHING_COMPANIES=["Jeffs Junk","Jeff White Group"];
// How the logo is put on (Jake, 2026-11-03). Blank on designs made before this existed.
const CLOTHING_LOGOS=["Embroidered","Screen printed"];
// Colour choices: these three, plus any colour already saved on a design (Jake, 2026-11-03:
// "make it so you can add colors"), so a colour added once is offered to everyone after.
const CLOTHING_COLOURS=["Grey","Black","Green"];
function clColourChoices(){const out=[...CLOTHING_COLOURS];CL.designs.forEach(d=>{if(d.colour&&!out.some(c=>c.toLowerCase()===d.colour.toLowerCase()))out.push(d.colour);});return out;}
// Every Clothing pop-up gets a clear X in its top corner.
// Stock on hand per design and size (Jake, 2026-11-03). design.stock = {"L":3,...}; every change
// goes through the clothing_stock_change database function, which never lets a count go below 0.
// Records given before stock was counted never came out of it, so removing or changing one of
// those leaves the counts alone.
const CL_STOCK_FROM="2026-11-03";
const CL_HAT_TYPES=["Toque","Cap"];
function clStockSizes(d){
  const base=CL_HAT_TYPES.includes(d.item_type)?["One Size"]:CLOTHING_SIZES.filter(s=>s!=="One Size");
  return [...base,...Object.keys(d.stock||{}).filter(s=>!base.includes(s))];
}
function clStock(d,size){return +((d.stock||{})[size]||0);}
function clStockTotal(d){return Object.values(d.stock||{}).reduce((a,b)=>a+(+b||0),0);}
function clCounted(rec){return String(rec.created_at).slice(0,10)>=CL_STOCK_FROM;}
async function clStockChange(did,add,set){
  clDesign(did).stock=await sbF("POST","rpc/clothing_stock_change",{p_design:did,p_add:add||{},p_set:set||{}});
}
function clTags(d){
  return`<div class="cl-tags"><span class="cl-co ${d.company==="Jeff White Group"?"jwg":"jj"}">${clCoLabel(d.company)}</span>${d.colour?`<span class="cl-logo">${clEsc(d.colour)}</span>`:""}${d.logo?`<span class="cl-logo">${d.logo}</span>`:""}</div>`;
}
const CL_X=`<button type="button" class="cl-x" onclick="JWG.closeModal()" aria-label="Close">✕</button>`;
function clHead(title){return`<div class="cl-mhead"><div class="modal-title">${title}</div>${CL_X}</div>`;}
const CL_BUCKET="clothing-designs",CL_PHOTO_PX=1000;
// ho = the open hand-out, ed = the design being added or changed
let CL={items:[],designs:[],urls:{},tab:"designs",former:false,search:"",ho:null,ed:null};

// People no longer here (removed on the Team page) keep every clothing record, but out of
// sight unless asked for (Jake, 2026-10-06: "keep all the info ... hidden"). A record whose
// person is gone from the roster altogether counts as former too.
function clIsFormer(eid){const e=S.employees.find(x=>x.id===eid);return !e||e.hidden;}
// esc() leaves quotes alone; design names and notes also go into attribute values.
function clEsc(s){return esc(String(s==null?"":s)).replace(/"/g,"&quot;");}
function clCoLabel(c){return c==="Jeffs Junk"?"Jeff's Junk":c;}
function clDate(s){return new Date(s+"T00:00:00").toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"});}
function clDesign(id){const d=CL.designs.find(x=>x.id===id);if(!d)throw new Error("Unknown clothing design "+id);return d;}
function clEmpName(eid){const e=S.employees.find(x=>x.id===eid);if(e)return e.name;const r=CL.items.find(i=>i.employee_id===eid);return r&&r.employees?r.employees.name:"Unknown";}
// Newest first, so the first record of a kind holds the person's current size for it.
function clSort(){CL.items.sort((a,b)=>b.date_given.localeCompare(a.date_given)||String(b.created_at).localeCompare(String(a.created_at)));}
function clSizeFor(eid,type){const r=CL.items.find(i=>i.employee_id===eid&&i.item_type===type&&i.size);return r?r.size:"";}
function clSizesOf(eid){const out={};CL.items.forEach(i=>{if(i.employee_id===eid&&i.size&&!out[i.item_type])out[i.item_type]=i.size;});return out;}

// Crew groups in the Team page's order; anyone outside them goes last.
function clGroups(emps){
  const order=crewGroupOrder(),by={};
  emps.forEach(e=>{const g=order.includes(e.group)?e.group:UNGROUPED;(by[g]=by[g]||[]).push(e);});
  return [...order,UNGROUPED].filter(g=>by[g]).map(g=>({name:g,emps:by[g].sort((a,b)=>a.name.localeCompare(b.name))}));
}

async function loadClothing(){
  const [designs,items]=await Promise.all([
    sbF("GET","jwg_clothing_designs?select=*&order=created_at"),
    sbF("GET","jwg_employee_clothing?select=*,jwg_employees(name)")
  ]);
  // merged build embeds under the jwg_-prefixed key; normalise so the UI key (employees) works in both
  items.forEach(r=>{var je=r["jwg_employees"];if(!r.employees&&je)r.employees=je;});
  CL.designs=designs;CL.items=items;clSort();
  const paths=designs.map(d=>d.photo_path).filter(p=>p&&!CL.urls[p]);
  if(!paths.length)return;
  const r=await db.storage.from(CL_BUCKET).createSignedUrls(paths,43200);
  if(r.error)throw r.error;
  r.data.forEach(x=>{if(x.error)throw new Error("Photo "+x.path+": "+x.error);CL.urls[x.path]=x.signedUrl;});
}

function clPhoto(d,size){
  const cls="cl-ph"+(size?" "+size:"");
  return d.photo_path
    ?`<img class="${cls}" src="${CL.urls[d.photo_path]}" alt="${clEsc(d.name)}">`
    :`<span class="${cls} none" title="${clEsc(d.name)}">${size==="xs"?"":"No photo"}</span>`;
}

function buildClothingPage(){
  return`<div class="card"><div class="cl-wrap" id="cl-root"><div style="text-align:center;padding:40px;color:var(--fg-subtle)">Loading clothing…</div></div></div>`;
}

async function initClothingPage(){
  try{
    await loadClothing();
    renderClothingBoard();
  }catch(e){
    const root=document.getElementById("cl-root");
    if(root)root.innerHTML=`<div style="color:#dc2626;padding:20px">Failed to load: ${clEsc(e.message)}</div>`;
    throw e;
  }
}

function clSetTab(t){CL.tab=t;renderClothingBoard();}
function clToggleFormer(){CL.former=!CL.former;renderClothingBoard();}
function clSetSearch(v){CL.search=v;renderClothingBoard();const el=document.getElementById("cl-search");if(el){el.focus();el.setSelectionRange(el.value.length,el.value.length);}}

function renderClothingBoard(){
  const root=document.getElementById("cl-root");
  if(!root)return;
  const formerIds=new Set(CL.items.map(i=>i.employee_id).filter(clIsFormer));
  root.innerHTML=`
    <div class="cl-header">
      <div class="cl-title">Clothing</div>
      ${formerIds.size?`<button class="cl-link" onclick="JWG.clToggleFormer()">${CL.former?"Hide":"Show"} former staff (${formerIds.size})</button>`:""}
    </div>
    <div class="cl-tabs">
      <button class="${CL.tab==="designs"?"on":""}" onclick="JWG.clSetTab('designs')">Designs</button>
      <button class="${CL.tab==="people"?"on":""}" onclick="JWG.clSetTab('people')">People</button>
      <button class="${CL.tab==="stock"?"on":""}" onclick="JWG.clSetTab('stock')">Stock</button>
    </div>
    ${CL.tab==="designs"?clDesignsHtml(formerIds):CL.tab==="people"?clPeopleHtml(formerIds):clStockHtml()}`;
}

// ── Designs tab: the shelf ──
function clDesignsHtml(formerIds){
  const cards=CL.designs.map(d=>{
    const who={};
    CL.items.forEach(i=>{if(i.design_id!==d.id||(!CL.former&&formerIds.has(i.employee_id)))return;const n=clEmpName(i.employee_id);who[n]=(who[n]||0)+1;});
    const names=Object.keys(who).sort().map(n=>clEsc(n)+(who[n]>1?" ×"+who[n]:"")).join(", ");
    return`<div class="cl-design">
      <button class="cl-design-photo" onclick="JWG.clOpenDesign('${d.id}')" title="Change this design">${clPhoto(d)}</button>
      <div class="cl-design-name">${clEsc(d.name)}</div>
      ${clTags(d)}
      <div class="cl-design-stock">${clStockLine(d)}</div>
      <div class="cl-design-who">${names||`<span class="cl-muted">Nobody yet</span>`}</div>
      <div class="cl-design-btns"><button class="cl-btn primary" onclick="JWG.clOpenHandout('${d.id}')">Hand out</button><button class="cl-btn" onclick="JWG.clOpenDesign('${d.id}')">Edit</button></div>
    </div>`;
  }).join("");
  return`<div class="cl-shelf">${cards}
    <button class="cl-design cl-design-add" onclick="JWG.clOpenDesign('')"><span class="cl-plus">+</span><b>Add a design</b><span class="cl-muted">Photo now or later</span></button>
  </div>`;
}

// ── People tab: sizes and what each person has ──
function clPeopleHtml(formerIds){
  const q=CL.search.toLowerCase(),match=n=>!q||n.toLowerCase().includes(q);
  const groups=clGroups(visEmps().filter(e=>match(e.name)));
  if(CL.former){
    const fm=[...formerIds].map(id=>({id,name:clEmpName(id)})).filter(e=>match(e.name)).sort((a,b)=>a.name.localeCompare(b.name));
    if(fm.length)groups.push({name:"Former staff",emps:fm,former:true});
  }
  const body=groups.map(g=>`<div class="cl-group-lbl">${clEsc(g.name)}</div><div class="cl-people">${g.emps.map(e=>clPersonCard(e,g.former)).join("")}</div>`).join("");
  return`<input id="cl-search" class="cl-input cl-search" placeholder="Find a person…" value="${clEsc(CL.search)}" oninput="JWG.clSetSearch(this.value)">
    ${body||`<div class="cl-empty">Nobody matches.</div>`}`;
}

function clPersonCard(e,former){
  const sizes=clSizesOf(e.id);
  const sz=Object.keys(sizes).sort((a,b)=>CLOTHING_TYPES.indexOf(a)-CLOTHING_TYPES.indexOf(b))
    .map(t=>`<span><b>${CLOTHING_SHORT[t]}</b> ${clEsc(sizes[t])}</span>`).join("");
  const per={};CL.items.forEach(i=>{if(i.employee_id===e.id)per[i.design_id]=(per[i.design_id]||0)+1;});
  const thumbs=Object.keys(per).map(id=>`<span class="cl-thumb">${clPhoto(clDesign(id),"xs")}${per[id]>1?`<i>${per[id]}</i>`:""}</span>`).join("");
  return`<button class="cl-person${thumbs?"":" empty"}" onclick="JWG.clOpenPerson('${e.id}')">
    <span class="cl-person-name">${clEsc(e.name)}${former?` <span class="cl-former-tag">Former</span>`:""}</span>
    <span class="cl-sizes">${sz||`<span class="cl-muted">No sizes yet</span>`}</span>
    <span class="cl-thumbs">${thumbs||`<span class="cl-muted">Nothing yet</span>`}</span>
  </button>`;
}

// ── Hand out one design to several people ──
function clOpenHandout(did){
  clDesign(did);
  CL.ho={did,picked:{},q:"",date:localDateStr(new Date())};
  openModal(clHandoutHtml(),"560px");
}
function clHoGroups(){const q=CL.ho.q.toLowerCase();return clGroups(visEmps().filter(e=>!q||e.name.toLowerCase().includes(q)));}
function clHandoutHtml(){
  const h=CL.ho,d=clDesign(h.did),n=Object.keys(h.picked).length;
  const list=clHoGroups().map((g,gi)=>{
    const all=g.emps.every(e=>e.id in h.picked);
    return`<div class="cl-ho-group"><span class="cl-group-lbl">${clEsc(g.name)}</span><button class="cl-link" onclick="JWG.clHoTickGroup(${gi})">${all?"Untick all":"Tick all "+g.emps.length}</button></div>`
      +g.emps.map(e=>clHoRow(e,d)).join("");
  }).join("");
  return`<div class="cl-ho-head">${clPhoto(d,"sm")}<div><div class="modal-title" style="margin:0">${clEsc(d.name)}</div><div class="cl-muted">${[clCoLabel(d.company),d.colour&&clEsc(d.colour),d.logo].filter(Boolean).join(" · ")}</div></div>${CL_X}</div>
    <div class="cl-ho-bar">
      <input id="cl-ho-q" class="cl-input" placeholder="Find a person…" value="${clEsc(h.q)}" oninput="JWG.clHoSearch(this.value)">
      <label class="cl-ho-date">Given <input type="date" class="cl-input" value="${h.date}" onchange="JWG.clHoDate(this.value)"></label>
    </div>
    <div class="cl-ho-list">${list||`<div class="cl-empty">Nobody matches.</div>`}</div>
    <div class="cl-foot">
      <button class="modal-cancel" onclick="JWG.closeModal()">Cancel</button>
      <button class="modal-done" id="cl-ho-save" ${n?"":"disabled"} onclick="JWG.clHoSave()">${n?`Give to ${n} ${n===1?"person":"people"}`:"Tick who gets one"}</button>
    </div>`;
}
function clHoRow(e,d){
  const on=e.id in CL.ho.picked,known=clSizeFor(e.id,d.item_type),size=on?CL.ho.picked[e.id]:known;
  const has=CL.items.filter(i=>i.employee_id===e.id&&i.design_id===d.id).length;
  // No size for this kind yet: show one of their other sizes as a hint, never as the answer.
  let hint="";
  if(!known){const s=clSizesOf(e.id),t=Object.keys(s)[0];if(t)hint=CLOTHING_SHORT[t]+" "+s[t];}
  const picker=on?`<div class="cl-ho-sizes">${CLOTHING_SIZES.map(s=>{const n=clStock(d,s);return`<button class="${s===size?"on":""}${n?"":" out"}" onclick="JWG.clHoSize('${e.id}','${s}')">${s}<small>${n} left</small></button>`;}).join("")}</div>`:"";
  return`<div class="cl-ho-row${on?" on":""}">
    <label><input type="checkbox" ${on?"checked":""} onchange="JWG.clHoTick('${e.id}')">
      <span class="cl-ho-name">${clEsc(e.name)}</span>
      ${has?`<span class="cl-has">has ${has}</span>`:""}
      ${hint?`<span class="cl-muted">${clEsc(hint)}</span>`:""}
      <span class="cl-size${size?"":" unknown"}">${size?clEsc(size):CLOTHING_SHORT[d.item_type]+" ?"}</span>
    </label>${picker}</div>`;
}
function clHoRender(){updateModal(clHandoutHtml());}
function clHoTick(eid){
  const h=CL.ho;
  if(eid in h.picked)delete h.picked[eid];else h.picked[eid]=clSizeFor(eid,clDesign(h.did).item_type);
  clHoRender();
}
function clHoTickGroup(gi){
  const h=CL.ho,g=clHoGroups()[gi],type=clDesign(h.did).item_type;
  if(g.emps.every(e=>e.id in h.picked))g.emps.forEach(e=>{delete h.picked[e.id];});
  else g.emps.forEach(e=>{if(!(e.id in h.picked))h.picked[e.id]=clSizeFor(e.id,type);});
  clHoRender();
}
function clHoSize(eid,s){CL.ho.picked[eid]=s;clHoRender();}
function clHoDate(v){CL.ho.date=v;}
function clHoSearch(v){
  CL.ho.q=v;clHoRender();
  const el=document.getElementById("cl-ho-q");if(el){el.focus();el.setSelectionRange(el.value.length,el.value.length);}
}
async function clHoSave(){
  const h=CL.ho,d=clDesign(h.did),ids=Object.keys(h.picked);
  const missing=ids.filter(id=>!h.picked[id]).map(clEmpName);
  if(missing.length){toast("Pick a size for "+clEsc(missing.join(", ")),"error");return;}
  if(!h.date){toast("Pick the date it was given","error");return;}
  const btn=document.getElementById("cl-ho-save");btn.disabled=true;
  try{
    const created=await sbF("POST","jwg_employee_clothing",ids.map(id=>({employee_id:id,design_id:d.id,item_type:d.item_type,company:d.company,size:h.picked[id],date_given:h.date})));
    created.forEach(c=>{c.employees={name:clEmpName(c.employee_id)};CL.items.push(c);});
    clSort();closeModal();
  }catch(e){btn.disabled=false;toast(clEsc(e.message),"error");throw e;}
  const take={};ids.forEach(id=>{const s=h.picked[id];take[s]=(take[s]||0)-1;});
  const short=Object.keys(take).filter(s=>clStock(d,s)<-take[s]);
  try{await clStockChange(d.id,take);}
  catch(e){renderClothingBoard();toast("Given out, but the stock count did not change: "+clEsc(e.message),"error");throw e;}
  renderClothingBoard();
  toast(`${clEsc(d.name)} given to ${ids.length} ${ids.length===1?"person":"people"}`
    +(short.length?`. Stock said there weren't enough ${short.join(", ")}, so that count is now 0. Worth a recount.`:""));
}

// ── Stock tab: on hand per design and size ──
function clStockLine(d){
  const total=clStockTotal(d);
  if(!Object.keys(d.stock||{}).length)return`<span class="cl-muted">No stock counted yet</span>`;
  const out=Object.keys(d.stock).filter(s=>!clStock(d,s));
  return`<b>${total}</b> in stock${out.length?` · <span class="cl-out">out of ${out.join(", ")}</span>`:""}`;
}
function clStockHtml(){
  if(!CL.designs.length)return`<div class="cl-empty">Add a design on the Designs tab first.</div>`;
  return`<p class="cl-muted">Tap + or − as things come and go, or type the number when you count. Handing something out takes it off here automatically.</p>
  <div class="cl-stock">${CL.designs.map(d=>`<div class="cl-stock-row">
    <div class="cl-stock-head">${clPhoto(d,"sm")}
      <div class="cl-stock-name"><b>${clEsc(d.name)}</b>${clTags(d)}</div>
      <div class="cl-stock-total">${clStockLine(d)}</div>
      <button class="cl-btn" onclick="JWG.clOpenDelivery('${d.id}')">Got a delivery</button>
    </div>
    <div class="cl-sc-grid">${clStockSizes(d).map(s=>{const n=clStock(d,s);return`<div class="cl-sc${n?"":" zero"}">
      <span class="cl-sc-size">${s}</span>
      <div class="cl-sc-ctrl"><button onclick="JWG.clStockStep('${d.id}','${s}',-1)" aria-label="One less ${s}">−</button><input type="number" min="0" inputmode="numeric" value="${n}" aria-label="${s} on hand" onchange="JWG.clStockSet('${d.id}','${s}',this.value)"><button onclick="JWG.clStockStep('${d.id}','${s}',1)" aria-label="One more ${s}">+</button></div>
    </div>`;}).join("")}</div>
  </div>`).join("")}</div>`;
}
async function clStockStep(did,size,n){
  try{await clStockChange(did,{[size]:n});renderClothingBoard();}
  catch(e){toast(clEsc(e.message),"error");throw e;}
}
async function clStockSet(did,size,v){
  const n=Number(v);
  if(v===""||!Number.isInteger(n)||n<0){toast("Type a whole number, 0 or more","error");renderClothingBoard();return;}
  try{await clStockChange(did,null,{[size]:n});renderClothingBoard();}
  catch(e){toast(clEsc(e.message),"error");throw e;}
}
function clOpenDelivery(did){
  const d=clDesign(did);
  openModal(`${clHead("Got a delivery")}
    <div class="cl-ho-head">${clPhoto(d,"sm")}<div><b>${clEsc(d.name)}</b><div class="cl-muted">How many of each size came in. They're added to what's on hand.</div></div></div>
    <div class="cl-deliv">${clStockSizes(d).map(s=>`<label><span>${s}</span><input type="number" min="0" inputmode="numeric" class="cl-input" data-size="${s}" placeholder="0"><em>${clStock(d,s)} now</em></label>`).join("")}</div>
    <div class="cl-foot"><button class="modal-cancel" onclick="JWG.closeModal()">Cancel</button><button class="modal-done" id="cl-dl-save" onclick="JWG.clSaveDelivery('${d.id}')">Add to stock</button></div>`,"460px");
}
async function clSaveDelivery(did){
  const add={};let total=0;
  for(const el of document.querySelectorAll("#moverlay [data-size]")){
    if(el.value==="")continue;
    const n=Number(el.value);
    if(!Number.isInteger(n)||n<0){toast("Type whole numbers, 0 or more","error");return;}
    if(n){add[el.dataset.size]=n;total+=n;}
  }
  if(!total){toast("Type how many came in","error");return;}
  const btn=document.getElementById("cl-dl-save");btn.disabled=true;
  try{await clStockChange(did,add);closeModal();renderClothingBoard();toast(`Added ${total} to stock`);}
  catch(e){btn.disabled=false;toast(clEsc(e.message),"error");throw e;}
}

// ── Add or change a design ──
function clOpenDesign(id){
  const d=id?clDesign(id):null;
  CL.ed={id,blob:null,type:d?d.item_type:"",company:d?d.company:"",logo:d?d.logo||"":"",colour:d?d.colour||"":""};
  const used=d?CL.items.filter(i=>i.design_id===d.id).length:0;
  const photo=d&&d.photo_path?CL.urls[d.photo_path]:"";
  openModal(`${clHead(d?"Change design":"New design")}
    <div class="cl-de">
      <label class="cl-de-photo">
        <img id="cl-de-img" src="${photo}" alt="" ${photo?"":"hidden"}>
        <span id="cl-de-snap" ${photo?"hidden":""}>Snap or pick a photo</span>
        <span class="cl-de-retake">${photo?"Change photo":"Add photo"}</span>
        <input type="file" accept="image/*" hidden onchange="JWG.clEdPhoto(this.files[0]);this.value=''">
      </label>
      <div class="cl-de-fields">
        <div class="cl-form-label">Name it</div>
        <input id="cl-de-name" class="cl-input" placeholder="e.g. Hoodie, grey, big back logo" value="${d?clEsc(d.name):""}">
        <div class="cl-form-label">Type</div>
        <div class="cl-chips">${CLOTHING_TYPES.map(t=>`<button type="button" class="${t===CL.ed.type?"on":""}" onclick="JWG.clEdPick(this,'type','${t}')">${t}</button>`).join("")}</div>
        <div class="cl-form-label">Company</div>
        <div class="cl-chips">${CLOTHING_COMPANIES.map(c=>`<button type="button" class="${c===CL.ed.company?"on":""}" onclick="JWG.clEdPick(this,'company','${c}')">${clCoLabel(c)}</button>`).join("")}</div>
        <div class="cl-form-label">Logo</div>
        <div class="cl-chips">${CLOTHING_LOGOS.map(l=>`<button type="button" class="${l===CL.ed.logo?"on":""}" onclick="JWG.clEdPick(this,'logo','${l}')">${l}</button>`).join("")}</div>
        <div class="cl-form-label">Colour</div>
        <div class="cl-chips" id="cl-de-colours">${clColourChoices().map(clColourChip).join("")}<button type="button" class="cl-chip-add" onclick="JWG.clEdColourNew()">+ Add colour</button></div>
        <div class="cl-de-newcol" id="cl-de-newcol" hidden><input id="cl-de-colour" class="cl-input" placeholder="e.g. Navy" onkeydown="if(event.key==='Enter')JWG.clEdAddColour()"><button type="button" class="cl-btn" onclick="JWG.clEdAddColour()">Add</button></div>
      </div>
    </div>
    ${used?`<div class="cl-muted" style="margin-top:12px">Given out ${used} time${used===1?"":"s"}. A change shows on all of them.</div>`:""}
    <div class="cl-foot">
      ${d&&!used?`<button class="cl-btn del" onclick="JWG.clDeleteDesign('${d.id}')">Delete design</button>`:"<span></span>"}
      <div class="cl-foot-r"><button class="modal-cancel" onclick="JWG.closeModal()">Cancel</button><button class="modal-done" id="cl-de-save" onclick="JWG.clSaveDesign()">Save design</button></div>
    </div>`,"560px");
}
function clEdPick(btn,key,val){CL.ed[key]=val;btn.parentNode.querySelectorAll("button").forEach(b=>b.classList.toggle("on",b===btn));}
// Colours are typed by people, so they ride in data-colour rather than inside onclick.
function clColourChip(c){return`<button type="button" class="${c===CL.ed.colour?"on":""}" data-colour="${clEsc(c)}" onclick="JWG.clEdColour(this)">${clEsc(c)}</button>`;}
function clEdColour(btn){clEdPick(btn,"colour",btn.dataset.colour);}
function clEdColourNew(){document.getElementById("cl-de-newcol").hidden=false;document.getElementById("cl-de-colour").focus();}
function clEdAddColour(){
  const inp=document.getElementById("cl-de-colour"),v=inp.value.trim().replace(/\s+/g," ");
  if(!v){toast("Type the colour first","error");return;}
  const name=v.charAt(0).toUpperCase()+v.slice(1),box=document.getElementById("cl-de-colours");
  let btn=[...box.querySelectorAll("button[data-colour]")].find(b=>b.dataset.colour.toLowerCase()===name.toLowerCase());
  if(!btn){box.querySelector(".cl-chip-add").insertAdjacentHTML("beforebegin",clColourChip(name));btn=[...box.querySelectorAll("button[data-colour]")].pop();}
  clEdColour(btn);inp.value="";document.getElementById("cl-de-newcol").hidden=true;
}
// Shrink the photo on the device before upload, like the winter site plans do.
async function clEdPhoto(file){
  if(!file)return;
  try{
    const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(new Error(/hei[cf]/i.test(file.type)||/\.hei[cf]$/i.test(file.name)
      ?"This is an iPhone HEIC photo, which this browser can't open. Upload it from the iPhone instead, or use Safari on the Mac."
      :"That file is not a picture the browser can read"));i.src=URL.createObjectURL(file);});
    const scale=Math.min(1,CL_PHOTO_PX/Math.max(img.naturalWidth,img.naturalHeight));
    const c=document.createElement("canvas");
    c.width=Math.round(img.naturalWidth*scale);c.height=Math.round(img.naturalHeight*scale);
    c.getContext("2d").drawImage(img,0,0,c.width,c.height);
    URL.revokeObjectURL(img.src);
    CL.ed.blob=await new Promise(res=>c.toBlob(res,"image/jpeg",.85));
    const el=document.getElementById("cl-de-img");el.src=URL.createObjectURL(CL.ed.blob);el.hidden=false;
    document.getElementById("cl-de-snap").hidden=true;
  }catch(e){toast(clEsc(e.message),"error");throw e;}
}
async function clSaveDesign(){
  const ed=CL.ed,name=document.getElementById("cl-de-name").value.trim();
  if(!name){toast("Give the design a name","error");return;}
  if(!ed.type){toast("Pick what kind of item it is","error");return;}
  if(!ed.company){toast("Pick the company","error");return;}
  if(!ed.logo){toast("Pick Embroidered or Screen printed","error");return;}
  if(!ed.colour){toast("Pick a colour","error");return;}
  const btn=document.getElementById("cl-de-save");btn.disabled=true;
  const old=ed.id?clDesign(ed.id):null,oldPath=old?old.photo_path:null;
  try{
    let path=oldPath;
    if(ed.blob){
      path="designs/"+Date.now()+".jpg";
      const up=await db.storage.from(CL_BUCKET).upload(path,ed.blob,{contentType:"image/jpeg"});
      if(up.error)throw up.error;
      CL.urls[path]=URL.createObjectURL(ed.blob);
    }
    const data={name,item_type:ed.type,company:ed.company,logo:ed.logo,colour:ed.colour,photo_path:path};
    if(old){
      await sbF("PATCH","jwg_clothing_designs?id=eq."+old.id,data);
      // Records carry the design's kind and company too, so sizes-per-kind stay right.
      if(old.item_type!==ed.type||old.company!==ed.company){
        await sbF("PATCH","jwg_employee_clothing?design_id=eq."+old.id,{item_type:ed.type,company:ed.company});
        CL.items.forEach(i=>{if(i.design_id===old.id){i.item_type=ed.type;i.company=ed.company;}});
      }
      Object.assign(old,data);
      if(ed.blob&&oldPath){const rm=await db.storage.from(CL_BUCKET).remove([oldPath]);if(rm.error)console.warn("old clothing photo not removed",oldPath,rm.error.message);}
    }else{
      const created=await sbF("POST","jwg_clothing_designs",data);
      CL.designs.push(created[0]);
    }
    closeModal();renderClothingBoard();toast(old?"Design saved":"Design added");
  }catch(e){btn.disabled=false;toast("Could not save the design: "+clEsc(e.message),"error");throw e;}
}
async function clDeleteDesign(id){
  const d=clDesign(id);
  if(!(await jwgConfirm({title:"Delete design",target:d.name,confirmLabel:"Delete"})))return;
  try{
    await sbF("DELETE","jwg_clothing_designs?id=eq."+id);
    if(d.photo_path){const rm=await db.storage.from(CL_BUCKET).remove([d.photo_path]);if(rm.error)console.warn("clothing photo not removed",d.photo_path,rm.error.message);}
    CL.designs=CL.designs.filter(x=>x.id!==id);
    closeModal();renderClothingBoard();toast("Design deleted");
  }catch(e){toast(clEsc(e.message),"error");throw e;}
}

// ── One person: everything they have, with change and remove ──
function clOpenPerson(eid){
  const rows=CL.items.filter(i=>i.employee_id===eid).map(i=>{
    const d=clDesign(i.design_id);
    return`<div class="cl-rec">${clPhoto(d,"sm")}
      <div class="cl-rec-txt"><b>${clEsc(d.name)}</b><span>${[i.size,clDate(i.date_given),i.notes].filter(Boolean).map(clEsc).join(" · ")}</span></div>
      <button class="cl-btn" onclick="JWG.clOpenEdit('${i.id}')">Change</button>
      <button class="cl-btn del" onclick="JWG.clDelete('${i.id}')">Remove</button>
    </div>`;
  }).join("");
  openModal(`${clHead(clEsc(clEmpName(eid)))}
    <div class="cl-recs">${rows||`<div class="cl-empty">Nothing given out yet. Hand something out from the Designs tab.</div>`}</div>
    <div class="cl-foot"><span></span><button class="modal-cancel" onclick="JWG.closeModal()">Close</button></div>`,"520px");
}
function clOpenEdit(id){
  const i=CL.items.find(x=>x.id===id);
  if(!i)throw new Error("Unknown clothing record "+id);
  const sizes=CLOTHING_SIZES.includes(i.size)?CLOTHING_SIZES:[i.size,...CLOTHING_SIZES];
  openModal(`${clHead("Change item")}
    <div class="modal-sub">${clEsc(clEmpName(i.employee_id))}</div>
    <div class="cl-form-row"><div class="cl-form-label">Design</div>
      <select class="cl-select" id="cl_ed_design">${CL.designs.map(d=>`<option value="${d.id}"${d.id===i.design_id?" selected":""}>${clEsc(d.name)} (${clCoLabel(d.company)})</option>`).join("")}</select></div>
    <div class="cl-form-grid">
      <div class="cl-form-row"><div class="cl-form-label">Size</div>
        <select class="cl-select" id="cl_ed_size">${sizes.map(s=>`<option value="${clEsc(s)}"${s===i.size?" selected":""}>${s?clEsc(s):"—"}</option>`).join("")}</select></div>
      <div class="cl-form-row"><div class="cl-form-label">Date given</div><input class="cl-input" type="date" id="cl_ed_date" value="${i.date_given}"></div>
    </div>
    <div class="cl-form-row"><div class="cl-form-label">Note</div><input class="cl-input" id="cl_ed_notes" value="${clEsc(i.notes||"")}"></div>
    <div class="cl-foot"><button class="modal-cancel" onclick="JWG.clOpenPerson('${i.employee_id}')">Back</button><button class="modal-done" onclick="JWG.clSaveEdit('${i.id}')">Save</button></div>`,"440px");
}
async function clSaveEdit(id){
  const i=CL.items.find(x=>x.id===id),d=clDesign(document.getElementById("cl_ed_design").value);
  const data={design_id:d.id,item_type:d.item_type,company:d.company,
    size:document.getElementById("cl_ed_size").value,
    date_given:document.getElementById("cl_ed_date").value,
    notes:document.getElementById("cl_ed_notes").value.trim()};
  if(!data.date_given){toast("Pick the date it was given","error");return;}
  try{
    const from={design:i.design_id,size:i.size};
    await sbF("PATCH","jwg_employee_clothing?id=eq."+id,data);
    Object.assign(i,data);
    // A different design or size: the old one goes back on the shelf, the new one comes off.
    if(clCounted(i)&&(from.design!==data.design_id||from.size!==data.size)){
      if(from.design===data.design_id){const mv={[data.size]:-1};if(from.size)mv[from.size]=1;await clStockChange(data.design_id,mv);}
      else{if(from.size)await clStockChange(from.design,{[from.size]:1});await clStockChange(data.design_id,{[data.size]:-1});}
    }
    clSort();renderClothingBoard();clOpenPerson(i.employee_id);toast("Item updated");
  }catch(e){toast(clEsc(e.message),"error");throw e;}
}
async function clDelete(id){
  const rec=CL.items.find(x=>x.id===id);
  const back=clCounted(rec)&&rec.size;
  if(!(await jwgConfirm({title:"Remove clothing record",target:clEmpName(rec.employee_id)+" — "+clDesign(rec.design_id).name,
    message:back?"It goes back into stock.":"",confirmLabel:"Remove"})))return;
  try{
    await sbF("DELETE","jwg_employee_clothing?id=eq."+id);
    CL.items=CL.items.filter(x=>x.id!==id);
    if(back)await clStockChange(rec.design_id,{[rec.size]:1});
    renderClothingBoard();clOpenPerson(rec.employee_id);toast("Item removed");
  }catch(e){toast(clEsc(e.message),"error");throw e;}
}

/* ===== realtime.js ===== */
// ── REALTIME.JS ──────────────────────────────────────────
// Part of JWG Staff Scheduler

let _sbClient=null;
let _realtimeChannel=null;
// Cooldown: skip realtime overwrites for employees we just saved locally (prevents stale echo)
let _schedSaveCooldown={};

function isModalOpen(){return !!document.getElementById("moverlay");}
// The site plan editor sits inside the Schedule area: a full redraw would throw it away,
// unsaved marks and all. Snow & Ice reloads its data when the editor is left.
function sitePlanOpen(){return !!document.getElementById("sp-page");}

function initRealtime(){
  if(!db)return;
  try{
    _sbClient=db;
  }catch(e){console.warn("Realtime init failed:",e);return;}

  _realtimeChannel=_sbClient.channel("live-sync")

    // ── Schedules ──
    .on("postgres_changes",{event:"*",schema:"public",table:"jwg_schedules"},payload=>{
      const row=payload.eventType==="DELETE"?payload.old:payload.new;
      if(!row)return;
      if(payload.eventType==="DELETE"){
        S.allSchedules=S.allSchedules.filter(s=>!(s.employee_id===row.employee_id&&s.week_start===row.week_start));
      }else{
        const idx=S.allSchedules.findIndex(s=>s.employee_id===row.employee_id&&s.week_start===row.week_start);
        if(idx>=0)S.allSchedules[idx]=row;
        else S.allSchedules.push(row);
      }
      // Update current view if it's for the week we're looking at
      const currentWeek=wkey(S.weekOffset);
      if(row.week_start===currentWeek){
        const emp=S.employees.find(e=>e.id===row.employee_id);
        if(emp){
          // Skip overwrite if modal is open (user mid-edit) or employee was recently saved locally
          if(isModalOpen()||_schedSaveCooldown[row.employee_id]){
            return;
          }
          if(payload.eventType==="DELETE"){
            S.schedule[row.employee_id]=defSched();
          }else{
            S.schedule[row.employee_id]=migrateSched(JSON.parse(JSON.stringify(row.schedule_data)));
          }
          if(S.tab==="schedule")refreshGrid();
          else if(S.tab==="history"||S.tab==="analytics"||S.tab==="insights")render();
        }
      }
    })

    // ── Employees ──
    .on("postgres_changes",{event:"INSERT",schema:"public",table:"jwg_employees"},payload=>{
      const row=payload.new;
      if(!row||S.employees.some(e=>e.id===row.id))return;
      S.employees.push(row);
      S.schedule[row.id]=defSched();
      if(!isModalOpen()&&!sitePlanOpen())render();
    })
    .on("postgres_changes",{event:"DELETE",schema:"public",table:"jwg_employees"},payload=>{
      const old=payload.old;
      if(!old)return;
      S.employees=S.employees.filter(e=>e.id!==old.id);
      delete S.schedule[old.id];
      if(!isModalOpen()&&!sitePlanOpen())render();
    })
    .on("postgres_changes",{event:"UPDATE",schema:"public",table:"jwg_employees"},payload=>{
      const row=payload.new;
      if(!row)return;
      const idx=S.employees.findIndex(e=>e.id===row.id);
      if(idx>=0)S.employees[idx]={...S.employees[idx],...row};
      if(!isModalOpen()&&!sitePlanOpen())render();
    })

    // ── Master roster (Team page) — hide/show people the moment they're
    //    soft-removed or re-activated there ──
    .on("postgres_changes",{event:"*",schema:"public",table:"crew_members"},payload=>{
      const row=payload.eventType==="DELETE"?payload.old:payload.new;
      if(!row||!row.jwg_id)return;
      const emp=S.employees.find(e=>e.id===row.jwg_id);
      if(!emp)return;
      const wasHidden=!!emp.hidden;
      emp.hidden=payload.eventType!=="DELETE"&&(row.active===false||row.on_jwg===false);
      // Regrouping someone on the Team page moves their row here immediately,
      // without a reload — same live path the hidden flag already rides.
      if(payload.eventType!=="DELETE"){emp.group=row.crew_group||"";emp.manager=!!row.is_manager;}
      // Someone just removed on the Team page has had their shifts deleted from
      // today on, so drop them here too — otherwise this tab keeps showing weeks
      // that no longer exist and a bulk save would write them all back. Only for
      // a removal: switching the Jeff White Group side off deletes nothing.
      if(!wasHidden&&emp.hidden&&row.active===false)rosterPruneLocal(emp.id);
      if(!isModalOpen()&&!sitePlanOpen())render();
    })

    // ── App Settings (tasks list, work hours, emp order) ──
    .on("postgres_changes",{event:"*",schema:"public",table:"jwg_app_settings"},payload=>{
      const row=payload.new;
      if(!row)return;
      if(row.key==="tasks"&&Array.isArray(row.value)){
        tasks=row.value;localStorage.setItem("ss_tasks",JSON.stringify(tasks));
        if(!isModalOpen()&&(S.tab==="schedule"))refreshGrid();
      }else if(row.key==="crew_groups"){
        localStorage.setItem("ss_crew_groups",JSON.stringify(row.value));
        if(!isModalOpen()&&!sitePlanOpen())render();
      }else if(row.key==="emp_order"){
        localStorage.setItem("ss_emp_order",JSON.stringify(row.value));
        applyStoredOrder();
        if(!isModalOpen()&&!sitePlanOpen())render();
      }
    })

    // ── Service Locations ──
    .on("postgres_changes",{event:"*",schema:"public",table:"jwg_service_locations"},payload=>{
      const row=payload.eventType==="DELETE"?payload.old:payload.new;
      if(!row)return;
      if((S.tab==="summer"||S.tab==="winter")&&!isModalOpen()){
        if(S.tab==="summer")loadSummerData().then(()=>renderSummerPage());
        else if(S.tab==="winter")loadWinterData().then(()=>renderWinterPage());
      }
    })

    // ── Service Types ──
    .on("postgres_changes",{event:"*",schema:"public",table:"jwg_service_types"},payload=>{
      const row=payload.eventType==="DELETE"?payload.old:payload.new;
      if(!row)return;
      if((S.tab==="summer"||S.tab==="winter")&&!isModalOpen()){
        if(S.tab==="summer")loadSummerData().then(()=>renderSummerPage());
        else if(S.tab==="winter")loadWinterData().then(()=>renderWinterPage());
      }
    })

    // ── Location Services ──
    .on("postgres_changes",{event:"*",schema:"public",table:"jwg_location_services"},payload=>{
      const row=payload.eventType==="DELETE"?payload.old:payload.new;
      if(!row)return;
      if((S.tab==="summer"||S.tab==="winter")&&!isModalOpen()){
        if(S.tab==="summer")loadSummerData().then(()=>renderSummerPage());
        else if(S.tab==="winter")loadWinterData().then(()=>renderWinterPage());
      }
    })

    // ── Salt Bins ──
    .on("postgres_changes",{event:"*",schema:"public",table:"jwg_salt_bins"},payload=>{
      const row=payload.eventType==="DELETE"?payload.old:payload.new;
      if(!row)return;
      if(S.tab==="winter"&&!isModalOpen()){
        const idx=WIN.saltBins.findIndex(s=>s.id===row.id);
        if(payload.eventType==="DELETE"){if(idx>=0)WIN.saltBins.splice(idx,1);}
        else if(idx>=0)WIN.saltBins[idx]={...WIN.saltBins[idx],...row};
        else WIN.saltBins.push(row);
        renderWinterPage();
      }
    })

    // ── Inventory Items ──
    // (inventory live-sync moved to app-jwg-inventory.js, which keeps its own
    //  channel so the kiosk can subscribe without this file)

    .subscribe(status=>{
      if(status==="SUBSCRIBED")console.log("Realtime: connected");
      else if(status==="CHANNEL_ERROR")console.warn("Realtime: channel error, will retry");
    });
}

// Re-render after modal closes to catch any changes that arrived while editing
const _origCloseModal=closeModal;
closeModal=function(){
  _origCloseModal();
  // Small delay to let DOM settle, then refresh current view
  setTimeout(()=>{
    if(S.tab==="schedule")refreshGrid();
    // render() would blank the Summer and Winter lists to "Loading…" first, which drops
    // you at the top, so these two refresh in place.
    else if(S.tab==="summer")initSummerPage();
    else if(S.tab==="winter")reloadWinter();
    else render();
  },50);
};
/* ===== app.js ===== */
// ── APP.JS ──────────────────────────────────────────
// Part of JWG Staff Scheduler

async function bootApp(){
  showSkeleton();
  try{
    await loadSettings();
    const[emps,scheds,crew]=await Promise.all([loadEmps(),loadScheds(),loadCrewFlags()]);
    S.employees=emps||[];S.allSchedules=scheds||[];
    applyCrewFlags(crew);applyStoredOrder();
    loadWeekSched();
  }catch(e){toast("Load failed: "+e.message,"error");}
  render();
}

let _jwgBooted=false;
function renderJwgScheduler(){
  if(_jwgBooted){render();return;}
  _jwgBooted=true;
  bootApp();
  initRealtime();
}
// Lightweight entry for the standalone inventory kiosk (Darrin): loads ONLY the
// inventory module, not the whole scheduler. Mounts into the page's existing
// #view-jwgscheduler > #app > .card scaffold.



/* ===== JWG exports ===== */
window.renderJwgScheduler=renderJwgScheduler;
// The Team page (app-team.js) calls these when someone is removed there.
window.JWGRoster={forwardSummary:rosterForwardSummary,clearForward:rosterClearForward};
window.JWG={refreshGrid:refreshGrid,edNotNoShow:edNotNoShow,openTimes:openTimes,ctDay:ctDay,ctEmp:ctEmp,ctAll:ctAll,ctTime:ctTime,applyTimes:applyTimes,paintEditor:paintEditor,flushSave:flushSave,pullPerson:pullPerson,closeDay:closeDay,stayOpen:stayOpen,addSummerServiceType:addSummerServiceType,addWinterServiceType:addWinterServiceType,adjustWinterSalt:adjustWinterSalt,applyMultiAssign:applyMultiAssign,applyMultiClear:applyMultiClear,clDelete:clDelete,clOpenEdit:clOpenEdit,clSaveEdit:clSaveEdit,clOpenPerson:clOpenPerson,clSetTab:clSetTab,clSetSearch:clSetSearch,clToggleFormer:clToggleFormer,clOpenHandout:clOpenHandout,clHoTick:clHoTick,clHoTickGroup:clHoTickGroup,clHoSize:clHoSize,clHoDate:clHoDate,clHoSearch:clHoSearch,clHoSave:clHoSave,clOpenDesign:clOpenDesign,clEdPick:clEdPick,clEdColour:clEdColour,clEdColourNew:clEdColourNew,clEdAddColour:clEdAddColour,clStockStep:clStockStep,clStockSet:clStockSet,clOpenDelivery:clOpenDelivery,clSaveDelivery:clSaveDelivery,clEdPhoto:clEdPhoto,clSaveDesign:clSaveDesign,clDeleteDesign:clDeleteDesign,closeModal:closeModal,deleteSummerLocation:deleteSummerLocation,deleteSummerServiceType:deleteSummerServiceType,deleteWinterLocation:deleteWinterLocation,deleteWinterServiceType:deleteWinterServiceType,dismissToast:dismissToast,editSummerLocation:editSummerLocation,editWinterLocation:editWinterLocation,filterAndSortSummer:filterAndSortSummer,goToday:goToday,maPick:maPick,maToggleAllDays:maToggleAllDays,maToggleDay:maToggleDay,maToggleEmp:maToggleEmp,maToggleEveryone:maToggleEveryone,fillWeekFromUsual:fillWeekFromUsual,setRepeats:setRepeats,mcPickTask:mcPickTask,mcToggleAllDays:mcToggleAllDays,mcToggleDay:mcToggleDay,mcToggleEmp:mcToggleEmp,mcToggleEveryone:mcToggleEveryone,nextW:nextW,openAddSummerLocation:openAddSummerLocation,openAddWinterLocation:openAddWinterLocation,openManageSummerServiceTypes:openManageSummerServiceTypes,openManageWinterServiceTypes:openManageWinterServiceTypes,openMultiAssign:openMultiAssign,openMultiClear:openMultiClear,openShiftModal:openShiftModal,openTaskMgr:openTaskMgr,openUsualWeeks:openUsualWeeks,saveUsualWeek:saveUsualWeek,clearUsualWeek:clearUsualWeek,applyUsualWeek:applyUsualWeek,prevW:prevW,saveSummerLocation:saveSummerLocation,setSummerView:setSummerView,saveWinterLocation:saveWinterLocation,setWinterSalt:setWinterSalt,setWinterContract:setWinterContract,toggleWinterService:toggleWinterService,reloadWinter:reloadWinter,freshWinterSites:freshWinterSites,winterRouteSort:winterRouteSort,winterStopOptions:winterStopOptions,sbF:sbF,toast:toast,openModal:openModal,jwgConfirm:jwgConfirm,switchTab:switchTab,tmAdd:tmAdd,tmCC:tmCC,tmDel:tmDel,tmLC:tmLC,toggleAlphaSort:toggleAlphaSort,toggleDay:toggleDay,toggleHistoryWeek:toggleHistoryWeek,updateSummerLocation:updateSummerLocation,updateWinterLocation:updateWinterLocation,S:S,SUM:SUM,WIN:WIN,CL:CL,render:render,closeEditor:closeEditor,edJob:edJob,edAway:edAway,edHrs:edHrs,edAllDay:edAllDay,edCustom:edCustom,edCustomSet:edCustomSet,edSel:edSel,edAdd:edAdd,edRemove:edRemove,edClear:edClear,edNote:edNote,edApply:edApply,mSetCrew:mSetCrew};
})();

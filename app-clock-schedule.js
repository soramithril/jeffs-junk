// ── CLOCK TIMES ON THE SCHEDULE ──────────────────────────
// The Schedule is the plan, the Time Clock is what happened. This shows the hours people really
// worked in place of the planned ones, the starts set on the Time Clock, no-shows, and time off
// requests to answer. No clock time is ever changed from here.
//
//   JWGClock.on()                 may this login see clock times (same rule as the Time Clock page)
//   JWGClock.day(empId, weekStart, dayIndex)  null = show the plan as it always was, else
//        { state:'plan' }                     planned, nobody has clocked it
//        { state:'done'|'now'|'missing', lines, short, hours }   clocked; 'missing' = no clock out
//   JWGClock.week(empId, weekStart)  real hours so far that week, or null when there are none
//   JWGClock.start(empId, weekStart, dayIndex)  a start set on the Time Clock: '7:00', null = not working, undefined = none set
//   JWGClock.edited(empId, date), saved()       that day was changed on the Schedule, so once it is saved the set start goes
//   JWGClock.noShow(empId, weekStart, dayIndex, jobs)  planned, over, and never clocked in
//   JWGClock.asks(empId, date), askCard(...)    a time off request waiting for an answer
// The first ask for a week loads it, then the schedule redraws.
(function(){
  'use strict';
  const TZ='America/Toronto';
  const weeks={};                  // '2026-12-28' -> { people:{jwgId:{date:[shift]}}, clocked:Set(date), starts:{jwgId:{date:'07:00'|null}}, since:{jwgId:date}, raw }
  const loading={};
  let requests=[];                 // time off waiting for an answer
  let dropped=[];                  // [{crew_id,day}] set starts to clear once the Schedule has saved
  let links=null;                  // crew_members.id -> jwg_employees.id

  const ymd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:TZ});
  const on=()=>canAccessTimeClock();

  const byEmp=o=>Object.fromEntries(Object.entries(o).map(([id,v])=>[links[id],v]));
  async function get(name,args){const r=await db.rpc(name,args);if(r.error)throw r.error;return r.data;}
  function load(key){return loading[key]||(loading[key]=fetchWeek(key).finally(()=>{delete loading[key];}));}
  async function fetchWeek(key){
    try{
      if(!links){
        const r=await db.from('crew_members').select('id,jwg_id').not('jwg_id','is',null);
        if(r.error)throw r.error;
        links=Object.fromEntries(r.data.map(c=>[c.id,c.jwg_id]));
      }
      const [hours,set,off]=await Promise.all([get('tc_admin_week',{p_week_start:key}),get('tc_admin_plan',{p_week_start:key}),get('tc_admin_timeoff')]);
      const raw=JSON.stringify([hours,set,off]);
      if(weeks[key]&&weeks[key].raw===raw)return;
      const people={},clocked=new Set(),starts={};
      hours.forEach(p=>{
        const days=people[links[p.crew_id]]={};
        p.days.forEach(s=>{(days[s.date]||(days[s.date]=[])).push(s);clocked.add(s.date);});
      });
      set.starts.filter(x=>!dropped.some(d=>d.crew_id===x.crew_id&&d.day===x.day)).forEach(x=>{const e=links[x.crew_id];(starts[e]||(starts[e]={}))[x.day]=x.start;});
      requests=off.filter(t=>t.status==='pending');
      weeks[key]={people,clocked,starts,since:byEmp(set.since),raw};
      JWG.refreshGrid();
    }catch(err){
      if(!weeks[key]){weeks[key]={people:{},clocked:new Set(),starts:{},since:{},raw:''};JWG.toast('Clock times did not load: '+err.message,'error');}
      console.error('[clock-schedule]',err);
    }
  }
  function week0(ws){
    if(!on())return null;
    const key=ymd(ws),w=weeks[key];
    if(!w){load(key);return null;}
    return w;
  }
  function person(empId,ws){const w=week0(ws);return w&&w.people[empId]?{w,days:w.people[empId]}:null;}
  const dateAt=(ws,i)=>{const d=new Date(ws);d.setDate(d.getDate()+i);return ymd(d);};

  // "7:01 – 4:32". The am and pm are only written when it isn't a plain morning-to-afternoon day.
  const clock=(h,m)=>({h,t:(h%12||12)+':'+String(m).padStart(2,'0'),ap:h<12?'\u00a0am':'\u00a0pm'});
  const parts=iso=>clock(...new Date(iso).toLocaleTimeString('en-GB',{timeZone:TZ,hour:'2-digit',minute:'2-digit'}).split(':').map(Number));
  const usualIn=p=>p.h>=5&&p.h<14,usualOut=p=>p.h>=12&&p.h<21;
  const inText=iso=>{const p=parts(iso);return p.t+(usualIn(p)?'':p.ap);};
  const join=(s,e)=>usualIn(s)&&usualOut(e)?s.t+'\u00a0– '+e.t:s.t+(s.ap===e.ap?'':s.ap)+'\u00a0– '+e.t+e.ap;
  const plan=(a,b)=>join(clock(...a.split(':').map(Number)),clock(...b.split(':').map(Number)));   // the schedule's own '7:00', '16:00'
  const missing=s=>!s.end&&s.flags.some(f=>f==='open_shift'||f==='open_long');

  function day(empId,ws,i){
    const p=person(empId,ws);if(!p)return null;
    const date=dateAt(ws,i),list=p.days[date];
    if(!list)return date>=today()||p.w.clocked.has(date)?{state:'plan'}:null;   // older weeks, before the clock, stay as they were
    const last=list[list.length-1],state=list.some(missing)?'missing':last.end?'done':'now';
    return{state,date,
      lines:list.map(s=>s.end?join(parts(s.start),parts(s.end)):missing(s)?'No clock out':'In at '+inText(s.start)),
      short:state==='missing'?['No','out']:state==='now'?['In',parts(last.start).t]:[parts(list[0].start).t,parts(last.end).t],
      hours:list.reduce((n,s)=>n+(missing(s)?0:+s.hours),0)};
  }
  function week(empId,ws){
    const p=person(empId,ws);if(!p)return null;
    const all=Object.values(p.days).flat();
    return all.length?all.reduce((n,s)=>n+(missing(s)?0:+s.hours),0):null;
  }
  const hm=h=>{const m=Math.round(h*60);return Math.floor(m/60)+'h '+String(m%60).padStart(2,'0')+'m';};
  const crewId=empId=>Object.keys(links).find(id=>links[id]===empId);
  // From the day editor: that person's own clock times, on the Time Clock page.
  function fix(empId,date){go('timeclock');JJTimeClock.day(crewId(empId),date);}

  // ── the plan ──
  const from=a=>'From '+(p=>p.t+(usualIn(p)?'':p.ap))(clock(...a.split(':').map(Number)));
  function start(empId,ws,i){
    const w=week0(ws),t=w&&w.starts[empId]?w.starts[empId][dateAt(ws,i)]:undefined;
    return t?+t.slice(0,2)+t.slice(2):t===null?null:undefined;
  }
  function edited(empId,date){
    if(!on())return;
    const d=new Date(date+'T00:00:00');d.setDate(d.getDate()-(d.getDay()+6)%7);
    const w=weeks[ymd(d)];
    if(!links||w&&!(w.starts[empId]&&date in w.starts[empId]))return;
    if(w)delete w.starts[empId][date];
    dropped.push({crew_id:crewId(empId),day:date});
  }
  async function saved(){
    if(!dropped.length)return;
    const items=dropped;
    await get('tc_admin_starts_clear',{p_items:items});
    dropped=dropped.filter(d=>!items.includes(d));
  }
  const LATE=16*36e5;   // a shift nobody clocked out of is taken to have ended by then
  function noShow(empId,ws,i,jobs){
    const p=person(empId,ws),date=dateAt(ws,i),timed=jobs.filter(s=>s.start);
    if(!p||!timed.length||p.days[date]||!p.w.since[empId]||date<p.w.since[empId])return false;
    const at=k=>{const[h,m]=k.split(':').map(Number),d=new Date(date+'T00:00:00');d.setHours(h,m);return +d;};
    const a=at(timed[0].start),last=timed[timed.length-1];let b=last.end?at(last.end):at('24:00');if(b<=a)b+=864e5;
    if(Date.now()<b)return false;
    return !Object.values(p.days).flat().some(s=>{const x=+new Date(s.start),y=s.end?+new Date(s.end):x+LATE;return x<b&&y>a;});
  }

  // ── time off requests ──
  let saying=null,warned={};       // the request being told no; what each one runs into
  const asks=(empId,date)=>on()&&requests.find(t=>links[t.crew_id]===empId&&date>=t.start&&date<=t.end)||null;
  function askCard(empId,date){
    const t=asks(empId,date);if(!t)return'';
    const day=d=>new Date(d+'T00:00:00').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'});
    if(!(t.id in warned)){
      warned[t.id]='';
      JJTimeClock.offWarning(t.id,t.crew_name).then(h=>{warned[t.id]=h;const el=document.getElementById('ask-warn');if(el)el.innerHTML=h;})
        .catch(err=>{delete warned[t.id];JWG.toast(err.message,'error');});
    }
    return`<div class="dp-ask"><b>${escHtml(t.crew_name)} wants time off</b><span>${escHtml(t.kind_label||t.kind)}, ${day(t.start)}${t.end===t.start?'':' to '+day(t.end)}</span>${t.note?`<span>“${escHtml(t.note)}”</span>`:''}
      <div id="ask-warn">${warned[t.id]}</div>
      ${saying===t.id?`<label>Tell them why<textarea id="ask-why" rows="2"></textarea></label><div class="dp-ask-b"><button class="no" onclick="JWGClock.answer('${t.id}','${empId}',false)">Say no</button><button onclick="JWGClock.say(null)">Go back</button></div>`
        :`<div class="dp-ask-b"><button class="yes" onclick="JWGClock.answer('${t.id}','${empId}',true)">Yes, give it</button><button onclick="JWGClock.say('${t.id}')">No</button></div>`}</div>`;
  }
  function say(id){saying=id;JWG.paintEditor();const w=document.getElementById('ask-why');if(w)w.focus();}
  async function answer(id,empId,ok){
    const why=ok?null:document.getElementById('ask-why').value.trim();
    if(!ok&&!why){JWG.toast('Write a short note first.','error');return;}
    document.querySelectorAll('.dp-ask button').forEach(b=>{b.disabled=true;});
    try{
      await JWG.flushSave();
      await get('tc_admin_timeoff_decide',{p_id:id,p_ok:ok,p_note:why});
      if(ok)await JWG.pullPerson(empId);
      saying=null;requests=requests.filter(t=>t.id!==id);
      changed();
      JWG.toast(ok?'Time off approved':'They’ve been told no');
    }catch(err){JWG.toast(err.message,'error');}
    JWG.paintEditor();
  }
  // Something was changed on the Time Clock: what was loaded is old.
  function changed(){warned={};Object.keys(weeks).forEach(k=>{delete weeks[k];});JWG.refreshGrid();}

  const showing=()=>{const c=document.querySelector('#view-jwgscheduler .sc-card');return !document.hidden&&!!c&&c.offsetParent!==null;};
  setInterval(()=>{
    if(!on()||!showing()||document.querySelector('.emp-row.is-dragging'))return;
    const n=new Date(),ws=new Date(n);ws.setDate(n.getDate()-((n.getDay()+6)%7)+JWG.S.weekOffset*7);
    load(ymd(ws));
  },60000);

  window.JWGClock={on,day,week,hm,plan,from,fix,start,edited,saved,noShow,asks,askCard,say,answer,changed};
})();

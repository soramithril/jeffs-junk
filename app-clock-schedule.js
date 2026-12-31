// ── CLOCK TIMES ON THE SCHEDULE ──────────────────────────
// Shows the hours people really worked (the Time Clock) on the crew Schedule, in place of the
// planned ones. Display only: the plan in jwg_schedules is never written from here, because the
// Time Clock still reads it to know when each person is due in.
//
//   JWGClock.on()                 may this login see clock times (same rule as the Time Clock page)
//   JWGClock.day(empId, weekStart, dayIndex)  null = show the plan as it always was, else
//        { state:'plan' }                     planned, nobody has clocked it
//        { state:'done'|'now'|'missing', lines, short, hours }   clocked; 'missing' = no clock out
//   JWGClock.week(empId, weekStart)  real hours so far that week, or null when there are none
// The first ask for a week loads it, then the schedule redraws.
(function(){
  'use strict';
  const TZ='America/Toronto';
  const weeks={};                  // '2026-12-28' -> { people:{jwgId:{date:[shift]}}, clocked:Set(date), raw }
  const loading={};
  let links=null;                  // crew_members.id -> jwg_employees.id

  const ymd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:TZ});
  const on=()=>canAccessTimeClock();

  async function load(key){
    if(loading[key])return;
    loading[key]=true;
    try{
      if(!links){
        const r=await db.from('crew_members').select('id,jwg_id').not('jwg_id','is',null);
        if(r.error)throw r.error;
        links=Object.fromEntries(r.data.map(c=>[c.id,c.jwg_id]));
      }
      const res=await db.rpc('tc_admin_week',{p_week_start:key});
      if(res.error)throw res.error;
      const raw=JSON.stringify(res.data);
      if(weeks[key]&&weeks[key].raw===raw)return;
      const people={},clocked=new Set();
      res.data.forEach(p=>{
        const days=people[links[p.crew_id]]={};
        p.days.forEach(s=>{(days[s.date]||(days[s.date]=[])).push(s);clocked.add(s.date);});
      });
      weeks[key]={people,clocked,raw};
      JWG.refreshGrid();
    }catch(err){
      if(!weeks[key]){weeks[key]={people:{},clocked:new Set(),raw:''};JWG.toast('Clock times did not load: '+err.message,'error');}
      console.error('[clock-schedule]',err);
    }finally{loading[key]=false;}
  }
  function person(empId,ws){
    if(!on())return null;
    const key=ymd(ws),w=weeks[key];
    if(!w){load(key);return null;}
    return w.people[empId]?{w,days:w.people[empId]}:null;
  }

  // "7:01 – 4:32". The am and pm are only written when it isn't a plain morning-to-afternoon day.
  const clock=(h,m)=>({h,t:(h%12||12)+':'+String(m).padStart(2,'0'),ap:h<12?'\u00a0am':'\u00a0pm'});
  const parts=iso=>clock(...new Date(iso).toLocaleTimeString('en-GB',{timeZone:TZ,hour:'2-digit',minute:'2-digit'}).split(':').map(Number));
  const usualIn=p=>p.h>=5&&p.h<14,usualOut=p=>p.h>=12&&p.h<21;
  const inText=iso=>{const p=parts(iso);return p.t+(usualIn(p)?'':p.ap);};
  const join=(s,e)=>usualIn(s)&&usualOut(e)?s.t+' –\u00a0'+e.t:s.t+(s.ap===e.ap?'':s.ap)+' –\u00a0'+e.t+e.ap;
  const plan=(a,b)=>join(clock(...a.split(':').map(Number)),clock(...b.split(':').map(Number)));   // the schedule's own '7:00', '16:00'
  const missing=s=>!s.end&&s.flags.some(f=>f==='open_shift'||f==='open_long');

  function day(empId,ws,i){
    const p=person(empId,ws);if(!p)return null;
    const d=new Date(ws);d.setDate(d.getDate()+i);
    const date=ymd(d),list=p.days[date];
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

  const showing=()=>{const c=document.querySelector('#view-jwgscheduler .sc-card');return !document.hidden&&!!c&&c.offsetParent!==null;};
  setInterval(()=>{
    if(!on()||!showing()||document.querySelector('.emp-row.is-dragging'))return;
    const n=new Date(),ws=new Date(n);ws.setDate(n.getDate()-((n.getDay()+6)%7)+JWG.S.weekOffset*7);
    load(ymd(ws));
  },60000);

  window.JWGClock={on,day,week,hm,plan,fix};
})();

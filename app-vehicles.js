// app-vehicles.js: the Vehicles page (rebuilt 2026-12-28 from Jake's approved mockup).
// Trucks on the left, most urgent first. The picked truck on the right with everything
// MyGeotab reports about it, read live through the truck-details edge function.
//
// One oil record: a truck's "Oil Change" row in maintenance_schedules. The only way to change
// it is record_oil_change / undo_oil_change in the database, which save the truck, the
// schedule and the history together or not at all.
//
// A sensor a truck doesn't report is left off the page, never shown as 0.

var _maintCache={}, _issueCache={}, _svcLogCache={};
var _fleetTab='vehicles';
var _vehSel=null;                                        // vid of the truck on the right
var _vehLive={trucks:{}, readAt:null, error:'', busy:false};
var _vehShop={vid:null,reason:'',note:'',backBy:''};     // send-to-shop draft
var _vehOilVid=null;
try{ _vehSel=localStorage.getItem('jjVehFeat'); }catch(e){}

// ── Loading ──
async function loadMaintenanceForVehicles(){
  var r=await Promise.all([
    db.from('maintenance_schedules').select('*'),
    db.from('vehicle_odometers').select('*'),
    db.from('vehicle_issues').select('*').order('reported_at',{ascending:false}),
    db.from('vehicle_service_log').select('*').order('done_at',{ascending:false}).limit(400)
  ]);
  r.forEach(function(x){ if(x.error) throw new Error(x.error.message); });
  var byVid=function(rows){ var o={}; rows.forEach(function(x){ (o[x.vid]=o[x.vid]||[]).push(x); }); return o; };
  _maintCache=byVid(r[0].data);
  window._odometerCache={};
  r[1].data.forEach(function(x){ window._odometerCache[x.vid]=x; });
  _issueCache=byVid(r[2].data);
  _svcLogCache=byVid(r[3].data);
}
async function loadTruckDetails(){
  _vehLive.busy=true; renderVehicles();
  var r=await db.functions.invoke('truck-details',{body:{}});
  _vehLive.busy=false;
  if(r.error){
    var msg=r.error.message;
    if(r.error.context && r.error.context.json){ var b=await r.error.context.json(); msg=b.error||msg; }
    _vehLive.error=msg;
  } else {
    _vehLive.error=''; _vehLive.trucks=r.data.trucks; _vehLive.readAt=r.data.readAt;
  }
  renderVehicles();
}

// Vehicles page: the trucks, or the damage reports behind the button at the top.
function switchFleetTab(tab){
  if(['vehicles','damage'].indexOf(tab)===-1) throw new Error('No fleet tab '+tab);
  _fleetTab=tab;
  ['vehicles','damage'].forEach(function(t){
    document.getElementById('fleet-tab-'+t).style.display = t===tab ? '' : 'none';
  });
  if(tab==='damage') renderDamageReports();
  else {
    renderVehicles();
    loadMaintenanceForVehicles().then(renderVehicles, function(e){ toast('⚠ Couldn\'t load the truck records: '+e.message,'error'); });
    loadTruckDetails();
  }
  trackPageView(tab);
}

// ── What we know about one truck ──
function _vehById(vid){ return vehicles.find(function(v){ return v.vid===vid; }); }
function _vehKind(v){ return (v.type==='Trailer'||v.type==='Other') ? null : PhoneTruck3D.kindOf(v.name||'', v.type||''); }
function _vehOdoKm(vid){
  var t=_vehLive.trucks[vid];
  if(t && t.odometerKm!=null) return t.odometerKm;
  var o=window._odometerCache && window._odometerCache[vid];   // last night's reading, until the live one lands
  return o ? o.odometer_km : null;
}
function _vehOil(v){
  if(v.type==='Trailer') return null;
  var s=(_maintCache[v.vid]||[]).find(function(x){ return x.maintenance_type==='Oil Change'; });
  if(!s) return {state:'none'};
  var km=_vehOdoKm(v.vid), left= km==null ? null : s.next_due_km-km;
  return {state: left==null?'none':left<=0?'bad':left<=s.interval_km*0.1?'warn':'ok',
          left:left, every:s.interval_km, km:s.last_service_km, date:s.last_service_date, due:s.next_due_km};
}
function _vehStickerStatus(v){
  if(!v.stickerMonth||!v.stickerYear) return {state:'none'};
  var y=parseInt(v.stickerYear,10), m=parseInt(v.stickerMonth,10);
  var expiry=new Date(y,m,0,23,59,59);                      // good to the end of its month
  var days=Math.floor((expiry-Date.now())/86400000);
  return {state:days<0?'bad':days<30?'warn':'ok', days:days,
          label:expiry.toLocaleDateString('en-US',{month:'short'})+' '+y};
}
function _vehOpenIssues(vid){ return (_issueCache[vid]||[]).filter(function(i){ return !i.resolved_at; }); }
// Out of service = an active block covering today (open-ended blocks are extended to today on load).
function vehShopInfo(vid){
  var t=todayStr(), b=vehBlocks[vid]&&vehBlocks[vid][t]; if(!b) return null;
  var ahead=Object.keys(vehBlocks[vid]).filter(function(d){ return d>=t; }).sort();
  return {reason:b.reason||'In for service', backBy:b.openEnded?'':ahead[ahead.length-1], since:b.openFrom||''};
}
function _vehShopDays(vid){
  var y=todayStr().slice(0,4), t=todayStr();
  return Object.keys(vehBlocks[vid]||{}).filter(function(d){ return d.slice(0,4)===y && d<=t; }).length;
}
function _vehN(n,dec){ return Number(n).toLocaleString('en-US',{maximumFractionDigits:dec||0}); }
function _vehDay(d){ return new Date(String(d).length===10?d+'T12:00:00':d).toLocaleDateString('en-US',{month:'short',day:'numeric'}); }
function _vehWhen(iso){
  var d=new Date(iso), t=d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}).toLowerCase();
  return d.toDateString()===new Date().toDateString() ? t : _vehDay(iso)+', '+t;
}
function _vehHours(min){ return min<60 ? Math.round(min)+' min' : _vehN(min/60,1)+' h'; }

// Everything wrong with a truck, worst first. This is what sorts the list.
function _vehAlerts(v){
  var out=[], t=_vehLive.trucks[v.vid], oil=_vehOil(v), st=_vehStickerStatus(v), shop=vehShopInfo(v.vid);
  var bad=function(x){ out.push({sev:'bad',text:x}); }, warn=function(x){ out.push({sev:'warn',text:x}); };
  if(t){
    if(t.week.events.collision) bad('Possible collision this week');
    if(t.light && !/low priority/i.test(t.light.name)) bad('Check engine light is on');
    var life=t.sensors.oilLifePct;
    if(life && life.value<=5 && !(oil&&oil.date&&oil.date>=life.at.slice(0,10))) bad('Truck says oil life is '+_vehN(life.value)+'%');
  }
  if(oil&&oil.state==='bad') bad('Oil late by '+_vehN(-oil.left)+' km');
  if(st.state==='bad') bad('Sticker ran out in '+st.label);
  if(shop) warn(t&&t.week.km>1&&!shop.backBy ? 'Marked out of service, but drove '+_vehN(t.week.km)+' km this week' : 'Out of service: '+shop.reason);
  if(oil&&oil.state==='warn') warn('Oil due in '+_vehN(oil.left)+' km');
  if(st.state==='warn') warn('Sticker runs out in '+st.days+' days');
  if(t&&t.sensors.fuelPct&&t.sensors.fuelPct.value<=15) warn('Fuel is low: '+_vehN(t.sensors.fuelPct.value)+'%');
  if(t&&t.sensors.defPct&&t.sensors.defPct.value<=10) warn('DEF fluid is low: '+_vehN(t.sensors.defPct.value)+'%');
  if(t&&t.light&&/low priority/i.test(t.light.name)) warn('A warning light came on '+_vehDay(t.light.at));
  var n=_vehOpenIssues(v.vid).length;
  if(n) warn(n+' problem'+(n===1?'':'s')+' to fix');
  return out.sort(function(a,b){ return (a.sev==='bad'?0:1)-(b.sev==='bad'?0:1); });
}
function _vehRank(alerts){ return alerts.reduce(function(n,a){ return n+(a.sev==='bad'?100:1); },0); }

// ── Drawing ──
function renderVehicles(){
  var list=document.getElementById('vp-list'), card=document.getElementById('vp-card');
  var fleet=vehicles.filter(function(v){ return !v.leaderboardOnly; });
  var sub=document.getElementById('vehicles-sub');
  sub.innerHTML = _vehLive.error ? '<span class="vp-bad">Couldn\'t reach MyGeotab: '+escHtml(_vehLive.error)+'</span> <button class="vp-link" onclick="loadTruckDetails()">Try again</button>'
    : _vehLive.readAt ? 'Most urgent first. MyGeotab read at '+_vehWhen(_vehLive.readAt)+'. <button class="vp-link" onclick="loadTruckDetails()"'+(_vehLive.busy?' disabled':'')+'>'+(_vehLive.busy?'Reading…':'Refresh')+'</button>'
    : 'Reading MyGeotab…';
  if(!fleet.length){
    list.innerHTML=''; card.innerHTML='<div class="vp-big">No trucks yet</div><div class="vp-sub">Press Add vehicle to put the first one in.</div>';
    return;
  }
  var rows=fleet.map(function(v){ var a=_vehAlerts(v); return {v:v, a:a, rank:_vehRank(a)}; })
    .sort(function(x,y){ return y.rank-x.rank || x.v.name.localeCompare(y.v.name); });
  if(!rows.some(function(r){ return r.v.vid===_vehSel; })) _vehSel=rows[0].v.vid;
  list.innerHTML=rows.map(_vehRowHtml).join('');
  // Live numbers land while someone may be typing a problem or a shop note: keep their words.
  var typing=document.getElementById('vp-issue-in'), kept=typing&&typing.dataset.vid===_vehSel?typing.value:'', had=typing&&document.activeElement===typing;
  card.innerHTML=_vehCardHtml(_vehById(_vehSel));
  var now=document.getElementById('vp-issue-in'); now.value=kept; if(had) now.focus();
  _vehMountTruck();
}
function _vehRowHtml(r){
  var v=r.v, kind=_vehKind(v), oil=_vehOil(v), first=r.a[0];
  var rest=r.a.slice(1,3).map(function(a){ return a.text; });
  if(!rest.length && oil && oil.left!=null) rest=['Oil due in '+_vehN(oil.left)+' km'];
  return '<button class="vp-row'+(v.vid===_vehSel?' on':'')+'" onclick="vehFeature(\''+v.vid+'\')">'
    +'<span class="vp-thumb">'+(kind?'<img src="assets/trucks/'+kind+'.webp" alt="">':'')+'</span>'
    +'<span class="vp-row-t"><b>'+escHtml(v.name||'')+'</b>'
      +'<span class="'+(first?'vp-'+first.sev:'vp-ok')+'">'+(first?escHtml(first.text):'All good')+'</span>'
      +(rest.length?'<span class="vp-sub">'+escHtml(rest.join(' · '))+'</span>':'')
    +'</span></button>';
}
function vehFeature(vid){
  _vehSel=vid;
  try{ localStorage.setItem('jjVehFeat',vid); }catch(e){}
  _vehShop={vid:null,reason:'',note:'',backBy:''};
  renderVehicles();
}
function _vehMountTruck(){
  var bay=document.getElementById('vp-bay'); if(!bay) return;
  PhoneTruck3D.mount(bay, bay.dataset.kind).then(function(){
    var still=bay.querySelector('img'); if(still) still.remove();
  }).catch(function(e){ console.error('3D truck:', e); });    // the still picture stays up
}

// [label, value, unit, tone]; a null value is a sensor this truck doesn't have.
function _vehGrid(cells){
  return '<div class="vp-grid">'+cells.filter(function(c){ return c[1]!=null; }).map(function(c){
    return '<div><h4>'+c[0]+'</h4><b'+(c[3]?' class="vp-'+c[3]+'"':'')+'>'+c[1]+'</b>'+(c[2]?' <small>'+c[2]+'</small>':'')+'</div>';
  }).join('')+'</div>';
}
function _vehSec(title,side,body){ return '<div class="vp-sec"><h3>'+title+(side?'<span>'+side+'</span>':'')+'</h3>'+body+'</div>'; }

function _vehCardHtml(v){
  var t=_vehLive.trucks[v.vid], kind=_vehKind(v), shop=vehShopInfo(v.vid);
  var crew=(vehicleAssignments[v.vid]||[]).filter(function(a){ return !a.endedAt; }).map(function(a){ return a.name; });
  var where=t ? (t.where.driving?'Driving near ':'At ')+escHtml(t.where.address.replace(/, ON.*$/,''))+(t.where.driving?' at '+_vehN(t.where.speed)+' km/h':'')+' · last heard from '+_vehWhen(t.where.at) : '';
  return '<div class="vp-head"><div><h2>'+escHtml(v.name||'')+'</h2><div class="vp-sub">'+[where, crew.length?'Crew today: '+escHtml(crew.join(', ')):''].filter(Boolean).join(' · ')+'</div></div>'
      +'<button class="vp-btn" onclick="document.getElementById(\'vp-issue-in\').focus()">Report a problem</button>'
      +(shop?'<button class="vp-btn" onclick="vehBackInService(\''+v.vid+'\')">Back in service</button>'
            :'<button class="vp-btn" onclick="openVehShop(\''+v.vid+'\')">Take out of service</button>')
      +'<button class="vp-btn" onclick="openEditVehicle(\''+v.vid+'\')">Edit</button></div>'
    +(kind?'<div class="vp-stage" id="vp-bay" data-kind="'+kind+'"><img src="assets/trucks/'+kind+'.webp" alt=""></div>':'')
    +(shop?'<div class="vp-note warn"><b>Out of service: '+escHtml(shop.reason)+'</b><p>'+[shop.since?'Since '+_vehDay(shop.since):'', shop.backBy?'Back by '+_vehDay(shop.backBy):'No return date yet'].filter(Boolean).join(' · ')+'</p></div>':'')
    +(_vehShop.vid===v.vid?_vehShopPanel(v.vid):'')
    +_vehFaultsHtml(t)
    +_vehOilHtml(v,t)
    +(t?_vehLiveHtml(t):'')
    +_vehConditionHtml(v,t)
    +_vehProblemsHtml(v)
    +(v.type==='Trailer'?'':_vehServicesHtml(v))
    +_vehHistoryHtml(v);
}
function _vehFaultsHtml(t){
  if(!t||(!t.light&&!t.faults.length)) return '';
  var how={CheckAtNextHalt:'check soon', MaintenanceOnly:'at the next service', NoRepairNeeded:'minor'};
  var head=!t.light?'Engine faults':/low priority/i.test(t.light.name)?'A warning light came on':'Check engine light is on';
  return '<div class="vp-note bad"><b>'+head+'</b>'+(t.light?'<p>Last reported '+_vehWhen(t.light.at)+'</p>':'')
    +t.faults.map(function(f){
      return '<p><strong>'+escHtml(f.code)+(how[f.severity]?', '+how[f.severity]:'')+':</strong> '+escHtml(f.name)
        +(f.effect||f.advice?'<details><summary>What this means</summary>'+escHtml([f.effect,f.advice].filter(Boolean).join(' '))+'</details>':'')+'</p>';
    }).join('')+'</div>';
}
function _vehOilHtml(v,t){
  var o=_vehOil(v); if(!o) return '';
  var btn='<button class="vp-go" onclick="openOilChange(\''+v.vid+'\')">Record oil change</button>';
  if(o.left==null) return '<div class="vp-oil"><div><div class="vp-big">No oil change on file</div><div class="vp-sub">Record the last one and this page counts down to the next.</div></div>'+btn+'</div>';
  var pace=t?t.month.km/30:0, when='';
  if(o.left>0&&pace>=5){ var d=new Date(); d.setDate(d.getDate()+Math.round(o.left/pace)); when=', about '+_vehDay(d.toISOString()); }
  var big=o.state==='bad'?'Oil is late by '+_vehN(-o.left)+' km':o.state==='warn'?'Oil is due in '+_vehN(o.left)+' km':'Oil is good for '+_vehN(o.left)+' km';
  var pct=Math.max(0,Math.min(100,100*o.left/o.every));
  return '<div class="vp-oil"><div><div class="vp-big">'+big+'</div><div class="vp-bar '+o.state+'"><i style="width:'+pct+'%"></i></div>'
    +'<div class="vp-sub">Changed '+(o.date?_vehDay(o.date)+' ':'')+'at '+_vehN(o.km)+' km. '+(o.left>0?'Next one at ':'It was due at ')+_vehN(o.due)+' km'+when+'.</div></div>'+btn+'</div>';
}
function _vehLiveHtml(t){
  var s=t.sensors, w=t.week, m=t.month, e=w.events;
  var val=function(k,dec,div){ return s[k] ? _vehN(s[k].value/(div||1),dec) : null; };
  var low=function(k,at){ return s[k]&&s[k].value<=at?'warn':''; };
  var last=s.fuelPct||s.coolantC;
  var full=7*24*60, drive=100*w.driveMin/full, idle=100*w.idleMin/full;
  return _vehSec('Engine', last?'Last reading '+_vehWhen(last.at):'', _vehGrid([
      ['Odometer', t.odometerKm!=null?_vehN(t.odometerKm):null, 'km'],
      ['Engine hours', t.engineHours!=null?_vehN(t.engineHours):null, 'h'],
      ['Hours idling, all time', val('idleSeconds',0,3600), 'h'],
      ['Fuel', val('fuelPct'), '%', low('fuelPct',15)],
      ['DEF fluid', val('defPct'), '%', low('defPct',10)],
      ['Coolant level', val('coolantPct'), '%'],
      ['Coolant temp', val('coolantC'), '°C'],
      ['Transmission temp', val('transmissionC'), '°C'],
      ['Oil pressure', s.oilPressurePa&&s.oilPressurePa.value>0?val('oilPressurePa',0,1000):null, 'kPa'],   // 0 only means the engine was off
      ['Oil life', val('oilLifePct'), '%', low('oilLifePct',5)&&'bad'],
      ['Battery', val('batteryV',1), 'V'],
      ['Battery when starting', val('crankingV',1), 'V'],
      ['Electrical health', val('electricalPct'), '%'],
      ['Exhaust filter', val('exhaustFilterPct'), '% full']
    ]))
    +_vehSec('Fuel','Last 30 days',_vehGrid([
      ['Fuel used', _vehN(m.fuelL), 'L'],
      ['Uses', m.km>=50?_vehN(100*m.fuelL/m.km,1):null, 'L/100 km'],
      ['Driven', _vehN(m.km), 'km'],
      ['Burned while idling', _vehN(m.idleFuelL), 'L']
    ]))
    +_vehSec('How it was used','Last 7 days',
      '<div class="vp-use"><i class="d" style="width:'+drive+'%"></i><i class="w" style="width:'+idle+'%"></i></div>'
      +'<div class="vp-key"><span class="d">Driving '+_vehHours(w.driveMin)+'</span><span class="w">Idling '+_vehHours(w.idleMin)+'</span><span>Parked '+_vehHours(Math.max(0,full-w.driveMin-w.idleMin))+'</span></div>'
      +_vehGrid([['Driven', _vehN(w.km), 'km'],['Trips', _vehN(w.trips)],['Top speed', _vehN(w.topSpeed), 'km/h']]))
    +_vehSec('How it was driven','Times in the last 7 days',_vehGrid([
      ['Speeding', e.speeding],['Hard braking', e.braking],['Hard corners', e.corners],['Fast starts', e.starts],
      ['Long idling', e.idling],['Seatbelt off', e.seatbelt],['Possible collisions', e.collision,'',e.collision?'bad':'']
    ]));
}
function _vehConditionHtml(v,t){
  var st=_vehStickerStatus(v), risk=t&&t.sensors.breakdownRiskPct;
  // Geotab leaves an old risk score behind when it stops scoring a truck, and sends -1 for "don't know".
  var riskOk=risk&&risk.value>=0&&Date.now()-new Date(risk.at)<7*86400000;
  return _vehSec('Condition','',_vehGrid([
      ['Breakdown risk', riskOk?_vehN(risk.value):null, '%'],
      ['Safety sticker', st.state==='none'?'Not set':st.state==='bad'?'Expired':st.label, st.state==='bad'?st.label:'', st.state==='bad'||st.state==='warn'?st.state:''],
      ['Days out of service', _vehShopDays(v.vid), 'this year'],
      ['Usual pace', t?_vehN(t.month.km/30):null, 'km a day'],
      ['Plate / notes', (v.notes||'').trim()?escHtml(v.notes):null]
    ])
    +(t&&t.vin?'<div class="vp-sub vp-gap">'+escHtml(t.make)+' · VIN '+escHtml(t.vin)+'</div>':'')
    +(st.state==='none'?'':'<button class="vp-btn line vp-gap" onclick="vehStickerRenewed(\''+v.vid+'\')">Sticker renewed</button>'));
}
function _vehProblemsHtml(v){
  return _vehSec('Problems to fix','',_vehOpenIssues(v.vid).map(function(i){
      return '<div class="vp-line"><div><b>'+escHtml(i.issue)+'</b><div class="vp-sub">Reported '+_vehDay(i.reported_at)+'</div></div><button class="vp-btn line" onclick="vehFixIssue(\''+i.id+'\',\''+v.vid+'\')">Fixed</button></div>';
    }).join('')
    +'<div class="vp-add"><input id="vp-issue-in" data-vid="'+v.vid+'" placeholder="What is wrong? For example: tarp is broken" onkeydown="if(event.key===\'Enter\')vehAddIssue(\''+v.vid+'\')"><button class="vp-btn line" onclick="vehAddIssue(\''+v.vid+'\')">Add</button></div>');
}
function _vehServicesHtml(v){
  var km=_vehOdoKm(v.vid);
  return _vehSec('Other regular service','',(_maintCache[v.vid]||[]).filter(function(s){ return s.maintenance_type!=='Oil Change'; }).map(function(s){
      var left=km==null?null:s.next_due_km-km;
      return '<div class="vp-line"><div><b>'+escHtml(s.maintenance_type)+'</b><div class="vp-sub">Every '+_vehN(s.interval_km)+' km'+(s.last_service_date?' · last done '+_vehDay(s.last_service_date):'')
        +(left==null?'':left>0?' · due in '+_vehN(left)+' km':' · <span class="vp-bad">late by '+_vehN(-left)+' km</span>')+'</div></div>'
        +'<button class="vp-btn line" onclick="markMaintDone(\''+s.id+'\',\''+v.vid+'\')">Done</button><button class="vp-btn line" onclick="delMaintSchedule(\''+s.id+'\',\''+v.vid+'\')">Remove</button></div>';
    }).join('')
    +'<div class="vp-add"><select id="maint-bar-type"><option>Tire Rotation</option><option>Brake Inspection</option><option>Transmission Fluid</option><option>Air Filter</option><option>DOT Inspection</option><option>Custom</option></select>'
    +'<input type="number" id="maint-bar-km" placeholder="Every how many km" min="100"><button class="vp-btn line" onclick="addMaintSchedule(\''+v.vid+'\')">Add</button></div>');
}
function _vehHistoryHtml(v){
  var lg=_vehServiceLog(v.vid); if(!lg.length) return '';
  return '<details class="vp-sec"><summary>Service history ('+lg.length+')</summary>'+lg.slice(0,30).map(function(e){
      return '<div class="vp-line"><div><b>'+escHtml(e.kind)+'</b><div class="vp-sub">'+e.when+(e.detail?' · '+escHtml(e.detail):'')+(e.cost!=null?' · $'+e.cost.toFixed(2):'')+'</div></div></div>';
    }).join('')+'</details>';
}

// ── Oil change ──
function openOilChange(vid){
  var v=_vehById(vid), o=_vehOil(v), km=_vehOdoKm(vid);
  _vehOilVid=vid;
  document.getElementById('veh-oil-ttl').textContent='Oil change: '+v.name;
  var d=document.getElementById('veh-oil-date'); d.value=todayStr(); d.max=todayStr();
  document.getElementById('veh-oil-km').value=km==null?'':km;
  document.getElementById('veh-oil-every').value=o.every||'';
  oilChangePreview();
  openM('veh-oil-modal');
}
// Today's odometer is the wrong number for an oil change done last week.
function oilChangeDateChanged(){
  var km=document.getElementById('veh-oil-km'), now=_vehOdoKm(_vehOilVid);
  if(document.getElementById('veh-oil-date').value!==todayStr() && Number(km.value)===now) km.value='';
  oilChangePreview();
}
function oilChangePreview(){
  var km=parseInt(document.getElementById('veh-oil-km').value,10), every=parseInt(document.getElementById('veh-oil-every').value,10);
  document.getElementById('veh-oil-next').textContent = km>0&&every>0 ? 'Next one at '+_vehN(km+every)+' km.' : 'Fill in both numbers to see when the next one is due.';
}
async function saveOilChange(){
  var vid=_vehOilVid, v=_vehById(vid), btn=document.getElementById('veh-oil-save');
  var date=document.getElementById('veh-oil-date').value, km=parseInt(document.getElementById('veh-oil-km').value,10), every=parseInt(document.getElementById('veh-oil-every').value,10);
  if(!date||!km||!every){ toast('⚠ Fill in the date and both numbers','error'); return; }
  var now=_vehOdoKm(vid);
  if(now!=null && km>now+50){ toast('⚠ The truck only shows '+_vehN(now)+' km. Check the odometer number.','error'); return; }
  btn.disabled=true;
  var r=await db.rpc('record_oil_change',{p_vid:vid,p_date:date,p_km:km,p_every_km:every});
  btn.disabled=false;
  if(r.error){ toast('⚠ Oil change not saved: '+r.error.message,'error'); return; }
  closeM('veh-oil-modal');
  await loadMaintenanceForVehicles(); renderVehicles();
  undoToast('Oil change saved for '+v.name, async function(){
    var u=await db.rpc('undo_oil_change',{p_vid:vid,p_saved:r.data});
    if(u.error){ toast('⚠ Couldn\'t undo: '+u.error.message,'error'); return; }
    await loadMaintenanceForVehicles(); renderVehicles();
    toast('Oil change taken back');
  });
}

// ── Out of service (a block in vehicle_blocks) ──
function openVehShop(vid){ _vehShop={vid:vid,reason:'',note:'',backBy:''}; renderVehicles(); }
function closeVehShop(){ _vehShop={vid:null,reason:'',note:'',backBy:''}; renderVehicles(); }
function vehShopReason(r){ _vehShop.reason=r; renderVehicles(); }
function _vehShopPanel(vid){
  return '<div class="vp-note"><b>Take out of service</b><p>What for?</p><div class="vp-chips">'
    +['Maintenance','Repair','Safety check','Tires','Other'].map(function(r){ return '<button class="vp-btn line'+(_vehShop.reason===r?' on':'')+'" onclick="vehShopReason(\''+r+'\')">'+r+'</button>'; }).join('')+'</div>'
    +'<div class="vp-add">'+(_vehShop.reason==='Other'?'<input value="'+escHtml(_vehShop.note)+'" oninput="_vehShop.note=this.value" placeholder="Tell us what for">':'')
    +'<label>Back by (optional) <input type="date" value="'+_vehShop.backBy+'" min="'+todayStr()+'" oninput="_vehShop.backBy=this.value"></label>'
    +'<button class="vp-go" onclick="vehConfirmShop(\''+vid+'\')">Take out of service</button><button class="vp-btn line" onclick="closeVehShop()">Cancel</button></div></div>';
}
function vehConfirmShop(vid){
  var reason=_vehShop.reason==='Other'?_vehShop.note.trim():_vehShop.reason;
  if(!reason){ toast('⚠ Say why it is out of service','error'); return; }
  var today=todayStr();
  if(_vehShop.backBy && _vehShop.backBy<today){ toast('⚠ Back-by date can\'t be before today.','error'); return; }
  if(!vehBlocks[vid]) vehBlocks[vid]={};
  if(_vehShop.backBy){
    var d=new Date(today+'T12:00:00'), end=new Date(_vehShop.backBy+'T12:00:00');
    while(d<=end){ vehBlocks[vid][ymdLocal(d)]={reason:reason,notes:'',openEnded:false,openFrom:null,cost:null}; d.setDate(d.getDate()+1); }
  } else {
    vehBlocks[vid][today]={reason:reason,notes:'',openEnded:true,openFrom:today,cost:null};
  }
  saveVehBlocks(vid);
  closeVehShop();
  toast('🔧 '+_vehById(vid).name+' is out of service');
}
// The days already spent out of service stay as history, but closed: extendOpenBlocks (app.js)
// refills every day up to today for as long as one open-ended day is left, which put the truck
// straight back out of service.
function vehBackInService(vid){
  var t=todayStr(), days=vehBlocks[vid];
  Object.keys(days).forEach(function(d){
    if(d>=t) delete days[d];
    else if(days[d].openEnded){ days[d].openEnded=false; days[d].openFrom=null; }
  });
  saveVehBlocks(vid);
  renderVehicles();
  toast('✅ '+_vehById(vid).name+' back in service');
}

// ── Problems, sticker, other service ──
async function vehAddIssue(vid){
  var inp=document.getElementById('vp-issue-in'), txt=inp.value.trim();
  if(!txt){ toast('Type what\'s wrong first'); return; }
  var r=await db.from('vehicle_issues').insert({vid:vid,issue:txt}).select();
  if(r.error){ toast('⚠ Couldn\'t save the problem: '+r.error.message,'error'); return; }
  (_issueCache[vid]=_issueCache[vid]||[]).unshift(r.data[0]);
  inp.value='';
  renderVehicles();
  toast('🛠️ Problem noted on the truck');
}
async function vehFixIssue(id,vid){
  var r=await db.from('vehicle_issues').update({resolved_at:new Date().toISOString()}).eq('id',id).select();
  if(r.error||!r.data.length){ toast('⚠ Couldn\'t mark it fixed'+(r.error?': '+r.error.message:''),'error'); return; }
  _issueCache[vid].forEach(function(i){ if(i.id===id) i.resolved_at=r.data[0].resolved_at; });
  renderVehicles();
  toast('✅ Marked fixed. It\'s in the service history.');
}
async function _vehLogService(vid,kind,detail){
  var r=await db.from('vehicle_service_log').insert({vid:vid,kind:kind,detail:detail}).select();
  if(r.error){ toast('⚠ Saved, but not added to the service history: '+r.error.message,'error'); return; }
  (_svcLogCache[vid]=_svcLogCache[vid]||[]).unshift(r.data[0]);
}
async function vehStickerRenewed(vid){
  var v=_vehById(vid), now=new Date(), m=parseInt(v.stickerMonth,10), curY=parseInt(v.stickerYear,10);
  var newY = new Date(curY,m,0)>=now ? curY+1 : (m-1<=now.getMonth() ? now.getFullYear()+1 : now.getFullYear());
  var label=new Date(newY,m-1,1).toLocaleDateString('en-US',{month:'short'})+' '+newY;
  if(!confirm('Mark the yellow sticker renewed?\nNew expiry: '+label)) return;
  var r=await patchVehicle(vid,{sticker_year:String(newY)});
  if(r.error) return;
  v.stickerYear=String(newY);
  await _vehLogService(vid,'📋 Sticker renewed','good to '+label);
  renderVehicles();
  toast('📋 Sticker updated to '+label);
}
async function addMaintSchedule(vid){
  var type=document.getElementById('maint-bar-type').value, every=parseInt(document.getElementById('maint-bar-km').value,10), km=_vehOdoKm(vid);
  if(!every||every<100){ toast('⚠ Enter how many km between services (at least 100)','warn'); return; }
  if(km==null){ toast('⚠ This truck has no odometer reading yet','error'); return; }
  if(type==='Custom'){ type=prompt('What is the service called?'); if(!type) return; }
  var r=await db.from('maintenance_schedules').insert({vid:vid,maintenance_type:type,interval_km:every,last_service_km:km,last_service_date:todayStr(),next_due_km:km+every,status:'ok'}).select();
  if(r.error){ toast('⚠ Not saved: '+r.error.message,'error'); return; }
  (_maintCache[vid]=_maintCache[vid]||[]).push(r.data[0]);
  renderVehicles();
  toast(type+' added');
}
async function markMaintDone(id,vid){
  var s=_maintCache[vid].find(function(x){ return x.id===id; }), km=_vehOdoKm(vid);
  if(km==null){ toast('⚠ This truck has no odometer reading yet','error'); return; }
  var r=await db.from('maintenance_schedules').update({last_service_km:km,last_service_date:todayStr(),next_due_km:km+s.interval_km,status:'ok',updated_at:new Date().toISOString()}).eq('id',id).select();
  if(r.error||!r.data.length){ toast('⚠ Couldn\'t record the service'+(r.error?': '+r.error.message:''),'error'); return; }
  Object.assign(s,r.data[0]);
  await _vehLogService(vid,'🔧 '+s.maintenance_type,'at '+_vehN(km)+' km');
  renderVehicles();
  toast(s.maintenance_type+' recorded');
}
async function delMaintSchedule(id,vid){
  if(!canDelete){ toast('⚠ You don\'t have permission to delete.'); return; }
  if(!confirm('Stop tracking this service?')) return;
  // .select makes a delete the database quietly refused show up as zero rows.
  var r=await db.from('maintenance_schedules').delete().eq('id',id).select('id');
  if(r.error||!r.data.length){ toast('⚠ Couldn\'t remove it'+(r.error?': '+r.error.message:''),'error'); return; }
  _maintCache[vid]=_maintCache[vid].filter(function(s){ return s.id!==id; });
  renderVehicles();
  toast('Service removed.');
}

// ── History: shop stays (past blocked days, grouped), logged services, fixed problems. Newest first. ──
function _vehServiceLog(vid){
  var stays=[], run=null, today=todayStr(), blocks=vehBlocks[vid]||{};
  var next=function(d){ var x=new Date(d+'T12:00:00'); x.setDate(x.getDate()+1); return ymdLocal(x); };
  Object.keys(blocks).filter(function(d){ return d<today; }).sort().forEach(function(d){
    var b=blocks[d];
    if(run && (b.reason||'')===run.reason && d===run.next){
      run.to=d; run.next=next(d);
      if(b.cost!=null) run.cost=(run.cost||0)+b.cost;
      if(b.notes && run.notes.indexOf(b.notes)<0) run.notes=run.notes?run.notes+'; '+b.notes:b.notes;
    } else {
      run={from:d,to:d,next:next(d),reason:b.reason||'',notes:b.notes||'',cost:b.cost!=null?b.cost:null};
      stays.push(run);
    }
  });
  var out=stays.map(function(r){ return {sort:r.to, when:fd(r.from)+(r.to!==r.from?' to '+fd(r.to):''), kind:'🔧 '+(r.reason||'Out of service'), detail:r.notes, cost:r.cost}; });
  (_svcLogCache[vid]||[]).forEach(function(s){ out.push({sort:s.done_at, when:fd(s.done_at), kind:s.kind, detail:s.detail||'', cost:null}); });
  (_issueCache[vid]||[]).filter(function(i){ return i.resolved_at; }).forEach(function(i){
    var d=String(i.resolved_at).slice(0,10);
    out.push({sort:d, when:fd(d), kind:'✅ Problem fixed', detail:i.issue, cost:null});
  });
  return out.sort(function(a,b){ return a.sort<b.sort?1:-1; });
}

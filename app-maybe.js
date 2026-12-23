/* Maybe jobs (Jake, 2026-12-10). "Some jobs come in, but not sure if we will do it yet,
   waiting for customer to reply." Any job type can be saved as a maybe from the booking
   form (the tick box by Save).

   A maybe must not affect anything (Jake: "no dont hold it, it souldnt effect anything
   yet"), so it is saved with status 'Maybe' and NO schedule dates: every date-driven
   screen, count and bin check reads those dates, so none of them can see it. The day the
   customer asked for is kept in wanted_date. The few lists that don't go by date skip
   status 'Maybe' themselves (Active jobs, Waiting on call, Entered today, Extra Jobs).

   They live in the Maybe folder on the dashboard and under All Jobs → Maybe. In the job
   pop-up, "Customer said yes" puts the date on and books it; "Customer said no" cancels
   it. Nothing is emailed while a job is a maybe. */

var _maybeJobs = [];
var _maybeYesId = null;

// ── Shared bits ───────────────────────────────────────────────────────────────
function _maybeDateFieldId(svc){
  if(svc==='Bin Rental') return 'f-bdrop';
  if(svc==='Furniture Pickup'||svc==='Furniture Delivery') return 'f-fb-date';
  return 'f-junk-date';
}
function _maybeDay(iso){
  return new Date(iso+'T12:00:00').toLocaleDateString('en-CA',{weekday:'short',month:'short',day:'numeric'});
}
// Whole days since it was entered, counted from midnight so it changes with the date.
function _maybeDays(j){
  var c=new Date(j.createdAt); c.setHours(0,0,0,0);
  return Math.max(0,Math.round((new Date(todayStr()+'T00:00:00')-c)/86400000));
}
function _maybeWait(n){ return n===0 ? 'added today' : 'waiting '+n+' day'+(n===1?'':'s'); }
var MAYBE_OLD_DAYS = 7;   // a week without an answer goes red
function _maybeIcon(j,size){
  var s=j.service;
  var key = s==='Bin Rental' ? 'binDrop' : s==='Junk Removal' ? 'junk' : s==='Junk Quote' ? 'junkQuote'
          : (s==='Furniture Pickup'||s==='Furniture Delivery') ? 'furniture' : 'landscaping';
  return iconTile(key,{size:size});
}
function _maybeSvcLine(j){
  return [j.service, j.service==='Bin Rental'?j.binSize:'', j.city].filter(Boolean).join(' · ');
}

// ── Booking form ──────────────────────────────────────────────────────────────
// A two-way switch by Save: Booked, or Waiting on customer (Jake, 2026-12-23: the old tick
// box "Maybe" did not say what it meant). The staff's word is "Waiting on customer"
// everywhere; the saved status is still 'Maybe'. The Save button says what will happen:
// "Save as waiting" while waiting is picked, and back to whatever it said before (Save Job
// / Update Job / Create Job) when it isn't. The note under the switch says what waiting does.
function syncMaybeForm(){
  var on=document.getElementById('f-maybe').checked;
  var b=document.getElementById('save-btn');
  if(on){ if(!b.dataset.normal) b.dataset.normal=b.textContent; b.textContent='Save as waiting'; }
  else if(b.dataset.normal){ b.textContent=b.dataset.normal; delete b.dataset.normal; }
  b.classList.toggle('mbf-save',on);
  document.getElementById('f-maybe-no').classList.toggle('on',!on);
  document.getElementById('f-maybe-yes').classList.toggle('on',on);
  document.getElementById('f-maybe-note').hidden=!on;
}
// The switch's two buttons.
function pickMaybeForm(on){
  document.getElementById('f-maybe').checked=on;
  syncMaybeForm();
}
// Called by newJob / openEdit right after they set the button's own words.
function setMaybeForm(on){
  document.getElementById('f-maybe').checked=!!on;
  delete document.getElementById('save-btn').dataset.normal;
  syncMaybeForm();
}

// ── Dashboard folder ──────────────────────────────────────────────────────────
async function renderMaybeJobs(){
  var r=await db.from('jobs').select('*').eq('status','Maybe').order('created_at',{ascending:true});
  if(r.error) throw new Error('Maybe jobs: could not load: '+r.error.message);
  var list=r.data.map(dbToJob);
  // Whole rows, so the pop-up and Edit have everything (a list-columns row would not).
  list.forEach(function(j){
    var i=jobs.findIndex(function(x){return x.id===j.id;});
    if(i>=0) jobs[i]=j; else jobs.push(j);
  });
  _maybeJobs=list;
  var n=list.length;
  document.getElementById('jb-maybe-seg').style.display=n?'':'none';
  document.getElementById('jb-maybe').textContent=n;
  document.getElementById('sec-maybe').style.display=n?'':'none';
  if(n){
    document.getElementById('mbf-tile').innerHTML=list.slice(0,9).map(function(j){
      return '<span class="mbf-mini">'+_maybeIcon(j,26)+'</span>';
    }).join('');
    document.getElementById('mbf-count').textContent=n+' waiting on a reply';
    var oldest=_maybeDays(list[0]);   // oldest first
    var o=document.getElementById('mbf-oldest');
    o.textContent=oldest ? 'oldest '+oldest+' day'+(oldest===1?'':'s') : 'all added today';
    o.classList.toggle('old',oldest>=MAYBE_OLD_DAYS);
  }
  if(document.getElementById('maybe-modal').classList.contains('open')){
    if(n) renderMaybeFolder(); else closeM('maybe-modal');
  }
}

// Opens like an iPhone folder: the panel grows out of whatever was clicked.
function openMaybeFolder(fromEl){
  renderMaybeFolder();
  openM('maybe-modal');
  var panel=document.getElementById('mbf-panel');
  var p=panel.getBoundingClientRect(), f=fromEl.getBoundingClientRect();
  panel.style.transformOrigin=(f.left+f.width/2-p.left)+'px '+(f.top+f.height/2-p.top)+'px';
}

function renderMaybeFolder(){
  var list=_maybeJobs;
  document.getElementById('mbf-title-sub').textContent=list.length+' job'+(list.length===1?'':'s')+' waiting on the customer · nothing here is booked';
  document.getElementById('mbf-panel').innerHTML=list.map(function(j){
    var days=_maybeDays(j);
    var who=j.name||j.businessName||j.id;
    return '<div class="mbf-job" onclick="closeM(\'maybe-modal\');openDetail(\''+j.id+'\')" title="Open job '+j.id+'">'
      +'<div class="mbf-job-top">'+_maybeIcon(j,40)
        +'<div style="min-width:0"><div class="mbf-job-name">'+escHtml(who)+'</div>'
        +'<div class="mbf-job-svc">'+escHtml(_maybeSvcLine(j))+'</div></div></div>'
      +'<div class="mbf-job-mid"><span>'+(j.wantedDate?'Wants <b>'+_maybeDay(j.wantedDate)+'</b>':'No date yet')+'</span>'
        +'<span class="mbf-wait'+(days>=MAYBE_OLD_DAYS?' old':'')+'">'+_maybeWait(days)+'</span></div>'
      +'<div class="mbf-job-btns">'
        +(j.phone?'<a class="mbf-btn" href="tel:'+escHtml(j.phone.replace(/[^0-9+]/g,''))+'" onclick="event.stopPropagation()">'+escHtml(j.phone)+'</a>':'')
        +'<button type="button" class="mbf-btn mbf-yes" onclick="event.stopPropagation();closeM(\'maybe-modal\');maybeSaidYes(\''+j.id+'\')">Yes, book it</button>'
        +'<button type="button" class="mbf-btn" onclick="event.stopPropagation();closeM(\'maybe-modal\');maybeSaidNo(\''+j.id+'\')">No</button>'
      +'</div>'
    +'</div>';
  }).join('');
}

// ── Job pop-up ────────────────────────────────────────────────────────────────
// Takes the place of the booking actions (email, confirm, drop, pickup...) in openDetail.
function maybeDetailActions(j){
  var days=_maybeDays(j);
  return '<div class="mbf-detail">'
    +'<div class="mbf-detail-bar">Waiting on customer · '+(j.wantedDate?'wants '+_maybeDay(j.wantedDate):'no date yet')+' · '+_maybeWait(days)+'</div>'
    +'<div class="mbf-detail-btns">'
      +'<button type="button" class="btn mbf-yes" onclick="maybeSaidYes(\''+j.id+'\')">Customer said yes</button>'
      +'<button type="button" class="btn btn-ghost" onclick="maybeSaidNo(\''+j.id+'\')">Customer said no</button>'
    +'</div>'
    +'<div class="mbf-detail-note">Not booked yet: we have their details but they haven\'t said yes. No emails or confirmations go out, it isn\'t on the schedule and it holds no bin.</div>'
  +'</div>'
  +'<div class="det-action-group"><div class="det-group-label">Actions</div><div class="det-btn-grid">'
    +'<button class="btn btn-primary det-full" onclick="openEdit(\''+j.id+'\')" style="padding:14px 20px;font-size:15px;justify-content:center">'+lineIcon('edit',14)+' Edit Job</button>'
  +'</div></div>';
}

// ── "Customer said yes" ───────────────────────────────────────────────────────
// Asks for the day, filled in with the one they wanted, and books it: status and dates in
// ONE update, so the job is never live without a date (the postponed-job lesson).
function maybeSaidYes(id){
  if(!mGuard()) return;
  var j=jobs.find(function(x){return x.id===id;});
  if(!j) throw new Error('maybeSaidYes: job '+id+' is not loaded');
  _maybeYesId=id;
  var isBin=j.service==='Bin Rental';
  var askPickup=isBin && !j.binWillCall && !j.binLiveLoad;
  var input=function(fid,label,val,extra){
    return '<div style="margin-bottom:12px"><label style="display:block;font-size:12px;font-weight:700;color:var(--text);margin-bottom:5px">'+label+' <span style="color:var(--bad)">*</span></label>'
      +'<input type="date" id="'+fid+'" value="'+(val||'')+'"'+(extra||'')
      +' style="width:100%;padding:9px 11px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);font-family:inherit;font-size:14px"></div>';
  };
  var drop=j.wantedDate||'';
  document.getElementById('maybe-yes-body').innerHTML='<div style="padding:2px 0 4px">'
    +'<div style="font-size:13px;color:var(--muted);line-height:1.6;margin-bottom:16px">'+escHtml(j.id+' · '+(j.name||''))+'<br>'
      +(j.wantedDate?'Filled in with the day they asked for. Change it if they want another day.':'Pick the day it goes on the schedule.')+'</div>'
    +input('maybe-yes-date', isBin?'Drop-off date':'Job date', drop, askPickup?' oninput="_maybeYesPickupFromDrop()"':'')
    +(askPickup ? input('maybe-yes-pickup','Pickup date', drop?_maybePickupFor(j,drop):'')
      : isBin ? '<div style="font-size:12px;color:var(--muted);margin:-4px 0 12px">'+(j.binLiveLoad?'Live load: picked up the same visit.':'Will call: no pickup date, the customer calls when it\'s ready.')+'</div>' : '')
    +'<div id="maybe-yes-err" style="display:none;font-size:13px;color:var(--bad);font-weight:600;margin-bottom:10px"></div>'
    +'<div style="display:flex;gap:8px;margin-top:6px">'
      +'<button class="btn btn-ghost" onclick="closeM(\'maybe-yes-modal\')" style="flex:1">Keep waiting</button>'
      +'<button class="btn btn-primary" id="maybe-yes-go" onclick="confirmMaybeYes()" style="flex:2">Book it</button>'
    +'</div></div>';
  openM('maybe-yes-modal');
}
function _maybePickupFor(j,drop){
  var days=binDurationDays(j.binDuration);
  return days ? _binPickupAfter(drop,days) : '';
}
function _maybeYesPickupFromDrop(){
  var j=jobs.find(function(x){return x.id===_maybeYesId;});
  var d=document.getElementById('maybe-yes-date').value;
  if(d) document.getElementById('maybe-yes-pickup').value=_maybePickupFor(j,d);
}

async function confirmMaybeYes(){
  var j=jobs.find(function(x){return x.id===_maybeYesId;});
  if(!j) throw new Error('confirmMaybeYes: job '+_maybeYesId+' is not loaded');
  var isBin=j.service==='Bin Rental', isFurn=j.service==='Furniture Pickup'||j.service==='Furniture Delivery';
  var err=document.getElementById('maybe-yes-err');
  var fail=function(msg){ err.textContent=msg; err.style.display='block'; };
  var d=document.getElementById('maybe-yes-date').value;
  if(!d) return fail('Pick a date first.');
  var pickEl=document.getElementById('maybe-yes-pickup');
  var pick = !isBin ? '' : j.binLiveLoad ? d : pickEl ? pickEl.value : '';
  if(pickEl && !pick) return fail('Pick a pickup date too.');
  if(pick && pick<d) return fail('Pickup can\'t be before the drop-off.');
  err.style.display='none';

  // The same warnings a new booking gets, now that it will take a truck and a bin.
  if(!(await closedDayOk(closedDayLegs(j.service, {drop:d, pick:pick, day:d})))) return;
  var avail=checkVehicleAvailability(j.service,d);
  if(!avail.ok && !confirm(avail.msg)) return;
  if(isBin && j.binSize){
    var bw=checkBinWindow(j.binSize,d,pick,j.id);
    if(bw.total>0 && !bw.ok && !(await showBinAvailWarning(j.binSize,bw.date))) return;
  }

  var patch={status:'', date:d, wanted_date:null};
  if(isBin){ patch.bin_dropoff=d; patch.bin_pickup=pick||null; }
  else if(isFurn) patch.fb_date=d;
  else patch.junk_date=d;
  var btn=document.getElementById('maybe-yes-go');
  btn.disabled=true; btn.textContent='Booking…';
  var r=await db.from('jobs').update(patch).eq('job_id',j.id);
  if(r.error){
    fail('Could not book it: '+r.error.message+' — it is still waiting on the customer.');
    btn.disabled=false; btn.textContent='Book it';
    return;
  }
  j.status=''; j.date=d; j.wantedDate='';
  if(isBin){ j.binDropoff=d; j.binPickup=pick||''; }
  else if(isFurn) j.fbDate=d;
  else j.junkDate=d;
  closeM('maybe-yes-modal');
  closeM('detail-modal');
  refresh();
  renderMaybeJobs();
  toast('Booked for '+_maybeDay(d)+'. Send the confirmation email from the job.');
  openDetail(j.id);
}

// ── "Customer said no" ────────────────────────────────────────────────────────
async function maybeSaidNo(id){
  if(!mGuard()) return;
  var j=jobs.find(function(x){return x.id===id;});
  if(!j) throw new Error('maybeSaidNo: job '+id+' is not loaded');
  var go=await askBigAction({
    title:'Customer said no?',
    line:'Job '+j.id+' moves to Cancelled, like any cancelled job. Nothing was booked, so nothing else changes.',
    yes:'Yes, cancel it',
    no:'Keep waiting'
  });
  if(!go) return;
  var r=await patchJob(id,{status:'Cancelled'});
  if(r.error) return;   // patchJob says what went wrong
  j.status='Cancelled';
  toast('Cancelled — the customer said no.');
  closeM('detail-modal');
  refresh();
  renderMaybeJobs();
}

// ── DAMAGE REPORTS ─────────────────────────────────────────
// Standalone module. Depends on app.js globals: db, toast, crewMembers, jobs,
// binItems, vehicles, _uploadPhotoToCloudinary, _cloudinaryConfigured,
// _cloudinaryDeliveryUrl, closeM, todayStr, fd, fm, currentUser.
// Called by render('damage'). A bug here only affects this page.

var damageReports = [];
var _damageLoaded = false;
var _damagePhotos = [];
var _damageEditId = null;
var _damageFilter = 'all';
var _damageQuery = '';
var _dmgBinBid = '';

function _dEsc(s){ return (s == null ? '' : (''+s)).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
function _damageVehicles(){ return (typeof vehicles !== 'undefined' && vehicles) ? vehicles : (typeof dashVehicles !== 'undefined' && dashVehicles ? dashVehicles : []); }

async function loadDamageReports(){
  var r = await db.from('damage_reports').select('*').order('created_at',{ascending:false});
  if(r.error){ console.error('damage load error', r.error); return; }
  damageReports = r.data || [];
  _damageLoaded = true;
}

async function renderDamageReports(){
  var host = document.getElementById('damage-list');
  if(!host) return;
  if(!_damageLoaded){ host.innerHTML = '<div style="text-align:center;padding:40px;color:var(--muted)">Loading…</div>'; await loadDamageReports(); }
  var open = damageReports.filter(function(d){ return d.status !== 'resolved'; }).length;
  var resolved = damageReports.filter(function(d){ return d.status === 'resolved'; }).length;
  var sub = document.getElementById('damage-sub');
  if(sub) sub.textContent = damageReports.length + ' report' + (damageReports.length===1?'':'s') + ' · ' + open + ' open · ' + resolved + ' resolved';
  var fc = document.getElementById('damage-filters');
  if(fc){
    var defs = [{k:'all',l:'All',n:damageReports.length},{k:'open',l:'Open',n:open},{k:'resolved',l:'Resolved',n:resolved}];
    fc.innerHTML = defs.map(function(d){
      var on = _damageFilter===d.k;
      return '<button class="filter-chip'+(on?' active':'')+'" onclick="damageSetFilter(\''+d.k+'\')">'+d.l+' ('+d.n+')</button>';
    }).join('');
  }
  var q = _damageQuery.toLowerCase();
  var list = damageReports.filter(function(d){
    if(_damageFilter==='open' && d.status==='resolved') return false;
    if(_damageFilter==='resolved' && d.status!=='resolved') return false;
    if(!q) return true;
    return ((d.customer_name||'')+' '+(d.what_damaged||'')+' '+(d.description||'')+' '+(d.job_id||'')+' '+(d.crew_name||'')+' '+(d.address||'')).toLowerCase().indexOf(q)>=0;
  });
  if(!list.length){
    host.innerHTML = '<div style="text-align:center;padding:50px 20px;color:var(--muted)"><div style="font-size:40px;margin-bottom:10px">✅</div><div style="font-size:15px">'+(damageReports.length?'No reports match your filter.':'No damage reports yet. Click “+ New Damage Report” to log one.')+'</div></div>';
    return;
  }
  host.innerHTML = list.map(damageCardHtml).join('');
}

function damageCardHtml(d){
  var photos = d.photos || [];
  var thumb = photos.length
    ? '<img src="'+_cloudinaryDeliveryUrl(photos[0],{width:200})+'" alt="" style="width:74px;height:74px;object-fit:cover;border-radius:10px;flex-shrink:0">'
    : '<div style="width:74px;height:74px;border-radius:10px;background:var(--surface2);display:flex;align-items:center;justify-content:center;font-size:26px;flex-shrink:0">⚠️</div>';
  var statusBadge = d.status==='resolved'
    ? '<span style="font-size:11px;font-weight:700;background:rgba(34,197,94,.13);color:var(--accent);border-radius:6px;padding:2px 9px">✓ Resolved</span>'
    : '<span style="font-size:11px;font-weight:700;background:rgba(220,38,38,.12);color:var(--bad);border-radius:6px;padding:2px 9px">● Open</span>';
  var morePhotos = photos.length>1 ? '<span style="font-size:10px;color:var(--muted)">+'+(photos.length-1)+' photo'+(photos.length-1>1?'s':'')+'</span>' : '';
  var costStr = (d.cost!=null && d.cost!=='') ? fm(d.cost) : '';
  return '<div class="chart-card" style="padding:14px 16px;margin-bottom:12px;display:flex;gap:14px;align-items:flex-start;cursor:pointer" onclick="openDamageDetail(\''+d.id+'\')">'
    + thumb
    + '<div style="flex:1;min-width:0">'
      + '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">'
        + '<span style="font-weight:700;font-size:15px;color:var(--text)">'+_dEsc(d.what_damaged||'Damage')+'</span>'
        + statusBadge + morePhotos
      + '</div>'
      + (d.description?'<div style="font-size:12.5px;color:var(--text-secondary);line-height:1.45;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical">'+_dEsc(d.description)+'</div>':'')
      + '<div style="font-size:11px;color:var(--muted);margin-top:6px;display:flex;gap:12px;flex-wrap:wrap">'
        + (d.job_id?'<span>🧾 Job '+_dEsc(d.job_id)+'</span>':'')
        + (d.customer_name?'<span>👤 '+_dEsc(d.customer_name)+'</span>':'')
        + (d.crew_name?'<span>🧑‍🔧 '+_dEsc(d.crew_name)+'</span>':'')
        + (d.incident_date?'<span>📅 '+fd(d.incident_date)+'</span>':'')
        + (costStr?'<span>💰 '+costStr+'</span>':'')
      + '</div>'
    + '</div>'
  + '</div>';
}

function damageSetFilter(f){ _damageFilter=f; renderDamageReports(); }
function damageSearch(v){ _damageQuery=v; renderDamageReports(); }

// ── Job link search (in-memory recent jobs) ──
function damageJobSearch(v){
  var q=(v||'').toLowerCase().trim();
  var box=document.getElementById('dmg-job-results');
  if(!box) return;
  if(q.length<2){ box.style.display='none'; box.innerHTML=''; return; }
  var matches = (typeof jobs!=='undefined'?jobs:[]).filter(function(j){
    return ((j.id||'')+' '+(j.name||'')+' '+(j.address||'')).toLowerCase().indexOf(q)>=0;
  }).slice(0,8);
  if(!matches.length){ box.style.display='none'; box.innerHTML=''; return; }
  box.innerHTML = matches.map(function(j){
    return '<div style="padding:8px 10px;cursor:pointer;border-bottom:1px solid var(--border);font-size:13px" onmousedown="damagePickJob(\''+_dEsc(j.id)+'\')"><strong>'+_dEsc(j.id)+'</strong> · '+_dEsc(j.name||'')+(j.address?' <span style="color:var(--muted)">'+_dEsc(j.address)+'</span>':'')+'</div>';
  }).join('');
  box.style.display='block';
}
function damagePickJob(jobId){
  var j=(typeof jobs!=='undefined'?jobs:[]).find(function(x){return x.id===jobId;});
  document.getElementById('dmg-job').value=jobId;
  if(j){
    document.getElementById('dmg-customer').value=(j.names&&j.names.length?j.names.join(', '):(j.name||''));
    document.getElementById('dmg-address').value=(j.address||'')+(j.city?', '+j.city:'');
    if(j.binBid){ _dmgBinBid=j.binBid; renderDamageBinPicker(_dmgBinBid); }
  }
  var box=document.getElementById('dmg-job-results'); if(box){ box.style.display='none'; box.innerHTML=''; }
}

function _damagePopulateSelects(){
  var crew=document.getElementById('dmg-crew');
  if(crew) crew.innerHTML='<option value="">— Select crew member —</option>'+(crewMembers||[]).map(function(c){return '<option value="'+c.id+'">'+_dEsc(c.name)+'</option>';}).join('');
  var veh=document.getElementById('dmg-vehicle');
  if(veh) veh.innerHTML='<option value="">— None —</option>'+_damageVehicles().map(function(v){return '<option value="'+v.vid+'">'+_dEsc(v.name||v.vid)+'</option>';}).join('');
}

// Clickable bin grid, styled to match the bin-rental picker (renderBinPicker).
// Optional: a "None" card clears the selection. All bins are selectable since
// damage can apply to a bin currently out on a job.
function renderDamageBinPicker(selectedBid){
  var grid=document.getElementById('dmg-bin-grid');
  if(!grid) return;
  var sizeColors={'4 yard':'#4ade80','7 yard':'#f0932b','14 yard':'#f0932b','20 yard':'#e76f7e'};
  var bins=[].concat(binItems||[]).sort(function(a,b){return (a.num||'').localeCompare(b.num||'');});
  var noneSel=!selectedBid;
  var html='<div onclick="selectDamageBin(\'\')" style="border-radius:10px;padding:10px 6px;text-align:center;cursor:pointer;border:2px solid '+(noneSel?'var(--accent)':'rgba(255,255,255,.1)')+';background:'+(noneSel?'rgba(34,197,94,.12)':'var(--surface)')+'">'
    +'<div style="font-size:18px;margin-bottom:4px">—</div><div style="font-size:13px;font-weight:700;color:var(--text)">None</div><div style="font-size:10px;color:var(--muted);margin-top:2px">no bin</div></div>';
  html+=bins.map(function(b){
    var isSel=b.bid===selectedBid;
    var col=sizeColors[b.size]||'#22c55e';
    var isOut=b.status==='out';
    var style='border-radius:10px;padding:10px 6px;text-align:center;cursor:pointer;border:2px solid '+(isSel?col:'rgba(255,255,255,.1)')+';background:'+(isSel?'rgba(34,197,94,.12)':'var(--surface)');
    return '<div style="'+style+'" onclick="selectDamageBin(\''+b.bid+'\')">'
      +'<div style="font-size:18px;margin-bottom:4px">'+(b.color==='green'?'🟢':'⚫')+(b.show_bin?' ⭐':'')+'</div>'
      +'<div style="font-size:13px;font-weight:700;color:var(--text)">'+_dEsc(b.num||b.bid)+'</div>'
      +'<div style="font-size:10px;color:'+col+';margin-top:2px">'+_dEsc(b.size||'')+'</div>'
      +'<div style="font-size:10px;color:'+(isOut?'var(--bad)':'var(--accent)')+';margin-top:2px">'+(isOut?'Out':'In Yard')+'</div>'
      +'</div>';
  }).join('');
  grid.innerHTML=html;
  var sel=document.getElementById('dmg-bin-selected');
  if(sel){
    var b=(binItems||[]).find(function(x){return x.bid===selectedBid;});
    if(b){ sel.style.display='block'; sel.innerHTML='✅ Selected: <strong>Bin '+_dEsc(b.num||b.bid)+'</strong>'+(b.size?' · '+_dEsc(b.size):''); }
    else { sel.style.display='none'; sel.innerHTML=''; }
  }
}
function selectDamageBin(bid){ _dmgBinBid=bid||''; renderDamageBinPicker(_dmgBinBid); }

function _damageResetForm(){
  ['dmg-job','dmg-customer','dmg-address','dmg-what','dmg-desc','dmg-cost'].forEach(function(id){ var e=document.getElementById(id); if(e) e.value=''; });
  var box=document.getElementById('dmg-job-results'); if(box){ box.style.display='none'; box.innerHTML=''; }
  _dmgBinBid='';
}

function openDamageReport(jobId){
  _damageEditId=null; _damagePhotos=[];
  _damageResetForm(); _damagePopulateSelects();
  document.getElementById('dmg-title').textContent='Report Damage';
  var del=document.getElementById('dmg-del-btn'); if(del) del.style.display='none';
  document.getElementById('dmg-date').value=todayStr();
  document.getElementById('dmg-status').value='open';
  document.getElementById('dmg-crew').value='';
  document.getElementById('dmg-vehicle').value='';
  if(jobId){
    document.getElementById('dmg-job').value=jobId;
    var j=(typeof jobs!=='undefined'?jobs:[]).find(function(x){return x.id===jobId;});
    if(j){
      document.getElementById('dmg-customer').value=(j.names&&j.names.length?j.names.join(', '):(j.name||''));
      document.getElementById('dmg-address').value=(j.address||'')+(j.city?', '+j.city:'');
      _dmgBinBid=j.binBid||'';
    }
  }
  renderDamageBinPicker(_dmgBinBid);
  _renderDamagePhotos();
  document.getElementById('damage-modal').classList.add('open');
}

function openDamageEdit(id){
  var d=damageReports.find(function(x){return x.id===id;});
  if(!d) return;
  _damageEditId=id; _damagePhotos=(d.photos||[]).slice();
  _damageResetForm(); _damagePopulateSelects();
  document.getElementById('dmg-title').textContent='Edit Damage Report';
  var del=document.getElementById('dmg-del-btn'); if(del) del.style.display='';
  document.getElementById('dmg-job').value=d.job_id||'';
  document.getElementById('dmg-customer').value=d.customer_name||'';
  document.getElementById('dmg-address').value=d.address||'';
  document.getElementById('dmg-what').value=d.what_damaged||'';
  document.getElementById('dmg-desc').value=d.description||'';
  // Someone who has left (or come off junk) is not in the list, and a select with no
  // matching option reads back blank, so saving wiped who it was. Add them for this report.
  var crewSel=document.getElementById('dmg-crew');
  if(d.crew_member_id && !(crewMembers||[]).some(function(c){return c.id===d.crew_member_id;}))
    crewSel.add(new Option(d.crew_name||'(no longer on the team)', d.crew_member_id));
  crewSel.value=d.crew_member_id||'';
  document.getElementById('dmg-date').value=d.incident_date||'';
  document.getElementById('dmg-cost').value=(d.cost!=null?d.cost:'');
  document.getElementById('dmg-status').value=d.status||'open';
  _dmgBinBid=d.bin_bid||'';
  renderDamageBinPicker(_dmgBinBid);
  var vehSel=document.getElementById('dmg-vehicle');
  if(d.vehicle_vid && !_damageVehicles().some(function(v){return v.vid===d.vehicle_vid;}))
    vehSel.add(new Option(d.vehicle_vid, d.vehicle_vid));
  vehSel.value=d.vehicle_vid||'';
  _renderDamagePhotos();
  document.getElementById('damage-modal').classList.add('open');
}
function openDamageDetail(id){ openDamageEdit(id); }

async function damageAddPhotos(inp){
  if(!inp.files || !inp.files.length) return;
  if(!_cloudinaryConfigured()){ toast('Photo upload not configured — add Cloudinary settings in app.js','error'); inp.value=''; return; }
  var grid=document.getElementById('dmg-photos-grid');
  var files=[].slice.call(inp.files); inp.value='';
  for(var i=0;i<files.length;i++){
    var ph=document.createElement('div'); ph.className='photo-thumb photo-thumb-uploading'; ph.textContent='Uploading…';
    if(grid) grid.appendChild(ph);
    try{ var url=await _uploadPhotoToCloudinary(files[i]); _damagePhotos.push(url); ph.remove(); _renderDamagePhotos(); }
    catch(err){ console.error('damage photo upload failed', err); ph.textContent='❌ Failed'; (function(p){ setTimeout(function(){ p.remove(); }, 2500); })(ph); toast('Photo upload failed: '+err.message,'error'); }
  }
}
function _renderDamagePhotos(){
  var grid=document.getElementById('dmg-photos-grid'); if(!grid) return;
  grid.innerHTML=_damagePhotos.map(function(url,i){
    return '<div class="photo-thumb"><img src="'+_cloudinaryDeliveryUrl(url,{width:200})+'" alt="" loading="lazy"><button type="button" class="photo-thumb-remove" onclick="_removeDamagePhoto('+i+')" title="Remove">×</button></div>';
  }).join('');
}
function _removeDamagePhoto(i){ _damagePhotos.splice(i,1); _renderDamagePhotos(); }

async function saveDamageReport(){
  var what=(document.getElementById('dmg-what').value||'').trim();
  if(!what){ toast('Please enter what was damaged.','error'); return; }
  var crewId=document.getElementById('dmg-crew').value||null;
  var crewSelS=document.getElementById('dmg-crew');
  var crewName=crewId ? crewSelS.options[crewSelS.selectedIndex].text : null;
  var costRaw=document.getElementById('dmg-cost').value;
  var rec={
    job_id: (document.getElementById('dmg-job').value||'').trim() || null,
    customer_name: (document.getElementById('dmg-customer').value||'').trim() || null,
    address: (document.getElementById('dmg-address').value||'').trim() || null,
    what_damaged: what,
    description: (document.getElementById('dmg-desc').value||'').trim() || null,
    crew_member_id: crewId,
    crew_name: crewName,
    incident_date: document.getElementById('dmg-date').value || null,
    cost: (costRaw===''||costRaw==null) ? null : parseFloat(costRaw),
    status: document.getElementById('dmg-status').value || 'open',
    bin_bid: _dmgBinBid || null,
    vehicle_vid: document.getElementById('dmg-vehicle').value || null,
    photos: _damagePhotos.slice()
  };
  var btn=document.getElementById('dmg-save-btn'); if(btn){ btn.disabled=true; btn.textContent='Saving…'; }
  var r;
  if(_damageEditId){
    r=await db.from('damage_reports').update(rec).eq('id', _damageEditId);
  } else {
    rec.created_by=(typeof currentUser!=='undefined' && currentUser && currentUser.displayName) ? currentUser.displayName : null;
    r=await db.from('damage_reports').insert(rec);
  }
  if(btn){ btn.disabled=false; btn.textContent='Save report'; }
  if(r.error){ toast('Save failed: '+r.error.message,'error'); return; }
  closeM('damage-modal');
  await loadDamageReports();
  renderDamageReports();
  toast(_damageEditId?'Damage report updated.':'Damage report saved.');
}

async function delDamageReport(){
  if(!_damageEditId) return;
  if(!confirm('Delete this damage report? This cannot be undone.')) return;
  var r=await db.from('damage_reports').delete().eq('id', _damageEditId);
  if(r.error){ toast('Delete failed: '+r.error.message,'error'); return; }
  closeM('damage-modal');
  await loadDamageReports();
  renderDamageReports();
  toast('Damage report deleted.');
}

// ── Report damage straight from a bin ──────────────────────────────────────
// Until now the only way to mark a bin damaged was the bin Edit form, which is
// admin-only on screen — so the people who actually find the dent had nowhere to
// put it. bin_items UPDATE is deliberately open to every signed-in user in the
// database, so this is too: it hangs off the bin ⋯ menu with no permission check.
//
// Saving does two things on purpose:
//   1. files a damage_reports row with bin_bid set — the paper trail, and
//   2. sets bin_items.damage = 'damage' so the "⚠ Damaged - still rents" chip
//      shows on the fleet immediately.
// It does NOT touch status or rotation. A damaged bin still rents (Jake 2026-07-31).
// Files the Damage Reports row for a bin. The sheet that asks for it, and the
// flag on the bin itself, live in app-bin-problem.js (Report a problem).
async function fileBinDamage(b, desc){
  // If the bin is out on a job right now, put the job on the report. Without this the
  // report lands with no customer and no address, and the search on the Damage Reports
  // page (which looks at customer/job/address) can never find it again.
  var job = (typeof binCurrentJob === 'function') ? binCurrentJob(b.bid) : null;
  var jobAddr = job ? [job.address, job.city].filter(function(x){ return x; }).join(', ') : '';
  var r = await db.from('damage_reports').insert({
    what_damaged: 'Bin ' + (b.num || b.bid),
    description: desc,
    bin_bid: b.bid,
    job_id: (job && job.id) ? job.id : null,
    customer_name: (job && job.name) ? job.name : null,
    address: jobAddr || null,
    incident_date: todayStr(),
    status: 'open',
    created_by: (typeof currentUser !== 'undefined' && currentUser && currentUser.displayName) ? currentUser.displayName : null,
    photos: []
  });
  if(!r.error) _damageLoaded = false;   // next visit to Damage Reports re-reads and shows this one
  return r;
}
window.fileBinDamage = fileBinDamage;

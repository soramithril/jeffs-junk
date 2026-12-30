/* The phone app's job screens (2026-12-20, Barb's ask through Jake):
   - a job opened from The Day, with everything the office pop-up shows;
   - Book a job: one big button per kind of job.
   Booking and every change go through the office's own form and pop-up in phone mode
   (app-phone-mode.js), so the phone never has its own copy of the booking rules.
   jeff.html owns the state and the taps; this file loads and draws. */
(function(){
  'use strict';

  // Where the office form and pop-up open for the phone (app-phone-mode.js reads these).
  function officeUrl(mode, id, act){
    return 'index.html?phone='+mode+'&id='+encodeURIComponent(id)+(act ? '&do='+act : '');
  }
  function bookUrl(svc){ return 'index.html?phone=book&svc='+encodeURIComponent(svc); }

  var KINDS = [
    ['Bin Rental','bin','Bin rental'], ['Junk Removal','junk','Junk removal'], ['Junk Quote','truck','Junk quote'],
    ['Furniture Pickup','couch','Furniture pickup'],    ['Material Delivery','dirt','Material delivery'], ['Extra Jobs','shingles','Extra job']
  ];

  // What is in a quote photo (Jake, 2026-12-30). jobs.photo_kinds maps a photo's URL to one
  // of these; not in it = not sorted. Also in app-quote-visit.js (QV_KINDS) and quotes.html.
  var PHOTO_KINDS = [['junk','Junk'], ['fb','Furniture Bank'], ['both','Both']];
  function sortPhotos(j){
    var kinds = j.photo_kinds || {}, all = j.photos || [];
    return PHOTO_KINDS.map(function(k){ return k[0]; }).concat(undefined).reduce(function(out, k){
      return out.concat(all.filter(function(u){ return kinds[u]===k; }));
    }, []);
  }
  function kindTag(j, u){
    var k = PHOTO_KINDS.filter(function(x){ return x[0]===(j.photo_kinds||{})[u]; })[0];
    return k ? '<i class="pktag '+k[0]+'">'+k[1]+'</i>' : '';
  }

  // The job, its bin, the drivers' names and the crew list, read the way the office pop-up reads them.
  async function load(db, id){
    var r = await db.from('jobs').select('*').eq('job_id', id).single();
    if(r.error) throw new Error('job '+id+': '+r.error.message);
    var j = r.data, out = { job:j, bin:null, crew:{} };
    var waits = [];
    if(j.bin_bid) waits.push(db.from('bin_items').select('num,size,color').eq('bid', j.bin_bid).maybeSingle().then(function(b){
      if(b.error) throw new Error('bin '+j.bin_bid+': '+b.error.message);
      out.bin = b.data;
    }));
    var ids = [j.dropoff_crew_id, j.pickup_crew_id].filter(Boolean);
    if(ids.length) waits.push(db.from('crew_members').select('id,name').in('id', ids).then(function(c){
      if(c.error) throw new Error('crew: '+c.error.message);
      c.data.forEach(function(x){ out.crew[x.id] = x.name; });
    }));
    await Promise.all(waits);
    return out;
  }
  async function loadHistory(db, id){
    var r = await db.from('job_changes').select('field_name,old_value,new_value,changed_at,changed_by').eq('job_id', id).order('changed_at', {ascending:false}).limit(200);
    if(r.error) throw new Error('history '+id+': '+r.error.message);
    return r.data;
  }

  function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function day(d){ return d ? new Date(d+'T12:00:00').toLocaleDateString('en-US',{weekday:'short', month:'short', day:'numeric'}) : ''; }
  function time(t){
    if(!t) return '';
    if(String(t)==='anytime') return 'Anytime';
    var m = String(t).match(/^(\d{1,2}):(\d{2})/); if(!m) return String(t);
    var h=+m[1]; return (h%12||12)+':'+m[2]+' '+(h>=12?'PM':'AM');
  }
  function stamp(iso){ return iso ? new Date(iso).toLocaleString('en-CA',{month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit'}) : ''; }
  function money(n){ return n==null || n==='' ? '' : '$'+Number(n).toLocaleString('en-CA',{minimumFractionDigits:2, maximumFractionDigits:2}); }
  function dur(min){ if(!min) return ''; var h=Math.floor(min/60), m=min%60; return (h?h+' h':'')+(h&&m?' ':'')+(m?m+' min':''); }
  function tel(p){ return String(p||'').replace(/[^0-9+]/g,''); }
  function maps(addr){ return 'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(addr); }

  function kv(k, v){ return v ? '<div class="jvkv"><span>'+k+'</span><b>'+v+'</b></div>' : ''; }
  function sec(title, body, cls){ return body ? '<div class="jvlbl">'+title+'</div><div class="jvcard'+(cls?' '+cls:'')+'">'+body+'</div>' : ''; }
  function nobody(){ return '<i>Not assigned</i>'; }

  function phonesOf(j){
    if(j.phones && j.phones.length) return j.phones.filter(function(p){ return p && p.num; });
    return j.phone ? [{ num:j.phone }] : [];
  }
  function guyOf(j){
    if(j.service==='Bin Rental') return 'bin';
    if(/furniture/i.test(j.service||'')) return 'couch';
    if(/material/i.test(j.service||'')) return 'dirt';
    if(/extra/i.test(j.service||'')) return 'shingles';
    if(/quote/i.test(j.service||'')) return 'truck';
    return 'junk';
  }
  function binLabel(j, bin){
    if(!bin) return esc(j.bin_size || '');
    return esc([bin.num, bin.size, bin.color==='green'?'Green':bin.color==='black'?'Black':''].filter(Boolean).join(' · '));
  }
  // Item lines as the office shows them. Furniture Bank counts are stored as a tally the
  // office turns into names with its own list, so the phone points there instead.
  function itemLines(items){
    if(!items) return [];
    if(String(items).charAt(0)==='{') return null;
    return String(items).split(/\r?\n/).map(function(s){ return s.trim(); }).filter(Boolean);
  }

  // ---------- a job ----------
  function viewHTML(v, guy){
    if(v.err) return '<div class="in qv jv"><div class="jvtop"><span class="jvback pa" data-act="jvClose">‹</span></div>'+
      '<div class="jvempty"><b>Couldn\'t open this job</b>'+esc(v.err)+'<div class="o pa" data-act="jvRetry">Try again</div></div></div>';
    if(!v.data) return '<div class="in qv jv"><div class="jvtop"><span class="jvback pa" data-act="jvClose">‹</span></div><div class="jvempty"><div class="jspin" style="margin:0 auto 12px"></div>Opening the job…</div></div>';
    var j = v.data.job, bin = v.data.bin, crew = v.data.crew;
    var isBin = j.service==='Bin Rental', isFb = /furniture/i.test(j.service||''), isMat = j.service==='Material Delivery', isExtra = j.service==='Extra Jobs';
    var phones = phonesOf(j), emails = (j.emails||[]).filter(Boolean);
    var addr = [j.address, j.city].filter(Boolean).join(', ');

    var chips = [];
    if(j.status==='Cancelled') chips.push('<span class="r">Cancelled</span>');
    if(j.status==='Postponed') chips.push('<span class="w">Postponed</span>');
    if(j.status==='Maybe') chips.push('<span class="w">Waiting on customer</span>');
    if(j.email_sent || j.email_confirmed) chips.push('<span>✓ Email sent</span>');
    else if(!isExtra) chips.push('<span class="w">Email not sent</span>');
    if(j.confirmed) chips.push('<span>✓ '+(j.service==='Furniture Delivery'?'Drop-off':'Pickup')+' confirmed</span>');
    if(isBin) chips.push(j.bin_instatus==='dropped' ? '<span>✓ Dropped off</span>' : j.bin_instatus==='pickedup' ? '<span>✓ Picked up</span>' : '<span class="w">Not dropped yet</span>');
    if(j.bin_will_call) chips.push('<span class="w">Waiting on call</span>');
    if(j.bin_live_load) chips.push('<span class="w">Live load</span>');
    if(isExtra && j.completed) chips.push('<span>✓ Completed</span>');

    var p0 = phones[0] ? tel(phones[0].num) : '';
    var qa = function(href, label, icon, blank){
      return href ? '<a class="pa" href="'+esc(href)+'"'+(blank?' target="_blank" rel="noopener"':'')+'>'+icon+label+'</a>' : '<a class="off">'+icon+label+'</a>';
    };
    var IC = {
      call:'<svg viewBox="0 0 24 24"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.9.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>',
      text:'<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-11.8 7L4 20l1.1-4.6A8 8 0 1 1 21 12z"/></svg>',
      pin:'<svg viewBox="0 0 24 24"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
      mail:'<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>'
    };
    var head = '<div class="jvband"><span class="jvback pa" data-act="jvClose">‹</span>'+
      '<div class="jvguy">'+guy(guyOf(j), isBin ? (j.bin_instatus==='dropped'?'↑':'↓') : '', 'l')+'</div>'+
      '<h2>'+esc(j.name || j.business_name || j.job_name || 'Job')+'</h2>'+
      '<small>'+esc([j.service, isBin ? j.bin_size : '', j.city].filter(Boolean).join(' · '))+'</small>'+
      '<div class="jvchips">'+chips.join('')+'</div>'+
      '<div class="jvqa">'+qa(p0 ? 'tel:'+p0 : '', 'Call', IC.call)+qa(p0 ? 'sms:'+p0 : '', 'Text', IC.text)+
        qa(addr ? maps(addr) : '', 'Directions', IC.pin, true)+qa(emails[0] ? 'mailto:'+emails[0] : '', 'Email', IC.mail)+'</div></div>';

    var names = (j.names && j.names.length) ? j.names.join(', ') : j.name;
    var customer = kv((j.names||[]).length>1?'Names':'Name', esc(names))+kv('Business', esc(j.business_name))+
      phones.map(function(p, i){ return kv(i ? '' : (phones.length>1?'Phones':'Phone'), '<a href="tel:'+esc(tel(p.num))+'">'+esc(p.num)+(p.ext?' ext. '+esc(p.ext):'')+'</a>'+(p.type?' <i>('+esc(p.type)+')</i>':'')); }).join('')+
      emails.map(function(e, i){ return kv(i ? '' : 'Email', '<a href="mailto:'+esc(e)+'">'+esc(e)+'</a>'); }).join('')+
      kv('Address', addr ? '<a href="'+esc(maps(addr))+'" target="_blank" rel="noopener">'+esc(addr)+'</a>' : '')+
      kv('Heard about us', esc(j.referral));

    var extra = isExtra ? kv('Job', esc(j.job_name))+kv('PO #', esc(j.po_number))+kv('People needed', j.crew_size ? esc(j.crew_size) : '')+
      (j.tasks ? '<div class="jvlist">'+String(j.tasks).split(/\r?\n/).filter(function(s){ return s.trim(); }).map(function(t){ return '<div>☐ '+esc(t.trim())+'</div>'; }).join('')+'</div>' : '') : '';

    var when = '';
    if(isFb) when = kv(j.service==='Furniture Delivery'?'Delivery':'Pickup', esc(day(j.fb_date)) || '—')+kv('Time', esc(time(j.fb_time)))+kv('Takes about', esc(dur(j.est_duration_min)));
    else if(!isBin) when = kv(j.service==='Junk Quote'?'Quote visit':isMat?'Delivery':'Job day', j.junk_date ? esc(day(j.junk_date)) : (isExtra ? '<i>No date yet</i>' : '—'))+
      kv('Time', esc(time(j.junk_time)))+
      kv('Quoted', esc(money(j.service==='Junk Quote' ? j.price : j.quoted_amount)))+
      (j.service!=='Junk Quote' ? kv('Final price', esc(money(j.price))) : '')+
      (isMat ? '' : kv('Takes about', esc(dur(j.est_duration_min))))+
      (isMat ? kv('Driver', crew[j.dropoff_crew_id] ? esc(crew[j.dropoff_crew_id]) : nobody()) : '');
    if(j.recurring && !isBin) when += kv('Repeats', esc({weekly:'Every week', biweekly:'Every 2 weeks', '3weeks':'Every 3 weeks', monthly:'Every month'}[j.recur_interval] || j.recur_interval));
    var material = isMat ? kv('What', esc([j.material_qty, j.material_product].filter(Boolean).join(' '))) + kv('Dump it at', esc(j.dump_spot)) + kv('Who pays CARR', j.material_paid_by==='us' ? 'We do, in our fee' : j.material_paid_by==='customer' ? 'The customer' : '') : '';

    var binBody = isBin ? kv('Bin', binLabel(j, bin))+kv('How long', esc(j.bin_duration))+
      kv('Drop-off', esc(day(j.bin_dropoff))+(j.bin_dropoff_time?' · '+esc(time(j.bin_dropoff_time)):''))+
      kv('Pickup', j.bin_pickup ? esc(day(j.bin_pickup))+(j.bin_pickup_time?' · '+esc(time(j.bin_pickup_time)):'') : (j.bin_will_call?'<i>Waiting on their call</i>':'<i>Not set</i>'))+
      kv('Driveway side', esc(j.bin_side))+kv('Material', esc(j.material_type))+kv('Swap outs', j.swap_count ? esc(j.swap_count) : '')+
      kv('Dropped by', crew[j.dropoff_crew_id] ? esc(crew[j.dropoff_crew_id]) : nobody())+
      kv('Picked up by', crew[j.pickup_crew_id] ? esc(crew[j.pickup_crew_id]) : nobody()) : '';

    var lines = itemLines(j.items), items = '';
    if(lines===null) items = '<p>The furniture list is on the office view (Everything else, below).</p>';
    else if(lines.length) items = '<div class="jvlist">'+lines.map(function(s){ return '<div>• '+esc(s)+'</div>'; }).join('')+'</div>';

    var photos = (j.photos||[]).length ? '<div class="jvph">'+sortPhotos(j).map(function(u){ return '<a href="'+esc(u)+'" target="_blank" rel="noopener" style="background-image:url(\''+esc(String(u).replace('/upload/','/upload/w_240,c_fill/'))+'\')">'+kindTag(j, u)+'</a>'; }).join('')+'</div>' : '';
    var pay = kv('Method', esc(j.pay_method))+(j.pay_method==='E-Transfer' && j.bin_instatus==='pickedup' ? kv('Refund', j.etransfer_refund_sent ? 'Sent' : '<i>Not sent yet</i>') : '');
    var who = kv('Booked by', j.created_by ? esc(j.created_by)+'<i> · '+esc(stamp(j.created_at))+'</i>' : '')+
      kv('Last changed', j.edited_by ? esc(j.edited_by)+'<i> · '+esc(stamp(j.updated_at))+'</i>' : '')+
      (j.created_by ? '' : kv('Booked on', esc(day(j.date))));
    var hist = v.hist ? (v.hist.length ? v.hist.map(function(c){
        return '<div class="jvh"><i>'+esc(stamp(c.changed_at))+' · '+esc(String(c.changed_by||'system').split('@')[0])+'</i><b>'+esc(c.field_name)+'</b>'+
          (/^(Items|Furniture Items|Photos)$/.test(c.field_name) ? '' : '<span>'+esc(c.old_value==null?'—':c.old_value)+' → '+esc(c.new_value==null?'—':c.new_value)+'</span>')+'</div>';
      }).join('') : '<p>No changes yet.</p>')
      : '<div class="jvmore pa" data-act="jvHist">'+(v.histLoading ? 'Loading…' : 'Show every change ›')+'</div>';

    var id = esc(j.job_id), a = function(label, mode, act, go){ return '<a class="pa'+(go?' go':'')+'" href="'+esc(officeUrl(mode, j.job_id, act))+'">'+label+'</a>'; };
    var acts = a('Edit job', 'edit', '', true);
    if(isBin && j.status!=='Cancelled'){
      acts += a('Change pickup date', 'job', 'pickup');
      if(j.bin_instatus!=='dropped' && j.bin_instatus!=='pickedup') acts += a('Mark dropped', 'job', 'dropped');
      acts += a('Swap out', 'job', 'swap');
    }
    if(!isExtra) acts += a(j.email_sent || j.email_confirmed ? 'Resend email' : 'Send email', 'job', 'email');
    acts += a('Everything else', 'job', '');

    return '<div class="in qv jv" data-job="'+id+'">'+head+
      sec('Customer', customer)+sec('The job', extra)+sec('When', when)+sec('Material', material)+sec('Bin', binBody)+
      sec(isExtra ? 'Tools and materials' : 'Items', items)+sec('Photos', photos)+sec('Payment', pay)+
      sec(isExtra ? 'Job details' : 'Notes', j.notes ? '<p>'+esc(j.notes)+'</p>' : '')+
      sec('Office notes', j.internal_notes ? '<p>'+esc(j.internal_notes)+'</p>' : '', 'jvoff')+
      sec('Tools needed', j.tools_needed ? '<p>'+esc(j.tools_needed)+'</p>' : '')+
      sec('Who booked it', who+hist)+
      '<div class="jvlbl">What to do</div><div class="jvacts">'+acts+'</div>'+
    '</div>';
  }

  // ---------- Book a job ----------
  function bookHTML(guy){
    return '<div class="in qv jv"><div class="jvband"><span class="jvback pa" data-act="bookClose">✕</span><h2>Book a job</h2><small>What are we booking?</small></div>'+
      '<div class="jvkinds">'+KINDS.map(function(k){
        return '<a class="pa" href="'+esc(bookUrl(k[0]))+'">'+guy(k[1], '', 'l')+'<b>'+k[2]+'</b></a>';
      }).join('')+'</div>'+
      '<p class="jvnote">Same booking as the office computer:<br>same checks, same job numbers, same emails.</p></div>';
  }

  window.PhoneJobs = { load:load, loadHistory:loadHistory, viewHTML:viewHTML, bookHTML:bookHTML, KINDS:PHOTO_KINDS, sortPhotos:sortPhotos, kindTag:kindTag };
})();

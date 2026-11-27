// ── NEEDS QUOTING (Jake, 2026-11-26) ──────────────────────────────────────
// Kelly or Rachel post a customer's photos; Jeff, Josh or Jake send a price back
// from their phone (Jeff from jeff.html); the price comes back here and the office
// turns it into a Junk Quote, then marks the request done.
// Table: photo_quotes (supabase/migrations/20261126_photo_quotes.sql). The database
// fills in who posted and who priced, refuses a second price, and buzzes phones
// through the send-push edge function. Who may price is is_photo_quoter().
(function(){
  'use strict';

  var _rows = [];          // newest first: everything open, plus what was done in the last 14 days
  var _quoter = false;     // may I send a price (is_photo_quoter)
  var _photos = [];        // photo URLs on the post form
  var _uploading = 0;
  var _started = false;

  function host(){ return document.getElementById('photoquotes-page'); }
  function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
  function myId(){
    if(!currentUser || !currentUser.id) throw new Error('Needs quoting needs a signed-in user');
    return currentUser.id;
  }
  function pageOpen(){
    var v = document.getElementById('view-photoquotes');
    return !!(v && v.classList.contains('active'));
  }
  function find(id){
    for(var i=0;i<_rows.length;i++) if(_rows[i].id===id) return _rows[i];
    throw new Error('No Needs quoting request '+id);
  }
  function fmtTime(iso){
    var d = new Date(iso), now = new Date();
    var t = d.toLocaleTimeString('en-CA',{hour:'numeric',minute:'2-digit'});
    if(d.toDateString()===now.toDateString()) return t;
    return d.toLocaleDateString('en-CA',{month:'short',day:'numeric'})+', '+t;
  }
  function money(n){ return '$'+Number(n).toLocaleString('en-CA',{maximumFractionDigits:2}); }
  function priceText(q){ return money(q.price)+(q.price_high ? '–'+money(q.price_high) : ''); }

  function stage(q){
    if(q.done_at) return 'done';
    return q.quoted_at ? 'priced' : 'waiting';
  }
  // The requests that need something from me: a price if I quote, otherwise booking a priced one.
  function needsMe(q){
    var s = stage(q);
    if(s==='waiting') return _quoter;
    if(s==='priced') return !_quoter || q.created_by===myId();
    return false;
  }

  // ── Loading ──
  async function load(){
    var since = new Date(Date.now() - 14*86400000).toISOString();
    var res = await Promise.all([
      db.rpc('is_photo_quoter'),
      db.from('photo_quotes').select('*').or('done_at.is.null,done_at.gt.'+since).order('created_at',{ascending:false}).limit(300)
    ]);
    if(res[0].error) throw res[0].error;
    if(res[1].error) throw res[1].error;
    _quoter = res[0].data===true;
    _rows = res[1].data;
  }

  // ── Page ──
  async function renderPhotoQuotes(){
    var el = host(); if(!el) return;
    el.innerHTML = '<div class="pq-empty">Loading…</div>';
    try { await load(); }
    catch(e){ el.innerHTML = '<div class="pq-empty pq-error">Couldn\'t load Needs quoting: '+esc(e.message)+'</div>'; return; }
    el.innerHTML =
      '<div class="pq-top">'+
        '<div><div class="pq-title">Needs quoting</div>'+
        '<div class="pq-sub">Post a customer\'s photos and Jeff, Josh or Jake send a price back from their phone.</div></div>'+
        '<button class="btn btn-primary" id="pq-new-btn" onclick="PhotoQuotes.toggleForm()">📸 New request</button>'+
      '</div>'+
      '<div id="pq-form-host"></div>'+
      '<div id="pq-feed"></div>';
    paintFeed();
    refreshBadge();
  }

  function formHTML(){
    return '<div class="pq-form" id="pq-form">'+
      '<div class="pq-form-grid">'+
        '<label>Customer name *<input id="pq-name" type="text" autocomplete="off"></label>'+
        '<label>Phone<input id="pq-phone" type="tel" autocomplete="off"></label>'+
        '<label>Address<input id="pq-addr" type="text" autocomplete="off"></label>'+
        '<label>City<input id="pq-city" type="text" autocomplete="off"></label>'+
        '<label>Service<select id="pq-svc">'+
          ['Junk Removal','Furniture Pickup','Bin Rental','Extra Jobs'].map(function(s){ return '<option>'+s+'</option>'; }).join('')+
        '</select></label>'+
      '</div>'+
      '<label class="pq-wide">Note for the quoter<textarea id="pq-note" rows="2" placeholder="What they want gone, stairs, how soon…"></textarea></label>'+
      '<div class="pq-photos-row">'+
        '<label class="btn btn-ghost pq-add-photos">➕ Add photos<input type="file" accept="image/*" multiple onchange="PhotoQuotes.addPhotos(this)" hidden></label>'+
        '<span class="pq-hint">1 to 20 photos</span>'+
      '</div>'+
      '<div class="pq-thumbs" id="pq-form-thumbs"></div>'+
      '<div class="pq-form-actions">'+
        '<button class="btn btn-ghost" onclick="PhotoQuotes.toggleForm()">Cancel</button>'+
        '<button class="btn btn-primary" id="pq-post-btn" onclick="PhotoQuotes.post()">Needs quoting →</button>'+
      '</div>'+
    '</div>';
  }

  function toggleForm(){
    var h = document.getElementById('pq-form-host');
    if(h.innerHTML){ h.innerHTML = ''; _photos = []; return; }
    _photos = [];
    h.innerHTML = formHTML();
    paintFormThumbs();
    document.getElementById('pq-name').focus();
  }

  function paintFormThumbs(){
    var el = document.getElementById('pq-form-thumbs'); if(!el) return;
    el.innerHTML = _photos.map(function(url, i){
      return '<div class="pq-thumb"><img src="'+esc(_cloudinaryDeliveryUrl(url,{width:200}))+'" alt="">'+
        '<button type="button" class="pq-thumb-x" onclick="PhotoQuotes.removePhoto('+i+')" title="Remove">×</button></div>';
    }).join('') + (_uploading ? '<div class="pq-thumb pq-thumb-up">Uploading '+_uploading+'…</div>' : '');
    var btn = document.getElementById('pq-post-btn');
    if(btn) btn.disabled = _uploading > 0;
  }

  async function addPhotos(inp){
    var files = [].slice.call(inp.files || []);
    inp.value = '';
    if(!files.length) return;
    var failed = 0;
    _uploading += files.length; paintFormThumbs();
    for(var i=0;i<files.length;i++){
      try { _photos.push(await _uploadPhotoToCloudinary(files[i])); }
      catch(e){ console.error('Needs quoting photo upload failed:', e); failed++; }
      _uploading--; paintFormThumbs();
    }
    if(failed) toast('⚠ '+failed+' photo'+(failed!==1?'s':'')+' didn\'t upload — try again.', 'error');
  }
  function removePhoto(i){ _photos.splice(i,1); paintFormThumbs(); }

  async function post(){
    var v = function(id){ return document.getElementById(id).value.trim(); };
    var name = v('pq-name');
    if(!name){ toast('Add the customer\'s name.', 'warn'); document.getElementById('pq-name').focus(); return; }
    if(!_photos.length){ toast('Add at least one photo.', 'warn'); return; }
    if(_photos.length > 20){ toast('20 photos at most — remove a few.', 'warn'); return; }
    var btn = document.getElementById('pq-post-btn');
    btn.disabled = true;
    try {
      var r = await db.from('photo_quotes').insert({
        customer_name: name, phone: v('pq-phone') || null, address: v('pq-addr') || null,
        city: v('pq-city') || null, service: v('pq-svc'), note: v('pq-note') || null,
        photos: _photos.slice()
      }).select().single();
      if(r.error) throw r.error;
      upsertRow(r.data);
      document.getElementById('pq-form-host').innerHTML = ''; _photos = [];
      paintFeed(); refreshBadge();
      toast('📸 Sent to Jeff, Josh and Jake.');
    } catch(e){
      toast('⚠ Not posted: '+e.message, 'error');
      btn.disabled = false;
    }
  }

  function paintFeed(){
    var el = document.getElementById('pq-feed'); if(!el) return;
    var groups = { waiting:[], priced:[], done:[] };
    _rows.forEach(function(q){ groups[stage(q)].push(q); });
    var sec = function(key, title, empty){
      var list = groups[key];
      return '<div class="pq-sec"><div class="pq-sec-h">'+title+' <span class="pq-n">'+list.length+'</span></div>'+
        (list.length ? '<div class="pq-cards">'+list.map(cardHTML).join('')+'</div>' : '<div class="pq-none">'+empty+'</div>')+
      '</div>';
    };
    el.innerHTML =
      sec('waiting', 'Waiting for a price', 'Nothing waiting.')+
      sec('priced', 'Priced — ready to book', 'No prices back yet.')+
      (groups.done.length ? sec('done', 'Done (last 14 days)', '') : '');
  }

  function cardHTML(q){
    var s = stage(q);
    var where = [q.address, q.city].filter(Boolean).join(', ');
    var photos = q.photos.map(function(url, i){
      return '<button class="pq-ph" onclick="PhotoQuotes.view('+q.id+','+i+')"><img src="'+esc(_cloudinaryDeliveryUrl(url,{width:240}))+'" alt="" loading="lazy"></button>';
    }).join('');
    var bottom;
    if(s==='waiting'){
      bottom = _quoter
        ? '<div class="pq-quote">'+
            '<div class="pq-quote-row"><span>$</span><input id="pq-p-'+q.id+'" type="number" min="1" step="1" placeholder="Price">'+
            '<span class="pq-to">to $</span><input id="pq-h-'+q.id+'" type="number" min="1" step="1" placeholder="High (optional)"></div>'+
            '<input id="pq-n-'+q.id+'" class="pq-quote-note" type="text" placeholder="Note (optional)">'+
            '<button class="btn btn-primary" id="pq-send-'+q.id+'" onclick="PhotoQuotes.sendPrice('+q.id+')">Send price</button>'+
          '</div>'
        : '<div class="pq-wait">⏳ Waiting for Jeff, Josh or Jake</div>';
    } else {
      bottom = '<div class="pq-price">'+
          '<div class="pq-amt">'+priceText(q)+'</div>'+
          '<div class="pq-by">by '+esc(q.quoted_by_name)+' · '+fmtTime(q.quoted_at)+'</div>'+
          (q.quote_note ? '<div class="pq-qnote">'+esc(q.quote_note)+'</div>' : '')+
        '</div>'+
        (s==='priced'
          ? '<div class="pq-actions"><button class="btn btn-primary" onclick="PhotoQuotes.makeQuote('+q.id+')">Make a Junk Quote</button>'+
            '<button class="btn btn-ghost" onclick="PhotoQuotes.markDone('+q.id+')">✓ Done</button></div>'
          : '<div class="pq-doneby">✓ Done by '+esc(q.done_by_name)+' · '+fmtTime(q.done_at)+'</div>');
    }
    return '<div class="pq-card pq-'+s+'">'+
      '<div class="pq-strip">'+photos+'</div>'+
      '<div class="pq-body">'+
        '<div class="pq-name">'+esc(q.customer_name)+' <span class="pq-svc">'+esc(q.service)+'</span></div>'+
        (where ? '<div class="pq-line">📍 '+esc(where)+'</div>' : '')+
        (q.phone ? '<div class="pq-line">📞 '+esc(q.phone)+'</div>' : '')+
        (q.note ? '<div class="pq-note">'+esc(q.note)+'</div>' : '')+
        '<div class="pq-meta">Posted by '+esc(q.created_by_name)+' · '+fmtTime(q.created_at)+'</div>'+
        bottom+
      '</div>'+
    '</div>';
  }

  async function sendPrice(id){
    var lo = parseFloat(document.getElementById('pq-p-'+id).value);
    var hiRaw = document.getElementById('pq-h-'+id).value.trim();
    var hi = hiRaw ? parseFloat(hiRaw) : null;
    var note = document.getElementById('pq-n-'+id).value.trim();
    if(!(lo > 0)){ toast('Put in a price.', 'warn'); document.getElementById('pq-p-'+id).focus(); return; }
    if(hi !== null && !(hi >= lo)){ toast('The high price must be at least the low one.', 'warn'); return; }
    var btn = document.getElementById('pq-send-'+id);
    btn.disabled = true;
    try {
      var r = await db.from('photo_quotes').update({ price: lo, price_high: hi, quote_note: note || null })
        .eq('id', id).select().single();
      if(r.error) throw r.error;
      upsertRow(r.data);
      paintFeed(); refreshBadge();
      toast('💲 Price sent to '+r.data.created_by_name+'.');
    } catch(e){
      toast('⚠ '+e.message, 'error');
      btn.disabled = false;
      reloadQuietly();   // someone may have priced it first
    }
  }

  async function markDone(id){
    try {
      var r = await db.from('photo_quotes').update({ done_at: new Date().toISOString() }).eq('id', id).select().single();
      if(r.error) throw r.error;
      upsertRow(r.data);
      paintFeed(); refreshBadge();
    } catch(e){ toast('⚠ '+e.message, 'error'); }
  }

  // Opens New Job as a Junk Quote filled in from the request. The office saves it as usual,
  // then marks the request done.
  function makeQuote(id){
    if(!_afterStartup(makeQuote, arguments)) return;   // New Job reads clients / price lists (v772)
    var q = find(id);
    newJob();
    setFormSvc('Junk Quote');
    document.getElementById('f-names-wrap').innerHTML = _jobNameRow(q.customer_name);
    document.getElementById('f-phones-wrap').innerHTML = _jobPhoneRow(q.phone || '', '', 'cell');
    document.getElementById('f-addr').value = q.address || '';
    document.getElementById('f-city').value = q.city || '';
    document.getElementById('f-quote-amount').value = q.price;
    document.getElementById('f-notes').value = [
      'Quoted from photos by '+q.quoted_by_name+': '+priceText(q)+(q.quote_note ? ' — '+q.quote_note : ''),
      q.note
    ].filter(Boolean).join('\n');
    _formPhotos = q.photos.slice();
    _renderFormPhotos();
  }

  function view(id, i){
    window._lightboxPhotos = find(id).photos;
    window._lightboxIdx = i;
    _renderLightbox();
    document.getElementById('photo-lightbox-modal').classList.add('open');
  }

  function upsertRow(row){
    for(var i=0;i<_rows.length;i++) if(_rows[i].id===row.id){ _rows[i] = row; return; }
    _rows.unshift(row);
  }

  async function reloadQuietly(){
    try { await load(); } catch(e){ console.error('Needs quoting reload failed:', e); return; }
    if(pageOpen()) paintFeed();
    refreshBadge();
  }

  // ── Badge + live updates (started once at sign-in) ──
  function refreshBadge(){
    var el = document.getElementById('nav-pq-badge');
    if(!el) return;
    var n = _rows.filter(needsMe).length;
    el.textContent = n;
    el.style.display = n ? 'inline-flex' : 'none';
  }

  function onChange(payload){
    var q = payload.new;
    // Realtime sends only the key as the old row, so compare with what was on screen.
    var before = _rows.filter(function(r){ return r.id===q.id; })[0] || {};
    upsertRow(q);
    if(pageOpen()) paintFeed();
    refreshBadge();
    if(payload.eventType==='INSERT' && _quoter && q.created_by!==myId())
      toast('📸 Needs quoting: '+q.customer_name+' ('+q.photos.length+' photo'+(q.photos.length!==1?'s':'')+')');
    else if(payload.eventType==='UPDATE' && q.quoted_at && !before.quoted_at && q.created_by===myId() && q.quoted_by!==myId())
      toast('💲 '+q.quoted_by_name+' quoted '+q.customer_name+': '+priceText(q));
  }

  async function startPhotoQuotes(){
    if(_started) return;
    _started = true;
    db.channel('photo-quotes')
      .on('postgres_changes', {event:'*', schema:'public', table:'photo_quotes'}, onChange)
      .subscribe();
    await reloadQuietly();
  }

  window.renderPhotoQuotes = renderPhotoQuotes;
  window.startPhotoQuotes = startPhotoQuotes;
  window.PhotoQuotes = { toggleForm:toggleForm, addPhotos:addPhotos, removePhoto:removePhoto, post:post,
    sendPrice:sendPrice, markDone:markDone, makeQuote:makeQuote, view:view };
})();

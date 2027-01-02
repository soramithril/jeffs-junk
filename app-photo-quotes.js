// ── NEEDS QUOTING (Jake, 2026-11-26; everyone prices + AI, 2026-11-27) ──────
// Kelly or Rachel post a customer's photos. Each of the quoting team (Jeff, Josh, Jake)
// puts in their own price — from here, Jeff's app or the Quotes app (pq-phone.js). A
// quoter's price goes in blind: the others' prices and the AI's read of the photos only
// show once theirs is in. The office sees every price, picks one with "Use this", which
// opens New Job as a Junk Quote filled in from it, then marks the request done.
// Tables: photo_quotes, photo_quote_prices, photo_quote_ai
// (supabase/migrations/20261126_photo_quotes.sql, 20261127_photo_quote_team_prices.sql).
// The database fills in names, enforces who sees what, and buzzes phones; the
// photo-estimate edge function (Gemini) writes the AI read.
(function(){
  'use strict';

  var _rows = [];          // newest first: everything open, plus what was done in the last 14 days
  var _prices = {};        // request id -> [price rows I'm allowed to see], oldest first
  var _ai = {};            // request id -> AI read (only once I'm allowed to see it)
  var _stats = null;       // {priced, compared, avg_off}
  var _quoter = false;     // may I put in a price (is_photo_quoter)
  var _editing = {};       // request id -> true while I'm changing my price
  var _photos = [];        // photo URLs on the post form
  var _uploading = 0;
  var _started = false;
  var _reloadTimer = null;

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
  function findPrice(rid, pid){
    var list = _prices[rid] || [];
    for(var i=0;i<list.length;i++) if(list[i].id===pid) return list[i];
    throw new Error('No price '+pid+' on request '+rid);
  }
  function fmtTime(iso){
    var d = new Date(iso), now = new Date();
    var t = d.toLocaleTimeString('en-CA',{hour:'numeric',minute:'2-digit'});
    if(d.toDateString()===now.toDateString()) return t;
    return d.toLocaleDateString('en-CA',{month:'short',day:'numeric'})+', '+t;
  }
  function money(n){ return '$'+Number(n).toLocaleString('en-CA',{maximumFractionDigits:2}); }
  function range(p){ return money(p.price)+(p.price_high ? '–'+money(p.price_high) : ''); }

  function pricesOf(q){ return _prices[q.id] || []; }
  function myPrice(q){ return pricesOf(q).filter(function(p){ return p.quoter_id===myId(); })[0] || null; }
  function stage(q){
    if(q.done_at) return 'done';
    if(_quoter && !myPrice(q)) return 'waiting';
    return pricesOf(q).length ? 'priced' : 'waiting';
  }
  // The requests that need something from me: my price if I quote; otherwise booking a priced one.
  function needsMe(q){
    if(q.done_at) return false;
    if(_quoter && !myPrice(q)) return true;
    return pricesOf(q).length > 0 && (!_quoter || q.created_by===myId());
  }

  // ── Loading ──
  async function load(){
    var since = new Date(Date.now() - 14*86400000).toISOString();
    var res = await Promise.all([
      db.rpc('is_photo_quoter'),
      db.from('photo_quotes').select('*').or('done_at.is.null,done_at.gt.'+since).order('created_at',{ascending:false}).limit(300),
      db.rpc('photo_ai_stats')
    ]);
    res.forEach(function(r){ if(r.error) throw r.error; });
    _quoter = res[0].data===true;
    _rows = res[1].data;
    _stats = res[2].data[0] || null;
    var ids = _rows.map(function(q){ return q.id; });
    var more = await Promise.all([
      db.from('photo_quote_prices').select('*').in('request_id', ids).order('created_at'),
      db.from('photo_quote_ai').select('*').in('request_id', ids)
    ]);
    more.forEach(function(r){ if(r.error) throw r.error; });
    _prices = {}; _ai = {};
    more[0].data.forEach(function(p){ (_prices[p.request_id] = _prices[p.request_id] || []).push(p); });
    more[1].data.forEach(function(a){ _ai[a.request_id] = a; });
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
        '<div class="pq-sub">Post a customer\'s photos and the quoting team each send a price back from their phone.</div>'+
        '<div class="pq-learn" id="pq-learn"></div></div>'+
        '<button class="btn btn-primary" id="pq-new-btn" onclick="PhotoQuotes.toggleForm()">📸 New request</button>'+
      '</div>'+
      '<div id="pq-form-host"></div>'+
      '<div id="pq-feed"></div>';
    paintFeed();
    refreshBadge();
  }

  // How the AI is doing: learning until 30 priced requests, then how close its suggestions were.
  function learnHTML(){
    if(!_stats) return '';
    if(_stats.compared > 0)
      return '🤖 AI suggestions have been within about '+Math.round(_stats.avg_off*100)+'% of your prices ('+_stats.compared+' request'+(_stats.compared!==1?'s':'')+')';
    return '🤖 The AI is learning your prices: '+_stats.priced+' of 30 priced requests before it suggests a price';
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
      '<label class="pq-wide">Note for the quoting team<textarea id="pq-note" rows="2" placeholder="What they want gone, stairs, how soon…"></textarea></label>'+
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

  // The button says it went through, long enough to be read, before the box it is in goes.
  function saidDone(btn, text){
    JJTouches.words(btn, text);
    return new Promise(function(r){ setTimeout(r, 900); });
  }

  async function post(){
    var v = function(id){ return document.getElementById(id).value.trim(); };
    var name = v('pq-name');
    if(!name){ toast('Add the customer\'s name.', 'warn'); document.getElementById('pq-name').focus(); return; }
    if(!_photos.length){ toast('Add at least one photo.', 'warn'); return; }
    if(_photos.length > 20){ toast('20 photos at most — remove a few.', 'warn'); return; }
    var btn = document.getElementById('pq-post-btn');
    btn.disabled = true;
    JJTouches.words(btn, 'Sending…');
    try {
      var r = await db.from('photo_quotes').insert({
        customer_name: name, phone: v('pq-phone') || null, address: v('pq-addr') || null,
        city: v('pq-city') || null, service: v('pq-svc'), note: v('pq-note') || null,
        photos: _photos.slice()
      }).select().single();
      if(r.error) throw r.error;
      await saidDone(btn, 'Sent ✓');
      document.getElementById('pq-form-host').innerHTML = ''; _photos = [];
      toast('📸 Sent to the quoting team.');
      await reloadQuietly();
    } catch(e){
      toast('⚠ Not posted: '+e.message, 'error');
      JJTouches.words(btn, 'Needs quoting →');
      btn.disabled = false;
    }
  }

  function paintFeed(){
    var el = document.getElementById('pq-feed'); if(!el) return;
    var learn = document.getElementById('pq-learn'); if(learn) learn.textContent = learnHTML();
    // A live update redraws the feed; keep whatever is half-typed in a price box.
    var typed = {}, focusId = document.activeElement && document.activeElement.id;
    el.querySelectorAll('input[id]').forEach(function(i){ typed[i.id] = i.value; });
    var groups = { waiting:[], priced:[], done:[] };
    _rows.forEach(function(q){ groups[stage(q)].push(q); });
    var sec = function(key, title, empty){
      var list = groups[key];
      return '<div class="pq-sec"><div class="pq-sec-h">'+title+' <span class="pq-n">'+list.length+'</span></div>'+
        (list.length ? '<div class="pq-cards">'+list.map(cardHTML).join('')+'</div>' : '<div class="pq-none">'+empty+'</div>')+
      '</div>';
    };
    el.innerHTML =
      sec('waiting', _quoter ? 'Waiting for your price' : 'Waiting for prices', 'Nothing waiting.')+
      sec('priced', 'Priced — ready to book', 'No prices back yet.')+
      (groups.done.length ? sec('done', 'Done (last 14 days)', '') : '');
    Object.keys(typed).forEach(function(id){ var i = document.getElementById(id); if(i && typed[id]) i.value = typed[id]; });
    if(focusId && typed.hasOwnProperty(focusId) && document.getElementById(focusId)) document.getElementById(focusId).focus();
  }

  function quoteBox(q, mine){
    return '<div class="pq-quote">'+
        '<div class="pq-quote-row"><span>$</span><input id="pq-p-'+q.id+'" type="number" min="1" step="1" placeholder="Price" value="'+(mine?esc(mine.price):'')+'">'+
        '<span class="pq-to">to $</span><input id="pq-h-'+q.id+'" type="number" min="1" step="1" placeholder="High (optional)" value="'+(mine&&mine.price_high?esc(mine.price_high):'')+'"></div>'+
        '<input id="pq-n-'+q.id+'" class="pq-quote-note" type="text" placeholder="Note (optional)" value="'+(mine&&mine.note?esc(mine.note):'')+'">'+
        '<div class="pq-quote-actions">'+
          (mine ? '<button class="btn btn-ghost" onclick="PhotoQuotes.editPrice('+q.id+',false)">Cancel</button>' : '')+
          '<button class="btn btn-primary" id="pq-send-'+q.id+'" onclick="PhotoQuotes.sendPrice('+q.id+')">'+(mine?'Save my price':'Send price')+'</button>'+
        '</div>'+
        (mine ? '' : '<div class="pq-hint">The others\' prices and the AI read show once yours is in.</div>')+
      '</div>';
  }

  function pricesHTML(q){
    var done = !!q.done_at;
    return '<div class="pq-prices">'+pricesOf(q).map(function(p){
      var me = p.quoter_id===myId(), chosen = q.chosen_price_id===p.id;
      return '<div class="pq-price'+(chosen?' chosen':'')+'">'+
          '<div class="pq-price-main"><span class="pq-who">'+(me?'You':esc(p.quoter_name))+'</span><span class="pq-amt">'+range(p)+'</span>'+
            (chosen ? '<span class="pq-chosen">✓ On the Junk Quote</span>' : '')+
            (!done ? '<button class="btn btn-ghost pq-use" onclick="PhotoQuotes.useThis('+q.id+','+p.id+')">Use this</button>' : '')+
          '</div>'+
          (p.note ? '<div class="pq-qnote">'+esc(p.note)+'</div>' : '')+
          (me && !done ? '<button class="pq-link" onclick="PhotoQuotes.editPrice('+q.id+',true)">Change my price</button>' : '')+
        '</div>';
    }).join('')+'</div>';
  }

  function aiHTML(q){
    var a = _ai[q.id];
    if(!a) return '';
    var body;
    if(a.status==='pending') body = '<span class="pq-hint">Looking at the photos…</span>';
    else if(a.status==='error') body = '<span class="pq-hint">Couldn\'t read the photos this time.</span>';
    else {
      body = '<div>'+esc(a.summary)+'</div>'+
        '<div class="pq-ai-size">About '+Math.round(a.total_ft3/800*100)+'% of a truck · '+Math.round(a.total_ft3)+' ft³</div>'+
        (a.flags && a.flags.length ? '<div class="pq-flags">'+a.flags.map(function(f){ return '<span>'+esc(f)+'</span>'; }).join('')+'</div>' : '')+
        (a.price != null ? '<div class="pq-ai-price">Suggests '+range(a)+' <small>from '+a.based_on+' past requests</small></div>' : '');
    }
    return '<div class="pq-ai"><div class="pq-ai-h">🤖 AI read of the photos</div>'+body+'</div>';
  }

  function cardHTML(q){
    var s = stage(q);
    var where = [q.address, q.city].filter(Boolean).join(', ');
    var photos = q.photos.map(function(url, i){
      return '<button class="pq-ph" onclick="PhotoQuotes.view('+q.id+','+i+')"><img src="'+esc(_cloudinaryDeliveryUrl(url,{width:240}))+'" alt="" loading="lazy"></button>';
    }).join('');
    var mine = _quoter ? myPrice(q) : null;
    var bottom;
    if(s==='waiting'){
      bottom = _quoter ? quoteBox(q, null) : '<div class="pq-wait">⏳ Waiting for the quoting team</div>';
    } else {
      bottom = (_editing[q.id] && mine ? quoteBox(q, mine) : pricesHTML(q))+
        aiHTML(q)+
        (s==='priced'
          ? '<div class="pq-actions"><button class="btn btn-ghost" onclick="PhotoQuotes.markDone('+q.id+')">✓ Done</button></div>'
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

  function editPrice(id, on){
    if(on) _editing[id] = true; else delete _editing[id];
    paintFeed();
  }

  async function sendPrice(id){
    var q = find(id);
    var lo = parseFloat(document.getElementById('pq-p-'+id).value);
    var hiRaw = document.getElementById('pq-h-'+id).value.trim();
    var hi = hiRaw ? parseFloat(hiRaw) : null;
    var note = document.getElementById('pq-n-'+id).value.trim() || null;
    if(!(lo > 0)){ toast('Put in a price.', 'warn'); document.getElementById('pq-p-'+id).focus(); return; }
    if(hi !== null && !(hi >= lo)){ toast('The high price must be at least the low one.', 'warn'); return; }
    var btn = document.getElementById('pq-send-'+id);
    btn.disabled = true;
    var mine = myPrice(q);
    JJTouches.words(btn, mine ? 'Saving…' : 'Sending…');
    var fields = { price: lo, price_high: hi, note: note };
    try {
      var r = mine
        ? await db.from('photo_quote_prices').update(fields).eq('id', mine.id).select().single()
        : await db.from('photo_quote_prices').insert(Object.assign({ request_id: id }, fields)).select().single();
      if(r.error) throw r.error;
      await saidDone(btn, mine ? 'Saved ✓' : 'Sent ✓');
      delete _editing[id];
      toast(mine ? '💲 Price changed.' : '💲 Price sent to '+q.created_by_name+'.');
      await reloadQuietly();   // the others' prices and the AI read are visible now
    } catch(e){
      toast('⚠ '+e.message, 'error');
      JJTouches.words(btn, mine ? 'Save my price' : 'Send price');
      btn.disabled = false;
    }
  }

  async function markDone(id){
    try {
      var r = await db.from('photo_quotes').update({ done_at: new Date().toISOString() }).eq('id', id).select().single();
      if(r.error) throw r.error;
      await reloadQuietly();
    } catch(e){ toast('⚠ '+e.message, 'error'); }
  }

  // "Use this": remember which price went on the quote, then open New Job as a Junk Quote
  // filled in from the request and that price. The office saves it as usual, then marks
  // the request done.
  async function useThis(rid, pid){
    var r = await db.from('photo_quotes').update({ chosen_price_id: pid }).eq('id', rid).select().single();
    if(r.error){ toast('⚠ '+r.error.message, 'error'); return; }
    var q = find(rid);
    q.chosen_price_id = pid;
    paintFeed();
    makeQuote(rid, pid);
  }

  function makeQuote(rid, pid){
    if(!_afterStartup(makeQuote, arguments)) return;   // New Job reads clients / price lists (v772)
    var q = find(rid), p = findPrice(rid, pid);
    var others = pricesOf(q).filter(function(x){ return x.id!==pid; });
    var a = _ai[rid];
    newJob();
    setFormSvc('Junk Quote');
    document.getElementById('f-names-wrap').innerHTML = _jobNameRow(q.customer_name);
    document.getElementById('f-phones-wrap').innerHTML = _jobPhoneRow(q.phone || '', '', 'cell');
    document.getElementById('f-addr').value = q.address || '';
    document.getElementById('f-city').value = q.city || '';
    document.getElementById('f-quote-amount').value = p.price;
    document.getElementById('f-notes').value = [
      'Quoted from photos by '+p.quoter_name+': '+range(p)+(p.note ? ' — '+p.note : ''),
      others.length ? 'Other prices: '+others.map(function(x){ return x.quoter_name+' '+range(x); }).join(', ') : '',
      a && a.status==='done' ? 'AI: '+a.summary : '',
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

  async function reloadQuietly(){
    try { await load(); } catch(e){ console.error('Needs quoting reload failed:', e); return; }
    if(pageOpen() && document.getElementById('pq-feed')) paintFeed();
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

  // Any change on the three tables: reload once things go quiet (a new request writes two rows).
  function onChange(payload){
    var n = payload.new || {};
    if(payload.table==='photo_quotes' && payload.eventType==='INSERT' && _quoter && n.created_by!==myId())
      toast('📸 Needs quoting: '+n.customer_name);
    if(payload.table==='photo_quote_prices' && payload.eventType==='INSERT' && n.quoter_id!==myId()){
      var q = _rows.filter(function(r){ return r.id===n.request_id; })[0];
      if(q && q.created_by===myId()) toast('💲 '+n.quoter_name+' priced '+q.customer_name+': '+range(n));
    }
    clearTimeout(_reloadTimer);
    _reloadTimer = setTimeout(reloadQuietly, 400);
  }

  async function startPhotoQuotes(){
    if(_started) return;
    _started = true;
    var ch = db.channel('photo-quotes');
    ['photo_quotes','photo_quote_prices','photo_quote_ai'].forEach(function(t){
      ch.on('postgres_changes', {event:'*', schema:'public', table:t}, onChange);
    });
    ch.subscribe();
    await reloadQuietly();
  }

  window.renderPhotoQuotes = renderPhotoQuotes;
  window.startPhotoQuotes = startPhotoQuotes;
  window.PhotoQuotes = { toggleForm:toggleForm, addPhotos:addPhotos, removePhoto:removePhoto, post:post,
    sendPrice:sendPrice, editPrice:editPrice, markDone:markDone, useThis:useThis, view:view };
})();

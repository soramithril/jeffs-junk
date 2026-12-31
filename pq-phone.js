// ── NEEDS QUOTING ON THE PHONE (Jake, 2026-11-27) ──────────────────────────
// Part of the one phone app Jeff and Josh both use (jeff.html). The office posts a customer's photos on the dashboard; each of the
// quoting team puts in their own price here. Your price goes in blind: the others'
// prices and the AI's read of the photos only show once yours is in (the database
// enforces that — see supabase/migrations/20261127_photo_quote_team_prices.sql).
//
// The host app calls PQPhone.init({db, user, mount, onChange}) once signed in, draws
// PQPhone.tiles() / rows() / alertsRow() on its own screens, and redraws when onChange
// fires. Everything else — the photos, the price ruler, the reveal, turning on alerts —
// happens in a panel this file draws over `mount`.
(function(){
  'use strict';

  var SB_URL = 'https://okoqzbdyfjfgcdgmcamq.supabase.co';
  var SB_KEY = 'sb_publishable_zN3Npl7I-6qUjilF_fhLnQ_5aMtilJk';

  var H = null;            // {db, user, mount, onChange}
  var quoter = false;
  var loaded = false;
  var rows_ = [];          // open requests, oldest first
  var done_ = [];          // finished requests I priced, newest first: {q, prices, ai}
  var mine = {};           // request id -> my price row
  var push = null;         // 'on' | 'off' | 'na'
  var panel = null;        // the open panel element
  var openId = null;

  function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
  function thumb(url, w){ return url.indexOf('/upload/')<0 ? url : url.replace('/upload/', '/upload/f_auto,q_auto,w_'+w+'/'); }
  function money(n){ return '$'+Number(n).toLocaleString('en-CA',{maximumFractionDigits:2}); }
  function range(p){ return money(p.price)+(p.price_high ? '–'+money(p.price_high) : ''); }
  function when(iso){ return new Date(iso).toLocaleString('en-CA',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}); }
  function find(id){
    for(var i=0;i<rows_.length;i++) if(rows_[i].id===id) return rows_[i];
    throw new Error('No Needs quoting request '+id);
  }
  function waiting(){ return rows_.filter(function(q){ return !mine[q.id]; }); }

  // ── data ──
  async function load(){
    var q = await H.db.rpc('is_photo_quoter');
    if(q.error) throw q.error;
    quoter = q.data===true;
    if(!quoter){ rows_ = []; mine = {}; loaded = true; return; }
    var r = await H.db.from('photo_quotes').select('*').is('done_at', null).order('created_at', {ascending:true}).limit(50);
    if(r.error) throw r.error;
    var p = await H.db.from('photo_quote_prices').select('*').eq('quoter_id', H.user.id).in('request_id', r.data.map(function(x){ return x.id; }));
    if(p.error) throw p.error;
    rows_ = r.data;
    mine = {};
    p.data.forEach(function(x){ mine[x.request_id] = x; });
    await loadDone();
    loaded = true;
  }
  // Finished requests I put a price on (Jake, 2026-12-15): the "Your quotes" list on the
  // Quotes tab, with everyone's prices and the AI's, and which price the office used.
  async function loadDone(){
    var m = await H.db.from('photo_quote_prices').select('request_id').eq('quoter_id', H.user.id).order('created_at', {ascending:false}).limit(100);
    if(m.error) throw m.error;
    var ids = m.data.map(function(x){ return x.request_id; });
    var r = await H.db.from('photo_quotes').select('*').in('id', ids).not('done_at', 'is', null).order('done_at', {ascending:false});
    if(r.error) throw r.error;
    var doneIds = r.data.map(function(x){ return x.id; });
    var all = await Promise.all([
      H.db.from('photo_quote_prices').select('*').in('request_id', doneIds).order('created_at'),
      H.db.from('photo_quote_ai').select('request_id,price,price_high').in('request_id', doneIds)
    ]);
    if(all[0].error) throw all[0].error;
    if(all[1].error) throw all[1].error;
    var prices = {}, ai = {};
    all[0].data.forEach(function(x){ (prices[x.request_id] = prices[x.request_id] || []).push(x); });
    all[1].data.forEach(function(x){ ai[x.request_id] = x; });
    done_ = r.data.map(function(q){ return { q:q, prices:prices[q.id] || [], ai:ai[q.id] || null }; });
  }
  // The finished ones as plain facts; the host draws them beside its quote visits.
  function history(){
    if(!quoter) return [];
    return done_.map(function(d){
      var me = d.prices.filter(function(p){ return p.quoter_id===H.user.id; })[0];
      var chosen = d.prices.filter(function(p){ return p.id===d.q.chosen_price_id; })[0];
      return {
        id: d.q.id, day: d.q.done_at.slice(0,10), name: d.q.customer_name, city: d.q.city,
        prices: d.prices.map(function(p){ return (p.quoter_id===H.user.id ? 'You' : p.quoter_name)+' '+range(p); })
          .concat(d.ai && d.ai.price!=null ? ['AI '+range(d.ai)] : []),
        result: !chosen ? 'Done' : chosen===me ? 'Your price used' : (chosen.quoter_name+'\'s price used'),
        mineUsed: !!chosen && chosen===me
      };
    });
  }
  function openDone(id){
    var d = done_.filter(function(x){ return x.q.id===id; })[0];
    if(!d) throw new Error('No finished Needs quoting request '+id);
    openId = id;
    reveal(d.q, loadOthers(d.q));
  }
  // Resolves to whether it worked.
  function refresh(){
    return load().then(function(){ H.onChange(); return true; }, function(e){ console.error('Needs quoting load failed:', e); return false; });
  }

  // ── what the host draws on its own screens ──
  function ago(iso){
    var m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
    if(m < 60) return m+' min';
    if(m < 1440) return Math.round(m/60)+' hr';
    return Math.round(m/1440)+' d';
  }
  function count(){ return quoter ? waiting().length : 0; }
  function ready(){ return loaded; }
  function quoting(){ return quoter; }
  // Big photo tiles, swiped sideways (the home screen).
  function tiles(){
    if(!quoter) return '';
    return waiting().map(function(q){
      var n = q.photos.length;
      return '<button type="button" class="pqp-tile" data-id="'+q.id+'" style="background-image:url(\''+esc(thumb(q.photos[0],400))+'\')" onclick="PQPhone.open('+q.id+',this)">'+
          '<span class="pqp-n">'+n+' photo'+(n!==1?'s':'')+'</span><span class="pqp-w">'+ago(q.created_at)+'</span>'+
          '<span class="pqp-t"><b>'+esc(q.customer_name)+'</b><small>'+esc([q.city, 'from '+q.created_by_name].filter(Boolean).join(' · '))+'</small></span>'+
        '</button>';
    }).join('');
  }
  // The same requests as a plain list (the Quotes tab), priced ones included.
  function rows(){
    if(!quoter) return '';
    return rows_.map(function(q){
      var n = q.photos.length, m = mine[q.id];
      return '<button type="button" class="pqp-row" data-id="'+q.id+'" onclick="PQPhone.open('+q.id+',this.firstElementChild)">'+
          '<span class="pqp-thumb" style="background-image:url(\''+esc(thumb(q.photos[0],160))+'\')"></span>'+
          '<span class="pqp-row-txt"><b>'+esc(q.customer_name)+'</b><small>'+esc([q.city, n+' photo'+(n!==1?'s':''), 'from '+q.created_by_name].filter(Boolean).join(' · '))+'</small></span>'+
          (m ? '<span class="pqp-mine">'+range(m)+'</span>' : '<span class="pqp-go">Price</span>')+
        '</button>';
    }).join('');
  }
  function alertsRow(){
    return quoter && push==='off'
      ? '<button type="button" class="pqp-alerts" onclick="PQPhone.enablePush()"><span>🔔</span><span><b>Turn on alerts</b><br><small>Get a buzz when photos need quoting</small></span><span class="pqp-chev">›</span></button>'
      : '';
  }

  // ── the panel ──
  function close(){
    var p = panel, id = openId, q = rows_.filter(function(x){ return x.id===id; })[0];
    panel = null; openId = null;
    H.onChange();
    PhoneMotion.photoOut(p, document.querySelector('.pqp-tile[data-id="'+id+'"],.pqp-row[data-id="'+id+'"] .pqp-thumb'), q && thumb(q.photos[0],400));
  }
  function show(html){
    if(!panel){
      panel = document.createElement('div');
      panel.className = 'pqp-panel';
      H.mount.appendChild(panel);
    }
    panel.innerHTML = html;
    panel.scrollTop = 0;
  }
  function head(q){
    var where = [q.address, q.city].filter(Boolean).join(', ');
    return '<div class="pqp-head"><button type="button" class="pqp-back" onclick="PQPhone.close()" aria-label="Back">‹</button>'+
      '<div><div class="pqp-name">'+esc(q.customer_name)+'</div><div class="pqp-sub">'+esc(q.service)+(where?' · '+esc(where):'')+'</div></div></div>';
  }

  // The price is a ruler in $25 steps from $125 to $2,500, which covers nearly every
  // quote; − and + nudge it. Anything bigger is typed (Jake, 2026-11-27).
  var MIN = 125, MAX = 2500, STEP = 25, TICK = 12, START = 300;
  var typing = false, ranged = false;
  function rulerValue(){
    var r = document.getElementById('pqp-ruler');
    return Math.min(MAX, Math.max(MIN, MIN + Math.round(r.scrollLeft / TICK) * STEP));
  }
  function priceNow(){
    if(typing){ var v = parseFloat(document.getElementById('pqp-type').value); return v > 0 ? v : null; }
    return rulerValue();
  }
  function paintPrice(){
    var v = priceNow();
    if(!typing){
      PhoneMotion.roll(document.getElementById('pqp-num'), v.toLocaleString('en-CA'));
      PhoneMotion.swell(document.getElementById('pqp-ruler'), TICK);
    }
    document.getElementById('pqp-send').textContent = v ? 'Send '+money(v) : 'Send price';
  }
  function rulerTo(v, smooth){
    document.getElementById('pqp-ruler').scrollTo({ left: (Math.min(MAX, Math.max(MIN, v)) - MIN) / STEP * TICK, behavior: smooth ? 'smooth' : 'auto' });
  }
  function nudge(by){ rulerTo(rulerValue() + by * STEP, true); }
  function setTyping(on, value){
    typing = on;
    document.getElementById('pqp-dial').classList.toggle('typing', on);
    document.getElementById('pqp-mode').textContent = on ? 'Back to the ruler' : 'Over $2,500? Type it';
    if(on){ var t = document.getElementById('pqp-type'); t.value = value || ''; t.focus(); }
    paintPrice();
  }
  function toggleType(){ setTyping(!typing); }
  function toggleRange(on){
    ranged = on === undefined ? !ranged : on;
    document.getElementById('pqp-hi-wrap').hidden = !ranged;
    document.getElementById('pqp-range').textContent = ranged ? 'No range' : '+ Add a range';
    if(!ranged) document.getElementById('pqp-hi').value = '';
  }

  // from = the photo that was tapped, which grows into the panel's.
  function open(id, from){
    openId = id;
    var q = find(id), m = mine[q.id], n = q.photos.length;
    var where = [q.address, q.city].filter(Boolean).join(', ');
    var ticks = '';
    for(var v = MIN; v <= MAX; v += STEP) ticks += '<i'+(v % 250 === 0 ? ' class="h" data-v="'+(v >= 1000 ? (v/1000)+'k' : v)+'"' : '')+'></i>';
    show(
      '<div class="pqp-shot">'+
        '<div class="pqp-photos" id="pqp-photos">'+q.photos.map(function(u){
          return '<a href="'+esc(u)+'" target="_blank" rel="noopener" style="background-image:url(\''+esc(thumb(u,900))+'\')"></a>';
        }).join('')+'</div>'+
        '<button type="button" class="pqp-glass pqp-bk" onclick="PQPhone.close()" aria-label="Back">‹</button>'+
        '<span class="pqp-glass pqp-ct" id="pqp-ct">1 / '+n+'</span>'+
        '<div class="pqp-cap"><b>'+esc(q.customer_name)+'</b><span>'+esc(q.service)+(where?' · '+esc(where):'')+'</span></div>'+
      '</div>'+
      '<div class="pqp-said"><span class="pqp-who">'+esc(q.created_by_name.charAt(0))+'</span><p>'+(q.note ? esc(q.note) : '<i>No note</i>')+'<small>'+esc(q.created_by_name)+' · '+esc(when(q.created_at))+(q.phone?' · '+esc(q.phone):'')+'</small></p></div>'+
      '<div class="pqp-dial" id="pqp-dial">'+
        '<div class="pqp-lbl">'+(m ? 'Change your price' : 'Your price')+'</div>'+
        '<div class="pqp-amt">'+
          '<button type="button" class="pqp-step" onclick="PQPhone.nudge(-1)" aria-label="Down $25">−</button>'+
          '<output class="pqp-out"><s>$</s><span id="pqp-num"></span></output>'+
          '<input id="pqp-type" class="pqp-type" type="number" inputmode="decimal" min="1" placeholder="$" aria-label="Type a price" oninput="PQPhone.paint()">'+
          '<button type="button" class="pqp-step" onclick="PQPhone.nudge(1)" aria-label="Up $25">+</button>'+
        '</div>'+
        '<div class="pqp-rwrap"><div class="pqp-ruler" id="pqp-ruler"><span class="pqp-pad"></span>'+ticks+'<span class="pqp-pad"></span></div></div>'+
        '<div class="pqp-links"><button type="button" id="pqp-mode" onclick="PQPhone.toggleType()">Over $2,500? Type it</button><button type="button" id="pqp-range" onclick="PQPhone.toggleRange()">+ Add a range</button></div>'+
        '<div class="pqp-hi" id="pqp-hi-wrap" hidden><span>up to $</span><input id="pqp-hi" type="number" inputmode="decimal" min="1" aria-label="High end of the range"></div>'+
        '<input id="pqp-note" class="pqp-note-in" type="text" placeholder="Note (optional)" value="'+(m&&m.note?esc(m.note):'')+'">'+
        '<div class="pqp-hint">The others\' prices show once yours is in.</div>'+
      '</div>'+
      '<div class="pqp-err" id="pqp-err"></div>'+
      '<button type="button" class="pqp-send" id="pqp-send" onclick="PQPhone.send()">Send price</button>');
    var ph = document.getElementById('pqp-photos');
    ph.addEventListener('scroll', function(){ document.getElementById('pqp-ct').textContent = (Math.round(ph.scrollLeft / ph.clientWidth) + 1)+' / '+n; });
    document.getElementById('pqp-ruler').addEventListener('scroll', paintPrice);
    typing = false; ranged = false;
    var startAt = m ? Number(m.price) : START;
    if(m && m.price_high){ toggleRange(true); document.getElementById('pqp-hi').value = m.price_high; }
    // A price that is off the ruler (over $2,500, or not a $25 step) opens typed.
    if(startAt > MAX || startAt < MIN || startAt % STEP){ rulerTo(START, false); setTyping(true, startAt); }
    else { rulerTo(startAt, false); paintPrice(); }
    if(from) PhoneMotion.photoIn(from, panel, thumb(q.photos[0],400));
  }

  async function send(){
    var q = find(openId);
    var err = document.getElementById('pqp-err');
    var lo = priceNow();
    var hiRaw = ranged ? document.getElementById('pqp-hi').value.trim() : '';
    var hi = hiRaw ? parseFloat(hiRaw) : null;
    var note = document.getElementById('pqp-note').value.trim() || null;
    if(!(lo > 0)){ err.textContent = 'Put in a price.'; return; }
    if(hi !== null && !(hi >= lo)){ err.textContent = 'The high price must be at least the low one.'; return; }
    var btn = document.getElementById('pqp-send');
    btn.disabled = true; btn.textContent = 'Sending…'; err.textContent = '';
    PhoneMotion.sending(btn);
    var p = panel, first = !mine[q.id];
    var fields = { price: lo, price_high: hi, note: note };
    var r = mine[q.id]
      ? await H.db.from('photo_quote_prices').update(fields).eq('id', mine[q.id].id).select().single()
      : await H.db.from('photo_quote_prices').insert(Object.assign({ request_id: q.id }, fields)).select().single();
    if(r.error){
      PhoneMotion.notSent(btn);
      err.textContent = 'Not sent: '+r.error.message; btn.disabled = false;
      if(panel===p) paintPrice();
      return;
    }
    mine[q.id] = r.data;
    if(first && !waiting().length) PhoneMotion.allPriced();
    var others = loadOthers(q), gone = panel===p ? PhoneMotion.sent(btn, money(lo)) : Promise.resolve();
    var party = first ? JJCelebrate.quote(gone).catch(function(e){ console.error('quote celebration:', e); }) : null;
    await gone;
    await party;
    // Went back while it was sending: the price is in, so leave the screen they are on alone.
    if(panel!==p){ H.onChange(); return; }
    await reveal(q, others);
  }
  function loadOthers(q){
    return Promise.all([
      H.db.from('photo_quote_prices').select('*').eq('request_id', q.id).order('created_at'),
      H.db.from('photo_quote_ai').select('*').eq('request_id', q.id).maybeSingle()
    ]);
  }

  // Once your price is in: everyone's prices so far, and what the AI made of the photos.
  async function reveal(q, others){
    show(head(q)+'<div class="pqp-hint">Loading the others…</div>');
    var p = panel, res = await others;
    if(panel!==p) return;
    if(res[0].error || res[1].error){ show(head(q)+'<div class="pqp-err">Couldn\'t load the others: '+esc((res[0].error||res[1].error).message)+'</div>'); return; }
    var name = function(p){ return p.quoter_id===H.user.id ? 'You' : esc(p.quoter_name); };
    var prices = res[0].data.map(function(p){
      return '<div class="pqp-card'+(p.quoter_id===H.user.id?' me':'')+'"><div class="bk"><img src="'+PhoneMotion.mascot('truck-r')+'" alt=""></div>'+
        '<div class="fr"><span>'+name(p)+'</span><b'+(p.price_high?' class="sm"':'')+'>'+range(p)+'</b></div></div>';
    }).join('');
    var notes = res[0].data.filter(function(p){ return p.note; }).map(function(p){ return '<div class="pqp-pn"><b>'+name(p)+'</b> '+esc(p.note)+'</div>'; }).join('');
    var chosen = res[0].data.filter(function(p){ return p.id===q.chosen_price_id; })[0];
    show(head(q)+
      (q.done_at
        ? '<div class="pqp-done">✓ Done'+(chosen ? ' · went with '+(chosen.quoter_id===H.user.id ? 'your price' : esc(chosen.quoter_name)+'\'s price')+' '+range(chosen) : '')+'</div>'
        : '<div class="pqp-done">✓ Your price is in</div>')+
      '<div class="pqp-box-h">Prices so far</div><div class="pqp-cards">'+prices+'</div>'+(notes ? '<div class="pqp-box">'+notes+'</div>' : '')+
      aiHTML(res[1].data)+
      (q.done_at ? '' : '<button type="button" class="pqp-plain" onclick="PQPhone.open('+q.id+')">Change my price</button>')+
      '<button type="button" class="pqp-send" onclick="PQPhone.close()">Done</button>');
    PhoneMotion.reveal(panel);
  }

  function aiHTML(a){
    if(!a) return '';
    var body;
    if(a.status==='pending') body = '<div class="pqp-hint" style="text-align:left">Still looking at the photos…</div>';
    else if(a.status==='error') body = '<div class="pqp-hint" style="text-align:left">Couldn\'t read the photos this time.</div>';
    else {
      body = '<div class="pqp-ai-sum">'+esc(a.summary)+'</div>'+
        '<div class="pqp-ai-size">About '+Math.round(a.total_ft3/800*100)+'% of a truck · '+Math.round(a.total_ft3)+' ft³</div>'+
        '<div class="pqp-ai-bar"><i style="width:'+Math.min(100, a.total_ft3/8)+'%"></i></div>'+
        (a.flags && a.flags.length ? '<div class="pqp-flags">'+a.flags.map(function(f){ return '<span>'+esc(f)+'</span>'; }).join('')+'</div>' : '')+
        (a.price != null
          ? '<div class="pqp-ai-price">Suggests '+range(a)+' <small>from '+a.based_on+' past requests</small></div>'
          : '<div class="pqp-hint" style="text-align:left">Price suggestions start after 30 priced requests ('+a.based_on+' so far).</div>');
    }
    return '<div class="pqp-box pqp-ai"><div class="pqp-box-h">🤖 AI read of the photos</div>'+body+'</div>';
  }

  // ── phone alerts (the same push setup as the dashboard's 🔔 Notifications) ──
  function b64uToBytes(s){ var p='='.repeat((4-s.length%4)%4); var b=atob((s+p).replace(/-/g,'+').replace(/_/g,'/')); var a=new Uint8Array(b.length); for(var i=0;i<b.length;i++) a[i]=b.charCodeAt(i); return a; }
  async function checkPush(){
    var standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone===true;
    var supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    if(!supported || (/iPhone|iPad|iPod/.test(navigator.userAgent) && !standalone)){ push = 'na'; return; }
    var reg = await navigator.serviceWorker.register('sw.js');
    var sub = await reg.pushManager.getSubscription();
    push = (sub && Notification.permission==='granted') ? 'on' : 'off';
  }
  async function enablePush(){
    try {
      var perm = await Notification.requestPermission();
      if(perm!=='granted') throw new Error('alerts were not allowed on this phone');
      var reg = await navigator.serviceWorker.register('sw.js');
      var res = await fetch(SB_URL+'/functions/v1/send-push', {
        method:'POST',
        headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer '+SB_KEY, 'apikey':SB_KEY },
        body: JSON.stringify({ action:'public-key' })
      });
      if(!res.ok) throw new Error('the alert service answered '+res.status);
      var cfg = await res.json();
      var sub = await reg.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey:b64uToBytes(cfg.publicKey) });
      var k = sub.toJSON();
      var prof = await H.db.from('user_profiles').select('username').eq('id', H.user.id).single();
      if(prof.error) throw prof.error;
      var ins = await H.db.from('push_subscriptions').upsert({
        user_id: H.user.id, display_name: prof.data.username, email: H.user.email,
        endpoint: k.endpoint, p256dh: k.keys.p256dh, auth: k.keys.auth
      }, { onConflict:'endpoint' });
      if(ins.error) throw ins.error;
      push = 'on';
      H.onChange();
      alert('🔔 Alerts are on for this phone.');
    } catch(e){
      console.error('enablePush:', e);
      alert('Couldn\'t turn on alerts: '+(e.message||e));
    }
  }

  // ── start ──
  function init(host){
    ['db','user','mount','onChange'].forEach(function(k){ if(!host[k]) throw new Error('PQPhone.init needs '+k); });
    H = host;
    load().then(function(){
      H.onChange();
      if(quoter) checkPush().then(function(){ H.onChange(); }, function(e){ console.error('Alert check failed:', e); });
    }, function(e){ console.error('Needs quoting load failed:', e); });
    // Phones freeze while the screen is off; catch up when the app comes back.
    document.addEventListener('visibilitychange', function(){ if(!document.hidden && !panel) refresh(); });
  }

  var css = document.createElement('style');
  css.textContent =
    '.pqp-tile{flex:none;width:158px;height:150px;border:none;border-radius:22px;position:relative;overflow:hidden;color:#fff;text-align:left;font:inherit;background:#3d3329 center/cover no-repeat;box-shadow:0 8px 18px rgba(16,24,20,.16);cursor:pointer;scroll-snap-align:start}'+
    '.pqp-tile::after{content:"";position:absolute;inset:40% 0 0;background:linear-gradient(transparent,rgba(0,0,0,.72))}'+
    '.pqp-n,.pqp-w{position:absolute;top:10px;z-index:1;font:500 10px "Geist Mono",ui-monospace,monospace;border-radius:99px;padding:3px 8px}'+
    '.pqp-n{left:10px;background:rgba(0,0,0,.4);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}'+
    '.pqp-w{right:10px;background:#ff9f0a;color:#231500;font-weight:600}'+
    '.pqp-t{position:absolute;left:12px;right:12px;bottom:10px;z-index:1;display:flex;flex-direction:column}'+
    '.pqp-t b{font-size:15px;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.pqp-t small{font-size:11px;opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'+
    '.pqp-row{display:flex;align-items:center;gap:12px;width:100%;padding:10px 14px;border:none;border-top:1px solid #eef1ee;background:none;text-align:left;font:inherit;color:#101814;cursor:pointer}'+
    '.pqp-row:first-child{border-top:none}'+
    '.pqp-thumb{width:52px;height:52px;border-radius:13px;flex:none;background:#e7ebe8 center/cover no-repeat}'+
    '.pqp-row-txt{flex:1;min-width:0;display:flex;flex-direction:column}.pqp-row-txt b{font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'+
    '.pqp-row-txt small{font-size:12px;color:#74807a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'+
    '.pqp-go{flex:none;background:#101814;color:#fff;border-radius:99px;font-size:12px;font-weight:700;padding:7px 13px}'+
    '.pqp-mine{flex:none;font-size:13px;font-weight:700;color:#0f7a36}'+
    '.pqp-alerts{display:flex;align-items:center;gap:12px;width:100%;background:#fff;border:none;border-radius:16px;padding:11px 14px;text-align:left;font:inherit;color:#101814;cursor:pointer}'+
    '.pqp-alerts small{font-size:12px;color:#74807a}.pqp-chev{margin-left:auto;color:#c2cbd2;font-size:20px}'+
    '.pqp-panel{position:absolute;inset:0;z-index:80;overflow-y:auto;background:#f2f4f2;padding-bottom:calc(env(safe-area-inset-bottom,0px) + 22px);display:flex;flex-direction:column;gap:12px;font-family:Geist,Inter,system-ui,-apple-system,sans-serif;color:#101814}'+
    '.pqp-panel>*{margin-left:16px;margin-right:16px}'+
    '.pqp-shot{margin:0!important;position:relative;height:42vh;min-height:240px;max-height:380px;flex:none;color:#fff;background:#1b1f1c}'+
    '.pqp-photos{display:flex;height:100%;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none}.pqp-photos::-webkit-scrollbar{display:none}'+
    '.pqp-photos a{flex:0 0 100%;scroll-snap-align:center;background:#1b1f1c center/cover no-repeat}'+
    '.pqp-shot::after{content:"";position:absolute;inset:55% 0 0;background:linear-gradient(transparent,rgba(0,0,0,.75));pointer-events:none}'+
    '.pqp-glass{position:absolute;z-index:1;background:rgba(0,0,0,.4);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border:none;border-radius:99px;color:#fff}'+
    '.pqp-bk{top:calc(env(safe-area-inset-top,0px) + 14px);left:14px;width:36px;height:36px;font-size:22px;line-height:1;cursor:pointer}'+
    '.pqp-ct{top:calc(env(safe-area-inset-top,0px) + 20px);right:14px;font:500 11px "Geist Mono",ui-monospace,monospace;padding:4px 10px}'+
    '.pqp-cap{position:absolute;z-index:1;left:18px;right:18px;bottom:14px;pointer-events:none}'+
    '.pqp-cap b{font-size:24px;letter-spacing:-.03em;display:block}.pqp-cap span{font-size:12px;opacity:.88}'+
    '.pqp-said{display:flex;gap:9px;align-items:flex-start;font-size:14px}'+
    '.pqp-who{flex:none;width:28px;height:28px;border-radius:50%;background:#dfe6e1;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center}'+
    '.pqp-said p{margin:0;background:#fff;border-radius:4px 16px 16px 16px;padding:9px 13px;line-height:1.4;white-space:pre-wrap}'+
    '.pqp-said small{display:block;font-size:11px;color:#74807a;margin-top:3px}'+
    '.pqp-dial{background:#fff;border-radius:24px;padding:14px 0 12px;box-shadow:0 6px 16px rgba(16,24,20,.06);display:flex;flex-direction:column;gap:8px}'+
    '.pqp-lbl{font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#74807a;text-align:center}'+
    '.pqp-amt{display:flex;align-items:center;justify-content:center;gap:14px}'+
    '.pqp-step{width:44px;height:44px;border-radius:50%;border:none;background:#f2f4f2;color:#101814;font:600 22px Geist,sans-serif;cursor:pointer}'+
    '.pqp-out{min-width:160px;text-align:center;font-size:50px;font-weight:700;letter-spacing:-.05em;line-height:1;font-variant-numeric:tabular-nums}'+
    '.pqp-out s{text-decoration:none;font-size:26px;color:#74807a;margin-right:2px;font-weight:500}'+
    '.pqp-type{display:none;width:200px;text-align:center;font:700 44px Geist,sans-serif;letter-spacing:-.04em;border:none;border-bottom:2px solid #30d158;border-radius:0;background:transparent;color:#101814;padding:0}'+
    '.pqp-dial.typing .pqp-out,.pqp-dial.typing .pqp-step,.pqp-dial.typing .pqp-rwrap{display:none}.pqp-dial.typing .pqp-type{display:block}'+
    '.pqp-rwrap{position:relative}'+
    '.pqp-rwrap::before{content:"";position:absolute;left:50%;top:-3px;width:3px;height:50px;margin-left:-1.5px;border-radius:2px;background:#30d158;z-index:2}'+
    '.pqp-rwrap::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(90deg,#fff,transparent 22%,transparent 78%,#fff)}'+
    '.pqp-ruler{display:flex;align-items:flex-start;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;height:68px}.pqp-ruler::-webkit-scrollbar{display:none}'+
    '.pqp-ruler i{flex:none;width:12px;height:12px;scroll-snap-align:center;position:relative}'+
    '.pqp-ruler i::before{content:"";position:absolute;left:5.5px;top:0;width:1px;height:12px;background:#c5cdc8;transform:scaleY(var(--g,1));transform-origin:0 0}'+
    '.pqp-ruler i.h::before{height:22px;background:#8d9892;width:1.5px}'+
    '.pqp-ruler i.h::after{content:attr(data-v);position:absolute;top:50px;left:50%;transform:translateX(-50%);font:500 10px "Geist Mono",ui-monospace,monospace;color:#74807a}'+
    '.pqp-pad{flex:none;width:calc(50% - 6px)}'+
    '.pqp-links{display:flex;justify-content:space-between;padding:0 16px}'+
    '.pqp-links button{border:none;background:none;font:600 13px Geist,sans-serif;color:#0f7a36;cursor:pointer;padding:4px 0}'+
    '.pqp-hi[hidden]{display:none}'+
    '.pqp-hi:not([hidden]){display:flex;align-items:center;gap:8px;padding:0 16px;font-size:14px;font-weight:600;color:#74807a}'+
    '.pqp-hi input,.pqp-note-in{flex:1;min-width:0;border:1px solid #e1e6e2;border-radius:13px;background:#fff;padding:11px 13px;font:500 16px Geist,sans-serif;color:#101814}'+
    '.pqp-note-in{margin:0 16px;flex:none}'+
    '.pqp-hint{font-size:12px;color:#74807a;text-align:center}'+
    '.pqp-err{font-size:13.5px;font-weight:700;color:#b91c1c;text-align:center}.pqp-err:empty{display:none}'+
    '.pqp-send{border:none;border-radius:18px;padding:16px 0;font:800 17px Geist,sans-serif;color:#03230e;background:#30d158;box-shadow:0 10px 22px rgba(48,209,88,.35);cursor:pointer}'+
    '.pqp-send[disabled]{opacity:.6}'+
    '.pqp-head{display:flex;align-items:center;gap:12px;margin-top:calc(env(safe-area-inset-top,0px) + 18px)}'+
    '.pqp-back{width:44px;height:44px;flex:none;border-radius:50%;background:#fff;border:none;font-size:22px;color:#5b6472;cursor:pointer}'+
    '.pqp-name{font-size:26px;font-weight:700;line-height:1;letter-spacing:-.03em}'+
    '.pqp-sub{font-size:13px;color:#74807a;margin-top:3px}'+
    '.pqp-box{background:#fff;border-radius:22px;padding:16px;box-shadow:0 6px 16px rgba(16,24,20,.05);display:flex;flex-direction:column;gap:8px}'+
    '.pqp-box-h{font-size:17px;font-weight:700;letter-spacing:-.02em}'+
    '.pqp-plain{border:none;border-radius:16px;padding:14px 0;font:700 15px Geist,sans-serif;color:#101814;background:#fff;cursor:pointer}'+
    '.pqp-done{font-size:15px;font-weight:700;color:#0f7a36;background:#e3f8ea;border-radius:14px;padding:11px 14px}'+
    '.pqp-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:10px;perspective:900px}'+
    '.pqp-card{height:132px;position:relative;transform-style:preserve-3d}'+
    '.pqp-card>*{position:absolute;inset:0;border-radius:18px;-webkit-backface-visibility:hidden;backface-visibility:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;background:#fff;box-shadow:0 6px 16px rgba(16,24,20,.09)}'+
    '.pqp-card .bk{background:linear-gradient(160deg,#0f3d24,#1d7a45);transform:rotateY(180deg)}.pqp-card .bk img{width:78%;max-width:130px}'+
    '.pqp-card span{font-weight:700;font-size:14px}.pqp-card b{font-size:25px;letter-spacing:-.03em;color:#0f7a36}.pqp-card b.sm{font-size:16px}'+
    '.pqp-card.me .fr{background:#101814;color:#fff}.pqp-card.me b{color:#30d158}'+
    '.pqp-pn{font-size:14px;line-height:1.4}'+
    '.pqp-ai-bar{height:12px;border-radius:9px;background:#dfe4f7;overflow:hidden}.pqp-ai-bar i{display:block;height:100%;border-radius:9px;background:#4152b3;transform-origin:0 0}'+
    '.pqp-ai{background:#f4f6ff}'+
    '.pqp-ai-sum{font-size:15px;line-height:1.45}.pqp-ai-size{font-size:13px;font-weight:700;color:#4152b3}'+
    '.pqp-flags{display:flex;flex-wrap:wrap;gap:6px}.pqp-flags span{font-size:12px;font-weight:700;padding:4px 9px;border-radius:99px;background:#fff7ed;color:#9a3412;border:1px solid #fdba74}'+
    '.pqp-ai-price{font-size:18px;font-weight:800;color:#4152b3}.pqp-ai-price small{font-size:12px;font-weight:600;color:#7c84a8}';
  document.head.appendChild(css);

  window.PQPhone = { init:init, ready:ready, quoting:quoting, count:count, tiles:tiles, rows:rows, history:history, openDone:openDone, alertsRow:alertsRow, refresh:refresh, open:open, close:close, send:send,
    nudge:nudge, paint:paintPrice, toggleType:toggleType, toggleRange:toggleRange, enablePush:enablePush };
})();

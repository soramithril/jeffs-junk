// ── NEEDS QUOTING ON THE PHONE (Jake, 2026-11-27) ──────────────────────────
// One screen for both phone apps: Jeff's app (jeff.html) and the Quotes app
// (quotes.html, Josh). The office posts a customer's photos on the dashboard; each of the
// quoting team puts in their own price here. Your price goes in blind: the others'
// prices and the AI's read of the photos only show once yours is in (the database
// enforces that — see supabase/migrations/20261127_photo_quote_team_prices.sql).
//
// The host app calls PQPhone.init({db, user, mount, onChange}) once signed in, puts
// PQPhone.card() on its home screen, and redraws when onChange fires. Everything else —
// the photos, the price box, the reveal, turning on alerts — happens in a panel this
// file draws over `mount`.
(function(){
  'use strict';

  var SB_URL = 'https://okoqzbdyfjfgcdgmcamq.supabase.co';
  var SB_KEY = 'sb_publishable_zN3Npl7I-6qUjilF_fhLnQ_5aMtilJk';

  var H = null;            // {db, user, mount, onChange}
  var quoter = false;
  var rows = [];           // open requests, oldest first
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
    for(var i=0;i<rows.length;i++) if(rows[i].id===id) return rows[i];
    throw new Error('No Needs quoting request '+id);
  }
  function waiting(){ return rows.filter(function(q){ return !mine[q.id]; }); }

  // ── data ──
  async function load(){
    var q = await H.db.rpc('is_photo_quoter');
    if(q.error) throw q.error;
    quoter = q.data===true;
    if(!quoter){ rows = []; mine = {}; return; }
    var r = await H.db.from('photo_quotes').select('*').is('done_at', null).order('created_at', {ascending:true}).limit(50);
    if(r.error) throw r.error;
    var p = await H.db.from('photo_quote_prices').select('*').eq('quoter_id', H.user.id).in('request_id', r.data.map(function(x){ return x.id; }));
    if(p.error) throw p.error;
    rows = r.data;
    mine = {};
    p.data.forEach(function(x){ mine[x.request_id] = x; });
  }
  function refresh(){
    load().then(function(){ H.onChange(); }, function(e){ console.error('Needs quoting load failed:', e); });
  }

  // ── home card (the host puts this string on its home screen) ──
  function card(){
    if(!quoter) return '';
    var list = waiting();
    var alerts = push==='off'
      ? '<button type="button" class="pqp-alerts" onclick="PQPhone.enablePush()"><span>🔔</span><span><b>Turn on alerts</b><br><small>Get a buzz when photos need quoting</small></span><span class="pqp-chev">›</span></button>'
      : '';
    if(!list.length) return alerts;
    return '<div class="pqp-card">'+
        '<div class="pqp-card-h"><span class="pqp-title">Needs Quoting</span><span class="pqp-count">'+list.length+'</span></div>'+
        list.map(function(q){
          var n = q.photos.length;
          return '<button type="button" class="pqp-row" onclick="PQPhone.open('+q.id+')">'+
              '<span class="pqp-thumb" style="background-image:url(\''+esc(thumb(q.photos[0],120))+'\')"></span>'+
              '<span class="pqp-row-txt"><b>'+esc(q.customer_name)+'</b><small>'+esc([q.city, n+' photo'+(n!==1?'s':''), 'from '+q.created_by_name].filter(Boolean).join(' · '))+'</small></span>'+
              '<span class="pqp-go">Price ›</span>'+
            '</button>';
        }).join('')+
      '</div>'+alerts;
  }

  // ── the panel ──
  function close(){
    if(panel){ panel.remove(); panel = null; }
    openId = null;
    H.onChange();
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
    return '<div class="pqp-head"><button type="button" class="pqp-back" onclick="PQPhone.close()">‹</button>'+
      '<div><div class="pqp-name">'+esc(q.customer_name)+'</div><div class="pqp-sub">'+esc(q.service)+(where?' · '+esc(where):'')+'</div></div></div>';
  }
  function photosHTML(q){
    var n = q.photos.length;
    return '<div class="pqp-photos">'+q.photos.map(function(u){
        return '<a href="'+esc(u)+'" target="_blank" rel="noopener" style="background-image:url(\''+esc(thumb(u,900))+'\')"></a>';
      }).join('')+'</div>'+
      '<div class="pqp-hint">'+(n>1?'Swipe for all '+n+' photos · ':'')+'tap a photo to zoom</div>'+
      (q.note ? '<div class="pqp-note">'+esc(q.note)+'</div>' : '')+
      '<div class="pqp-meta">From '+esc(q.created_by_name)+' · '+esc(when(q.created_at))+'</div>';
  }
  function formHTML(q){
    var m = mine[q.id];
    return '<div class="pqp-box">'+
      '<div class="pqp-box-h">'+(m ? 'Change your price' : 'Your price')+'</div>'+
      '<div class="pqp-price-row">'+
        '<input id="pqp-lo" type="number" inputmode="decimal" min="1" placeholder="$ Price" value="'+(m?esc(m.price):'')+'">'+
        '<span>to</span>'+
        '<input id="pqp-hi" type="number" inputmode="decimal" min="1" placeholder="$ High" value="'+(m&&m.price_high?esc(m.price_high):'')+'">'+
      '</div>'+
      '<div class="pqp-hint" style="text-align:left">High is optional, for a range. The others\' prices show once yours is in.</div>'+
      '<input id="pqp-note" class="pqp-note-in" type="text" placeholder="Note (optional)" value="'+(m&&m.note?esc(m.note):'')+'">'+
      '<div class="pqp-err" id="pqp-err"></div>'+
      '<button type="button" class="pqp-send" id="pqp-send" onclick="PQPhone.send()">Send price</button>'+
    '</div>';
  }
  function open(id){
    openId = id;
    var q = find(id);
    show(head(q)+photosHTML(q)+formHTML(q));
  }

  async function send(){
    var q = find(openId);
    var err = document.getElementById('pqp-err');
    var lo = parseFloat(document.getElementById('pqp-lo').value);
    var hiRaw = document.getElementById('pqp-hi').value.trim();
    var hi = hiRaw ? parseFloat(hiRaw) : null;
    var note = document.getElementById('pqp-note').value.trim() || null;
    if(!(lo > 0)){ err.textContent = 'Put in a price.'; return; }
    if(hi !== null && !(hi >= lo)){ err.textContent = 'The high price must be at least the low one.'; return; }
    var btn = document.getElementById('pqp-send');
    btn.disabled = true; btn.textContent = 'Sending…'; err.textContent = '';
    var fields = { price: lo, price_high: hi, note: note };
    var r = mine[q.id]
      ? await H.db.from('photo_quote_prices').update(fields).eq('id', mine[q.id].id).select().single()
      : await H.db.from('photo_quote_prices').insert(Object.assign({ request_id: q.id }, fields)).select().single();
    if(r.error){ err.textContent = 'Not sent: '+r.error.message; btn.disabled = false; btn.textContent = 'Send price'; return; }
    mine[q.id] = r.data;
    await reveal(q);
  }

  // Once your price is in: everyone's prices so far, and what the AI made of the photos.
  async function reveal(q){
    show(head(q)+'<div class="pqp-hint">Loading the others…</div>');
    var res = await Promise.all([
      H.db.from('photo_quote_prices').select('*').eq('request_id', q.id).order('created_at'),
      H.db.from('photo_quote_ai').select('*').eq('request_id', q.id).maybeSingle()
    ]);
    if(res[0].error || res[1].error){ show(head(q)+'<div class="pqp-err">Couldn\'t load the others: '+esc((res[0].error||res[1].error).message)+'</div>'); return; }
    var prices = res[0].data.map(function(p){
      var me = p.quoter_id===H.user.id;
      return '<div class="pqp-p'+(me?' me':'')+'"><span>'+(me?'You':esc(p.quoter_name))+'</span><b>'+range(p)+'</b>'+(p.note?'<small>'+esc(p.note)+'</small>':'')+'</div>';
    }).join('');
    show(head(q)+
      '<div class="pqp-done">✓ Your price is in</div>'+
      '<div class="pqp-box"><div class="pqp-box-h">Prices so far</div>'+prices+'</div>'+
      aiHTML(res[1].data)+
      '<button type="button" class="pqp-plain" onclick="PQPhone.open('+q.id+')">Change my price</button>'+
      '<button type="button" class="pqp-send" onclick="PQPhone.close()">Done</button>');
  }

  function aiHTML(a){
    if(!a) return '';
    var body;
    if(a.status==='pending') body = '<div class="pqp-hint" style="text-align:left">Still looking at the photos…</div>';
    else if(a.status==='error') body = '<div class="pqp-hint" style="text-align:left">Couldn\'t read the photos this time.</div>';
    else {
      body = '<div class="pqp-ai-sum">'+esc(a.summary)+'</div>'+
        '<div class="pqp-ai-size">About '+Math.round(a.total_ft3/800*100)+'% of a truck · '+Math.round(a.total_ft3)+' ft³</div>'+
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
    '.pqp-card{background:#fff;border:1px solid #f4d58a;border-radius:22px;box-shadow:0 10px 26px rgba(20,40,25,.07);overflow:hidden}'+
    '.pqp-card-h{display:flex;align-items:baseline;justify-content:space-between;padding:15px 18px 10px}'+
    '.pqp-title{font-family:"Bebas Neue",sans-serif;font-size:30px;line-height:1;letter-spacing:.4px;color:#17223a}'+
    '.pqp-count{font-size:12px;font-weight:800;color:#d97706}'+
    '.pqp-row{display:flex;align-items:center;gap:12px;width:100%;padding:11px 18px;border:none;border-top:1px solid #f0f2f0;background:none;text-align:left;font:inherit;color:#17223a;cursor:pointer}'+
    '.pqp-thumb{width:46px;height:46px;border-radius:11px;flex:none;background:#eef1ee center/cover no-repeat}'+
    '.pqp-row-txt{flex:1;min-width:0;display:flex;flex-direction:column}.pqp-row-txt b{font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'+
    '.pqp-row-txt small{font-size:12px;color:#98a0aa;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'+
    '.pqp-go{font-size:15px;font-weight:800;color:#d97706;white-space:nowrap}'+
    '.pqp-alerts{display:flex;align-items:center;gap:12px;width:100%;background:#fff;border:1px solid #e7eae8;border-radius:16px;padding:11px 14px;text-align:left;font:inherit;color:#17223a;cursor:pointer}'+
    '.pqp-alerts small{font-size:12px;color:#98a0aa}.pqp-chev{margin-left:auto;color:#c2cbd2;font-size:20px}'+
    '.pqp-panel{position:absolute;inset:0;z-index:80;overflow-y:auto;background:linear-gradient(180deg,#f7f9f7,#edf1ee);padding:calc(env(safe-area-inset-top,0px) + 20px) 18px calc(env(safe-area-inset-bottom,0px) + 28px);display:flex;flex-direction:column;gap:12px;font-family:Inter,system-ui,-apple-system,sans-serif;color:#17223a}'+
    'body>.pqp-panel{position:fixed}'+
    '.pqp-head{display:flex;align-items:center;gap:12px}'+
    '.pqp-back{width:44px;height:44px;flex:none;border-radius:50%;background:#fff;border:1px solid #e7eae8;font-size:22px;color:#5b6472;cursor:pointer}'+
    '.pqp-name{font-family:"Bebas Neue",sans-serif;font-size:32px;line-height:.95;letter-spacing:.5px}'+
    '.pqp-sub{font-size:13px;color:#5b6472}'+
    '.pqp-photos{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;margin:0 -18px;padding:0 18px;scrollbar-width:none}'+
    '.pqp-photos::-webkit-scrollbar{display:none}'+
    '.pqp-photos a{flex:0 0 100%;height:300px;scroll-snap-align:center;border-radius:18px;background:#1b1f1c center/cover no-repeat}'+
    '.pqp-hint{font-size:12px;color:#98a0aa;text-align:center}'+
    '.pqp-note{background:#fff;border:1px solid #e7eae8;border-radius:16px;padding:12px 14px;font-size:15px;line-height:1.45;white-space:pre-wrap}'+
    '.pqp-meta{font-size:12px;color:#98a0aa}'+
    '.pqp-box{background:#fff;border:1px solid #e7eae8;border-radius:22px;padding:16px;box-shadow:0 6px 16px rgba(20,40,25,.05);display:flex;flex-direction:column;gap:10px}'+
    '.pqp-box-h{font-family:"Bebas Neue",sans-serif;font-size:24px;line-height:1}'+
    '.pqp-price-row{display:flex;align-items:center;gap:8px}.pqp-price-row span{font-size:14px;font-weight:700;color:#98a0aa}'+
    '.pqp-box input{width:100%;min-width:0;border:1px solid #dfe4e0;border-radius:14px;background:#fff;padding:14px;font:inherit;font-size:20px;font-weight:700;color:#17223a}'+
    '.pqp-box .pqp-note-in{font-size:15px;font-weight:500}'+
    '.pqp-err{font-size:13.5px;font-weight:700;color:#b91c1c}.pqp-err:empty{display:none}'+
    '.pqp-send{border:none;border-radius:15px;padding:16px 0;font:inherit;font-size:17px;font-weight:800;color:#fff;background:linear-gradient(150deg,#16a34a,#12813b);box-shadow:0 10px 22px rgba(22,163,74,.3);cursor:pointer}'+
    '.pqp-send[disabled]{opacity:.6}'+
    '.pqp-plain{border:1px solid #dfe4e0;border-radius:15px;padding:13px 0;font:inherit;font-size:15px;font-weight:700;color:#17223a;background:#fff;cursor:pointer}'+
    '.pqp-done{font-size:15px;font-weight:800;color:#15803d;background:#ecfdf3;border-radius:14px;padding:11px 14px}'+
    '.pqp-p{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;padding:8px 0;border-top:1px solid #f0f2f0}'+
    '.pqp-p:first-of-type{border-top:none}.pqp-p span{font-weight:700;min-width:52px}.pqp-p b{font-size:20px;color:#15803d}'+
    '.pqp-p small{flex-basis:100%;font-size:13px;color:#5b6472}.pqp-p.me span{color:#15803d}'+
    '.pqp-ai{border-color:#d9e0f7;background:#f7f8ff}'+
    '.pqp-ai-sum{font-size:15px;line-height:1.45}.pqp-ai-size{font-size:13px;font-weight:700;color:#4152b3}'+
    '.pqp-flags{display:flex;flex-wrap:wrap;gap:6px}.pqp-flags span{font-size:12px;font-weight:700;padding:4px 9px;border-radius:99px;background:#fff7ed;color:#9a3412;border:1px solid #fdba74}'+
    '.pqp-ai-price{font-size:18px;font-weight:800;color:#4152b3}.pqp-ai-price small{font-size:12px;font-weight:600;color:#7c84a8}';
  document.head.appendChild(css);

  window.PQPhone = { init:init, card:card, open:open, close:close, send:send, enablePush:enablePush };
})();

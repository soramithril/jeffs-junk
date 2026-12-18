// ── STAFF MESSAGES (Jake, 2026-11-25) ─────────────────────────────────────
// People on different shifts leave each other notes: to one person, or to
// Everyone (the shift handover board). A message can point at a job number.
// Tables: messages + message_reads (supabase/migrations/20261125_staff_messages.sql).
// The database fills in who sent it and decides who may read it; a new message
// also buzzes phones through the send-push edge function. New messages arrive
// live while the dashboard is open, and the unread count sits on the nav button.
//
// Unread messages also stay on screen (Jake, 2026-11-30: the few-second toast was
// easy to miss): one card bottom-right over whatever page is open, plus a chip at
// the top. Several unread are ONE card ("3 new messages") showing the latest.
// "Open" goes to Messages; "Got it" puts the card away until a newer message
// comes. Neither marks anything read: a message is read when its conversation is
// on screen (markOpenRead), so the chip and the nav count stay until then.
//
// Jake, 2026-12-18: the Help "?" in the bottom-right corner became a Messages button
// with the unread count, the card got bigger, and a message that arrives live plays a
// short ding when its card shows. Never while the job form is open (someone is
// booking): the card and the ding wait until the form closes.
//
// Jake, 2026-12-18 (later): the Messages button and the card's "Open" open a chat
// panel in the bottom-right corner over whatever page is open, so people keep working
// while they message. The full page (sidebar, or the panel's expand button) stays.
// Only one of the two is drawn at a time: they share element ids. Phones keep the page.
(function(){
  'use strict';

  var EVERYONE = 'all';
  var _people = [];        // [{id, name}] everyone who can be messaged
  var _msgs = [];          // oldest first
  var _readers = {};       // message id -> [user ids who opened it]
  var _open = EVERYONE;    // the conversation on screen: EVERYONE or a person's id
  var _started = false;

  var _panelOn = false;    // the corner chat is open (and holds the messages markup)
  function host(){ return document.getElementById(_panelOn ? 'msg-panel-body' : 'messages-page'); }
  function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
  function myId(){
    if(!currentUser || !currentUser.id) throw new Error('Messages need a signed-in user');
    return currentUser.id;
  }
  function nameOf(id){
    for(var i=0;i<_people.length;i++) if(_people[i].id===id) return _people[i].name;
    return 'Someone';
  }
  function bookingOpen(){
    var m = document.getElementById('job-modal');
    if(!m) throw new Error('Messages: #job-modal is missing');
    return m.classList.contains('open');
  }
  function pageOpen(){
    var v = document.getElementById('view-messages');
    return !!(v && v.classList.contains('active'));
  }
  function chatOnScreen(){ return pageOpen() || _panelOn; }
  // The open conversation is visible: always on the page (as before); in the corner
  // chat only once a conversation is picked, not while it shows the list.
  function threadVisible(){
    if(pageOpen()) return true;
    var wrap = document.getElementById('msg-wrap');
    return _panelOn && !!wrap && wrap.classList.contains('thread-open');
  }

  // Which conversation a message belongs to, seen from me.
  function threadOf(m){
    if(!m.recipient_id) return EVERYONE;
    return m.sender_id===myId() ? m.recipient_id : m.sender_id;
  }
  function inThread(key){ return _msgs.filter(function(m){ return threadOf(m)===key; }); }
  function isUnread(m){
    var me = myId();
    return m.sender_id!==me && (_readers[m.id]||[]).indexOf(me)===-1;
  }

  function fmtTime(iso){
    var d = new Date(iso), now = new Date();
    var t = d.toLocaleTimeString('en-CA',{hour:'numeric',minute:'2-digit'});
    if(d.toDateString()===now.toDateString()) return t;
    return d.toLocaleDateString('en-CA',{month:'short',day:'numeric'})+', '+t;
  }

  // ── Loading ──
  async function load(){
    var res = await Promise.all([
      db.rpc('message_people'),
      db.from('messages').select('*').order('created_at',{ascending:false}).limit(500)
    ]);
    if(res[0].error) throw res[0].error;
    if(res[1].error) throw res[1].error;
    _people = (res[0].data||[]).filter(function(p){ return p.id!==myId(); });
    _msgs = (res[1].data||[]).reverse();
    _readers = {};
    if(!_msgs.length) return;
    var r = await db.from('message_reads').select('message_id,user_id').gte('message_id', _msgs[0].id);
    if(r.error) throw r.error;
    r.data.forEach(addReader);
  }
  function addReader(row){
    var list = _readers[row.message_id] || (_readers[row.message_id] = []);
    if(list.indexOf(row.user_id)===-1) list.push(row.user_id);
  }

  // ── Page ──
  // The page (app.js calls this from go('messages')). The corner chat closes first:
  // both draw the same element ids.
  function renderMessages(){
    if(_panelOn) closePanel();
    return paint(false);
  }

  async function paint(showThread){
    var el = host(); if(!el) return;
    el.innerHTML = '<div class="msg-empty">Loading messages…</div>';
    try { await load(); }
    catch(e){ el.innerHTML = '<div class="msg-empty msg-error">Couldn\'t load messages: '+esc(e.message)+'</div>'; return; }
    if(!_people.length){ el.innerHTML = '<div class="msg-empty">Messages are for the office team.</div>'; return; }
    el.innerHTML =
      '<div class="msg-wrap" id="msg-wrap">'+
        '<div class="msg-list" id="msg-list"></div>'+
        '<div class="msg-thread">'+
          '<div class="msg-head"><button class="msg-back" onclick="MessagesPage.back()">&#8592;</button><span id="msg-head-name"></span></div>'+
          '<div class="msg-scroll" id="msg-scroll"></div>'+
          '<div class="msg-compose">'+
            '<textarea id="msg-body" rows="2" maxlength="2000" placeholder="Write a message… (Ctrl+Enter sends)"></textarea>'+
            '<div class="msg-compose-row">'+
              '<input id="msg-job" type="text" placeholder="Job # (optional)" autocomplete="off">'+
              '<button class="btn btn-primary" id="msg-send" onclick="MessagesPage.send()">Send</button>'+
            '</div>'+
          '</div>'+
        '</div>'+
      '</div>';
    document.getElementById('msg-body').addEventListener('keydown', function(e){
      if(e.key==='Enter' && (e.ctrlKey||e.metaKey)){ e.preventDefault(); send(); }
    });
    if(showThread) document.getElementById('msg-wrap').classList.add('thread-open');
    paintList(); paintThread(); markOpenRead(); paintCard();
  }

  // ── The corner chat ──
  function openPanel(key){
    if(window.innerWidth <= 900){ if(key) _open = key; go('messages'); return; }   // phones: the page
    if(pageOpen()) return;   // the full page is already on screen
    if(key) _open = key;
    _panelOn = true;
    document.getElementById('msg-panel').classList.add('open');
    paint(!!key);
  }
  function closePanel(){
    _panelOn = false;
    document.getElementById('msg-panel').classList.remove('open');
    document.getElementById('msg-panel-body').innerHTML = '';
    paintCard();
  }
  // The Messages button: opens the corner chat on the newest unread conversation, or the list.
  function togglePanel(){
    if(_panelOn){ closePanel(); return; }
    var unread = unreadList();
    openPanel(unread.length ? threadOf(unread[unread.length-1]) : null);
  }
  function expandPanel(){
    closePanel();
    go('messages');
  }

  function paintList(){
    var el = document.getElementById('msg-list'); if(!el) return;
    var rows = [{key:EVERYONE, name:'Everyone'}].concat(_people.map(function(p){ return {key:p.id, name:p.name}; }));
    rows.forEach(function(r){
      var t = inThread(r.key);
      r.last = t.length ? t[t.length-1] : null;
      r.unread = t.filter(isUnread).length;
    });
    // Everyone stays on top; people with the newest message next.
    var people = rows.slice(1).sort(function(a,b){
      var ta = a.last ? a.last.created_at : '', tb = b.last ? b.last.created_at : '';
      return ta===tb ? a.name.localeCompare(b.name) : (ta < tb ? 1 : -1);
    });
    el.innerHTML = [rows[0]].concat(people).map(function(r){
      var preview = r.last ? (r.last.sender_id===myId() ? 'You: ' : (r.key===EVERYONE ? r.last.sender_name+': ' : ''))+r.last.body : 'No messages yet';
      return '<button class="msg-row'+(r.key===_open?' active':'')+'" onclick="MessagesPage.open(\''+esc(r.key)+'\')">'+
        '<span class="msg-avatar'+(r.key===EVERYONE?' all':'')+'">'+(r.key===EVERYONE?'&#128226;':esc(r.name.charAt(0)))+'</span>'+
        '<span class="msg-row-txt"><span class="msg-row-name">'+esc(r.name)+'</span><span class="msg-row-prev">'+esc(preview)+'</span></span>'+
        (r.unread ? '<span class="msg-count">'+r.unread+'</span>' : '')+
      '</button>';
    }).join('');
  }

  function seenLine(m){
    var others = (_readers[m.id]||[]).filter(function(id){ return id!==m.sender_id; });
    if(m.recipient_id) return others.length ? 'Seen' : 'Sent';
    return others.length ? 'Seen by '+others.map(nameOf).join(', ') : 'Not seen yet';
  }

  function paintThread(){
    var el = document.getElementById('msg-scroll'); if(!el) return;
    document.getElementById('msg-head-name').textContent = _open===EVERYONE ? 'Everyone' : nameOf(_open);
    var t = inThread(_open);
    if(!t.length){
      el.innerHTML = '<div class="msg-empty">'+(_open===EVERYONE
        ? 'Nothing posted yet. Anything here reaches the whole office team.'
        : 'No messages with '+esc(nameOf(_open))+' yet.')+'</div>';
      return;
    }
    var me = myId();
    el.innerHTML = t.map(function(m){
      var mine = m.sender_id===me;
      return '<div class="msg-bubble'+(mine?' mine':'')+'">'+
        (!mine && _open===EVERYONE ? '<div class="msg-from">'+esc(m.sender_name)+'</div>' : '')+
        '<div class="msg-text">'+esc(m.body)+'</div>'+
        (m.job_id ? '<button class="msg-job" data-job="'+esc(m.job_id)+'" onclick="MessagesPage.openJob(this.dataset.job)">Job '+esc(m.job_id)+' &#8594;</button>' : '')+
        '<div class="msg-meta">'+fmtTime(m.created_at)+(mine ? ' · '+seenLine(m) : '')+'</div>'+
      '</div>';
    }).join('');
    el.scrollTop = el.scrollHeight;
  }

  function open(key){
    _open = key;
    var wrap = document.getElementById('msg-wrap');
    if(wrap) wrap.classList.add('thread-open');   // phones: list -> conversation
    paintList(); paintThread(); markOpenRead();
    var box = document.getElementById('msg-body'); if(box) box.focus();
  }
  function back(){
    var wrap = document.getElementById('msg-wrap');
    if(wrap) wrap.classList.remove('thread-open');
  }

  // Everything unread in the open conversation counts as read once it is on screen.
  async function markOpenRead(){
    if(!threadVisible()) return;
    var unread = inThread(_open).filter(isUnread);
    if(!unread.length) return;
    var me = myId();
    var r = await db.from('message_reads').upsert(
      unread.map(function(m){ return {message_id:m.id, user_id:me}; }),
      {onConflict:'message_id,user_id', ignoreDuplicates:true});
    if(r.error){ toast('Couldn\'t mark messages read: '+r.error.message, 'error'); return; }
    unread.forEach(function(m){ addReader({message_id:m.id, user_id:me}); });
    paintList(); refreshBadge(); paintCard();
  }

  async function send(){
    var box = document.getElementById('msg-body');
    var jobEl = document.getElementById('msg-job');
    var btn = document.getElementById('msg-send');
    var body = box.value.trim();
    var job = jobEl.value.trim();
    if(!body){ toast('Write a message first.'); box.focus(); return; }
    btn.disabled = true;
    try {
      if(job){
        var j = await db.from('jobs').select('job_id').eq('job_id', job).maybeSingle();
        if(j.error) throw j.error;
        if(!j.data){ toast('⚠ There is no job '+job+'.', 'error'); jobEl.focus(); return; }
      }
      var r = await db.from('messages').insert({
        recipient_id: _open===EVERYONE ? null : _open,
        body: body,
        job_id: job || null
      }).select().single();
      if(r.error) throw r.error;
      addMessage(r.data);
      box.value = ''; jobEl.value = '';
      paintList(); paintThread();
    } catch(e){
      toast('⚠ Message not sent: '+e.message, 'error');
    } finally {
      btn.disabled = false;
    }
  }

  function addMessage(m){
    for(var i=0;i<_msgs.length;i++) if(_msgs[i].id===m.id) return false;
    _msgs.push(m);
    return true;
  }

  function openJob(jobId){
    if(typeof openEdit!=='function') throw new Error('openEdit is missing');
    openEdit(jobId);
  }

  // ── Badge + live delivery (started once at sign-in) ──
  async function refreshBadge(){
    var el = document.getElementById('nav-msg-badge');
    if(!el) return;
    var r = await db.rpc('message_unread_count');
    if(r.error) throw r.error;
    var n = r.data || 0;
    el.textContent = n;
    el.style.display = n ? 'inline-flex' : 'none';
    var fab = document.getElementById('msg-fab-count');
    fab.textContent = n;
    fab.style.display = n ? 'inline-flex' : 'none';
  }

  // ── The ding: two quick notes, made in the browser (no file to load) ──
  // Browsers only allow sound after the person has clicked the page once, so the
  // sound chip is opened on the first click after sign-in.
  var _audio = null, _ding = false;
  function unlockAudio(){
    var C = window.AudioContext || window.webkitAudioContext;
    if(!C) throw new Error('This browser has no Web Audio');
    _audio = new C();
  }
  function note(freq, at, len){
    var t = _audio.currentTime + at, o = _audio.createOscillator(), g = _audio.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g); g.connect(_audio.destination);
    o.start(t); o.stop(t + len + 0.05);
  }
  function playDing(){
    if(!_audio) return;   // nobody has clicked the page yet: the browser would block it
    if(_audio.state === 'suspended') _audio.resume();
    note(784, 0, .22); note(1175, .11, .4);
  }

  // ── The card that stays ──
  function cardKey(){ return 'jjMsgCardSeen:'+myId(); }
  function unreadList(){ return _msgs.filter(isUnread); }
  function ago(iso){
    var min = Math.floor((Date.now() - new Date(iso).getTime())/60000);
    return min < 1 ? 'just now' : min < 60 ? min+' min ago' : fmtTime(iso);
  }
  function paintCard(){
    var unread = unreadList(), n = unread.length;
    var chip = document.getElementById('msg-chip'), card = document.getElementById('msg-card');
    chip.textContent = '\uD83D\uDCAC '+n+' new message'+(n===1?'':'s');
    chip.classList.toggle('show', n>0);
    var last = unread[n-1];
    var show = n>0 && !chatOnScreen() && !bookingOpen() && last.id > Number(localStorage.getItem(cardKey())||0);
    if(show){
      var body = last.body.length>160 ? last.body.slice(0,159)+'…' : last.body;
      card.innerHTML =
        '<div class="msg-card-who"><span class="msg-card-av">'+esc(last.sender_name.charAt(0))+'</span>'+
          '<div><b>'+(n===1 ? esc(last.sender_name) : n+' new messages')+'</b>'+
          '<small>'+(n===1 ? '' : 'Latest from '+esc(last.sender_name)+' · ')+ago(last.created_at)+' · '+(last.recipient_id?'to you':'to Everyone')+'</small></div></div>'+
        '<p>'+(last.job_id ? 'Job '+esc(last.job_id)+': ' : '')+esc(body)+'</p>'+
        '<div class="msg-card-acts"><button type="button" class="msg-card-open" onclick="MessagesPage.cardOpen()">Open</button>'+
          '<button type="button" class="msg-card-ok" onclick="MessagesPage.cardGotIt()">Got it</button></div>';
    }
    card.classList.toggle('show', show);
    if(show && _ding){ _ding = false; playDing(); }
  }
  // Put the card away until something newer than what it showed arrives.
  function cardGotIt(){
    var unread = unreadList();
    if(unread.length) localStorage.setItem(cardKey(), unread[unread.length-1].id);
    paintCard();
  }
  function cardOpen(){
    var unread = unreadList();
    var key = unread.length ? threadOf(unread[unread.length-1]) : null;
    cardGotIt();
    if(_panelOn){ if(key) open(key); return; }
    openPanel(key);
  }

  function onInsert(payload){
    var m = payload.new;
    if(m.sender_id===myId()) return;     // my own, already on screen from send()
    if(!addMessage(m)) return;
    if(chatOnScreen()){
      paintList();
      if(threadOf(m)===_open && threadVisible()){ paintThread(); markOpenRead(); return; }
    }
    refreshBadge();
    _ding = !chatOnScreen();   // the card never shows while the chat is on screen, so no ding to save for later
    paintCard();
  }

  async function startMessages(){
    if(_started) return;
    _started = true;
    document.body.insertAdjacentHTML('beforeend',
      '<button type="button" id="msg-chip" class="msg-chip" onclick="MessagesPage.cardOpen()"></button>'+
      '<button type="button" id="msg-fab" class="msg-fab" onclick="MessagesPage.togglePanel()" aria-label="Messages">'+
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>'+
        'Messages<span id="msg-fab-count" class="msg-fab-count"></span></button>'+
      '<div id="msg-card" class="msg-card" role="status" aria-live="polite"></div>'+
      '<div id="msg-panel" class="msg-panel" role="dialog" aria-label="Messages">'+
        '<div class="msg-panel-bar"><span>Messages</span>'+
          '<button type="button" onclick="MessagesPage.expandPanel()" title="Open the full Messages page" aria-label="Open the full Messages page">&#10530;</button>'+
          '<button type="button" onclick="MessagesPage.closePanel()" title="Minimize" aria-label="Minimize">&#8211;</button></div>'+
        '<div id="msg-panel-body" class="msg-panel-body"></div>'+
      '</div>');
    document.addEventListener('pointerdown', unlockAudio, {once:true});
    // The job form closing lets a waiting card (and its ding) show; opening it hides the card.
    new MutationObserver(paintCard).observe(document.getElementById('job-modal'), {attributes:true, attributeFilter:['class']});
    refreshBadge();
    await load();
    paintCard();
    db.channel('staff-messages')
      .on('postgres_changes', {event:'INSERT', schema:'public', table:'messages'}, onInsert)
      .subscribe();
  }

  window.renderMessages = renderMessages;
  window.startMessages = startMessages;
  window.MessagesPage = { open:open, back:back, send:send, openJob:openJob, cardOpen:cardOpen, cardGotIt:cardGotIt,
    togglePanel:togglePanel, closePanel:closePanel, expandPanel:expandPanel };
})();

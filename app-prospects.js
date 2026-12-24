// ══════════════════════════════════════════════════════════════════════════
//  PROSPECTS — businesses we want, that aren't customers yet
// ══════════════════════════════════════════════════════════════════════════
// Built around service areas, because the job is "which town am I driving to
// this afternoon and who do I see when I get there". city_drive_times already
// holds 54 towns with minutes from base, so that table is the spine.
//
// Two kinds of target, deliberately counted differently:
//   • direct   — contractors, roofers, property managers. They book bins
//                themselves, so their own record is the measure.
//   • referral — realtors, storage units, estate lawyers. They send us a
//                homeowner who books under their own name, so judging them on
//                work booked in their name would mark every one a failure.
//
// The eight categories (v598) come from the Aug-2026 segment research: they are
// the types that actually rent roll-off bins in Simcoe. Everything that looked
// like a prospect but can't buy — framers, drywallers, adjusters, site supers —
// was deliberately left out, so the rep can't file one as a target. Each carries
// the line to open with and the job title to ask for, because Josh doesn't need
// to know WHY a roofer converts; he needs to know what to say.
//
// Two gates decide whether a door is worth driving to at all:
//   • self_hauls    — owns a dump trailer. Kills it. They leave the round.
//   • decision_maker — logged per visit. If he's never reaching someone who can
//                      approve a bin, the list is wrong, not the pitch.
//
// Prices come from our_prices by town → zone. The rep may discount the RENTAL
// line down to the zone floor and never the dump fee: $135/tonne is what the
// tip costs us, so every dollar off it is a dollar lost.
//
// Look: the dashboard's own light cards and green (Jake, 2026-11-30; before that
// the page was the dark "Midnight" look of 2026-08-21). One layout on every tab:
// the list on the left, one call card on the right. A business and a permit lead
// both open in that card. On a phone the card covers the list and has a back button.
//
// Scoreboard (Jake, 2026-12-01): a dark green band with the day's ring and the week's
// numbers, a colour and icon per business type, and a call card built around the phone
// number, the line to say and who to ask for. An outcome is picked, then saved: until
// Save nothing is written, so Undo is free. Each outcome has its own short animation,
// which takes the place of the toast.
//
// Depends on app.js: db, toast, currentUser, closeM, stampSound (the booking sound).
(function(){
  'use strict';

  // ── The eight ────────────────────────────────────────────────────────────
  // [key, label, tint, what to say, who to ask for]
  var CATS = [
    ['roofing','Roofing & Exteriors','#22c55e',
      'Who’s your second bin guy when your regular can’t swap you same-day in October?',
      'The owner, or whoever books the tear-off schedule — never the foreman on the roof'],
    ['building','Builders & Renovators','#84cc16',
      'What do you do about demo day on the tight lots downtown? I’ve got a 14 that fits between the house and the fence.',
      'Owner or project manager'],
    ['restoration','Restoration','#a78bfa',
      'I’m not asking to replace anybody. I want to be the number you call when your guy can’t get you a bin next morning on a wet demo.',
      'Project or Mitigation Manager — get the after-hours number'],
    ['property','Property Managers','#2dd4bf',
      'I’m not after your front-load contract. I want the turnovers and the reno pushes — one invoice per property.',
      'Maintenance Manager or Superintendent first; the Property Manager signs'],
    ['shopyard','Shop & Yard','#38bdf8',
      'What’s it costing you to get that pile behind the shop gone — and does your landlord let you keep a bin out back?',
      'Owner or service manager'],
    ['public','Public & Institutional','#fbbf24',
      'We already work for the county. What does it take to get on your list before spring capital starts?',
      'Public Works Superintendent at the yard at 7am, then the purchasing clerk'],
    ['estate','Estate & Downsizing','#f472b6',
      'Who do you call when the house has to be empty by closing?',
      'The owner, or the estates law clerk who actually answers that question'],
    ['landscape','Landscape & Waterfront','#4ade80',
      'How many billable hours did your guys burn on dump runs last week? I’ll leave a 14 on the driveway.',
      'The owner-operator, early in the day'],
    ['other','Other — one-off','#94a3b8','', '']
  ];

  // ── The script, per trade (Jake, 2026-12-17: "so Josh doesn't go in blind") ──
  // The opener is CATS' line. Then two questions to get them talking, the two
  // brush-offs heard most with what to say back, and the one thing to ask for.
  // Nothing here promises more than we do today: a 14 yd that fits tight spots,
  // a quick swap, one invoice, a local crew.
  var SCRIPTS = {
    roofing: {
      ask: ['How many tear-offs are you doing a week right now?',
            'When your bin guy is late, what does that cost you — a crew standing around?'],
      push: [['We already have a bin guy.', 'Good — keep him. I just want to be the number you call when he can’t make it. Put me in your phone as the backup.'],
             ['We use a dump trailer.', 'Makes sense on small jobs. On a full tear-off, how many trips is that? A 14 takes the whole roof and your guys stay on the roof.']],
      close: 'Can I drop one on your next tear-off so you can see how we run?'
    },
    building: {
      ask: ['What are you building right now, and where?',
            'How do you handle demo waste on the tight lots — where does the bin go?'],
      push: [['We already have a bin guy.', 'Keep him. When he can’t swap you the same week, call me. One job and you’ll know if we’re worth keeping.'],
             ['We just throw it in the truck.', 'On a small reno, sure. On a gut job, that’s a guy driving to the dump instead of working. A 14 sits in the driveway till you’re done.']],
      close: 'What’s your next demo date? Let me put a bin on it.'
    },
    restoration: {
      ask: ['Who do you call for a bin at 7 at night on a flood job?',
            'How fast do you usually need it there — next morning?'],
      push: [['We have a contract with someone.', 'I’m not trying to replace it. I want to be the backup when they can’t get there next morning.'],
             ['Insurance picks the vendor.', 'Fair. Who on your side makes the call on the day? I’ll get them my number so it’s there when they need it.']],
      close: 'Can I get your after-hours number, and you put ours in your phone?'
    },
    property: {
      ask: ['How many units turn over in a month?',
            'When a tenant leaves a mess, how does the junk get out now?'],
      push: [['We have a garbage contract already.', 'That’s your weekly pickup — I’m not after that. I’m for the turnovers and the reno pushes, one invoice per property.'],
             ['The super handles that.', 'Great — can I get the super’s name? I’ll make it easy for them and you just get one invoice.']],
      close: 'Next time a unit turns over, can I quote the clean-out?'
    },
    shopyard: {
      ask: ['What builds up out back — pallets, scrap, old stock?',
            'How do you get rid of it now, and how often?'],
      push: [['We take it to the dump ourselves.', 'How long does that take someone? A bin out back once a season and nobody loses an afternoon.'],
             ['There’s no room for a bin.', 'Our 14 fits in about one parking spot. We drop it, you fill it, call us and it’s gone.']],
      close: 'Want me to come by and clean out that pile with one bin?'
    },
    public: {
      ask: ['When does your spring clean-up and capital work start?',
            'Who sets up the vendor list for small jobs like bins?'],
      push: [['You need to be on our vendor list.', 'Understood — who do I talk to, and what do they need from me? I’ll get it in this week.'],
             ['It goes out to tender.', 'No problem. Can you let me know when the next one is out? We’re local and we already work for the county.']],
      close: 'Who’s the right person for me to send our info to?'
    },
    estate: {
      ask: ['How often do you have a house that has to be empty by closing?',
            'Who clears them out now?'],
      push: [['The family usually handles it.', 'Sometimes they can’t — they’re out of town or it’s too much. Keep our number for those ones; we can do the bin or the whole clean-out.'],
             ['We have someone.', 'Good. Keep us as the backup for when the closing date doesn’t move and they can’t make it.']],
      close: 'Can I leave you a few cards for your clients?'
    },
    landscape: {
      ask: ['How many dump runs do your guys make in a week?',
            'What’s the worst job you’ve got coming for old sod, stone or brush?'],
      push: [['We have our own trailer.', 'Every run is a guy off the job. On the big tear-outs, a 14 on the driveway keeps your crew billing.'],
             ['It’s slow right now.', 'That’s why I’m here now. Put my number in for spring, when you’re too busy to drive to the dump.']],
      close: 'Can I drop a bin on your first big job in the spring?'
    }
  };

  var STAGES = [
    ['new',       'Not called yet', '#64748b'],
    ['contacted', 'Spoken to',   '#38bdf8'],
    ['quoted',    'Wants a price','#fbbf24'],
    ['won',       'Booked us',   '#22c55e'],
    ['lost',      'No thanks',   '#f87171']
  ];

  // What the rep may drop the RENTAL line to, by zone. Zone 3 and beyond is
  // already under target margin at list, so there is nothing to give away.
  var ZONE_FLOOR = { 1: 165, 2: 210 };

  // tab = Today, Businesses ('towns') or Follow-ups (Permits is its own screen, see
  // app-permit-leads.js). town = the town whose doors are open on the Businesses tab.
  // sel = the business open in the card; selLead = the permit lead open there instead.
  // log = every contact ever logged, for businesses and permit leads. tsort orders the towns, dsort the doors inside one.
  var S = { rows:[], visits:{}, drive:[], prices:[], q:'', cat:'', band:'',
            town:'', tab:'today', screen:'', log:[], tsort:'near', dsort:'pri', sel:null, selLead:null, loaded:false,
            only:'', pend:null, saving:false, justDone:null, ringShown:null, leadVisits:{},
            reads:0, day:'', plays:0, playing:false };

  function esc(s){
    return String(s==null?'':s).replace(/[&<>"]/g,function(c){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];
    });
  }
  function attr(s){ return esc(s).replace(/'/g,'&#39;'); }
  function host(){ return document.getElementById('prospects-page'); }
  function me(){
    return (typeof currentUser!=='undefined' && currentUser)
      ? (currentUser.displayName || String(currentUser.email||'').split('@')[0]) : 'Unknown';
  }
  // Local dates throughout: toISOString() is UTC, which is already tomorrow
  // after 7pm here.
  function ymd(d){
    return d.getFullYear() + '-' + ('0'+(d.getMonth()+1)).slice(-2) + '-' + ('0'+d.getDate()).slice(-2);
  }
  function today(){ return ymd(new Date()); }
  function plusDays(n){ var d = new Date(); d.setDate(d.getDate() + n); return ymd(d); }
  // Monday of this week: where the scoreboard starts counting.
  function weekStart(){ var d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d); }
  function fdate(d){
    if(!d) return '';
    var p = String(d).split('-');
    if(p.length!==3) return String(d);
    return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+p[1]-1]+' '+(+p[2]);
  }
  function catOf(v){
    for(var i=0;i<CATS.length;i++){ if(CATS[i][0]===v) return CATS[i]; }
    return CATS[CATS.length-1];
  }
  function stageMeta(v){
    for(var i=0;i<STAGES.length;i++){ if(STAGES[i][0]===v) return STAGES[i]; }
    return STAGES[0];
  }
  // The Aug-2026 import wrote "Priority A - …" at the front of notes. Hand-added
  // prospects have no rank and sort after C rather than pretending to one.
  var PRI = { A:['A','rgba(34,197,94,.25)','#86efac'], B:['B','rgba(56,189,248,.2)','#7dd3fc'],
              C:['C','rgba(148,163,184,.2)','#cbd5e1'] };
  function prioOf(p){
    var m = /^Priority ([ABC])\b/.exec(p.notes||'');
    return m ? m[1] : '';
  }
  function priRank(p){ return { A:0, B:1, C:2 }[prioOf(p)] !== undefined ? { A:0, B:1, C:2 }[prioOf(p)] : 3; }
  function minutesFor(city){
    if(!city) return null;
    var c = String(city).trim().toLowerCase();
    for(var i=0;i<S.drive.length;i++){
      if(String(S.drive[i].city||'').trim().toLowerCase()===c) return S.drive[i].minutes;
    }
    return null;
  }

  // ── Price, from the live sheet ───────────────────────────────────────────
  // our_prices is per town and carries its own zone string. No town match means
  // no quote — say so rather than guessing a number the rep might repeat aloud.
  function priceFor(city){
    if(!city) return null;
    var c = String(city).trim().toLowerCase(), row = null;
    for(var i=0;i<S.prices.length;i++){
      if(String(S.prices[i].area||'').trim().toLowerCase()===c){ row = S.prices[i]; break; }
    }
    if(!row) return null;
    var m = /zone\s*(\d)/i.exec(row.zone||'');
    var zone = m ? +m[1] : null;
    var bins = row.bins || {};
    var list = parseFloat(bins['14 yard']) || null;
    var tonne = parseFloat(bins._tonne) || null;
    var floor = (zone && ZONE_FLOOR[zone]) ? ZONE_FLOOR[zone] : null;
    // Never advertise a floor at or above list — that would read as a discount
    // when it isn't one.
    if(floor && list && floor >= list) floor = null;
    return { zone: zone, list: list, floor: floor, tonne: tonne };
  }

  function lastVisit(id){
    var v = S.visits[id];
    return (v && v.length) ? v[0] : null;
  }

  // ── Data ─────────────────────────────────────────────────────────────────
  async function load(){
    var n = ++S.reads;
    var r = await Promise.all([
      db.from('prospects').select('*').order('business_name',{ascending:true}),
      db.from('prospect_visits').select('*').order('visited_on',{ascending:false}).order('created_at',{ascending:false}),
      db.from('city_drive_times').select('city,minutes').order('minutes',{ascending:true}),
      db.from('our_prices').select('area,zone,bins')
    ]);
    for(var i=0;i<r.length;i++){
      if(r[i].error){ toast('Couldn’t load prospects: '+r[i].error.message,'error'); return false; }
    }
    if(n !== S.reads) return S.loaded;         // a newer read is on its way: this one is already old
    S.rows   = r[0].data || [];
    S.drive  = r[2].data || [];
    S.prices = r[3].data || [];
    S.visits = {};
    S.leadVisits = {};
    S.log = r[1].data || [];
    S.log.forEach(function(v){
      if(v.prospect_id) (S.visits[v.prospect_id] = S.visits[v.prospect_id] || []).push(v);
      else (S.leadVisits[v.permit_lead_id] = S.leadVisits[v.permit_lead_id] || []).push(v);
    });
    // Permit leads ride on the Today list, so they load with the page.
    if(!(await JJPermitLeads.rows())) return false;
    S.loaded = true;
    S.day = today();
    return true;
  }
  // A call was just logged: count it here and now, without waiting for the next read.
  function noteCall(v){
    var lists = v.prospect_id ? S.visits : S.leadVisits, id = v.prospect_id || v.permit_lead_id;
    S.log.unshift(v);
    (lists[id] = lists[id] || []).unshift(v);
  }

  // ── Filtering and the round ──────────────────────────────────────────────
  function visible(){
    var q = S.q.trim().toLowerCase();
    return S.rows.filter(function(p){
      // A self-hauler is out of the round for good — that is the whole point of
      // asking. They stay in the database so nobody walks in again by mistake.
      if(p.self_hauls) return false;
      if(S.cat && (p.biz_type||'') !== S.cat) return false;
      if(S.town && p.city !== S.town) return false;
      if(S.band){
        var m = minutesFor(p.city);
        if(m === null || m > +S.band) return false;
      }
      if(q){
        var hay = [p.business_name,p.contact_name,p.phone,p.city,p.address,p.why_them,p.notes]
          .filter(Boolean).join(' ').toLowerCase();
        if(hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  // Grouped by town, nearest town first, so the list reads as a route.
  function round(){
    var list = visible(), byTown = {}, order = [];
    list.forEach(function(p){
      var t = p.city || 'No town yet';
      if(!byTown[t]){ byTown[t] = []; order.push(t); }
      byTown[t].push(p);
    });
    order.sort(function(a,b){
      var am = minutesFor(a), bm = minutesFor(b);
      if(am === null) return 1;
      if(bm === null) return -1;
      return am - bm;
    });
    // Inside a town: overdue first, then never-visited, then the rest.
    order.forEach(function(t){
      byTown[t].sort(function(a,b){
        var ao = (a.next_action_date && a.next_action_date <= today()) ? 0 : 1;
        var bo = (b.next_action_date && b.next_action_date <= today()) ? 0 : 1;
        if(ao !== bo) return ao - bo;
        var av = lastVisit(a.id) ? 1 : 0, bv = lastVisit(b.id) ? 1 : 0;
        if(av !== bv) return av - bv;
        return String(a.business_name||'').localeCompare(String(b.business_name||''));
      });
    });
    return { order: order, byTown: byTown, count: list.length };
  }

  // ── Theme ────────────────────────────────────────────────────────────────
  // Injected once. Everything is scoped to the page or a jjp- class so it can't
  // leak into the rest of the dashboard, which is light.
  function styles(){
    if(document.getElementById('jjp-style')) return;
    var css = ''
    // Every shape here is the dashboard's own: 8 and 12 px corners, its card (white,
    // hairline border, soft shadow), its primary and ghost buttons, its pill tabs.
    + '.main:has(> #view-prospects.active){padding:0 !important;}'
    // Up to 900px wide is the phone shell (style.css): clear of its header and its bottom bar.
    + '@media(max-width:900px){.main:has(> #view-prospects.active){padding:72px 0 88px !important;}#prospects-page{min-height:calc(100vh - 72px);}}'
    // The page wears the dashboard's own colours. Tints are mixed toward the text
    // colour so a coloured word stays readable.
    + '#prospects-page,.jjp-sheet{--jjp-bg:var(--bg);--jjp-head:var(--text);--jjp-ink:var(--text-secondary);--jjp-dim:var(--muted);--jjp-faint:var(--muted);--jjp-line:var(--border);--jjp-card:var(--surface);--jjp-hover:var(--surface-hover);--jjp-green:var(--accent-hero);--jjp-sel:color-mix(in srgb,var(--accent) 10%,var(--surface));--jjp-green-lt:color-mix(in srgb,#16a34a 70%,var(--text));--jjp-bright:color-mix(in srgb,#16a34a 80%,var(--text));--jjp-warn:color-mix(in srgb,#d97706 72%,var(--text));--jjp-sky:color-mix(in srgb,#0284c7 72%,var(--text));--jjp-violet:color-mix(in srgb,#7c3aed 72%,var(--text));}'
    + '#prospects-page{background:var(--jjp-bg);color:var(--jjp-ink);padding:0;overflow:hidden;min-height:100vh;position:relative;font-family:\'Inter\',system-ui,sans-serif;}'
    + '#prospects-page *,.jjp-sheet *{box-sizing:border-box;}'
    + '.jjp-fr{background:var(--jjp-card);border:1px solid var(--jjp-line);}'
    + '.jjp-lab{font-size:11px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;color:var(--jjp-dim);}'
    + '.jjp-chip{display:inline-flex;align-items:center;padding:4px 10px;border-radius:var(--radius-sm);font-size:12px;font-weight:600;background:var(--surface2);border:1px solid var(--jjp-line);color:var(--jjp-ink);}'
    // Buttons: the dashboard's primary (the one bright green) and its ghost.
    + '.jjp-btn{border:none;border-radius:var(--radius-sm);font-family:inherit;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px;transition:background .2s,transform .15s;}'
    + '.jjp-btn:active{transform:scale(.98);}'
    + '.jjp-btn-go{background:var(--accent-hero);color:#052e16;min-height:46px;font-size:15.5px;box-shadow:inset 0 1px 0 rgba(255,255,255,.38),0 1px 2px rgba(20,83,45,.22);}'
    + '.jjp-btn-go:hover{background:#1fb757;}'
    + '.jjp-btn-q{background:var(--jjp-card);border:1px solid var(--jjp-line);color:var(--jjp-head);min-height:46px;font-size:14.5px;}'
    + '.jjp-btn-q:hover{background:var(--jjp-hover);}'
    + '.jjp-sm{min-height:36px;font-size:13px;padding:0 14px;}'
    + '.jjp-in{width:100%;padding:9px 12px;border-radius:var(--radius-sm);border:1px solid var(--jjp-line);background:var(--jjp-card);color:var(--jjp-head);font-size:14.5px;font-family:inherit;}'
    + '.jjp-in::placeholder{color:var(--placeholder);}'
    + '.jjp-in:focus{outline:2px solid rgba(22,163,74,.45);outline-offset:1px;}'
    + '.jjp-opt{font-family:inherit;min-height:44px;border-radius:var(--radius-sm);display:flex;align-items:center;justify-content:center;padding:0 12px;font-size:14px;font-weight:600;text-align:center;cursor:pointer;background:var(--jjp-card);border:1px solid var(--jjp-line);color:var(--jjp-ink);}'
    + '.jjp-yn{min-width:56px;min-height:40px;border-radius:var(--radius-sm);display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:600;cursor:pointer;background:var(--jjp-card);color:var(--jjp-ink);border:1px solid var(--jjp-line);}'
    // One 'this is the one that is picked' look for rows, tabs and options.
    + '.jjp-opt.on,.jjp-yn.on,.jjp-row.on{background:var(--jjp-sel);border-color:rgba(22,163,74,.45);color:var(--jjp-head);box-shadow:inset 0 0 0 1px rgba(22,163,74,.35);}'
    + '.jjp-row{font:inherit;text-align:left;width:100%;border-radius:var(--radius-sm);padding:10px 13px;display:flex;gap:12px;align-items:center;min-height:44px;cursor:pointer;transition:background .15s;}'
    + '.jjp-row:hover{background:var(--jjp-hover);}'
    // The frame: the band across the top, then two cards. On a phone it is one column
    // and the call card covers the screen when a row is tapped.
    + '.jjp-shell{display:flex;flex-direction:column;gap:12px;height:100%;padding:14px 24px 16px;position:relative;}'
    // The band: the day's ring, the page's name, the week's numbers and the tabs, on one
    // line when there is room, so the ten rows under it still fit a laptop screen.
    + '.jjp-band{background:linear-gradient(120deg,#0c2f22,#134534);color:#fff;border-radius:var(--radius-lg);padding:10px 18px;display:flex;gap:10px 22px;align-items:center;flex-wrap:wrap;flex:none;}'
    + '.jjp-ring{position:relative;width:62px;height:62px;flex:none;}'
    + '.jjp-ring svg{width:62px;height:62px;transform:rotate(-90deg);}'
    + '.jjp-ring circle{fill:none;stroke-width:8;}.jjp-ring .t{stroke:rgba(255,255,255,.16);}.jjp-ring .f{stroke:#22c55e;stroke-linecap:round;transition:stroke-dashoffset .5s ease;}'
    + '.jjp-ring div{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:13px;font-weight:800;line-height:1;font-variant-numeric:tabular-nums;}'
    + '.jjp-ring small{font-size:9px;font-weight:600;opacity:.8;margin-top:2px;}'
    + '.jjp-ring.bump div{animation:jjpBump .45s ease;}'
    + '@keyframes jjpBump{40%{transform:scale(1.18);}}'
    + '.jjp-bt{flex:1 1 200px;min-width:0;}'
    + '.jjp-title{font-size:22px;font-weight:800;line-height:1.15;}'
    + '.jjp-sub{font-size:13px;line-height:1.35;color:#bbf7d0;margin-top:2px;}'
    + '.jjp-stats{display:flex;gap:20px;}'
    + '.jjp-stat b{display:block;font-size:22px;font-weight:800;line-height:1;font-variant-numeric:tabular-nums;}'
    + '.jjp-stat span{font-size:10px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;color:#bbf7d0;white-space:nowrap;}'
    + '.jjp-tabs{display:flex;gap:6px;flex-wrap:wrap;}'
    + '.jjp-tab{font:inherit;font-size:13.5px;font-weight:600;padding:8px 14px;border-radius:var(--radius-pill);cursor:pointer;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.18);color:#fff;white-space:nowrap;}'
    + '.jjp-tab:hover{background:rgba(255,255,255,.2);}'
    + '.jjp-tab.on{background:#fff;border-color:#fff;color:#0c2f22;}'
    + '.jjp-tab .n{margin-left:7px;padding:1px 7px;border-radius:var(--radius-pill);background:rgba(255,255,255,.16);font-size:11.5px;font-weight:700;font-variant-numeric:tabular-nums;}'
    + '.jjp-tab.on .n{background:rgba(22,163,74,.16);color:#14532d;}'
    + '@media(max-width:1399px){.jjp-tab{font-size:13px;padding:7px 11px;}}'
    + '@media(max-width:900px){.jjp-band{padding:12px 14px;gap:10px 14px;}.jjp-bt{flex-basis:170px;}.jjp-stats{flex-basis:100%;justify-content:space-between;}.jjp-tabs{flex-basis:100%;}}'
    + '.jjp-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;flex:1;min-height:0;position:relative;}'
    + '.jjp-list,.jjp-door{background:var(--jjp-card);border:1px solid var(--jjp-line);border-radius:var(--radius);box-shadow:var(--shadow-sm);}'
    + '.jjp-list{padding:0 0 8px;overflow-y:auto;position:relative;scroll-padding-bottom:50px;}'
    + '.jjp-door{display:none;}'
    + '.jjp-door.open{display:flex;flex-direction:column;position:fixed;inset:0;z-index:420;border-radius:0;border:none;overflow:hidden;}'
    + '.jjp-dcols{display:flex;flex-direction:column;gap:12px;}'
    + '.jjp-dcols .jjp-fr{background:var(--jjp-bg);}'
    // Phones only: the card covers the list there, so it needs a way back. These
    // rules sit ABOVE the wide-screen block so that block can hide the button.
    + '.jjp-back{width:40px;height:40px;padding:0;border-radius:var(--radius-sm);display:flex;align-items:center;justify-content:center;flex:none;cursor:pointer;background:none;border:1px solid rgba(255,255,255,.4);color:#fff;}'
    + '@media(min-width:901px){#prospects-page{height:100vh;}.jjp-grid{grid-template-columns:minmax(340px,400px) minmax(0,1fr);}.jjp-door,.jjp-door.open{display:flex;flex-direction:column;position:relative;inset:auto;z-index:auto;overflow:hidden;border-radius:var(--radius);border:1px solid var(--jjp-line);}.jjp-back{display:none;}}'
    + '@media(max-width:900px){.jjp-shell{padding:14px 12px;}}'
    // Scroll quietly: a slim thumb shows under the mouse; the .jjp-fade at the
    // list's foot says 'more below' and fades out at the end (render toggles .off).
    + '.jjp-list,.jjp-dscroll,.jjp-sheet{scrollbar-width:thin;scrollbar-color:transparent transparent;}'
    + '.jjp-list:hover,.jjp-dscroll:hover,.jjp-sheet:hover{scrollbar-color:var(--border-strong) transparent;}'
    + '.jjp-list::-webkit-scrollbar,.jjp-dscroll::-webkit-scrollbar,.jjp-sheet::-webkit-scrollbar{width:9px;height:9px;}'
    + '.jjp-list::-webkit-scrollbar-track,.jjp-dscroll::-webkit-scrollbar-track,.jjp-sheet::-webkit-scrollbar-track{background:transparent;}'
    + '.jjp-list::-webkit-scrollbar-thumb,.jjp-dscroll::-webkit-scrollbar-thumb,.jjp-sheet::-webkit-scrollbar-thumb{background:transparent;border-radius:99px;}'
    + '.jjp-list:hover::-webkit-scrollbar-thumb,.jjp-dscroll:hover::-webkit-scrollbar-thumb,.jjp-sheet:hover::-webkit-scrollbar-thumb{background:var(--border-strong);}'
    + '.jjp-fade{position:sticky;bottom:0;height:46px;margin-top:-46px;flex:none;pointer-events:none;background:linear-gradient(to bottom,transparent,var(--jjp-card) 82%);transition:opacity .25s;}'
    + '.jjp-fade.off{opacity:0;}'
    // Past ~1240px a single column leaves half the card empty, so the boxes that
    // don't need full width pair up.
    + '@media(min-width:1240px){.jjp-dcols{display:grid;grid-template-columns:1fr 1fr;align-items:start;}.jjp-dbody{max-width:1100px;}}'
    + '@media(min-width:700px){.jjp-g3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;}.jjp-sheet-wide{max-width:760px;padding:28px;}}'
    // Pop-ups sit on body, outside the page, so they carry the card look themselves.
    + '.jjp-sheet{background:var(--surface);color:var(--text);border-radius:var(--radius-lg);padding:22px;width:94%;max-width:560px;max-height:88vh;overflow-y:auto;box-shadow:var(--shadow-lg);border:1px solid var(--border);font-family:\'Inter\',system-ui,sans-serif;}'
    + '.jjp-g2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;}'
    // Today and Follow-ups: short call rows in labelled groups. A row is an icon, a name
    // and one line, so ten and their headings fit a laptop screen; the outcome buttons
    // are on the card, not on every row. A row is a real button, so the keyboard reaches
    // it. --c is the type's colour and --cb its pale tint (see tint()).
    + '.jjp-grp{display:flex;justify-content:space-between;padding:10px 16px 5px;font-size:11px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;color:var(--jjp-dim);}'
    + '.jjp-call{font:inherit;text-align:left;width:100%;min-width:0;display:flex;gap:10px;align-items:center;padding:4px 10px 4px 7px;border:1px solid transparent;border-left:4px solid var(--c);border-radius:var(--radius-sm);background:var(--jjp-card);cursor:pointer;transition:background .15s;}'
    + '.jjp-call:hover{background:var(--jjp-hover);}'
    + '.jjp-call.on{background:var(--cb);border-color:var(--c);}'
    + '.jjp-call .tx{flex:1;min-width:0;}'
    + '.jjp-call-name{font-size:14.5px;font-weight:600;letter-spacing:-.2px;line-height:18px;color:var(--jjp-head);display:flex;gap:9px;align-items:center;}'
    + '.jjp-call-name > span:first-child{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
    + '.jjp-call-sub{display:block;font-size:12px;line-height:16px;color:var(--jjp-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
    + '.jjp-pill{flex:none;font-size:10.5px;font-weight:700;line-height:14px;padding:1px 7px;border-radius:6px;white-space:nowrap;letter-spacing:0;}'
    + '.jjp-nm{font-weight:700;color:color-mix(in srgb,var(--c) 78%,var(--jjp-head));}'
    + '.jjp-ico{flex:none;width:30px;height:30px;border-radius:9px;display:flex;align-items:center;justify-content:center;background:var(--cb);color:var(--c);}.jjp-ico svg{width:17px;height:17px;}'
    + '.jjp-call.on .jjp-ico{background:var(--c);color:#fff;}'
    + '.jjp-call.done{border-left-color:var(--jjp-line);}.jjp-call.done .jjp-call-name{color:var(--jjp-dim);}.jjp-call.done .jjp-call-name > span:first-child{text-decoration:line-through;}.jjp-call.done .jjp-nm{color:inherit;}.jjp-call.done:not(.on) .jjp-ico{background:var(--surface2);color:var(--jjp-dim);}'
    + '.jjp-call.fresh{animation:jjpRowIn .45s ease both;}.jjp-call.fresh .jjp-pill{animation:jjpPop .4s .25s cubic-bezier(.2,1.6,.4,1) both;}'
    + '@keyframes jjpRowIn{from{transform:translateX(-24px);opacity:0;}to{transform:none;opacity:1;}}'
    + '.jjp-call:focus-visible,.jjp-out:focus-visible,.jjp-tc:focus-visible,.jjp-tab:focus-visible,.jjp-back:focus-visible,.jjp-capbtn:focus-visible,.jjp-row:focus-visible,.jjp-opt:focus-visible{outline:2px solid var(--accent);outline-offset:2px;}.jjp-back:focus-visible,.jjp-capbtn:focus-visible,.jjp-tab:focus-visible,.jjp-phone:focus-visible{outline-color:#fff;outline-offset:-4px;}'
    + '.jjp-days{display:flex;gap:6px;flex-wrap:wrap;}'
    + '.jjp-typechips{display:flex;gap:5px;flex-wrap:wrap;}.jjp-typechips .jjp-tc{font-size:11.5px;padding:4px 8px;}'
    + '.jjp-tc{font:inherit;font-size:12.5px;font-weight:600;padding:5px 11px;border-radius:var(--radius-pill);border:1px solid var(--jjp-line);background:var(--jjp-card);color:var(--jjp-ink);cursor:pointer;}.jjp-tc.on{background:var(--jjp-sel);border-color:rgba(22,163,74,.45);color:var(--jjp-head);}'
    + '.jjp-nophone{margin:0 14px 12px;padding:9px 11px;border-radius:var(--radius-sm);background:color-mix(in srgb,#d97706 12%,var(--jjp-card));color:var(--jjp-head);font-size:12.5px;display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;}'
    // The call card: a cap in the type's colour, then the line to say, the number to
    // ring, who to ask for and how it went, all before anything that needs scrolling.
    + '.jjp-cap{background:var(--c);color:#fff;padding:14px 22px;display:flex;gap:14px;align-items:center;flex:none;}'
    + '.jjp-cap .jjp-ico{width:50px;height:50px;border-radius:14px;background:rgba(255,255,255,.2);color:#fff;}.jjp-cap .jjp-ico svg{width:27px;height:27px;}'
    + '.jjp-cap small{font-size:11px;font-weight:700;letter-spacing:.7px;text-transform:uppercase;}'
    + '.jjp-cap h2{font-size:23px;font-weight:800;letter-spacing:-.4px;line-height:1.12;margin:2px 0 3px;color:#fff;}'
    + '.jjp-cap p{margin:0;font-size:13px;}'
    + '.jjp-capbtn{font:inherit;font-size:13px;font-weight:600;padding:7px 13px;border-radius:var(--radius-sm);border:1px solid rgba(255,255,255,.4);background:rgba(0,0,0,.16);color:#fff;cursor:pointer;flex:none;}.jjp-capbtn:hover{background:rgba(0,0,0,.28);}'
    + '.jjp-dbody{display:flex;flex-direction:column;gap:14px;}'
    + '.jjp-say{border-left:5px solid var(--c);padding:2px 0 2px 16px;font-size:19px;font-weight:600;line-height:1.4;color:var(--jjp-head);}'
    + '.jjp-say b{display:block;font-size:11px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;color:var(--c);margin-bottom:6px;}'
    + '.jjp-phone{display:flex;align-items:center;gap:14px;background:#0c2f22;color:#fff;border-radius:var(--radius-lg);padding:11px 18px;text-decoration:none;}'
    + '.jjp-dial{width:48px;height:48px;border-radius:50%;background:#22c55e;color:#052e16;display:flex;align-items:center;justify-content:center;flex:none;}.jjp-dial svg{width:23px;height:23px;}'
    + '.jjp-phone b{font-size:30px;font-weight:800;letter-spacing:.6px;line-height:1;font-variant-numeric:tabular-nums;display:block;}.jjp-phone small{display:block;font-size:11.5px;font-weight:600;color:#bbf7d0;margin-top:4px;}'
    + '@media(max-width:600px){.jjp-phone b{font-size:23px;}.jjp-cap{padding:14px 16px;}.jjp-cap .jjp-ico{display:none;}.jjp-cap h2{font-size:20px;}}'
    + '.jjp-who{display:flex;gap:14px;align-items:center;flex-wrap:wrap;border-radius:var(--radius);padding:11px 16px;background:var(--cb);border:1px solid var(--c);}.jjp-who.none{background:var(--jjp-bg);border:1px dashed var(--jjp-line);}'
    + '.jjp-av{flex:none;width:44px;height:44px;border-radius:50%;background:var(--c);color:#fff;display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:800;}.jjp-who.none .jjp-av{background:var(--surface2);color:var(--jjp-dim);}'
    + '.jjp-wt{flex:1;min-width:170px;}.jjp-wt small{display:block;font-size:11px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;color:var(--jjp-dim);}.jjp-wt b{display:block;font-size:20px;font-weight:800;color:var(--jjp-head);line-height:1.15;}.jjp-wt span{font-size:13px;color:var(--jjp-ink);}.jjp-wt a{color:inherit;}'
    + '.jjp-wa{display:flex;gap:8px;flex-wrap:wrap;}'
    + '.jjp-cb{font:inherit;font-size:13px;font-weight:600;padding:8px 11px;min-height:36px;border-radius:var(--radius-sm);cursor:pointer;background:var(--jjp-card);border:1px solid var(--jjp-line);color:var(--jjp-head);white-space:nowrap;text-decoration:none;display:inline-flex;align-items:center;gap:6px;}'
    + '.jjp-cb:hover{background:var(--jjp-hover);}'
    + '.jjp-outs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;}'
    + '@media(max-width:1000px){.jjp-outs{grid-template-columns:repeat(2,minmax(0,1fr));}}'
    + '.jjp-out{font:inherit;font-size:14px;font-weight:700;padding:12px 6px;border-radius:var(--radius);border:2px solid var(--oc);background:var(--jjp-card);color:var(--oc);cursor:pointer;}.jjp-out:hover{background:var(--oc);color:#fff;}'
    + '.jjp-out.go{background:var(--accent-hero);border-color:var(--accent-hero);color:#052e16;}.jjp-out.go:hover{background:#1fb757;color:#052e16;}'
    + '.jjp-after{border-radius:var(--radius);padding:14px;background:var(--jjp-card);border:2px solid var(--oc);display:flex;flex-direction:column;gap:11px;}.jjp-after h4{margin:0;font-size:17px;font-weight:800;color:var(--oc);display:flex;justify-content:space-between;align-items:center;gap:10px;}'
    + '.jjp-after.nudge{animation:jjpShake .4s both;}'
    // Scrolled into view with room under it, so the toast never lands on Save.
    + '@media(min-width:901px){.jjp-after{scroll-margin-bottom:84px;}}'
    + '.jjp-f2{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;}'
    // Saving a call: one animation per outcome over the card, then the card leaves its
    // own way. .jjp-playing is on the card while it lasts (the Permits tab's card too).
    + '.jjp-playing{overflow:hidden !important;}'
    + '.jjp-flash{position:absolute;inset:0;z-index:6;display:flex;flex-direction:column;gap:6px;align-items:center;justify-content:center;text-align:center;background:color-mix(in srgb,var(--jjp-card) 93%,transparent);animation:jjpFade .18s ease both;}'
    + '@keyframes jjpFade{from{opacity:0;}to{opacity:1;}}'
    + '.jjp-fi{position:relative;width:112px;height:112px;border-radius:50%;background:var(--oc);display:flex;align-items:center;justify-content:center;animation:jjpPop .42s cubic-bezier(.2,1.6,.4,1) both;box-shadow:0 10px 30px color-mix(in srgb,var(--oc) 40%,transparent);}'
    + '.jjp-fi svg{width:62px;height:62px;}'
    + '@keyframes jjpPop{from{transform:scale(0);}to{transform:scale(1);}}'
    + '.jjp-fh{font-size:38px;font-weight:800;letter-spacing:-.5px;color:var(--oc);margin-top:10px;animation:jjpRise .35s .2s ease both;}'
    + '.jjp-fc{font-size:15px;font-weight:600;color:var(--jjp-ink);animation:jjpRise .35s .32s ease both;}'
    + '@keyframes jjpRise{from{opacity:0;transform:translateY(12px);}to{opacity:1;transform:none;}}'
    + '.jjp-draw{stroke-dasharray:32;stroke-dashoffset:32;animation:jjpDraw .4s .3s ease forwards;}.jjp-draw.d2{animation-delay:.48s;}'
    + '@keyframes jjpDraw{to{stroke-dashoffset:0;}}'
    + '.f-booked .jjp-fi::after{content:"";position:absolute;inset:-4px;border-radius:50%;border:5px solid #22c55e;animation:jjpBurst .9s .25s ease-out both;}'
    + '@keyframes jjpBurst{from{transform:scale(1);opacity:.9;}to{transform:scale(2.4);opacity:0;}}'
    + '.f-booked .jjp-fh{font-size:50px;animation:jjpSlam .4s .22s cubic-bezier(.2,1.7,.4,1) both;}'
    + '@keyframes jjpSlam{from{opacity:0;transform:scale(2.6) rotate(-8deg);}to{opacity:1;transform:scale(1) rotate(-3deg);}}'
    + '.jjp-playing.hit{animation:jjpShake .4s .32s both;}'
    + '@keyframes jjpShake{0%,100%{transform:none;}20%{transform:translate(-5px,3px);}40%{transform:translate(5px,-3px);}60%{transform:translate(-3px,2px);}80%{transform:translate(2px,-1px);}}'
    + '.jjp-ringing{transform-box:fill-box;transform-origin:center;animation:jjpRinging .16s linear 6 alternate;}'
    + '@keyframes jjpRinging{from{transform:rotate(-14deg);}to{transform:rotate(14deg);}}'
    + '.jjp-wave{opacity:0;animation:jjpWave .5s ease-out 2;}.jjp-wave.w2{animation-delay:.14s;}'
    + '@keyframes jjpWave{0%{opacity:0;}40%{opacity:1;}100%{opacity:0;}}'
    + '.jjp-hand{transform-box:view-box;transform-origin:12px 12px;animation:jjpSpin .9s cubic-bezier(.4,0,.2,1) both;}.jjp-hand.slow{animation-name:jjpSpinSlow;}'
    + '@keyframes jjpSpin{from{transform:rotate(0);}to{transform:rotate(720deg);}}'
    + '@keyframes jjpSpinSlow{from{transform:rotate(0);}to{transform:rotate(60deg);}}'
    + '.jjp-playing.ex-booked{animation:jjpExUp .42s ease forwards;}.jjp-playing.ex-noanswer{animation:jjpExDown .42s ease forwards;}.jjp-playing.ex-callback{animation:jjpExRight .42s ease forwards;}.jjp-playing.ex-no{animation:jjpExFade .42s ease forwards;}'
    + '@keyframes jjpExUp{to{transform:translateY(-36px) scale(1.03);opacity:0;}}'
    + '@keyframes jjpExDown{to{transform:translateY(44px);opacity:0;}}'
    + '@keyframes jjpExRight{to{transform:translateX(70px) rotate(2deg);opacity:0;}}'
    + '@keyframes jjpExFade{to{transform:scale(.93);opacity:0;filter:grayscale(1);}}'
    + '.jjp-confetti{position:absolute;top:110px;left:50%;width:9px;height:14px;border-radius:2px;pointer-events:none;z-index:7;animation:jjpFall 1.5s ease-out forwards;}'
    + '@keyframes jjpFall{from{transform:translate(0,0) rotate(0);opacity:1;}to{transform:translate(var(--dx),var(--dy)) rotate(var(--rot));opacity:0;}}'
    + '@media(prefers-reduced-motion:reduce){.jjp-btn{transition:none;}.jjp-playing,.jjp-flash,.jjp-flash *,.jjp-flash *::after,.jjp-call,.jjp-call .jjp-pill,.jjp-after,.jjp-ring *{animation:none !important;transition:none !important;}.jjp-draw{stroke-dashoffset:0;}.jjp-wave{opacity:1;}}';
    var el = document.createElement('style');
    el.id = 'jjp-style';
    el.textContent = css;
    document.head.appendChild(el);
  }

  // Category and tag colours were picked for a dark page. As text on a light card
  // they are mixed toward the text colour so they stay readable.
  function ink(c){ return 'color-mix(in srgb,' + c + ' 40%,var(--jjp-head))'; }

  // A deep colour per business type: it runs down the type's rows and across the top
  // of its call card, so a roofer and a property manager look different at a glance.
  var DEEP = { roofing:'#7f1d1d', building:'#4d7c0f', restoration:'#6d28d9', property:'#0f766e', shopyard:'#075985',
               'public':'#a16207', estate:'#a21caf', landscape:'#166534', other:'#475569', permit:'#c2410c' };
  var SV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">';
  var CICO = {
    roofing:     SV + '<path d="M3 12l9-8 9 8"/><path d="M6 10v10h12V10"/><path d="M9 4.5V3h3"/></svg>',
    building:    SV + '<path d="M14 6l4 4"/><path d="M3 21l9-9"/><path d="M12 4l8 8-3 3-8-8z"/></svg>',
    restoration: SV + '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/></svg>',
    property:    SV + '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-4h4v4"/></svg>',
    shopyard:    SV + '<path d="M3 9l9-5 9 5v11H3z"/><path d="M8 20v-7h8v7"/></svg>',
    'public':    SV + '<path d="M3 9l9-5 9 5"/><path d="M5 9v9M9.5 9v9M14.5 9v9M19 9v9M3 20h18"/></svg>',
    estate:      SV + '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/></svg>',
    landscape:   SV + '<path d="M12 3l5 7h-3l4 6H6l4-6H7z"/><path d="M12 16v5"/></svg>',
    other:       SV + '<circle cx="12" cy="12" r="8"/><path d="M12 8v4M12 16h.01"/></svg>',
    permit:      SV + '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/></svg>'
  };
  // The four ways a call ends: key, label, colour.
  var OUTS = [['booked','Booked','#15803d'], ['noanswer','No answer','#475569'], ['callback','Call back','#b45309'], ['no','Not interested','#b42318']];

  var ICON = {
    phone:'<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M5.5 3h3.2l1.7 4.3-2.2 1.4a11.5 11.5 0 0 0 5.1 5.1l1.4-2.2L20 13.3v3.2a1.5 1.5 0 0 1-1.6 1.5A15.9 15.9 0 0 1 4 4.6 1.5 1.5 0 0 1 5.5 3z"/></svg>',
    chev:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
    back:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
    tick:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5l5 5 10-11"/></svg>',
    plus:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>'
  };

  // Every follow-up whose date has come, across every town — the day's call
  // list. Deliberately ignores the distance/type filters: due is due.
  function dueList(){
    return S.rows.filter(function(p){
      return !p.self_hauls && p.next_action_date && p.next_action_date <= today();
    }).sort(function(a,b){ return String(a.next_action_date).localeCompare(String(b.next_action_date)); });
  }

  function backBar(title, sub){
    return '<div style="display:flex;align-items:center;gap:11px;padding:16px 16px 12px">'
      + '<button type="button" class="jjp-fr" aria-label="Back to the towns" style="width:40px;height:40px;padding:0;border-radius:var(--radius-sm);display:flex;'
        + 'align-items:center;justify-content:center;flex:none;cursor:pointer;color:var(--jjp-ink)" '
        + 'onclick="JJProspects.back()">' + ICON.back + '</button>'
      + '<div style="flex:1;min-width:0">'
        + '<div style="font-size:20px;font-weight:700;letter-spacing:-.5px;color:var(--jjp-head);'
          + 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + title + '</div>'
        + '<div style="font-size:12.5px;color:var(--jjp-dim);margin-top:1px">' + sub + '</div>'
      + '</div></div>';
  }

  function segRow(pairs, current, fn){
    return '<div style="display:flex;gap:7px;padding:0 16px 12px">'
      + pairs.map(function(s){
          return '<button type="button" class="jjp-opt' + (current===s[0] ? ' on' : '') + '" data-k="seg:' + s[0] + '" style="flex:1;min-height:40px;'
            + 'font-size:13px" onclick="JJProspects.' + fn + '(\'' + s[0] + '\')">' + s[1] + '</button>';
        }).join('')
      + '</div>';
  }

  // Businesses as short call rows: the same row the Today list uses.
  function rowsBlock(list){
    return callsBlock(list.map(function(p){
      return prospectRow(p, !!(p.next_action_date && p.next_action_date <= today()));
    }));
  }

  // Businesses in the order the sort asks for. Priority is the default: A first, and
  // within a rank the ones nobody has called yet.
  function sortedDoors(list){
    var c = list.slice();
    if(S.dsort==='type'){
      c.sort(function(a,b){
        var d = catOf(a.biz_type)[1].localeCompare(catOf(b.biz_type)[1]);
        return d || String(a.business_name||'').localeCompare(String(b.business_name||''));
      });
    } else if(S.dsort==='name'){
      c.sort(function(a,b){ return String(a.business_name||'').localeCompare(String(b.business_name||'')); });
    } else {
      c.sort(function(a,b){
        var d = priRank(a) - priRank(b);
        if(d) return d;
        d = (lastVisit(a.id)?1:0) - (lastVisit(b.id)?1:0);
        if(d) return d;
        return String(a.business_name||'').localeCompare(String(b.business_name||''));
      });
    }
    return c;
  }

  // ── Today and Follow-ups ─────────────────────────────────────────────────
  // A business and a permit lead become the same row shape, so one list can
  // hold both: { src:'p' prospect | 'l' permit lead, id, name, phone, pill, sub }.
  function leads(){ return JJPermitLeads.list(); }
  function hasPhone(v){ return String(v||'').replace(/[^0-9]/g,'').length >= 7; }
  // A contact read off the business's own website: contact_source holds the page it came
  // from until someone confirms it.
  function fromSite(p){ return /^https?:/.test(p.contact_source||''); }

  function prospectRow(p, due){
    var cat = catOf(p.biz_type), m = minutesFor(p.city), lv = lastVisit(p.id), pri = prioOf(p);
    return { src:'p', id:p.id, name:p.business_name || '(no name)', phone:p.phone || '',
      cat: cat[0], contact: p.contact_name || '',
      // For the phone app: where the door is, the line to open with, who to ask for.
      addr: [p.address, p.city].filter(Boolean).join(', '), opener: p.biz_type ? cat[3] : '',
      ask: p.contact_name ? p.contact_name + (p.contact_title ? ', ' + p.contact_title : '') + (fromSite(p) ? ' (from their website)' : '')
                          : (p.biz_type ? cat[4] : ''),
      pill: due ? ['Follow-up due', '#fbbf24'] : (pri ? ['Priority ' + pri, PRI[pri][2]] : null),
      sub: [ p.biz_type ? cat[1] : '', p.city || '', m !== null ? m + ' min out' : '',
             lv ? 'last ' + fdate(lv.visited_on) + (lv.outcome ? ', ' + lv.outcome : '') : stageLabel(p).toLowerCase() ]
           .filter(Boolean).join(' · ') };
  }
  function leadRow(x){
    var i = JJPermitLeads.callInfo(x);
    return { src:'l', id:x.id, name:i.title, phone:i.phone, sub:i.sub,
      addr: [x.address, x.town].filter(Boolean).join(', '), opener:'', ask:'',
      pill: i.pot === 'due' ? ['Follow-up due', '#fbbf24']
          : (i.past ? ['Past customer', '#86efac'] : ['Permit · ' + i.age, '#fb923c']) };
  }

  // Every follow-up whose day has come, businesses and permit leads together.
  function followRows(){
    var out = dueList().map(function(p){ return prospectRow(p, true); });
    leads().forEach(function(x){ if(JJPermitLeads.callInfo(x).pot === 'due') out.push(leadRow(x)); });
    return out;
  }

  // The businesses to call, in order. Priority A before B before C; inside a rank, one
  // from each type in turn, the types that are busy this season first, and inside a type
  // the nearest first. Ties break on the record id, which is random: before this the list
  // was the 144 nearest Priority A businesses in A-to-Z order, so it never left the A's.
  var WINTER_TYPES = ['property','restoration','estate','shopyard','public','building','roofing','landscape','other'];
  var SUMMER_TYPES = ['roofing','building','landscape','property','restoration','estate','shopyard','public','other'];
  function isWinter(){ var m = new Date().getMonth(); return m >= 10 || m <= 2; }   // November to March
  function mixByType(list){
    var types = isWinter() ? WINTER_TYPES : SUMMER_TYPES, out = [];
    [0,1,2,3].forEach(function(rank){
      var by = {};
      list.forEach(function(p){
        if(priRank(p) !== rank) return;
        var k = catOf(p.biz_type)[0];
        (by[k] = by[k] || []).push(p);
      });
      types.forEach(function(k){
        if(by[k]) by[k].sort(function(a,b){
          var am = minutesFor(a.city), bm = minutesFor(b.city);
          var d = (am === null ? 9999 : am) - (bm === null ? 9999 : bm);
          return d || String(a.id).localeCompare(String(b.id));
        });
      });
      for(var more = true; more;){
        more = false;
        types.forEach(function(k){
          if(by[k] && by[k].length){ out.push(by[k].shift()); more = true; }
        });
      }
    });
    return out;
  }

  // One business's (or lead's) log, newest first: was it contacted today, and was today
  // the first time ever?
  function calledOn(list){ return !!(list && list.length) && String(list[0].visited_on) === today(); }
  function firstToday(list){ return calledOn(list) && String(list[list.length - 1].visited_on) === today(); }

  // The day's short list, in three groups. Follow-ups come first because a promise was
  // made. The rest of the ten is shared: up to five fresh permit leads there is a number
  // for (past customers ahead of companies, newest permit first) and the best businesses
  // nobody has called yet (mixByType). Businesses are listed ahead of permits, which have
  // a tab of their own.
  //
  // The ten are the day's plan, worked out as things stood this morning: a call takes its
  // row off and lets nothing else in, so the list runs down to done and never reshuffles
  // under the caller. The phone app has no other tab to carry on with, so there the list
  // keeps refilling (refill = true).
  var TODAY_SIZE = 10, TODAY_LEADS = 5;
  function todayGroups(refill){
    var all = followRows(), dueKeys = {};
    all.forEach(function(r){ dueKeys[keyOf(r)] = true; });
    // One contacted today and still due (a visit with no new date) is done for today.
    var due = all.filter(function(r){ return !calledOn((r.src === 'l' ? S.leadVisits : S.visits)[r.id]); });
    var hot = leads().filter(function(x){
      var i = JJPermitLeads.callInfo(x);
      if(!i.hot || !hasPhone(i.phone)) return false;
      return (i.open && !i.waiting) || (!refill && firstToday(S.leadVisits[x.id]));
    }).sort(function(a,b){
      var d = (JJPermitLeads.callInfo(b).past ? 1 : 0) - (JJPermitLeads.callInfo(a).past ? 1 : 0);
      return d || String(b.issued_on).localeCompare(String(a.issued_on)) || a.id - b.id;
    });
    var fresh = mixByType(S.rows.filter(function(p){
      if(!hasPhone(p.phone)) return false;
      if(!refill && firstToday(S.visits[p.id])) return true;
      return !p.self_hauls && (p.stage||'new') === 'new' && !lastVisit(p.id) && !p.next_action_date;
    }));
    // Follow-ups already done today still hold their places in the ten. The log says which
    // calls those were: a repeat call nobody was due is not one of them.
    var followed = 0, t = today();
    var countFollowed = function(prefix, lists){
      Object.keys(lists).forEach(function(id){
        if(!dueKeys[prefix + id] && lists[id].some(function(v){ return String(v.visited_on) === t && v.kind === 'follow-up'; })) followed++;
      });
    };
    if(!refill){ countFollowed('p:', S.visits); countFollowed('l:', S.leadVisits); }
    var room = Math.max(0, TODAY_SIZE - all.length - followed);
    var nLeads = Math.min(hot.length, TODAY_LEADS, room);
    var nBiz = Math.min(fresh.length, room - nLeads);
    // Businesses ran out: permits take the places that are left.
    nLeads += Math.min(hot.length - nLeads, room - nLeads - nBiz);
    return {
      due: due,
      biz: fresh.slice(0, nBiz).filter(function(p){ return !calledOn(S.visits[p.id]); })
        .map(function(p){ return prospectRow(p, false); }),
      // One put back on the list after a wrong tap is there to call again.
      leads: hot.slice(0, nLeads).filter(function(x){ return x.state === 'new' || !calledOn(S.leadVisits[x.id]); }).map(leadRow)
    };
  }
  // The same list flat, top to bottom. The phone app reads this too (phoneRows).
  function todayRows(refill){
    var g = todayGroups(refill);
    return g.due.concat(g.biz, g.leads);
  }

  // Which row is open in the card: 'p:<business id>' or 'l:<permit lead id>'.
  function keyOf(c){ return c.src + ':' + c.id; }
  function selKey(){ return S.selLead ? 'l:' + S.selLead : (S.sel ? 'p:' + S.sel : ''); }

  // The type's colour for one row or card: a business by its type, a permit lead in orange.
  function tint(k){
    var c = DEEP[k] || DEEP.other;
    return '--c:' + c + ';--cb:color-mix(in srgb,' + c + ' 13%,var(--jjp-card))';
  }
  function callHtml(c){
    var arg = '\'' + c.src + '\',\'' + c.id + '\'';
    var kind = c.src === 'l' ? 'permit' : (c.cat || 'other');
    return '<button type="button" class="jjp-call' + (selKey() === keyOf(c) ? ' on' : '') + (c.done ? ' done' : '') + (c.fresh ? ' fresh' : '')
        + '" data-k="' + keyOf(c) + '" style="' + tint(kind) + '" onclick="JJProspects.pickRow(' + arg + ')">'
      + '<span class="jjp-ico">' + CICO[kind] + '</span>'
      + '<span class="tx"><span class="jjp-call-name"><span>' + esc(c.name) + '</span>'
        + (c.pill ? '<span class="jjp-pill" style="background:' + c.pill[1] + '2e;color:' + ink(c.pill[1]) + '">'
            + esc(c.pill[0]) + '</span>' : '')
      + '</span>'
      + '<span class="jjp-call-sub">' + (c.contact ? '<span class="jjp-nm">' + esc(c.contact) + '</span> · ' : '') + esc(c.sub) + '</span></span>'
      + '</button>';
  }
  function callsBlock(rows){
    return '<div style="display:flex;flex-direction:column;gap:4px;padding:0 14px">' + rows.map(callHtml).join('') + '</div>';
  }
  function groupHtml(label, rows){
    if(!rows.length) return '';
    return '<div class="jjp-grp"><span>' + label + '</span><span>' + rows.length + '</span></div>' + callsBlock(rows);
  }
  function emptyHtml(text){
    return '<div style="padding:36px 24px;text-align:center;color:var(--jjp-dim);font-size:14px;line-height:1.5">' + text + '</div>';
  }

  // Everyone contacted today, newest first, each tagged with how it went. The ring counts
  // these, so it and the list can never disagree.
  var LOG_KEY = { 'booked':'booked', 'no answer':'noanswer', 'call back':'callback', 'not interested':'no' };
  function calledToday(){
    var seen = {}, out = [], t = today();
    S.log.forEach(function(v){
      if(String(v.visited_on) !== t) return;
      var key = v.prospect_id ? 'p:' + v.prospect_id : 'l:' + v.permit_lead_id;
      if(seen[key]) return;
      seen[key] = true;
      var rec = (v.prospect_id ? S.rows : leads()).find(function(x){ return String(x.id) === key.slice(2); });
      if(!rec || (!v.prospect_id && rec.state === 'new')) return;      // gone, or put back on the list
      var r = v.prospect_id ? prospectRow(rec, false) : leadRow(rec);
      r.done = true;
      r.fresh = (S.justDone === key);
      var o = OUTS.find(function(x){ return x[0] === LOG_KEY[v.outcome]; }), word = v.outcome || v.kind || 'logged';
      r.pill = o ? [o[1], o[2]] : [word.charAt(0).toUpperCase() + word.slice(1), '#475569'];   // a visit's own words
      out.push(r);
    });
    return out;
  }

  // This week's activity, Monday on. Counts contacts, never dollars.
  function score(){
    var from = weekStart(), s = { calls:0, reached:0, booked:0 };
    S.log.forEach(function(v){
      if(String(v.visited_on) < from) return;
      s.calls++;
      if(v.outcome !== 'no answer' && v.spoke_to !== 'nobody in') s.reached++;
      if(v.outcome === 'booked') s.booked++;
    });
    return s;
  }

  // Rows whose tag would only repeat the heading above them.
  function plain(rows){ rows.forEach(function(r){ r.pill = null; }); return rows; }
  function todayHtml(){
    var g = todayGroups(), called = calledToday();
    return (g.due.length + g.biz.length + g.leads.length
          ? groupHtml('Follow-ups due', plain(g.due)) + groupHtml('Businesses to call', plain(g.biz)) + groupHtml('Fresh permits', g.leads)
          : emptyHtml(called.length ? 'That’s today’s list done. The Businesses tab has more if you want to keep going.'
                                    : 'Nothing left to call today. The Businesses tab has the full list.'))
      + groupHtml('Called today', called)
      + '<div class="jjp-fade"></div>';
  }
  function followHtml(){
    var rows = plain(followRows());
    return (rows.length
        ? groupHtml('Follow-ups whose day has come', rows)
        : emptyHtml('Nothing due. A call marked “Call back” or “No answer” lands here on its day.'))
      + '<div class="jjp-fade"></div>';
  }

  // Every business still on the list (a self-hauler is out of it).
  function businessCount(){
    return S.rows.filter(function(p){ return !p.self_hauls; }).length;
  }
  // The tab bar, part of headHtml.
  function tabsHtml(active){
    var t = function(key, label, n){
      return '<button type="button" class="jjp-tab' + (active === key ? ' on' : '') + '" data-k="tab:' + key + '" onclick="JJProspects.tab(\'' + key + '\')">'
        + label + '<span class="n">' + n + '</span></button>';
    };
    return '<div class="jjp-tabs">'
      + t('today', 'Today', todayRows().length)
      + t('towns', 'Businesses', businessCount())
      + t('permits', 'Permits', leads().filter(function(x){ return JJPermitLeads.callInfo(x).open; }).length)
      + t('due', 'Follow-ups', followRows().length)
      + '</div>';
  }

  // The band across the top: a ring that fills toward the day's ten calls, the page's
  // name and what is left, the week in three numbers, and the tabs. The Permits screen
  // draws the same one (JJProspects.head).
  var RING_C = 2 * Math.PI * 30;
  function ringOffset(n){ return (RING_C * (1 - Math.min(1, n / TODAY_SIZE))).toFixed(1); }
  function daySub(active, called){
    var left = todayRows().length;
    if(left) return left + ' still on today’s list.' + (active === 'today' && todayGroups().biz.length
      ? ' Businesses: top priority, close by, mixed types, ' + (isWinter() ? 'winter' : 'summer') + '-busy first.' : '');
    return called ? 'Today’s list is done. The Businesses tab has more if you want to keep going.'
      : 'Nothing to call today. The Businesses tab has the full list.';
  }
  function headHtml(active){
    var s = score(), n = calledToday().length;
    return '<div class="jjp-band">'
      + '<div class="jjp-ring" role="img" aria-label="' + n + ' of ' + TODAY_SIZE + ' called today">'
        + '<svg viewBox="0 0 72 72" aria-hidden="true"><circle class="t" cx="36" cy="36" r="30"/>'
        + '<circle class="f" cx="36" cy="36" r="30" stroke-dasharray="' + RING_C.toFixed(1) + '" stroke-dashoffset="' + ringOffset(n) + '"/></svg>'
        + '<div>' + n + '/' + TODAY_SIZE + '<small>today</small></div></div>'
      + '<div class="jjp-bt"><div class="jjp-title">Prospects</div><div class="jjp-sub">' + daySub(active, n) + '</div></div>'
      + '<div class="jjp-stats"><div class="jjp-stat"><b>' + s.calls + '</b><span>Calls this week</span></div>'
        + '<div class="jjp-stat"><b>' + s.reached + '</b><span>Reached</span></div>'
        + '<div class="jjp-stat"><b>' + s.booked + '</b><span>Booked</span></div></div>'
      + tabsHtml(active) + '</div>';
  }
  // The ring fills from where it last stood, so a saved call visibly moves it. Run after
  // anything draws the band.
  function ringTick(el){
    var f = el.querySelector('.jjp-ring .f'), n = calledToday().length;
    if(S.ringShown !== null && S.ringShown !== n){
      f.style.transition = 'none';
      f.style.strokeDashoffset = ringOffset(S.ringShown);
      f.getBoundingClientRect();
      f.style.transition = '';
      f.style.strokeDashoffset = ringOffset(n);
      el.querySelector('.jjp-ring').classList.add('bump');
    }
    S.ringShown = n;
  }

  // Business types as buttons (the filter used to hide in a drop-down). "Other" only when
  // some business is one.
  var TYPE_SHORT = { roofing:'Roofing', building:'Builders', restoration:'Restoration', property:'Property', shopyard:'Shop & Yard',
                     'public':'Public', estate:'Estate', landscape:'Landscape', other:'Other' };
  function typeChips(){
    var chip = function(k, label){
      return '<button type="button" class="jjp-tc' + (S.cat === k ? ' on' : '') + '" data-k="cat:' + k + '" onclick="JJProspects.setCat(\'' + k + '\')">' + esc(label) + '</button>';
    };
    return '<div class="jjp-typechips">' + chip('', 'All types')
      + CATS.filter(function(c){ return c[0] !== 'other' || S.rows.some(function(p){ return p.biz_type === 'other'; }); })
          .map(function(c){ return chip(c[0], TYPE_SHORT[c[0]]); }).join('') + '</div>';
  }

  // Businesses with no phone number can never reach the Today list. Say so, and list them.
  function noPhoneList(){
    return S.rows.filter(function(p){ return !p.self_hauls && !hasPhone(p.phone); });
  }
  function noPhoneNote(){
    var n = noPhoneList().length;
    if(!n) return '';
    return '<div class="jjp-nophone"><span><b>' + n + '</b> can’t be called yet: <b>no phone number</b></span>'
      + '<button type="button" class="jjp-tc" onclick="JJProspects.only(\'nophone\')">Show them</button></div>';
  }

  // The businesses the Businesses tab is listing, in the order it lists them. null on its
  // first screen, which lists towns.
  function bizList(){
    if(S.only === 'nophone') return sortedDoors(noPhoneList());
    if(S.q.trim()){
      var town = S.town; S.town = '';            // search always looks everywhere
      var hits = visible(); S.town = town;
      return sortedDoors(hits);
    }
    return S.town ? sortedDoors(round().byTown[S.town] || []) : null;
  }

  function listHtml(){
    if(S.tab === 'today') return todayHtml();
    if(S.tab === 'due') return followHtml();
    var shown = bizList();
    if(S.only === 'nophone'){
      return backBar('No phone number yet', shown.length + (shown.length===1?' business':' businesses')
          + '. Open one, look the number up, and add it with Edit.')
        + rowsBlock(shown)
        + '<div class="jjp-fade"></div>';
    }

    // ── Search: flat matches across every town ─────────────────────────────
    if(S.q.trim()){
      return '<div style="padding:16px 18px 10px">'
        + '<input id="jjp-q" class="jjp-in" type="text" placeholder="Search a name, town or phone…" '
          + 'value="' + attr(S.q) + '" oninput="JJProspects.setQ(this.value)">'
        + '<div style="padding-top:9px">' + typeChips() + '</div>'
        + '<div style="font-size:13px;color:var(--jjp-dim);padding:10px 4px 2px">'
          + shown.length + (shown.length===1?' match':' matches')
          + ' · <span style="color:var(--jjp-green-lt);cursor:pointer" onclick="JJProspects.setQ(\'\')">clear</span></div>'
        + '</div>'
        + rowsBlock(shown)
        + '<div class="jjp-fade"></div>';
    }

    // ── One town open: its businesses, best calls first ────────────────────
    if(S.town){
      var m1 = minutesFor(S.town);
      return backBar(esc(S.town), shown.length + (shown.length===1?' business':' businesses')
          + (m1 !== null ? ' · ' + m1 + ' min out' : ''))
        + segRow([['pri','Priority'],['type','Type'],['name','Name']], S.dsort, 'setDsort')
        + '<div style="padding:0 16px 10px">' + typeChips() + '</div>'
        + (shown.length ? rowsBlock(shown)
            : '<div style="padding:36px 24px;text-align:center;color:var(--jjp-dim);font-size:14px">'
              + 'No businesses here match the filters.</div>')
        + '<div class="jjp-fade"></div>';
    }

    // ── Towns: the starting screen ─────────────────────────────────────────
    var r = round();

    var head = '<div style="padding:14px 18px 0">'
      + '<div style="display:flex;align-items:flex-end;gap:16px">'
        + '<div style="font-size:34px;font-weight:800;line-height:1;letter-spacing:-1px;color:var(--jjp-head)">'
          + r.count + '</div>'
        + '<div style="padding-bottom:1px">'
          + '<div style="font-size:15px;font-weight:700;color:var(--jjp-head)">'
            + (r.count===1 ? 'business' : 'businesses') + '</div>'
          + '<div style="font-size:13.5px;color:var(--jjp-dim);margin-top:3px">'
            + r.order.length + (r.order.length===1?' town':' towns')
          + '</div>'
        + '</div>'
      + '</div></div>';

    var controls = '<div style="padding:14px 18px 10px;display:flex;flex-direction:column;gap:9px">'
      + '<div style="display:flex;gap:9px">'
        + '<input id="jjp-q" class="jjp-in" type="text" placeholder="Name, town or phone…" value="' + attr(S.q) + '" '
          + 'oninput="JJProspects.setQ(this.value)" style="flex:1.3;min-width:0">'
        + '<select class="jjp-in" onchange="JJProspects.setBand(this.value)" style="flex:1;min-width:0">'
          + '<option value="">Any distance</option>'
          + ['15','25','35','45','60'].map(function(b){
              return '<option value="' + b + '"' + (S.band===b?' selected':'') + '>Within ' + b + ' min</option>';
            }).join('')
        + '</select>'
      + '</div>' + typeChips() + '</div>';

    var actions = '<div style="padding:0 18px 12px;display:flex;gap:9px">'
      + '<button class="jjp-btn jjp-btn-q jjp-sm" style="flex:1" onclick="JJProspects.importCsv()">Import a list</button>'
      + '<button class="jjp-btn jjp-btn-go jjp-sm" style="flex:1" onclick="JJProspects.add()">'
      + ICON.plus + 'Add one</button></div>';

    var body;
    if(!S.rows.length){
      body = '<div style="padding:46px 24px;text-align:center">'
        + '<div style="font-size:17px;font-weight:600;color:var(--jjp-head);margin-bottom:8px">No prospects yet</div>'
        + '<div style="font-size:14px;color:var(--jjp-dim);max-width:340px;margin:0 auto 18px;line-height:1.5">'
        + 'Bring a list in with Import, or add businesses as you come across them. '
        + 'Then pick a town and start calling.</div>'
        + '<button class="jjp-btn jjp-btn-go jjp-sm" onclick="JJProspects.add()">Add the first one</button></div>';
    } else if(!r.count){
      body = '<div style="padding:40px 24px;text-align:center;color:var(--jjp-dim);font-size:14px">'
        + 'Nothing matches those filters.<br><button class="jjp-btn jjp-btn-q jjp-sm" style="margin-top:14px" '
        + 'onclick="JJProspects.clear()">Clear filters</button></div>';
    } else {
      var order = r.order.slice();
      if(S.tsort==='az') order.sort(function(a,b){ return a.localeCompare(b); });
      else if(S.tsort==='count') order.sort(function(a,b){ return r.byTown[b].length - r.byTown[a].length; });
      // 'near' keeps round()'s nearest-first order.

      body = segRow([['near','Nearest'],['az','A–Z'],['count','Largest']], S.tsort, 'setTsort')
        + '<div style="display:flex;flex-direction:column;gap:8px;padding:0 14px">'
        + order.map(function(t){
            var m = minutesFor(t);
            return '<button type="button" class="jjp-row jjp-fr" data-k="town:' + attr(t) + '" onclick="JJProspects.openTown(\'' + attr(t) + '\')">'
              + '<span style="flex:1;min-width:0">'
                + '<span style="display:block;font-size:16.5px;font-weight:600;letter-spacing:-.35px;color:var(--jjp-head);'
                  + 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(t) + '</span>'
                + (m !== null ? '<span style="display:block;font-size:12px;margin-top:3px;color:var(--jjp-dim)">' + m + ' min out</span>' : '')
              + '</span>'
              + '<span style="font-size:16px;font-weight:700;'
                + 'font-variant-numeric:tabular-nums;color:var(--jjp-green-lt)">' + r.byTown[t].length + '</span>'
              + '<span style="color:var(--jjp-faint);flex:none">' + ICON.chev + '</span>'
              + '</button>';
          }).join('')
        + '</div>';
    }

    return head + controls + actions + noPhoneNote() + body + '<div class="jjp-fade"></div>';
  }

  // ── The call card (right pane / full screen on a phone) ──────────────────
  // Its coloured top: the type's icon and name, who it is, and one line about them.
  // back = the code its back button (phones only) runs.
  function capHtml(kind, small, title, sub, back, btn){
    return '<div class="jjp-cap" style="' + tint(kind) + '">'
      + '<button type="button" class="jjp-back" aria-label="Back to the list" onclick="' + back + '">' + ICON.back + '</button>'
      + '<span class="jjp-ico">' + CICO[kind] + '</span>'
      + '<div style="flex:1;min-width:0"><small>' + esc(small) + '</small><h2>' + esc(title) + '</h2><p>' + esc(sub) + '</p></div>'
      + (btn || '') + '</div>';
  }
  // The number to ring, big. ask = the small line under it.
  function phoneHtml(phone, ask){
    var tel = String(phone||'').replace(/[^0-9+]/g,'');
    return tel ? '<a class="jjp-phone" href="tel:' + attr(tel) + '"><span class="jjp-dial">' + ICON.phone + '</span>'
      + '<span><b>' + esc(phone) + '</b>' + (ask ? '<small>' + esc(ask) + '</small>' : '') + '</span></a>' : '';
  }
  // The four outcome buttons, for a business and a permit lead alike. call(key) gives the
  // code one of them runs; words replaces some of the labels, by key.
  function outsHtml(call, words){
    return '<div class="jjp-outs">' + OUTS.map(function(o){
      return '<button type="button" class="jjp-out' + (o[0]==='booked' ? ' go' : '') + '" data-k="out:' + o[0] + '" style="--oc:' + o[2] + '" onclick="' + call(o[0]) + '">'
        + ((words && words[o[0]]) || o[1]) + '</button>';
    }).join('') + '</div>';
  }
  function bodyHtml(kind, inner){
    return '<div class="jjp-dscroll" style="flex:1;overflow-y:auto;padding:18px 22px 22px;' + tint(kind) + '">'
      + '<div class="jjp-dbody">' + inner + '</div></div>';
  }
  // Nobody has answered yet is not the same as nobody has called.
  function stageLabel(p){
    return (p.stage||'new') === 'new' && lastVisit(p.id) ? 'Not reached yet' : stageMeta(p.stage)[1];
  }

  // A permit lead's card, here and on the Permits tab: this page's heading and number to
  // ring, and the lead's own pieces from inner(number).
  function leadCardHtml(x, back, inner){
    var i = JJPermitLeads.callInfo(x);
    return capHtml('permit', 'Building permit' + (i.past ? ' · Past customer' : ''), i.title, i.where, back)
      + bodyHtml('permit', inner(phoneHtml(i.phone, i.past ? 'Past customer' : '')));
  }
  function leadDoorHtml(){
    var x = leads().find(function(y){ return y.id === S.selLead; });
    return leadCardHtml(x, 'JJProspects.select(null)', function(number){ return JJPermitLeads.card(x.id, number); });
  }

  function doorHtml(){
    if(S.selLead) return leadDoorHtml();
    var p = S.sel ? S.rows.find(function(x){ return x.id===S.sel; }) : null;
    if(!p){
      return '<div style="flex:1;display:flex;align-items:center;justify-content:center;padding:40px;text-align:center">'
        + '<div style="color:var(--jjp-faint);font-size:14.5px;max-width:280px;line-height:1.5">'
        + (S.tab === 'today' && calledToday().length && !todayRows().length
            ? 'That’s today’s list done. Carry on from the Businesses tab, or pick a call on the left to look back at it.'
            : rowKeys().length ? 'Pick a row on the left to see who to ask for and what to say.' : '') + '</div></div>';
    }
    var cat = catOf(p.biz_type);
    var mins = minutesFor(p.city);
    var pr = priceFor(p.city);
    var line = cat[3];
    var hist = (S.visits[p.id]||[]).slice(0,4).map(function(v){
      return '<div style="display:flex;gap:10px;align-items:baseline;padding:8px 0;border-top:1px solid var(--jjp-line)">'
        + '<span style="font-size:12.5px;color:var(--jjp-faint);min-width:52px">' + fdate(v.visited_on) + '</span>'
        + '<span style="flex:1;font-size:13.5px;color:var(--jjp-ink)">' + esc(v.kind||'contact')
        + (v.spoke_to ? ' · ' + esc(v.spoke_to) : '')
        + (v.outcome ? ' — ' + esc(v.outcome) : '')
        + (v.notes ? '<span style="display:block;color:var(--jjp-head);margin-top:2px">“' + esc(v.notes) + '”</span>' : '')
        + '</span></div>';
    }).join('');

    var pri = prioOf(p);
    var sub = [p.city || 'No town yet', mins !== null ? mins + ' min out' : '', stageLabel(p), p.size_note || '',
               pr && pr.zone ? 'Zone ' + pr.zone : '', p.partner_type === 'referral' ? 'referral partner' : '']
              .filter(Boolean).join(' · ');
    var cap = capHtml(cat[0], (p.biz_type ? cat[1] : 'Business') + (pri ? ' · Priority ' + pri : ''),
      p.business_name || '(no name)', sub, 'JJProspects.select(null)',
      '<button type="button" class="jjp-capbtn" onclick="JJProspects.edit(\'' + p.id + '\')">Edit</button>');

    var sayBlock = line
      ? '<div class="jjp-say"><b>Say this</b>“' + esc(line) + '”</div>'
      : '';

    var whyBlock = p.why_them
      ? '<div class="jjp-fr" style="border-radius:var(--radius);padding:16px 18px">'
        + '<div class="jjp-lab" style="margin-bottom:8px">Why them</div>'
        + '<div style="font-size:15px;line-height:1.5;color:var(--jjp-ink)">' + esc(p.why_them) + '</div></div>'
      : '';

    // Who to ask for. A name read off the business's own website says so and is
    // not confirmed until someone ticks it or types the name they actually spoke to.
    var whoBlock;
    if(p.contact_name){
      var initials = String(p.contact_name).split(/\s+/)
        .filter(function(w){ return /^[A-Za-z]/.test(w) && w.toLowerCase() !== 'and'; })
        .slice(0, 2).map(function(w){ return w.charAt(0).toUpperCase(); }).join('');
      var found = fromSite(p), dot = p.contact_title ? ' · ' : '';
      whoBlock = '<div class="jjp-who"><div class="jjp-av">' + esc(initials || '?') + '</div>'
        + '<div class="jjp-wt"><small>Ask for</small><b>' + esc(p.contact_name) + '</b><span>' + esc(p.contact_title || '')
          + (found ? dot + '<i>from <a href="' + attr(p.contact_source) + '" target="_blank" rel="noopener">their website</a>, not confirmed</i>'
                   : (p.contact_source === 'confirmed' ? dot + 'confirmed' : ''))
        + '</span></div>'
        + '<div class="jjp-wa">'
          + (found ? '<button class="jjp-cb" onclick="JJProspects.nameOk(\'' + p.id + '\')">Right name</button>' : '')
          + '<button class="jjp-cb" onclick="JJProspects.edit(\'' + p.id + '\',\'pr-contact\')">' + (found ? 'Wrong, change it' : 'Change') + '</button>'
        + '</div></div>';
    } else {
      whoBlock = '<div class="jjp-who none"><div class="jjp-av">?</div>'
        + '<div class="jjp-wt"><small>Ask for</small><b>No name yet</b><span>'
          + (cat[4] ? 'Try: ' + esc(cat[4]) + '. Or look one up:' : 'Look one up:') + '</span></div>'
        + '<div class="jjp-wa">'
          + '<a class="jjp-cb" href="https://www.google.com/search?q=' + encodeURIComponent((p.business_name||'') + ' ' + (p.city||'') + ' owner')
            + '" target="_blank" rel="noopener">Search Google</a>'
          + '<a class="jjp-cb" href="https://www.linkedin.com/search/results/all/?keywords=' + encodeURIComponent(p.business_name||'')
            + '" target="_blank" rel="noopener">Search LinkedIn</a>'
        + '</div></div>';
    }

    var priceBlock = (pr && pr.list)
      ? '<div>'
        + '<div style="display:flex;gap:11px">'
          + '<div class="jjp-fr" style="flex:1;border-radius:var(--radius);padding:15px 17px">'
            + '<div class="jjp-lab" style="font-size:10.5px;margin-bottom:7px">List 14 yd</div>'
            + '<div style="font-size:24px;font-weight:800;letter-spacing:-.5px;line-height:1;color:var(--jjp-head)">$'
            + pr.list + '</div></div>'
          + (pr.floor
              ? '<div class="jjp-fr" style="flex:1;border-radius:var(--radius);padding:15px 17px;'
                + 'border-color:rgba(34,197,94,.28);background:rgba(34,197,94,.1)">'
                + '<div class="jjp-lab" style="font-size:10.5px;margin-bottom:7px;color:var(--jjp-green-lt)">You can go to</div>'
                + '<div style="font-size:24px;font-weight:800;letter-spacing:-.5px;line-height:1;color:var(--jjp-bright)">$'
                + pr.floor + '</div></div>'
              : '<div class="jjp-fr" style="flex:1;border-radius:var(--radius);padding:15px 17px">'
                + '<div class="jjp-lab" style="font-size:10.5px;margin-bottom:7px;color:var(--jjp-warn)">Discount</div>'
                + '<div style="font-size:16px;font-weight:600;line-height:1.25;color:var(--jjp-warn);padding-top:4px">'
                + 'Hold at list</div></div>')
        + '</div>'
        + '<div style="font-size:12.5px;color:var(--jjp-faint);line-height:1.45;margin-top:9px;padding:0 4px">'
        + (pr.tonne ? 'Dump is $' + pr.tonne + ' a tonne plus the ' + (DUMP_TARIFF_RATE*100) + '% dump tariff ($'
                      + dumpTariff(pr.tonne).toFixed(2) + ') on top \u2014 that is our cost, it never moves.'
                    : 'The dump fee is our cost. It never moves.') + '</div></div>'
      : '<div class="jjp-fr" style="border-radius:var(--radius);padding:15px 17px">'
        + '<div class="jjp-lab" style="margin-bottom:6px;color:var(--jjp-warn)">No price for this town</div>'
        + '<div style="font-size:13.5px;color:var(--jjp-dim);line-height:1.45">'
        + 'Set a town that is on the pricing sheet, or call the office before quoting.</div></div>';

    var histBlock = '<div class="jjp-fr" style="border-radius:var(--radius);padding:16px 18px">'
      + '<div class="jjp-lab" style="margin-bottom:' + (hist?'4px':'8px') + '">What\u2019s happened so far</div>'
      + (hist || '<div style="font-size:14px;color:var(--jjp-faint)">Nothing yet \u2014 this is the first call</div>')
      + '</div>';

    // Then how it went. Picking an outcome opens a small strip (when to call again, who
    // you spoke to, a note); nothing is written until Save.
    var phoneBlock = phoneHtml(p.phone, p.contact_name ? 'Ask for ' + p.contact_name : (cat[4] ? 'Ask for: ' + cat[4] : ''))
      || '<button type="button" class="jjp-btn jjp-btn-q" onclick="JJProspects.edit(\'' + p.id + '\')">Add a phone number</button>';
    var outBlock = (S.pend && S.pend.id === p.id) ? afterHtml(p)
      : '<div><div class="jjp-lab" style="margin:0 2px 7px">How did the call go?</div>'
        + outsHtml(function(k){ return 'JJProspects.out(\'' + p.id + '\',\'' + k + '\')'; }) + '</div>';
    var site = String(p.website||'').trim();
    var linksBlock = '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">'
      + (site ? '<a class="jjp-cb" href="' + attr(/^https?:/.test(site) ? site : 'https://' + site) + '" target="_blank" rel="noopener">Website</a>' : '')
      + '<button type="button" class="jjp-cb" onclick="JJProspects.logVisit(\'' + p.id + '\')">Log a visit</button>'
      + (p.address ? '<span class="jjp-chip">' + esc(p.address) + '</span>' : '')
      + '</div>';

    return cap + bodyHtml(cat[0], sayBlock + phoneBlock + whoBlock + outBlock + linksBlock
      + '<div class="jjp-dcols">' + whyBlock + priceBlock + histBlock + '</div>');
  }

  // The strip that opens when an outcome is picked. Undo closes it; nothing was saved.
  // What is typed lives in S.pend, so a redraw never wipes it.
  function afterHtml(p){
    var o = OUTS.find(function(x){ return x[0] === S.pend.key; }), wide = window.innerWidth > 900;
    var day = function(n, label){
      return '<button type="button" class="jjp-tc' + (S.pend.back === n ? ' on' : '') + '" onclick="JJProspects.setBack(' + n + ',this)">' + label + '</button>';
    };
    var box = function(k, label){
      return '<div><label class="jjp-lab" for="jjp-' + k + '" style="display:block;margin-bottom:5px">' + label + '</label>'
        + '<input id="jjp-' + k + '" class="jjp-in" type="text" value="' + attr(S.pend[k]) + '" '
        + 'oninput="JJProspects.typed(\'' + k + '\',this.value)" onkeydown="if(event.key===\'Enter\')JJProspects.saveOut()"></div>';
    };
    return '<div class="jjp-after" style="--oc:' + o[2] + '">'
      + '<h4><span>' + o[1] + '</span><button type="button" class="jjp-cb" onclick="JJProspects.undo()">' + (S.pend.recorded ? 'Leave it' : 'Undo') + '</button></h4>'
      + (S.pend.recorded ? '<div style="font-size:13px;color:var(--jjp-head)">The business is updated, but the call is not in the log. Press Save again, or Leave it.</div>' : '')
      + (S.pend.back
          ? '<div><div class="jjp-lab" style="margin-bottom:6px">Call again</div><div class="jjp-days">'
            + day(1,'Tomorrow') + day(3,'In 3 days') + day(7,'In a week') + day(30,'In a month') + '</div></div>' : '')
      + '<div class="jjp-f2">'
        // Nobody answered, so there is nobody to name.
        + (S.pend.key === 'noanswer' ? ''
            : box('who', 'Who you spoke to' + (p.contact_name ? '' : ' (saved as who to ask for)')))
        + box('note', 'Note')
      + '</div>'
      + '<div style="display:flex;justify-content:flex-end"><button type="button" class="jjp-btn jjp-btn-go jjp-sm" style="min-height:42px" '
        + 'onclick="JJProspects.saveOut()">' + ICON.tick + (wide ? 'Save and open the next one' : 'Save') + '</button></div>'
      + '</div>';
  }

  // What plays over the card once an outcome is saved: one picture per outcome.
  var SW = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var FLASH = {
    booked:   [SW + '<path class="jjp-draw" d="M4.5 12.5l5 5 10-11"/></svg>', 'Booked!'],
    noanswer: [SW + '<g class="jjp-ringing"><path d="M5.5 3h3.2l1.7 4.3-2.2 1.4a11.5 11.5 0 0 0 5.1 5.1l1.4-2.2L20 13.3v3.2a1.5 1.5 0 0 1-1.6 1.5A15.9 15.9 0 0 1 4 4.6 1.5 1.5 0 0 1 5.5 3z"/></g>'
                + '<path class="jjp-wave" d="M15 4.5a5 5 0 0 1 4.5 4.5"/><path class="jjp-wave w2" d="M15 1.5a8 8 0 0 1 7.5 7.5"/></svg>', 'No answer'],
    callback: [SW + '<circle cx="12" cy="12" r="8.5"/><path class="jjp-hand" d="M12 12V6.5"/><path class="jjp-hand slow" d="M12 12h3.5"/></svg>', 'Call back'],
    no:       [SW + '<path class="jjp-draw" d="M6 6l12 12"/><path class="jjp-draw d2" d="M18 6L6 18"/></svg>', 'Not interested']
  };
  // back = the days until the next call, for the two outcomes that have one.
  function flashHtml(key, back){
    var o = OUTS.find(function(x){ return x[0] === key; });
    var cap = key === 'booked' ? 'Book the bin from New Job as usual'
      : key === 'no' ? 'Off the call list' : 'Back on the list ' + backWords(back);
    return '<div class="jjp-flash f-' + key + '" role="status" style="--oc:' + o[2] + '"><span class="jjp-fi">' + FLASH[key][0] + '</span>'
      + '<span class="jjp-fh">' + FLASH[key][1] + '</span><span class="jjp-fc">' + cap + '</span></div>';
  }
  function confetti(card){
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var cols = ['#22c55e','#15803d','#facc15','#0ea5e9','#f472b6'];
    for(var i=0;i<36;i++){
      var s = document.createElement('span');
      s.className = 'jjp-confetti';
      s.style.background = cols[i % cols.length];
      s.style.setProperty('--dx', (Math.random()*700 - 350) + 'px');
      s.style.setProperty('--dy', (Math.random()*420 + 80) + 'px');
      s.style.setProperty('--rot', (Math.random()*720 - 360) + 'deg');
      s.style.animationDelay = (Math.random()*.15) + 's';
      card.appendChild(s);
    }
  }
  // Play a saved outcome over a card, let the card leave, then run done(). With two saves
  // close together only the newer one's done() runs, so the older can't cut it short.
  function play(card, key, back, done){
    var n = ++S.plays;
    S.playing = true;
    card.inert = true;                    // a second Enter on the button underneath would save it twice
    card.classList.add('jjp-playing');
    card.insertAdjacentHTML('beforeend', flashHtml(key, back));
    if(key === 'booked'){
      // The booking sound: a person just booked a job. Nothing else here makes a sound.
      stampSound();
      card.classList.add('hit');
      confetti(card);
    }
    setTimeout(function(){
      card.classList.remove('hit');
      card.classList.add('ex-' + key);
      setTimeout(function(){
        if(n !== S.plays) return;
        S.playing = false;
        done();
      }, 420);
    }, key === 'booked' ? 1600 : 1150);
  }

  // Bring the whole strip into view, ready to type in or to press Enter. Not on a phone:
  // the cursor would throw up the keyboard.
  function toStrip(){
    var a = host().querySelector('.jjp-after');
    a.scrollIntoView({ block:'nearest' });
    if(window.innerWidth > 900) a.querySelector('input').focus({ preventScroll:true });
    return a;
  }
  // An outcome that was picked but not saved must not be lost by clicking something else:
  // say so, shake the strip, and stay put. False when there is nothing waiting.
  function nudge(){
    if(!S.pend) return false;
    toast('Save or undo that call first.', 'warn');
    var a = toStrip();
    a.classList.remove('nudge');
    a.getBoundingClientRect();
    a.classList.add('nudge');
    return true;
  }

  // Every row the list shows, top to bottom.
  function rowKeys(){
    if(S.tab === 'today') return todayRows().concat(calledToday()).map(keyOf);
    if(S.tab === 'due') return followRows().map(keyOf);
    var list = bizList(), keys = [];
    if(list) return list.map(function(x){ return 'p:' + x.id; });
    var r = round();
    r.order.forEach(function(t){ r.byTown[t].forEach(function(x){ keys.push('p:' + x.id); }); });
    return keys;
  }
  // The ones among them with a call to make today: what opens by itself. On the Businesses
  // tab that leaves out anyone with no number, rung today, settled, or promised for later.
  function openKeys(){
    if(S.tab === 'today') return todayRows().map(keyOf);
    if(S.tab === 'due') return rowKeys();
    var t = today(), yes = {};
    S.rows.forEach(function(p){
      yes['p:' + p.id] = hasPhone(p.phone) && !calledOn(S.visits[p.id]) && p.stage !== 'won' && p.stage !== 'lost'
        && !(p.next_action_date && p.next_action_date > t);
    });
    return rowKeys().filter(function(k){ return yes[k]; });
  }
  // The call to open after this one: the next down the list, or the first one left.
  function nextKey(key){
    var all = rowKeys(), open = openKeys().filter(function(k){ return k !== key; });
    var below = all.slice(all.indexOf(key) + 1).filter(function(k){ return open.indexOf(k) !== -1; });
    return below[0] || open[0] || '';
  }
  function openKey(key){
    S.sel = null; S.selLead = null;
    if(!key) return;
    if(key.charAt(0) === 'l') S.selLead = +key.slice(2); else S.sel = key.slice(2);
  }

  // Redraw el without dropping the cursor: whatever had it (a box by its id, a row or button
  // by its data-k) gets it back, with the caret where it was.
  function keepFocus(el, draw){
    var act = el.contains(document.activeElement) ? document.activeElement : null, find = '', caret = null;
    if(act && act.id){ find = '#' + act.id; caret = act.selectionStart; }
    else if(act && act.getAttribute('data-k')) find = '[data-k="' + act.getAttribute('data-k') + '"]';
    draw();
    var again = find ? el.querySelector(find) : null;
    if(!again) return;
    again.focus({ preventScroll:true });
    if(typeof caret === 'number') again.setSelectionRange(caret, caret);
  }

  var _viewKey = '', _cardKey = '';

  function render(){
    var el = host(); if(!el) return;
    styles();
    if(S.day !== today()){ API.open(); return; }       // left open overnight: the lists are yesterday's
    // A wide screen showing an empty right pane is half the window doing nothing,
    // so the first row of the list is always open in the card. Narrow screens keep
    // the list to themselves until the rep taps something.
    var wide = window.innerWidth > 900;
    var keys = rowKeys();
    // The card with an outcome waiting on it stays open whatever the list does.
    var waiting = S.pend && S.sel === S.pend.id && S.rows.some(function(x){ return x.id === S.sel; });
    if(!waiting) S.pend = null;
    if(!waiting && keys.indexOf(selKey()) === -1){
      // A finished day opens nothing; a list with no call left to make opens its first row.
      openKey(wide ? (openKeys()[0] || (S.tab === 'today' ? '' : keys[0])) : '');
    }

    // Rebuilding innerHTML resets pane scroll and drops the cursor; both get put back so
    // typing and picking a row feel inert.
    var oldList = el.querySelector('.jjp-list');
    // Same view re-rendering (a row picked, a letter typed) keeps its scroll;
    // moving between views (towns → a town → due) starts at the top.
    var viewKey = S.tab + '|' + S.town + '|' + S.only + '|' + (S.q.trim() ? 'search' : '');
    var keepScroll = (oldList && viewKey === _viewKey) ? oldList.scrollTop : 0;
    _viewKey = viewKey;
    // The same card drawn again (the dashboard refreshes the page when anyone saves a job)
    // stays where it was scrolled, so a strip being typed in does not drop out of sight.
    var oldBody = el.querySelector('.jjp-dscroll');
    var keepBody = (oldBody && _cardKey === selKey()) ? oldBody.scrollTop : 0;
    _cardKey = selKey();
    keepFocus(el, function(){
      el.innerHTML = '<div class="jjp-shell">' + headHtml(S.tab)
      + '<div class="jjp-grid">'
        + '<div class="jjp-list" style="position:relative">' + listHtml() + '</div>'
        + '<div class="jjp-door' + (S.sel || S.selLead ? ' open' : '') + '">' + doorHtml() + '</div>'
      + '</div></div>';
    });

    var body = el.querySelector('.jjp-dscroll');
    if(body) body.scrollTop = keepBody;
    ringTick(el);
    S.justDone = null;

    var pane = el.querySelector('.jjp-list');
    if(pane){
      pane.scrollTop = keepScroll;
      // The bottom fade says "more below"; it lies once you're actually at the
      // bottom, so it fades out there.
      var fade = pane.querySelector('.jjp-fade');
      var syncFade = function(){
        if(!fade) return;
        var atEnd = pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 8;
        fade.classList.toggle('off', atEnd || pane.scrollHeight <= pane.clientHeight);
      };
      pane.addEventListener('scroll', syncFade, { passive: true });
      syncFade();
    }
  }

  // ── Editor ───────────────────────────────────────────────────────────────
  function field(id,label,val,type,ph){
    return '<div><label style="display:block;font-size:11.5px;font-weight:700;margin-bottom:5px;'
      + 'color:var(--jjp-dim)">' + esc(label) + '</label>'
      + '<input id="' + id + '" class="jjp-in" type="' + (type||'text') + '" value="' + attr(val||'')
      + '" placeholder="' + attr(ph||'') + '"></div>';
  }

  // at = the box to put the cursor in.
  function editor(p, at){
    var isNew = !p.id;
    var townOpts = '<option value="">— town —</option>' + S.drive.slice().sort(function(a,b){
      return String(a.city).localeCompare(String(b.city));
    }).map(function(t){
      return '<option value="' + attr(t.city) + '"' + (p.city===t.city?' selected':'') + '>'
        + esc(t.city) + ' — ' + t.minutes + ' min</option>';
    }).join('');
    // A town that is not in the drive-time list still has to be an option, or the box
    // reads back blank and Save erases the town.
    if(p.city && !S.drive.some(function(t){ return t.city===p.city; }))
      townOpts += '<option value="' + attr(p.city) + '" selected>' + esc(p.city) + '</option>';
    var catOpts = '<option value="">— what kind of outfit —</option>' + CATS.map(function(c){
      return '<option value="' + c[0] + '"' + (p.biz_type===c[0]?' selected':'') + '>' + esc(c[1]) + '</option>';
    }).join('');
    var stageOpts = STAGES.map(function(s){
      return '<option value="' + s[0] + '"' + ((p.stage||'new')===s[0]?' selected':'') + '>' + esc(s[1]) + '</option>';
    }).join('');
    var lbl = function(t){ return '<label style="display:block;font-size:11.5px;font-weight:700;margin-bottom:5px;'
      + 'color:var(--jjp-dim)">' + t + '</label>'; };

    var html = '<div class="modal-overlay open" id="pr-overlay" onclick="if(event.target===this)JJProspects.close()">'
      + '<div class="jjp-sheet jjp-sheet-wide">'
      + '<div style="font-size:22px;font-weight:700;letter-spacing:-.6px;margin-bottom:4px">'
        + (isNew?'Add a prospect':'Edit prospect') + '</div>'
      + '<div style="font-size:13.5px;color:var(--jjp-dim);margin-bottom:20px">'
        + 'Only the name is required. Everything else can wait until you\u2019ve talked to them.</div>'
      + '<div class="jjp-g2 jjp-g3" style="margin-bottom:12px">'
        + '<div style="grid-column:1/-1">' + field('pr-name','Business name *',p.business_name,'text','Simcoe Ridge Roofing') + '</div>'
        + '<div>' + lbl('What kind of outfit') + '<select id="pr-type" class="jjp-in">' + catOpts + '</select></div>'
        + '<div>' + lbl('Town') + '<select id="pr-city" class="jjp-in">' + townOpts + '</select></div>'
        + field('pr-contact','Who to ask for',p.contact_name,'text','Dave, the owner')
        + field('pr-size','How big are they',p.size_note,'text','3 crews')
        + field('pr-phone','Phone',p.phone,'text','')
        + field('pr-email','Email',p.email,'email','')
        + '<div style="grid-column:1/-1">' + field('pr-address','Address',p.address,'text','12 Industrial Rd') + '</div>'
        + '<div>' + lbl('Where we’re at') + '<select id="pr-stage" class="jjp-in">' + stageOpts + '</select></div>'
        + field('pr-next','Call again on',p.next_action_date,'date')
      + '</div>'
      + '<div style="margin-bottom:12px">' + lbl('Why them — one line to read before the call')
        + '<input id="pr-why" class="jjp-in" type="text" value="' + attr(p.why_them||'')
        + '" placeholder="Three crews, two roofs going up on Ferndale"></div>'
      + '<label style="display:flex;align-items:flex-start;gap:9px;font-size:13px;margin-bottom:10px;'
        + 'color:var(--jjp-ink);cursor:pointer">'
        + '<input id="pr-referral" type="checkbox"' + (p.partner_type==='referral'?' checked':'') + ' style="margin-top:2px">'
        + '<span>They send us customers rather than booking themselves '
        + '<span style="color:var(--jjp-faint)">(realtors, storage, estate lawyers — judged on work they send)</span></span></label>'
      + '<label style="display:flex;align-items:flex-start;gap:9px;font-size:13px;margin-bottom:14px;'
        + 'color:var(--jjp-ink);cursor:pointer">'
        + '<input id="pr-selfhaul" type="checkbox"' + (p.self_hauls?' checked':'') + ' style="margin-top:2px">'
        + '<span>They haul their own '
        + '<span style="color:var(--jjp-warn)">(dump trailer or roll-off truck — ticking this takes them off the list)</span></span></label>'
      + '<div style="margin-bottom:16px">' + lbl('Notes')
        + '<textarea id="pr-notes" rows="3" class="jjp-in" style="resize:vertical">' + esc(p.notes||'') + '</textarea></div>'
      + '<div style="display:flex;justify-content:space-between;gap:8px">'
        + '<div>' + (isNew?'':'<button class="jjp-btn jjp-btn-q jjp-sm" style="color:#f87171" '
            + 'onclick="JJProspects.remove(\'' + p.id + '\')">Delete</button>') + '</div>'
        + '<div style="display:flex;gap:8px">'
          + '<button class="jjp-btn jjp-btn-q jjp-sm" onclick="JJProspects.close()">Cancel</button>'
          + '<button class="jjp-btn jjp-btn-go jjp-sm" onclick="JJProspects.save(\'' + (p.id||'') + '\')">Save</button>'
        + '</div></div>'
      + '</div></div>';
    var old = document.getElementById('pr-overlay'); if(old) old.remove();
    document.body.insertAdjacentHTML('beforeend', html);
    document.getElementById(at || 'pr-name').focus();
  }

  function readEditor(){
    var v = function(id){ var e=document.getElementById(id); return e ? e.value.trim() : ''; };
    var ck = function(id){ var e=document.getElementById(id); return !!(e && e.checked); };
    return {
      business_name: v('pr-name'),
      biz_type: v('pr-type'),
      city: v('pr-city'),
      contact_name: v('pr-contact') || null,
      size_note: v('pr-size'),
      phone: v('pr-phone'),
      email: v('pr-email'),
      address: v('pr-address'),
      stage: v('pr-stage') || 'new',
      next_action_date: v('pr-next') || null,
      why_them: v('pr-why'),
      partner_type: ck('pr-referral') ? 'referral' : 'direct',
      self_hauls: ck('pr-selfhaul'),
      notes: v('pr-notes')
    };
  }

  // ── Log a visit ──────────────────────────────────────────────────────────
  // Four taps and a button. The two gates are the only new thing we ask for,
  // and "do they haul their own" is the one that ends the conversation.
  var _v = {};
  function visitModal(p){
    _v = { kind:'drop-in', outcome:'', dm:null, haul:null, back:'' };
    var opt = function(group,val,label,wide){
      return '<div class="jjp-opt" data-g="' + group + '" data-v="' + attr(val) + '"'
        + (wide?' style="grid-column:1/-1"':'')
        + ' onclick="JJProspects.pick(\'' + group + '\',\'' + attr(val) + '\',this)">' + esc(label) + '</div>';
    };
    var yn = function(group,val,label){
      return '<div class="jjp-yn" data-g="' + group + '" data-v="' + val + '" '
        + 'onclick="JJProspects.pick(\'' + group + '\',\'' + val + '\',this)">' + label + '</div>';
    };
    var q = function(t){ return '<div style="font-size:18px;font-weight:600;letter-spacing:-.5px;'
      + 'color:var(--jjp-head);margin-bottom:11px">' + t + '</div>'; };

    var html = '<div class="modal-overlay open" id="pv-overlay" onclick="if(event.target===this)JJProspects.close()">'
      + '<div class="jjp-sheet">'
      + '<div style="font-size:11.5px;font-weight:700;letter-spacing:1.3px;text-transform:uppercase;'
        + 'color:var(--jjp-faint,var(--jjp-faint))">Logging a visit</div>'
      + '<div style="font-size:20px;font-weight:700;letter-spacing:-.5px;margin:3px 0 20px">'
        + esc(p.business_name) + '</div>'

      + q('Who did you talk to?')
      + '<div class="jjp-g2" style="margin-bottom:22px">'
        + opt('dm','1','The owner') + opt('dm','1b','A manager')
        + opt('dm','0','Front desk') + opt('dm','none','Nobody in')
      + '</div>'

      + q('How’d it go?')
      + '<div class="jjp-g2" style="margin-bottom:22px">'
        + opt('outcome','wants a price','Wants a price') + opt('outcome','come back','Come back later')
        + opt('outcome','happy with theirs','Happy with theirs') + opt('outcome','not interested','Not interested')
      + '</div>'

      + q('Do they haul their own?')
      + '<div style="display:flex;align-items:center;gap:13px;margin-bottom:22px;padding:14px 16px;'
        + 'border-radius:var(--radius);background:rgba(250,204,21,.09);border:1px solid rgba(250,204,21,.24)">'
        + '<div style="flex:1;font-size:13.5px;color:var(--jjp-warn);line-height:1.4">'
        + 'Dump trailer or roll-off truck. Yes takes them off the list.</div>'
        + '<div style="display:flex;gap:6px;flex:none">' + yn('haul','1','Yes') + yn('haul','0','No') + '</div>'
      + '</div>'

      + q('Come back when?')
      + '<div style="display:flex;gap:9px;margin-bottom:12px">'
        + '<div class="jjp-opt" style="flex:1" data-g="back" data-v="7" onclick="JJProspects.pick(\'back\',\'7\',this)">Next week</div>'
        + '<div class="jjp-opt" style="flex:1" data-g="back" data-v="14" onclick="JJProspects.pick(\'back\',\'14\',this)">2 weeks</div>'
        + '<div class="jjp-opt" style="flex:1" data-g="back" data-v="30" onclick="JJProspects.pick(\'back\',\'30\',this)">A month</div>'
      + '</div>'
      + '<input id="pv-next" class="jjp-in" type="date" style="margin-bottom:22px">'

      + q('Anything worth remembering?')
      + '<textarea id="pv-notes" rows="3" class="jjp-in" style="resize:vertical;margin-bottom:18px" '
        + 'placeholder="Ryan’s in most mornings before 8…"></textarea>'

      + '<div style="display:flex;justify-content:flex-end;gap:8px">'
        + '<button class="jjp-btn jjp-btn-q jjp-sm" onclick="JJProspects.close()">Cancel</button>'
        + '<button class="jjp-btn jjp-btn-go jjp-sm" onclick="JJProspects.saveVisit(\'' + p.id + '\')">'
        + ICON.tick + 'Done</button>'
      + '</div></div></div>';
    var old = document.getElementById('pv-overlay'); if(old) old.remove();
    document.body.insertAdjacentHTML('beforeend', html);
  }

  // ── CSV import ───────────────────────────────────────────────────────────
  // Handles quoted fields and embedded commas; anything fancier belongs in a
  // spreadsheet before it gets here.
  function parseCsv(text){
    var rows=[], row=[], cur='', q=false, i;
    text = String(text).replace(/\r\n/g,'\n').replace(/\r/g,'\n');
    for(i=0;i<text.length;i++){
      var ch=text[i];
      if(q){
        if(ch==='"' && text[i+1]==='"'){ cur+='"'; i++; }
        else if(ch==='"'){ q=false; }
        else cur+=ch;
      } else {
        if(ch==='"') q=true;
        else if(ch===','){ row.push(cur); cur=''; }
        else if(ch==='\n'){ row.push(cur); rows.push(row); row=[]; cur=''; }
        else cur+=ch;
      }
    }
    if(cur!=='' || row.length){ row.push(cur); rows.push(row); }
    return rows.filter(function(r){ return r.some(function(c){ return String(c).trim()!==''; }); });
  }

  // Forgiving header matching — a list from a directory rarely uses our names.
  var HEADER_MAP = {
    business_name:['business','business name','company','company name','name'],
    contact_name:['contact','contact name','owner','ask for','person'],
    phone:['phone','telephone','tel','phone number','mobile'],
    email:['email','e-mail','email address'],
    address:['address','street','street address'],
    city:['city','town','municipality'],
    website:['website','url','web','site'],
    biz_type:['type','category','industry','trade','business type'],
    why_them:['why','why them','reason','note','notes','comment','comments']
  };

  function mapHeaders(hdr){
    var out = {};
    hdr.forEach(function(h,i){
      var k = String(h).trim().toLowerCase();
      Object.keys(HEADER_MAP).forEach(function(f){
        if(out[f] === undefined && HEADER_MAP[f].indexOf(k) !== -1) out[f] = i;
      });
    });
    return out;
  }

  // A directory says "Roofing Contractor"; we store a category key. Match on
  // the words we know, and leave anything else for a human to set.
  function catKeyFor(text){
    var t = String(text||'').toLowerCase();
    if(!t) return '';
    if(/roof|siding|eaves/.test(t)) return 'roofing';
    if(/build|contract|reno|renovat|demo|construct|carpent/.test(t)) return 'building';
    if(/restor|flood|fire|mould|mold|disaster/.test(t)) return 'restoration';
    if(/property|condo|apartment|rental|landlord|manage/.test(t)) return 'property';
    if(/glass|door|window|floor|shop|yard|install/.test(t)) return 'shopyard';
    if(/town|city|county|municipal|school|college|church|hospital/.test(t)) return 'public';
    if(/estate|downsiz|clean ?out|auction|mov/.test(t)) return 'estate';
    if(/landscap|lawn|hardscape|fenc|marina|tree|paving/.test(t)) return 'landscape';
    return '';
  }

  function importModal(){
    var html = '<div class="modal-overlay open" id="pi-overlay" onclick="if(event.target===this)JJProspects.close()">'
      + '<div class="jjp-sheet">'
      + '<div style="font-size:20px;font-weight:700;letter-spacing:-.5px;margin-bottom:6px">Import a list</div>'
      + '<div style="font-size:13.5px;color:var(--jjp-dim);margin-bottom:16px;line-height:1.5">'
      + 'A CSV with headers in the first row. It looks for business name, contact, phone, email, address, '
      + 'town, website and type — spelled however your list spells them. Types get matched to our eight '
      + 'where it can tell; anything else comes in blank for you to set.</div>'
      + '<input type="file" id="pi-file" accept=".csv,text/csv" class="jjp-in" '
      + 'style="border-style:dashed;padding:14px;margin-bottom:14px">'
      + '<div id="pi-preview" style="font-size:13.5px;color:var(--jjp-dim);margin-bottom:16px;line-height:1.5"></div>'
      + '<div style="display:flex;justify-content:flex-end;gap:8px">'
        + '<button class="jjp-btn jjp-btn-q jjp-sm" onclick="JJProspects.close()">Cancel</button>'
        + '<button class="jjp-btn jjp-btn-go jjp-sm" id="pi-go" disabled style="opacity:.5" '
        + 'onclick="JJProspects.runImport()">Import</button>'
      + '</div></div></div>';
    var old = document.getElementById('pi-overlay'); if(old) old.remove();
    document.body.insertAdjacentHTML('beforeend', html);
    document.getElementById('pi-file').addEventListener('change', previewImport);
  }

  var _pending = [];
  function previewImport(e){
    var f = e.target.files && e.target.files[0];
    var box = document.getElementById('pi-preview');
    var btn = document.getElementById('pi-go');
    _pending = [];
    if(!f){ box.textContent=''; btn.disabled=true; btn.style.opacity='.5'; return; }
    var rd = new FileReader();
    rd.onload = function(){
      var rows = parseCsv(rd.result);
      if(rows.length < 2){
        box.innerHTML = '<span style="color:#f87171">That file has no data rows.</span>';
        btn.disabled = true; btn.style.opacity = '.5'; return;
      }
      var map = mapHeaders(rows[0]);
      if(map.business_name === undefined){
        box.innerHTML = '<span style="color:#f87171">No business-name column found. '
          + 'Rename one of your headers to "Business Name" and try again.</span>';
        btn.disabled = true; btn.style.opacity = '.5'; return;
      }
      var cell = function(r,k){ return map[k]!==undefined ? String(r[map[k]]||'').trim() : ''; };
      rows.slice(1).forEach(function(r){
        var name = cell(r,'business_name');
        if(!name) return;
        _pending.push({
          business_name:name, contact_name:cell(r,'contact_name') || null, phone:cell(r,'phone'),
          email:cell(r,'email'), address:cell(r,'address'), city:cell(r,'city'),
          website:cell(r,'website'), biz_type:catKeyFor(cell(r,'biz_type')),
          why_them:cell(r,'why_them'), stage:'new', partner_type:'direct', created_by: me()
        });
      });
      var typed = _pending.filter(function(p){ return p.biz_type; }).length;
      var unknownTowns = _pending.filter(function(p){ return p.city && minutesFor(p.city)===null; }).length;
      box.innerHTML = '<strong style="color:var(--jjp-head)">' + _pending.length + '</strong> prospects ready · '
        + typed + ' matched to a type'
        + (unknownTowns ? '<br><span style="color:var(--jjp-warn)">' + unknownTowns + ' have a town that is not in your '
            + 'service areas — they will import, but won’t show under a distance filter.</span>' : '');
      btn.disabled = _pending.length === 0;
      btn.style.opacity = btn.disabled ? '.5' : '1';
    };
    rd.readAsText(f);
  }

  // ── Public API ───────────────────────────────────────────────────────────
  // The four outcomes: what goes in the log, and what changes on the record so the
  // lists know where it belongs next. `back` is the days until the next call.
  function backWords(n){ return n === 1 ? 'tomorrow' : n === 7 ? 'in a week' : n === 30 ? 'in a month' : 'in ' + n + ' days'; }
  var QUICK = {
    booked:   { log:'booked',         say:function(){ return '✓ Booked. Book the bin from New Job as usual.'; },
                patch:function(){ return { stage:'won', next_action_date:null }; } },
    noanswer: { log:'no answer',      say:function(b){ return '✓ No answer. It comes back ' + backWords(b) + '.'; },
                patch:function(b){ return { next_action_date:plusDays(b) }; } },
    callback: { log:'call back',      say:function(b){ return '✓ Call back ' + backWords(b) + '.'; },
                patch:function(b){ return { stage:'contacted', next_action_date:plusDays(b) }; } },
    no:       { log:'not interested', say:function(){ return '✓ Not interested. Off the call list.'; },
                patch:function(){ return { stage:'lost', next_action_date:null }; } }
  };
  var BACK_DAYS = { noanswer:1, callback:7 };

  // One outcome for one row, written to the record and the log. extra carries what the
  // card's strip collected: { back: days, who: 'name spoken to', note: '', quiet: the
  // animation speaks instead of a toast }. The phone app sends none, and gets the usual days.
  //
  // The record goes first because writing it twice does no harm: if the log then fails,
  // Save can simply be pressed again without counting the call twice. extra.recorded says
  // the record is already changed, so the strip stops offering an Undo it can't keep.
  async function logOutcome(src, id, out, extra){
    if(src === 'l') return JJPermitLeads.outcome(+id, out, false, (extra || {}).back);
    var q = QUICK[out];
    if(!q) throw new Error('Unknown call outcome: ' + out);
    extra = extra || {};
    var back = extra.back || BACK_DAYS[out], who = String(extra.who||'').trim();
    var patch = q.patch(back), p = S.rows.find(function(x){ return x.id === id; }) || {};
    // A call on a follow-up whose day had come is logged as one (the day's plan counts those).
    extra.kind = extra.kind || (p.next_action_date && p.next_action_date <= today() ? 'follow-up' : 'call');
    var r = await db.from('prospects').update(patch).eq('id', id);
    if(r.error){ toast('Couldn’t save that: ' + r.error.message, 'error'); return false; }
    extra.recorded = true;
    // The first name learned becomes who to ask for. A name already on file is never replaced
    // by whoever picked up the phone; typing that same name confirms it. Checked against the
    // record itself, since somebody else may have learned a name since this page was drawn.
    var have = String(p.contact_name || '').trim(), name = null;
    if(who && !have) name = { contact_name: who, contact_title: null, contact_source: 'confirmed' };
    else if(who && have.toLowerCase() === who.toLowerCase()) name = { contact_source: 'confirmed' };
    if(name){
      var u = db.from('prospects').update(name).eq('id', id);
      var r3 = await (have ? u.eq('contact_name', p.contact_name) : u.is('contact_name', null));
      if(r3.error){ toast('Couldn’t save the name. Try it again: ' + r3.error.message, 'error'); return false; }
    }
    var visit = {
      prospect_id: id, visited_on: today(), kind: extra.kind,
      spoke_to: who, outcome: q.log, notes: String(extra.note||'').trim(), created_by: me()
    };
    var r2 = await db.from('prospect_visits').insert(visit);
    if(r2.error){ toast('Couldn’t log that call. Try it again: ' + r2.error.message, 'error'); return false; }
    Object.assign(p, patch, name);
    noteCall(visit);
    if(!extra.quiet) toast(q.say(back));
    return true;
  }

  var API = {
    async open(){
      var el = host();
      styles();
      if(el && !S.loaded){
        el.innerHTML = '<div style="padding:60px;text-align:center;color:var(--jjp-dim);font-size:14px">Loading…</div>';
      }
      if(!(await load()) || S.playing) return;          // an animation draws the page when it ends
      if(S.screen === 'permits') JJPermitLeads.draw(); else render();
    },
    setQ(v){ S.q=v; render(); },
    setCat(v){ S.cat=v; render(); },
    setBand(v){ S.band=v; render(); },
    setTown(v){ S.town=v; render(); },
    setTsort(v){ S.tsort=v; render(); },
    setDsort(v){ S.dsort=v; render(); },
    openTown(t){ S.town=t; render(); },
    back(){ S.town=''; S.only=''; render(); },
    only(k){ S.only=k; S.town=''; render(); },
    clear(){ S.q=''; S.cat=''; S.band=''; S.town=''; S.only=''; render(); },

    // Today / Businesses / Follow-ups draw here; Permits is its own screen in
    // the same page. Coming back from it reloads, because calls were logged there.
    head(active){ return headHtml(active); },
    ringTick: ringTick,
    keepFocus: keepFocus,
    outs: outsHtml,
    play: play,
    next: nextKey,
    leadCard: leadCardHtml,
    // A permit call was logged on the Permits screen: count it without a reload.
    logged: noteCall,
    tab(key){
      if(nudge()) return;
      var was = S.screen;
      S.screen = key === 'permits' ? key : '';
      if(S.screen){ JJPermitLeads.open(); return; }
      S.tab = key; S.town = ''; S.only = '';
      render();
      if(was) API.open();
    },
    screen(){ return S.screen; },
    // A tap on a row: a business or a permit lead, either one opens in the card
    // beside the list.
    pickRow(src, id){
      // Picking the row that is already open goes into its card: the keyboard's way in.
      if(selKey() === src + ':' + id && window.innerWidth > 900){
        if(S.pend) toStrip(); else host().querySelector('.jjp-door .jjp-phone, .jjp-door .jjp-out').focus();
        return;
      }
      if(src !== 'l'){ API.select(id); return; }
      if(nudge()) return;
      openKey('l:' + id);
      render();
    },
    // An outcome button: open the strip. Nothing is saved yet, so Undo just closes it.
    out(id, key){
      S.pend = { id:id, key:key, back: BACK_DAYS[key] || 0, who:'', note:'', quiet:true, recorded:false };
      render();
      toStrip();
    },
    undo(){
      if(S.saving) return;
      var was = S.pend;
      S.pend = null;
      if(was.recorded){ API.open(); return; }
      render();
      if(window.innerWidth > 900) host().querySelector('[data-k="out:' + was.key + '"]').focus({ preventScroll:true });
    },
    typed(k, v){ if(S.pend) S.pend[k] = v; },
    // A "call again" day. Marked in place, so the strip doesn't redraw under the finger.
    setBack(n, el){
      S.pend.back = n;
      var sibs = el.parentNode.children;
      for(var i=0;i<sibs.length;i++) sibs[i].classList.remove('on');
      el.classList.add('on');
    },
    async saveOut(){
      var pend = S.pend, ok = false;
      if(!pend || S.saving) return;
      var card = host().querySelector('.jjp-door'), next = nextKey('p:' + pend.id);
      S.saving = true;
      card.querySelector('.jjp-after .jjp-btn-go').disabled = true;
      try { ok = await logOutcome('p', pend.id, pend.key, pend); }
      finally { S.saving = false; }
      if(!ok){ render(); toStrip(); return; }
      S.pend = null;
      API.finish(card, 'p:' + pend.id, pend.key, pend.back, next);
    },
    // A call was saved: play its animation over the card, then draw the lists again so its
    // row drops into "Called today" and the next call down the list opens (on a phone, back
    // to the list). The lists are read while the animation plays, so the next card is ready
    // when it ends. A permit lead in this card ends up here too.
    // next = the key to open, worked out before the save: a permit lead changes in place, so
    // after it there is no "below" left to find.
    finish(card, key, out, back, next){
      var fresh = load();
      fresh.then(function(){ API.badge(); });
      play(card, out, back, async function(){
        await fresh;
        if(S.screen === 'permits') return;             // they have moved to the Permits screen
        if(selKey() === key) openKey(window.innerWidth > 900 ? next : '');
        S.justDone = key;
        render();
        // The keyboard carries on from the row that just opened, unless it is busy elsewhere.
        var on = host().querySelector('.jjp-call.on');
        if(on) on.scrollIntoView({ block:'nearest' });
        if(on && document.activeElement === document.body) on.focus({ preventScroll:true });
      });
    },
    // "Right name": the name read off their website is the right one.
    async nameOk(id){
      var r = await db.from('prospects').update({ contact_source:'confirmed' }).eq('id', id);
      if(r.error){ toast('Couldn’t save that: ' + r.error.message, 'error'); return; }
      toast('✓ Name confirmed');
      await API.open();
    },
    // Something was logged: read the lists again, so the row that was dealt with
    // leaves and the next one opens. The permit card calls this too.
    // next = the key to open if the open row has left the list.
    async reload(next){
      var key = selKey();
      if(!(await load()) || S.screen === 'permits') return;
      if(selKey() === key && rowKeys().indexOf(key) === -1) openKey(window.innerWidth > 900 ? next : '');
      render();
      API.badge();
    },
    // The phone app (jeff.html, Prospects tab) shows the same Today list and logs the
    // same four outcomes, without this page around them.
    async phoneRows(){ return (await load()) ? todayRows(true) : null; },
    phoneLog: logOutcome,
    // The full script for a trade, for the phone's Script sheet: {open, ask[], push[[they say, you say]], close}.
    script: function(key){
      var s = SCRIPTS[key]; if(!s) return null;
      return { open: catOf(key)[3], ask: s.ask, push: s.push, close: s.close };
    },
    // The phone's Visit and Call pages (Jake, 2026-12-17): every business still worth a
    // visit, and every open permit, from what phoneRows just loaded. Called today = gone.
    phoneAll(){
      var t = today();
      var biz = S.rows.filter(function(p){
        var st = p.stage || 'new';
        if(p.self_hauls || st === 'won' || st === 'lost') return false;
        if(p.next_action_date && p.next_action_date > t) return false;       // set aside for a later day
        return !calledOn(S.visits[p.id]);
      }).map(function(p){
        var due = !!(p.next_action_date && p.next_action_date <= t), lv = lastVisit(p.id);
        return Object.assign(prospectRow(p, due), { town: p.city || 'No town', due: due, rank: priRank(p),
          mins: minutesFor(p.city), last: lv ? { on: lv.visited_on, outcome: lv.outcome || '', note: lv.notes || '' } : null,
          why: p.why_them || '', price: priceFor(p.city) });
      });
      var permits = leads().filter(function(x){
        var i = JJPermitLeads.callInfo(x);
        return i.open && !i.waiting && !calledOn(S.leadVisits[x.id]);
      }).map(function(x){
        var i = JJPermitLeads.callInfo(x);
        return Object.assign(leadRow(x), { town: x.town, due: i.pot === 'due', past: i.past, hot: i.hot,
          seen: x.first_seen, issued: x.issued_on, opener: JJPermitLeads.opener(x), mins: minutesFor(x.town),
          // The phone's call card (jeff.html permitCardHTML): who to call and why.
          work: x.work || '', value: x.value, kind: x.kind, kindLabel: i.kindLabel,
          company: x.company || '', lastJob: x.client_last_job || '' });
      });
      return { biz: biz, permits: permits };
    },
    phoneDone(){ return { done: calledToday().length, goal: TODAY_SIZE }; },   // the same count as the ring
    // The number beside Prospects in the menu: follow-ups whose day has come.
    async badge(){
      var el = document.getElementById('nav-prospects-badge');
      if(!el) return;
      var r = await Promise.all([
        db.from('prospects').select('id', { count:'exact', head:true })
          .lte('next_action_date', today()).not('self_hauls', 'is', true),
        db.from('permit_leads').select('id', { count:'exact', head:true })
          .eq('state', 'callback').lte('call_back', today())
      ]);
      if(r[0].error || r[1].error) throw new Error('follow-up count: ' + (r[0].error || r[1].error).message);
      var n = r[0].count + r[1].count;
      el.textContent = n;
      el.style.display = n ? 'inline-flex' : 'none';
    },
    select(id){
      if(S.pend && S.pend.id !== id && nudge()) return;
      openKey(id ? 'p:' + id : '');
      render();
    },

    // One handler for every tap-to-choose control in the visit sheet.
    pick(group,val,el){
      _v[group] = val;
      var sibs = document.querySelectorAll('[data-g="' + group + '"]');
      for(var i=0;i<sibs.length;i++) sibs[i].classList.remove('on');
      el.classList.add('on');
      if(group==='back'){
        var f = document.getElementById('pv-next');
        if(f) f.value = plusDays(+val||0);
      }
    },

    add(){ editor({stage:'new', partner_type:'direct'}); },
    edit(id, at){
      var p = S.rows.find(function(x){ return x.id===id; });
      if(p) editor(p, at);
    },
    logVisit(id){
      var p = S.rows.find(function(x){ return x.id===id; });
      if(p) visitModal(p);
    },
    importCsv(){ importModal(); },

    async save(id){
      var patch = readEditor();
      if(!patch.business_name){ toast('A business name is required.','error'); return; }
      var r;
      if(id){
        // A name changed by hand is no longer the one off their website, nor its title.
        var was = S.rows.find(function(x){ return x.id===id; });
        if(was && (was.contact_name||'') !== (patch.contact_name||'')){
          patch.contact_source = null;
          patch.contact_title = null;
        }
        r = await db.from('prospects').update(patch).eq('id', id);
      } else {
        patch.created_by = me();
        patch.owner = me();
        r = await db.from('prospects').insert(patch);
      }
      if(r.error){ toast('Save failed: '+r.error.message,'error'); return; }
      toast('✓ Saved');
      API.close();
      await API.open();
    },

    async saveVisit(id){
      var v = function(x){ var e=document.getElementById(x); return e ? e.value.trim() : ''; };
      // dm carries both who they were and whether that person can approve a bin:
      // '1' owner, '1b' manager, '0' front desk, 'none' nobody in.
      var who = { '1':'the owner', '1b':'a manager', '0':'front desk', 'none':'nobody in' }[_v.dm] || '';
      var visit = {
        prospect_id: id,
        visited_on: today(),
        kind: 'drop-in',
        spoke_to: who,
        outcome: _v.outcome || '',
        decision_maker: _v.dm ? (_v.dm==='1' || _v.dm==='1b') : null,
        notes: v('pv-notes'),
        created_by: me()
      };
      var nextRow = nextKey('p:' + id);
      var r = await db.from('prospect_visits').insert(visit);
      if(r.error){ toast('Couldn’t log that: '+r.error.message,'error'); return; }

      // Stage and next date live on the prospect so the round can sort by them
      // without reading every visit.
      var patch = {};
      if(_v.outcome === 'wants a price')        patch.stage = 'quoted';
      // A no also clears the old follow-up date, or the business stays on Follow-ups and in
      // the menu badge for good. A date typed on this visit (below) still wins.
      else if(_v.outcome === 'not interested' || _v.outcome === 'happy with theirs'){
        patch.stage = 'lost'; patch.next_action_date = null;
      }
      else if(_v.dm !== 'none')                 patch.stage = 'contacted';
      if(_v.haul === '1') patch.self_hauls = true;
      var next = v('pv-next');
      if(next) patch.next_action_date = next;

      if(Object.keys(patch).length){
        var r2 = await db.from('prospects').update(patch).eq('id', id);
        if(r2.error){ toast('Logged, but the record didn’t update: '+r2.error.message,'error'); }
        else toast(_v.haul === '1' ? '✓ Logged — they haul their own, so they’re off the list' : '✓ Logged');
      } else {
        toast('✓ Logged');
      }
      API.close();
      if(!(await load())) return;
      if(selKey() === 'p:' + id) openKey(window.innerWidth > 900 ? nextRow : '');
      render();
      API.badge();
    },

    async remove(id){
      if(!confirm('Delete this prospect and everything logged against it? This cannot be undone.')) return;
      var r = await db.from('prospects').delete().eq('id', id);
      if(r.error){ toast('Delete failed: '+r.error.message,'error'); return; }
      toast('✓ Deleted');
      if(S.sel === id) S.sel = null;
      API.close();
      await API.open();
    },

    async runImport(){
      if(!_pending.length) return;
      var btn = document.getElementById('pi-go');
      if(btn){ btn.disabled = true; btn.textContent = 'Importing…'; }
      // Chunked so a long list doesn't ride on one oversized request.
      var done = 0, failed = 0;
      for(var i=0; i<_pending.length; i+=200){
        var slice = _pending.slice(i, i+200);
        var r = await db.from('prospects').insert(slice);
        if(r.error){ failed += slice.length; } else { done += slice.length; }
      }
      _pending = [];
      API.close();
      if(failed) toast('Imported '+done+', but '+failed+' failed. Check the file and try those again.','error');
      else toast('✓ Imported '+done+' prospects');
      await API.open();
    },

    close(){
      ['pr-overlay','pv-overlay','pi-overlay'].forEach(function(id){
        var el=document.getElementById(id); if(el) el.remove();
      });
    }
  };

  window.JJProspects = API;
  // app.js's router calls this by name, same as every other page.
  window.renderProspects = function(){ API.open(); };
})();

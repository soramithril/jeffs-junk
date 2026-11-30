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
// Depends on app.js: db, toast, currentUser, closeM.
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
      'The owner-operator, early, in his own yard'],
    ['other','Other — one-off','#94a3b8','', '']
  ];

  var STAGES = [
    ['new',       'Not been in', '#64748b'],
    ['contacted', 'Been in',     '#38bdf8'],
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
            town:'', tab:'today', screen:'', log:[], tsort:'near', dsort:'pri', sel:null, selLead:null, loaded:false };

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
    var r = await Promise.all([
      db.from('prospects').select('*').order('business_name',{ascending:true}),
      db.from('prospect_visits').select('*').order('visited_on',{ascending:false}),
      db.from('city_drive_times').select('city,minutes').order('minutes',{ascending:true}),
      db.from('our_prices').select('area,zone,bins')
    ]);
    for(var i=0;i<r.length;i++){
      if(r[i].error){ toast('Couldn’t load prospects: '+r[i].error.message,'error'); return false; }
    }
    S.rows   = r[0].data || [];
    S.drive  = r[2].data || [];
    S.prices = r[3].data || [];
    S.visits = {};
    S.log = r[1].data || [];
    S.log.forEach(function(v){
      if(v.prospect_id) (S.visits[v.prospect_id] = S.visits[v.prospect_id] || []).push(v);
    });
    // Permit leads ride on the Today list, so they load with the page.
    if(!(await JJPermitLeads.rows())) return false;
    S.loaded = true;
    return true;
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
    + '.main:has(> #view-prospects.active){padding:0 !important;}'
    + '@media(max-width:1024px){.main:has(> #view-prospects.active){padding:72px 0 0 !important;}'
    +   '#prospects-page{min-height:calc(100vh - 72px);}}'
    // The page wears the dashboard's own colours, so it follows whichever look
    // (light, Green, Dark) is switched on. Tints are mixed toward the text colour
    // so a coloured word stays readable on any of them.
    + '#prospects-page,.jjp-sheet{--jjp-bg:var(--bg);--jjp-head:var(--text);--jjp-ink:var(--text-secondary);'
    +   '--jjp-dim:var(--muted);--jjp-faint:var(--muted);--jjp-line:var(--border);'
    +   '--jjp-card:var(--surface);--jjp-hover:var(--surface-hover);--jjp-green:#22c55e;'
    +   '--jjp-green-lt:color-mix(in srgb,#16a34a 70%,var(--text));--jjp-bright:color-mix(in srgb,#16a34a 80%,var(--text));'
    +   '--jjp-warn:color-mix(in srgb,#d97706 72%,var(--text));--jjp-sky:color-mix(in srgb,#0284c7 72%,var(--text));'
    +   '--jjp-violet:color-mix(in srgb,#7c3aed 72%,var(--text));}'
    + '#prospects-page{background:var(--jjp-bg);color:var(--jjp-ink);border-radius:0;padding:0;overflow:hidden;'
    +   'min-height:100vh;'
    +   'position:relative;font-family:\'Inter\',system-ui,sans-serif;}'
    + '#prospects-page *{box-sizing:border-box;}'

    + '.jjp-fr{background:var(--jjp-card);border:1px solid var(--jjp-line);'
    +   'box-shadow:0 1px 2px rgba(26,33,30,.04);}'
    + '.jjp-lab{font-size:11.5px;font-weight:600;letter-spacing:1.3px;text-transform:uppercase;color:var(--jjp-faint);}'
    + '.jjp-chip{display:inline-flex;align-items:center;padding:6px 13px;border-radius:999px;font-size:12.5px;'
    +   'font-weight:500;background:var(--jjp-card);border:1px solid var(--jjp-line);color:var(--jjp-ink);}'
    + '.jjp-btn{border:none;border-radius:999px;font-family:inherit;font-weight:600;cursor:pointer;'
    +   'display:inline-flex;align-items:center;justify-content:center;gap:8px;transition:filter .15s,transform .15s;}'
    + '.jjp-btn:hover{filter:brightness(1.08);} .jjp-btn:active{transform:scale(.985);}'
    + '.jjp-btn-go{background:var(--jjp-green);color:#062412;min-height:52px;font-size:16.5px;}'
    + '.jjp-btn-q{background:var(--jjp-card);border:1px solid var(--jjp-line);color:var(--jjp-ink);'
    +   'min-height:52px;font-size:15px;}'
    + '.jjp-sm{min-height:40px;font-size:13.5px;padding:0 16px;}'
    + '.jjp-in{width:100%;padding:11px 14px;border-radius:12px;border:1px solid var(--jjp-line);'
    +   'background:var(--jjp-card);color:var(--jjp-ink);font-size:14.5px;font-family:inherit;}'
    + '.jjp-in::placeholder{color:var(--jjp-faint);}'
    + '.jjp-in:focus{outline:2px solid rgba(34,197,94,.5);outline-offset:1px;}'
    + '.jjp-opt{min-height:52px;border-radius:999px;display:flex;align-items:center;justify-content:center;'
    +   'padding:0 12px;font-size:14.5px;font-weight:500;text-align:center;cursor:pointer;'
    +   'background:var(--jjp-card);border:1px solid var(--jjp-line);color:var(--jjp-ink);}'
    + '.jjp-opt.on{background:rgba(34,197,94,.24);border-color:rgba(34,197,94,.44);color:var(--jjp-green-lt);font-weight:700;}'
    + '.jjp-yn{min-width:56px;min-height:44px;border-radius:999px;display:flex;align-items:center;'
    +   'justify-content:center;font-size:14.5px;font-weight:500;cursor:pointer;'
    +   'background:var(--jjp-card);color:var(--jjp-dim);border:1px solid var(--jjp-line);}'
    + '.jjp-yn.on{background:rgba(34,197,94,.26);color:var(--jjp-green-lt);font-weight:700;}'
    + '.jjp-row{border-radius:22px;padding:15px 17px;display:flex;gap:12px;align-items:center;'
    +   'min-height:44px;cursor:pointer;transition:background .15s;}'
    + '.jjp-row:hover{background:var(--jjp-hover);}'
    + '.jjp-row.on{background:rgba(34,197,94,.14);border-color:rgba(34,197,94,.34);}'
    + '.jjp-hot{background:linear-gradient(140deg,rgba(34,197,94,.24),rgba(34,197,94,.07));'
    +   'border:1px solid rgba(34,197,94,.3);}'
    // Two panes from tablet up; one column with a full-screen door on a phone.
    + '.jjp-grid{display:grid;grid-template-columns:1fr;gap:0;height:100%;position:relative;}'
    + '.jjp-list{padding:0 0 14px;overflow-y:auto;}'
    + '.jjp-door{display:none;}'
    + '.jjp-door.open{display:flex;flex-direction:column;position:fixed;inset:0;z-index:420;'
    +   'background:var(--jjp-bg);color:var(--jjp-ink);overflow:hidden;'
    +   'font-family:\'Inter\',system-ui,sans-serif;}'
    + '.jjp-dcols{display:flex;flex-direction:column;gap:13px;}'
    // Phones only: the card covers the list there, so it needs a way back. These
    // rules sit ABOVE the wide-screen block so that block can hide the button.
    + '.jjp-back{width:44px;height:44px;border-radius:999px;display:flex;align-items:center;'
    +   'justify-content:center;flex:none;cursor:pointer;color:var(--jjp-ink);}'
    + '.jjp-dhead-m{padding:16px 16px 0;display:flex;align-items:center;gap:9px;flex:none;}'
    + '@media(min-width:900px){'
    +   '#prospects-page{height:100vh;}'
    +   '.jjp-grid{grid-template-columns:minmax(340px,420px) 1fr;}'
    +   '.jjp-list{border-right:1px solid var(--jjp-line);}'
    +   '.jjp-door{display:flex;flex-direction:column;position:relative;inset:auto;z-index:auto;overflow:hidden;}'
    +   '.jjp-door.open{position:relative;inset:auto;z-index:auto;}'
    +   '.jjp-back,.jjp-dhead-m{display:none;}'
    + '}'
    // 900–1024px is inside the mobile-header band, which pads the page down 72px.
    // Full viewport height on top of that made the whole page scroll 72px while
    // the list scrolled inside it — the laptop's double scrollbar.
    + '@media(min-width:900px) and (max-width:1024px){'
    +   '#prospects-page{height:calc(100vh - 72px);min-height:calc(100vh - 72px);}'
    + '}'
    // Scroll quietly: no stock grey bar on the panes. A slim thumb shows
    // under the mouse; the .jjp-fade at the pane's foot says "more below" and
    // fades out at the end of the list (render toggles .off).
    + '.jjp-list,.jjp-dscroll,.jjp-sheet{scrollbar-width:thin;scrollbar-color:transparent transparent;}'
    + '.jjp-list:hover,.jjp-dscroll:hover,.jjp-sheet:hover{scrollbar-color:var(--border-strong) transparent;}'
    + '.jjp-list::-webkit-scrollbar,.jjp-dscroll::-webkit-scrollbar,.jjp-sheet::-webkit-scrollbar{width:9px;height:9px;}'
    + '.jjp-list::-webkit-scrollbar-track,.jjp-dscroll::-webkit-scrollbar-track,.jjp-sheet::-webkit-scrollbar-track{background:transparent;}'
    + '.jjp-list::-webkit-scrollbar-thumb,.jjp-dscroll::-webkit-scrollbar-thumb,.jjp-sheet::-webkit-scrollbar-thumb{background:transparent;border-radius:99px;}'
    + '.jjp-list:hover::-webkit-scrollbar-thumb,.jjp-dscroll:hover::-webkit-scrollbar-thumb,.jjp-sheet:hover::-webkit-scrollbar-thumb{background:var(--border-strong);}'
    + '.jjp-fade{position:sticky;bottom:0;height:54px;margin-top:-40px;flex:none;pointer-events:none;'
    +   'background:linear-gradient(to bottom,transparent,var(--jjp-bg) 82%);transition:opacity .25s;}'
    + '.jjp-fade.off{opacity:0;}'
    // Past ~1240px a single column leaves half the pane empty, so the cards
    // that don't need full width pair up.
    + '@media(min-width:1240px){'
    +   '.jjp-dcols{display:grid;grid-template-columns:1fr 1fr;align-items:start;}'
    +   '.jjp-dbody{max-width:1100px;}'
    + '}'
    + '@media(min-width:700px){'
    +   '.jjp-g3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;}'
    +   '.jjp-sheet-wide{max-width:760px;padding:28px;}'
    + '}'
    // Modals sit on body, so they carry their own dark surface.
    + '.jjp-sheet{background:var(--surface);color:var(--text);border-radius:22px;padding:22px;width:94%;max-width:560px;'
    +   'max-height:88vh;overflow-y:auto;box-shadow:var(--shadow-lg);'
    +   'border:1px solid var(--border);font-family:\'Inter\',system-ui,sans-serif;}'
    + '.jjp-sheet *{box-sizing:border-box;}'
    + '.jjp-g2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;}'
    // Tabs across the top, then the two panes under them.
    + '.jjp-shell{display:flex;flex-direction:column;height:100%;position:relative;}'
    + '.jjp-shell .jjp-grid{flex:1;min-height:0;height:auto;}'
    + '.jjp-tabs{display:flex;gap:7px;flex-wrap:wrap;flex:none;padding:14px 16px 12px;border-bottom:1px solid var(--jjp-line);}'
    + '.jpl-top .jjp-tabs{padding:0 0 12px;border-bottom:none;}'
    + '.jjp-tab{font:inherit;font-size:13.5px;font-weight:600;padding:9px 16px;border-radius:999px;cursor:pointer;'
    +   'background:var(--jjp-card);border:1px solid var(--jjp-line);color:var(--jjp-ink);white-space:nowrap;}'
    + '.jjp-tab:hover{background:var(--jjp-hover);}'
    + '.jjp-tab.on{background:rgba(34,197,94,.24);border-color:rgba(34,197,94,.44);color:var(--jjp-green-lt);}'
    + '.jjp-tab .n{opacity:.65;font-weight:500;margin-left:7px;font-variant-numeric:tabular-nums;}'
    // Today and Follow-ups: the week in one line, then short call rows in
    // labelled groups. A row is a name and one line, so ten fit on a screen; the
    // outcome buttons are on the card, not on every row.
    + '.jjp-score{padding:11px 18px 0;font-size:13px;color:var(--jjp-dim);}'
    + '.jjp-score b{color:var(--jjp-head);font-weight:700;font-variant-numeric:tabular-nums;}'
    + '.jjp-grp{display:flex;justify-content:space-between;padding:10px 18px 5px;font-size:11.5px;font-weight:600;'
    +   'letter-spacing:1px;text-transform:uppercase;color:var(--jjp-dim);}'
    + '.jjp-call{border-radius:12px;padding:5px 12px;cursor:pointer;transition:background .15s;}'
    + '.jjp-call:hover{background:var(--jjp-hover);}'
    + '.jjp-call.on{background:rgba(34,197,94,.14);border-color:rgba(34,197,94,.45);}'
    + '.jjp-call-name{font-size:14.5px;font-weight:600;letter-spacing:-.2px;line-height:18px;color:var(--jjp-head);display:flex;gap:9px;align-items:center;}'
    + '.jjp-call-name > span:first-child{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
    + '.jjp-pill{flex:none;font-size:10.5px;font-weight:700;line-height:14px;padding:1px 7px;border-radius:999px;white-space:nowrap;letter-spacing:0;}'
    + '.jjp-call-sub{font-size:12px;line-height:16px;color:var(--jjp-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
    // The foot of the card: the number to ring, then how it went.
    + '.jjp-foot{padding:11px 16px 16px;flex:none;border-top:1px solid var(--jjp-line);}'
    + '.jjp-outs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;}'
    + '.jjp-outs .jjp-cb{justify-content:center;min-height:42px;}'
    + '@media(max-width:600px){.jjp-outs{grid-template-columns:repeat(2,minmax(0,1fr));}}'
    + '.jjp-cb{font:inherit;font-size:12.5px;font-weight:600;padding:8px 11px;min-height:36px;border-radius:999px;cursor:pointer;'
    +   'background:var(--jjp-card);border:1px solid var(--jjp-line);color:var(--jjp-ink);white-space:nowrap;'
    +   'text-decoration:none;display:inline-flex;align-items:center;gap:6px;}'
    + '.jjp-cb:hover{background:var(--jjp-hover);}'
    + '.jjp-cb.go{background:var(--jjp-green);border-color:var(--jjp-green);color:#062412;}'
    + '.jjp-cb svg{width:15px;height:15px;}'
    + '@media(prefers-reduced-motion:reduce){.jjp-btn{transition:none;}}';
    var el = document.createElement('style');
    el.id = 'jjp-style';
    el.textContent = css;
    document.head.appendChild(el);
  }

  // Category and tag colours were picked for a dark page. As text on a light card
  // they are mixed toward the text colour so they stay readable.
  function ink(c){ return 'color-mix(in srgb,' + c + ' 55%,var(--jjp-head))'; }

  var ICON = {
    phone:'<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M5.5 3h3.2l1.7 4.3-2.2 1.4a11.5 11.5 0 0 0 5.1 5.1l1.4-2.2L20 13.3v3.2a1.5 1.5 0 0 1-1.6 1.5A15.9 15.9 0 0 1 4 4.6 1.5 1.5 0 0 1 5.5 3z"/></svg>',
    chev:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
    back:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
    tick:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5l5 5 10-11"/></svg>',
    plus:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>'
  };

  // ── The round (left pane) ────────────────────────────────────────────────
  // showTown===true names the town on the row — search and Due now cross towns,
  // so a row there has to say where it is.
  function rowHtml(p, showTown){
    var cat = catOf(p.biz_type);
    var overdue = p.next_action_date && p.next_action_date <= today();
    var lv = lastVisit(p.id);
    var sm = stageMeta(p.stage);
    var hot = overdue || !lv;
    var pri = prioOf(p);
    var sub = overdue ? ('Due ' + fdate(p.next_action_date))
            : lv ? ('Last in ' + fdate(lv.visited_on) + (lv.outcome ? ' — ' + lv.outcome : ''))
            : 'Never been in';
    if(showTown===true && p.city) sub = p.city + ' · ' + sub; // esc()'d where sub is printed
    return '<div class="jjp-row ' + (hot ? 'jjp-hot' : 'jjp-fr') + (S.sel===p.id ? ' on' : '') + '" '
      + 'onclick="JJProspects.select(\'' + p.id + '\')">'
      + '<div style="flex:1;min-width:0">'
        + '<div style="font-size:17px;font-weight:600;letter-spacing:-.4px;color:var(--jjp-head);'
          + 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:flex;align-items:center;gap:8px">'
          + (pri ? '<span style="flex:none;width:20px;height:20px;border-radius:7px;font-size:11px;'
              + 'font-weight:800;display:inline-flex;align-items:center;justify-content:center;'
              + 'background:' + PRI[pri][1] + ';color:' + ink(PRI[pri][2]) + '">' + pri + '</span>' : '')
          + '<span style="min-width:0;overflow:hidden;text-overflow:ellipsis">'
          + esc(p.business_name||'(no name)') + '</span></div>'
        + '<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">'
          + (p.biz_type ? '<span class="jjp-chip" style="padding:3px 9px;font-size:11px;font-weight:700;'
              + 'background:' + cat[2] + '22;border-color:' + cat[2] + '66;color:' + ink(cat[2]) + '">' + esc(cat[1]) + '</span>' : '')
          + (p.size_note ? '<span class="jjp-chip" style="padding:3px 9px;font-size:11px">' + esc(p.size_note) + '</span>' : '')
          + (p.partner_type==='referral' ? '<span class="jjp-chip" style="padding:3px 9px;font-size:11px;color:var(--jjp-violet)">sends referrals</span>' : '')
        + '</div>'
        + '<div style="font-size:13px;margin-top:9px;color:' + (overdue ? 'var(--jjp-warn)' : hot ? 'var(--jjp-green-lt)' : 'var(--jjp-dim)') + '">'
          + esc(p.why_them || sub) + '</div>'
        + (p.why_them ? '<div style="font-size:12px;margin-top:4px;color:var(--jjp-faint)">' + esc(sub) + ' · ' + esc(sm[1]) + '</div>' : '')
      + '</div>'
      + '<span style="color:var(--jjp-faint);flex:none">' + ICON.chev + '</span>'
      + '</div>';
  }

  // Every follow-up whose date has come, across every town — the day's call
  // list. Deliberately ignores the distance/type filters: due is due.
  function dueList(){
    return S.rows.filter(function(p){
      return !p.self_hauls && p.next_action_date && p.next_action_date <= today();
    }).sort(function(a,b){ return String(a.next_action_date).localeCompare(String(b.next_action_date)); });
  }

  function backBar(title, sub, extra){
    return '<div style="display:flex;align-items:center;gap:11px;padding:16px 16px 12px">'
      + '<div class="jjp-fr" style="width:40px;height:40px;border-radius:999px;display:flex;'
        + 'align-items:center;justify-content:center;flex:none;cursor:pointer;color:var(--jjp-ink)" '
        + 'onclick="JJProspects.back()">' + ICON.back + '</div>'
      + '<div style="flex:1;min-width:0">'
        + '<div style="font-size:20px;font-weight:700;letter-spacing:-.5px;color:var(--jjp-head);'
          + 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + title + '</div>'
        + '<div style="font-size:12.5px;color:var(--jjp-dim);margin-top:1px">' + sub + '</div>'
      + '</div>' + (extra||'') + '</div>';
  }

  function segRow(pairs, current, fn){
    return '<div style="display:flex;gap:7px;padding:0 16px 12px">'
      + pairs.map(function(s){
          return '<div class="jjp-opt' + (current===s[0] ? ' on' : '') + '" style="flex:1;min-height:40px;'
            + 'font-size:13px" onclick="JJProspects.' + fn + '(\'' + s[0] + '\')">' + s[1] + '</div>';
        }).join('')
      + '</div>';
  }

  function rowsBlock(list, showTown){
    return '<div style="display:flex;flex-direction:column;gap:9px;padding:0 14px">'
      + list.map(function(p){ return rowHtml(p, showTown===true); }).join('') + '</div>';
  }

  // Doors inside one town, in the order the sort asks for. Priority is the
  // default: A first, and within a rank the doors nobody has been to yet.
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

  function prospectRow(p, due){
    var cat = catOf(p.biz_type), m = minutesFor(p.city), lv = lastVisit(p.id), pri = prioOf(p);
    return { src:'p', id:p.id, name:p.business_name || '(no name)', phone:p.phone || '',
      // For the phone app: where the door is, the line to open with, who to ask for.
      addr: [p.address, p.city].filter(Boolean).join(', '), opener: p.biz_type ? cat[3] : '', ask: p.biz_type ? cat[4] : '',
      pill: due ? ['Follow-up due', '#fbbf24'] : (pri ? ['Priority ' + pri, PRI[pri][2]] : null),
      sub: [ p.biz_type ? cat[1] : '', p.city || '', m !== null ? m + ' min out' : '',
             lv ? 'last ' + fdate(lv.visited_on) + (lv.outcome ? ', ' + lv.outcome : '') : 'never called' ]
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

  // The day's short list, in three groups. Follow-ups come first because a
  // promise was made. The rest of the ten is shared: up to five fresh permit
  // leads there is a number for (past customers ahead of companies, newest
  // permit first) and the best businesses nobody has called yet (A before B
  // before C, nearest first). Businesses are listed ahead of permits, which have
  // a tab of their own. A call logged today takes its row off the list, so the
  // next one moves up.
  var TODAY_SIZE = 10, TODAY_LEADS = 5;
  function todayGroups(){
    var due = followRows();
    var hot = leads().filter(function(x){
      var i = JJPermitLeads.callInfo(x);
      return i.open && !i.waiting && i.pot === 'hot' && hasPhone(i.phone);
    }).sort(function(a,b){
      var d = (JJPermitLeads.callInfo(b).past ? 1 : 0) - (JJPermitLeads.callInfo(a).past ? 1 : 0);
      return d || String(b.issued_on).localeCompare(String(a.issued_on));
    });
    var fresh = S.rows.filter(function(p){
      return !p.self_hauls && (p.stage||'new') === 'new' && !lastVisit(p.id)
        && !p.next_action_date && hasPhone(p.phone);
    }).sort(function(a,b){
      var d = priRank(a) - priRank(b);
      if(d) return d;
      var am = minutesFor(a.city), bm = minutesFor(b.city);
      d = (am === null ? 9999 : am) - (bm === null ? 9999 : bm);
      return d || String(a.business_name||'').localeCompare(String(b.business_name||''));
    });
    var room = Math.max(0, TODAY_SIZE - due.length);
    var nLeads = Math.min(hot.length, TODAY_LEADS, room);
    var nBiz = Math.min(fresh.length, room - nLeads);
    // Businesses ran out: permits take the places that are left.
    nLeads += Math.min(hot.length - nLeads, room - nLeads - nBiz);
    return {
      due: due,
      biz: fresh.slice(0, nBiz).map(function(p){ return prospectRow(p, false); }),
      leads: hot.slice(0, nLeads).map(leadRow)
    };
  }
  // The same list flat, top to bottom. The phone app reads this too (phoneRows).
  function todayRows(){
    var g = todayGroups();
    return g.due.concat(g.biz, g.leads);
  }

  // Which row is open in the card: 'p:<business id>' or 'l:<permit lead id>'.
  function keyOf(c){ return c.src + ':' + c.id; }
  function selKey(){ return S.selLead ? 'l:' + S.selLead : (S.sel ? 'p:' + S.sel : ''); }

  function callHtml(c){
    var arg = '\'' + c.src + '\',\'' + c.id + '\'';
    return '<div class="jjp-call jjp-fr' + (selKey() === keyOf(c) ? ' on' : '') + '" onclick="JJProspects.pickRow(' + arg + ')">'
      + '<div class="jjp-call-name"><span>' + esc(c.name) + '</span>'
        + (c.pill ? '<span class="jjp-pill" style="background:' + c.pill[1] + '2e;color:' + ink(c.pill[1]) + '">'
            + esc(c.pill[0]) + '</span>' : '')
      + '</div>'
      + '<div class="jjp-call-sub">' + esc(c.sub) + '</div>'
      + '</div>';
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

  // This week's activity, Monday on. Counts contacts, never dollars.
  function scoreHtml(){
    var from = weekStart(), calls = 0, reached = 0, booked = 0;
    S.log.forEach(function(v){
      if(String(v.visited_on) < from) return;
      calls++;
      if(v.outcome !== 'no answer' && v.spoke_to !== 'nobody in') reached++;
      if(v.outcome === 'booked') booked++;
    });
    return '<div class="jjp-score">This week: <b>' + calls + '</b> ' + (calls === 1 ? 'call' : 'calls')
      + ' · <b>' + reached + '</b> reached · <b>' + booked + '</b> booked</div>';
  }

  function todayHtml(){
    var g = todayGroups();
    return scoreHtml()
      + (g.due.length + g.biz.length + g.leads.length
          ? groupHtml('Follow-ups due', g.due) + groupHtml('Businesses to call', g.biz) + groupHtml('Fresh permits', g.leads)
          : emptyHtml('Nothing left to call today. The Businesses tab has the full list.'))
      + '<div class="jjp-fade"></div>';
  }
  function followHtml(){
    var rows = followRows();
    return (rows.length
        ? groupHtml('Follow-ups whose day has come', rows)
        : emptyHtml('Nothing due. Tap “Call back” or “No answer” on a call and it lands here on its day.'))
      + '<div class="jjp-fade"></div>';
  }

  // Every business still on the round (a self-hauler is out of it).
  function businessCount(){
    return S.rows.filter(function(p){ return !p.self_hauls; }).length;
  }
  // The tab bar. The permit leads screen draws the same one (JJProspects.tabs).
  function tabsHtml(active){
    var t = function(key, label, n){
      return '<button class="jjp-tab' + (active === key ? ' on' : '') + '" onclick="JJProspects.tab(\'' + key + '\')">'
        + label + '<span class="n">' + n + '</span></button>';
    };
    return '<div class="jjp-tabs">'
      + t('today', 'Today', todayRows().length)
      + t('towns', 'Businesses', businessCount())
      + t('permits', 'Permits', leads().filter(function(x){ return JJPermitLeads.callInfo(x).open; }).length)
      + t('due', 'Follow-ups', followRows().length)
      + '</div>';
  }

  function listHtml(){
    if(S.tab === 'today') return todayHtml();
    if(S.tab === 'due') return followHtml();
    var q = S.q.trim();

    // ── Search: flat matches across every town ─────────────────────────────
    if(q){
      var savedTown = S.town; S.town = '';       // search always looks everywhere
      var hits = visible(); S.town = savedTown;
      return '<div style="padding:16px 18px 10px">'
        + '<input id="jjp-q" class="jjp-in" type="text" placeholder="Search a name, town or phone…" '
          + 'value="' + attr(S.q) + '" oninput="JJProspects.setQ(this.value)">'
        + '<div style="font-size:13px;color:var(--jjp-dim);padding:12px 4px 2px">'
          + hits.length + (hits.length===1?' match':' matches')
          + ' · <span style="color:var(--jjp-green-lt);cursor:pointer" onclick="JJProspects.setQ(\'\')">clear</span></div>'
        + '</div>'
        + rowsBlock(sortedDoors(hits), true)
        + '<div class="jjp-fade"></div>';
    }

    // ── One town open: its doors, best calls first ─────────────────────────
    if(S.town){
      var r1 = round();
      var doors = r1.byTown[S.town] || [];
      var m1 = minutesFor(S.town);
      return backBar(esc(S.town), doors.length + (doors.length===1?' door':' doors')
          + (m1 !== null ? ' · ' + m1 + ' min out' : ''))
        + segRow([['pri','Priority'],['type','Type'],['name','Name']], S.dsort, 'setDsort')
        + (doors.length ? rowsBlock(sortedDoors(doors), false)
            : '<div style="padding:36px 24px;text-align:center;color:var(--jjp-dim);font-size:14px">'
              + 'No doors here match the filters.</div>')
        + '<div class="jjp-fade"></div>';
    }

    // ── Towns: the starting screen ─────────────────────────────────────────
    var r = round();

    var head = '<div style="padding:20px 18px 4px">'
      + '<div style="display:flex;align-items:flex-end;gap:16px">'
        + '<div style="font-size:64px;font-weight:300;line-height:.82;letter-spacing:-3.4px;color:var(--jjp-head)">'
          + r.count + '</div>'
        + '<div style="padding-bottom:7px">'
          + '<div style="font-size:18px;font-weight:500;letter-spacing:-.5px;color:var(--jjp-head)">'
            + (r.count===1 ? 'door' : 'doors') + ' to work</div>'
          + '<div style="font-size:13.5px;color:var(--jjp-dim);margin-top:3px">'
            + r.order.length + (r.order.length===1?' town':' towns')
          + '</div>'
        + '</div>'
      + '</div></div>';

    var controls = '<div style="padding:16px 18px 10px;display:flex;flex-direction:column;gap:9px">'
      + '<input id="jjp-q" class="jjp-in" type="text" placeholder="Search a name, town or phone…" value="' + attr(S.q) + '" '
        + 'oninput="JJProspects.setQ(this.value)">'
      + '<div style="display:flex;gap:9px">'
        + '<select class="jjp-in" onchange="JJProspects.setBand(this.value)" style="flex:1">'
          + '<option value="">Any distance</option>'
          + ['15','25','35','45','60'].map(function(b){
              return '<option value="' + b + '"' + (S.band===b?' selected':'') + '>Within ' + b + ' min</option>';
            }).join('')
        + '</select>'
        + '<select class="jjp-in" onchange="JJProspects.setCat(this.value)" style="flex:1">'
          + '<option value="">All types</option>'
          + CATS.map(function(c){
              return '<option value="' + c[0] + '"' + (S.cat===c[0]?' selected':'') + '>' + esc(c[1]) + '</option>';
            }).join('')
        + '</select>'
      + '</div></div>';

    var actions = '<div style="padding:0 18px 4px;display:flex;gap:9px">'
      + '<button class="jjp-btn jjp-btn-q jjp-sm" style="flex:1" onclick="JJProspects.importCsv()">Import a list</button>'
      + '<button class="jjp-btn jjp-btn-go jjp-sm" style="flex:1" onclick="JJProspects.add()">'
      + ICON.plus + 'Add one</button></div>';

    var body;
    if(!S.rows.length){
      body = '<div style="padding:46px 24px;text-align:center">'
        + '<div style="font-size:17px;font-weight:600;color:var(--jjp-head);margin-bottom:8px">No prospects yet</div>'
        + '<div style="font-size:14px;color:var(--jjp-dim);max-width:340px;margin:0 auto 18px;line-height:1.5">'
        + 'Bring a list in with Import, or add businesses as you come across them. '
        + 'Then pick a town and work it.</div>'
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

      body = segRow([['near','Nearest'],['az','A–Z'],['count','Most doors']], S.tsort, 'setTsort')
        + '<div style="display:flex;flex-direction:column;gap:8px;padding:0 14px">'
        + order.map(function(t){
            var m = minutesFor(t);
            return '<div class="jjp-row jjp-fr" onclick="JJProspects.openTown(\'' + attr(t) + '\')">'
              + '<div style="flex:1;min-width:0">'
                + '<div style="font-size:16.5px;font-weight:600;letter-spacing:-.35px;color:var(--jjp-head);'
                  + 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(t) + '</div>'
                + (m !== null ? '<div style="font-size:12px;margin-top:3px;color:var(--jjp-dim)">' + m + ' min out</div>' : '')
              + '</div>'
              + '<span style="font-size:22px;font-weight:300;letter-spacing:-1px;'
                + 'font-variant-numeric:tabular-nums;color:var(--jjp-green-lt)">' + r.byTown[t].length + '</span>'
              + '<span style="color:var(--jjp-faint);flex:none">' + ICON.chev + '</span>'
              + '</div>';
          }).join('')
        + '</div>';
    }

    return head + controls + actions + body + '<div class="jjp-fade"></div>';
  }

  // ── The door (right pane / full screen on a phone) ───────────────────────
  // A permit lead in the card: the same call card the Permits tab shows.
  function leadDoorHtml(){
    return '<div class="jjp-dhead-m"><div class="jjp-back jjp-fr" onclick="JJProspects.select(null)">' + ICON.back + '</div></div>'
      + '<div class="jjp-dscroll" style="flex:1;overflow-y:auto;padding:20px 18px 18px">'
      + '<div class="jjp-dbody">' + JJPermitLeads.card(S.selLead) + '</div></div>';
  }

  function doorHtml(){
    if(S.selLead) return leadDoorHtml();
    var p = S.sel ? S.rows.find(function(x){ return x.id===S.sel; }) : null;
    if(!p){
      return '<div style="flex:1;display:flex;align-items:center;justify-content:center;padding:40px;text-align:center">'
        + '<div style="color:var(--jjp-faint);font-size:14.5px;max-width:280px;line-height:1.5">'
        + 'Pick a row on the left to see who to ask for and what to say.</div></div>';
    }
    var cat = catOf(p.biz_type);
    var mins = minutesFor(p.city);
    var pr = priceFor(p.city);
    var lv = lastVisit(p.id);
    var sm = stageMeta(p.stage);
    var line = cat[3];
    var hist = (S.visits[p.id]||[]).slice(0,4).map(function(v){
      return '<div style="display:flex;gap:10px;align-items:baseline;padding:8px 0;border-top:1px solid var(--jjp-line)">'
        + '<span style="font-size:12.5px;color:var(--jjp-faint);min-width:52px">' + fdate(v.visited_on) + '</span>'
        + '<span style="flex:1;font-size:13.5px;color:var(--jjp-ink)">' + esc(v.kind||'contact')
        + (v.spoke_to ? ' · ' + esc(v.spoke_to) : '')
        + (v.outcome ? ' — ' + esc(v.outcome) : '') + '</span></div>';
    }).join('');

    var head = '<div style="padding:16px 16px 0;display:flex;align-items:center;gap:9px;flex:none">'
      + '<div class="jjp-back jjp-fr" onclick="JJProspects.select(null)">' + ICON.back + '</div>'
      + '<div class="jjp-fr" style="flex:1;height:44px;border-radius:999px;display:flex;align-items:center;'
        + 'justify-content:center;gap:8px;font-size:14px">'
        + '<span style="color:var(--jjp-ink);font-weight:500">' + esc(p.city||'No town') + '</span>'
        + (mins !== null ? '<span style="width:3px;height:3px;border-radius:99px;background:var(--jjp-faint)"></span>'
            + '<span style="color:var(--jjp-dim)">' + mins + ' min out</span>' : '')
      + '</div>'
      + '<div class="jjp-fr" style="width:44px;height:44px;border-radius:999px;display:flex;align-items:center;'
        + 'justify-content:center;flex:none;cursor:pointer;color:var(--jjp-ink);font-size:15px" '
        + 'title="Edit" onclick="JJProspects.edit(\'' + p.id + '\')">✎</div>'
      + '</div>';

    var nameBlock = '<div><div style="font-size:36px;font-weight:600;line-height:1.04;letter-spacing:-1.3px;'
      + 'color:var(--jjp-head)">' + esc(p.business_name||'(no name)') + '</div>'
      + '<div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:14px">'
        + (p.biz_type ? '<span class="jjp-chip" style="background:' + cat[2] + '24;border-color:' + cat[2]
            + '66;color:' + ink(cat[2]) + ';font-weight:700">' + esc(cat[1]) + '</span>' : '')
        + (p.size_note ? '<span class="jjp-chip">' + esc(p.size_note) + '</span>' : '')
        + (pr && pr.zone ? '<span class="jjp-chip">Zone ' + pr.zone + '</span>' : '')
        + '<span class="jjp-chip" style="color:' + ink(sm[2]) + '">' + esc(sm[1]) + '</span>'
      + '</div></div>';

    var sayBlock = line
      ? '<div style="border-radius:26px;padding:21px 20px 23px;position:relative;overflow:hidden;'
        + 'background:linear-gradient(152deg,#22c55e 0%,#16a34a 55%,#14804a 100%);'
        + 'box-shadow:0 22px 54px -26px rgba(34,197,94,.55)">'
        + '<div style="position:absolute;top:-70px;right:-50px;width:200px;height:200px;border-radius:999px;'
        + 'background:rgba(255,255,255,.2);filter:blur(34px)"></div>'
        + '<div style="position:relative">'
        + '<div style="font-size:11.5px;font-weight:700;letter-spacing:1.3px;text-transform:uppercase;'
        + 'color:rgba(6,26,15,.6);margin-bottom:10px">Say this</div>'
        + '<div style="font-size:21px;font-weight:500;line-height:1.34;letter-spacing:-.4px;color:#062412">'
        + '\u201c' + esc(line) + '\u201d</div></div></div>'
      : '';

    var whyBlock = p.why_them
      ? '<div class="jjp-fr" style="border-radius:24px;padding:16px 18px">'
        + '<div class="jjp-lab" style="margin-bottom:8px">Why them</div>'
        + '<div style="font-size:15px;line-height:1.5;color:var(--jjp-ink)">' + esc(p.why_them) + '</div></div>'
      : '';

    var askBlock = '<div class="jjp-fr" style="border-radius:24px;padding:16px 18px">'
      + '<div class="jjp-lab" style="margin-bottom:8px">Ask for</div>'
      + '<div style="font-size:20px;font-weight:600;letter-spacing:-.5px;line-height:1.2;color:var(--jjp-head)">'
        + esc(p.contact_name || 'Whoever is in the office') + '</div>'
      + (cat[4] ? '<div style="font-size:12.5px;color:var(--jjp-faint);margin-top:7px;line-height:1.4">'
          + esc(cat[4]) + '</div>' : '')
      + (p.address ? '<div style="font-size:13.5px;color:var(--jjp-dim);margin-top:9px">' + esc(p.address) + '</div>' : '')
      + '</div>';

    var priceBlock = (pr && pr.list)
      ? '<div>'
        + '<div style="display:flex;gap:11px">'
          + '<div class="jjp-fr" style="flex:1;border-radius:22px;padding:15px 17px">'
            + '<div class="jjp-lab" style="font-size:10.5px;margin-bottom:7px">List 14 yd</div>'
            + '<div style="font-size:30px;font-weight:600;letter-spacing:-1.3px;line-height:1;color:var(--jjp-head)">$'
            + pr.list + '</div></div>'
          + (pr.floor
              ? '<div class="jjp-fr" style="flex:1;border-radius:22px;padding:15px 17px;'
                + 'border-color:rgba(34,197,94,.28);background:rgba(34,197,94,.1)">'
                + '<div class="jjp-lab" style="font-size:10.5px;margin-bottom:7px;color:var(--jjp-green-lt)">You can go to</div>'
                + '<div style="font-size:30px;font-weight:600;letter-spacing:-1.3px;line-height:1;color:var(--jjp-bright)">$'
                + pr.floor + '</div></div>'
              : '<div class="jjp-fr" style="flex:1;border-radius:22px;padding:15px 17px">'
                + '<div class="jjp-lab" style="font-size:10.5px;margin-bottom:7px;color:var(--jjp-warn)">Discount</div>'
                + '<div style="font-size:16px;font-weight:600;line-height:1.25;color:var(--jjp-warn);padding-top:4px">'
                + 'Hold at list</div></div>')
        + '</div>'
        + '<div style="font-size:12.5px;color:var(--jjp-faint);line-height:1.45;margin-top:9px;padding:0 4px">'
        + (pr.tonne ? 'Dump is $' + pr.tonne + ' a tonne plus the ' + (DUMP_TARIFF_RATE*100) + '% dump tariff ($'
                      + dumpTariff(pr.tonne).toFixed(2) + ') on top \u2014 that is our cost, it never moves.'
                    : 'The dump fee is our cost. It never moves.') + '</div></div>'
      : '<div class="jjp-fr" style="border-radius:22px;padding:15px 17px">'
        + '<div class="jjp-lab" style="margin-bottom:6px;color:var(--jjp-warn)">No price for this town</div>'
        + '<div style="font-size:13.5px;color:var(--jjp-dim);line-height:1.45">'
        + 'Set a town that is on the pricing sheet, or call the office before quoting.</div></div>';

    var histBlock = '<div class="jjp-fr" style="border-radius:24px;padding:16px 18px">'
      + '<div class="jjp-lab" style="margin-bottom:' + (hist?'4px':'8px') + '">What\u2019s happened so far</div>'
      + (hist || '<div style="font-size:14px;color:var(--jjp-faint)">Nothing yet \u2014 first time in</div>')
      + '</div>';

    var body = '<div class="jjp-dscroll" style="flex:1;overflow-y:auto;padding:22px 16px 12px">'
      + '<div class="jjp-dbody" style="display:flex;flex-direction:column;gap:13px">'
      + nameBlock + sayBlock
      + '<div class="jjp-dcols">' + whyBlock + askBlock + priceBlock + histBlock + '</div>'
      + '</div></div>';

    var tel = String(p.phone||'').replace(/[^0-9+]/g,'');
    // One tap says how the call went; the row leaves the list and the next one opens.
    var out = function(label, key, cls){
      return '<button class="jjp-cb' + (cls ? ' ' + cls : '') + '" onclick="JJProspects.quick(\'p\',\'' + p.id + '\',\'' + key + '\')">'
        + label + '</button>';
    };
    var foot = '<div class="jjp-foot">'
      + '<div style="display:flex;gap:10px">'
      + (tel
          ? '<a class="jjp-btn jjp-btn-go" style="flex:2;text-decoration:none" href="tel:' + attr(tel) + '">'
            + ICON.phone + esc(p.phone) + '</a>'
          : '<button class="jjp-btn jjp-btn-q" style="flex:2" onclick="JJProspects.edit(\'' + p.id + '\')">Add a phone number</button>')
      + '<button class="jjp-btn jjp-btn-q" style="flex:1.15" onclick="JJProspects.logVisit(\'' + p.id + '\')">Log a visit</button>'
      + '</div>'
      + '<div class="jjp-lab" style="margin:13px 2px 7px">How did the call go?</div>'
      + '<div class="jjp-outs">' + out('Booked','booked','go') + out('No answer','noanswer')
        + out('Call back','callback') + out('Not interested','no') + '</div>'
      + '</div>';

    return head + body + foot;
  }

  var _viewKey = '';



  function render(){
    var el = host(); if(!el) return;
    styles();
    // A wide screen showing an empty right pane is half the window doing nothing,
    // so the first row of the list is always open in the card. Narrow screens keep
    // the list to themselves until the rep taps something.
    var wide = (typeof window !== 'undefined' && window.innerWidth >= 900);
    var shown = [];
    if(S.tab === 'towns'){
      var r = round();
      r.order.forEach(function(t){ r.byTown[t].forEach(function(x){ shown.push('p:' + x.id); }); });
    } else {
      (S.tab === 'due' ? followRows() : todayRows()).forEach(function(c){ shown.push(keyOf(c)); });
    }
    if(shown.indexOf(selKey()) === -1){
      S.sel = null; S.selLead = null;
      if(wide && shown.length){
        var first = shown[0], id = first.slice(2);
        if(first.charAt(0) === 'l') S.selLead = +id; else S.sel = id;
      }
    }

    // Rebuilding innerHTML resets pane scroll and steals focus from the search
    // box mid-word; both get put back so typing and picking a door feel inert.
    var oldList = el.querySelector('.jjp-list');
    // Same view re-rendering (a door picked, a letter typed) keeps its scroll;
    // moving between views (towns → a town → due) starts at the top.
    var viewKey = S.tab + '|' + S.town + '|' + (S.q.trim() ? 'search' : '');
    var keepScroll = (oldList && viewKey === _viewKey) ? oldList.scrollTop : 0;
    _viewKey = viewKey;
    var hadFocus = document.activeElement && document.activeElement.id === 'jjp-q';

    el.innerHTML = '<div class="jjp-shell">' + tabsHtml(S.tab)
    + '<div class="jjp-grid">'
      + '<div class="jjp-list" style="position:relative">' + listHtml() + '</div>'
      + '<div class="jjp-door' + (S.sel || S.selLead ? ' open' : '') + '">' + doorHtml() + '</div>'
    + '</div></div>';

    var list = el.querySelector('.jjp-list');
    if(list){
      list.scrollTop = keepScroll;
      // The bottom fade says "more below"; it lies once you're actually at the
      // bottom, so it fades out there.
      var fade = list.querySelector('.jjp-fade');
      var syncFade = function(){
        if(!fade) return;
        var atEnd = list.scrollTop + list.clientHeight >= list.scrollHeight - 8;
        fade.classList.toggle('off', atEnd || list.scrollHeight <= list.clientHeight);
      };
      list.addEventListener('scroll', syncFade, { passive: true });
      syncFade();
    }
    if(hadFocus){
      var qEl = document.getElementById('jjp-q');
      if(qEl){ qEl.focus(); qEl.setSelectionRange(qEl.value.length, qEl.value.length); }
    }
  }

  // ── Editor ───────────────────────────────────────────────────────────────
  function field(id,label,val,type,ph){
    return '<div><label style="display:block;font-size:11.5px;font-weight:700;margin-bottom:5px;'
      + 'color:var(--jjp-dim)">' + esc(label) + '</label>'
      + '<input id="' + id + '" class="jjp-in" type="' + (type||'text') + '" value="' + attr(val||'')
      + '" placeholder="' + attr(ph||'') + '"></div>';
  }

  function editor(p){
    var isNew = !p.id;
    var townOpts = '<option value="">— town —</option>' + S.drive.slice().sort(function(a,b){
      return String(a.city).localeCompare(String(b.city));
    }).map(function(t){
      return '<option value="' + attr(t.city) + '"' + (p.city===t.city?' selected':'') + '>'
        + esc(t.city) + ' — ' + t.minutes + ' min</option>';
    }).join('');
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
        + 'Only the name is required. Everything else can wait until you\u2019ve been in.</div>'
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
        + field('pr-next','Come back on',p.next_action_date,'date')
      + '</div>'
      + '<div style="margin-bottom:12px">' + lbl('Why them — one line Josh reads at the door')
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
        + '<span style="color:var(--jjp-warn)">(dump trailer or roll-off truck — ticking this takes them out of the round)</span></span></label>'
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
    var f = document.getElementById('pr-name'); if(f) f.focus();
  }

  function readEditor(){
    var v = function(id){ var e=document.getElementById(id); return e ? e.value.trim() : ''; };
    var ck = function(id){ var e=document.getElementById(id); return !!(e && e.checked); };
    return {
      business_name: v('pr-name'),
      biz_type: v('pr-type'),
      city: v('pr-city'),
      contact_name: v('pr-contact'),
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
        + 'border-radius:20px;background:rgba(250,204,21,.09);border:1px solid rgba(250,204,21,.24)">'
        + '<div style="flex:1;font-size:13.5px;color:var(--jjp-warn);line-height:1.4">'
        + 'Dump trailer or roll-off truck. Yes takes them out of the round.</div>'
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
          business_name:name, contact_name:cell(r,'contact_name'), phone:cell(r,'phone'),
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
  // One-tap outcomes for a business: what goes in the log, and what changes on
  // the record so the lists know where it belongs next.
  var QUICK = {
    booked:   { log:'booked',         say:'✓ Booked. Book the bin from New Job as usual.',
                patch:function(){ return { stage:'won', next_action_date:null }; } },
    noanswer: { log:'no answer',      say:'✓ No answer. It comes back tomorrow.',
                patch:function(){ return { next_action_date:plusDays(1) }; } },
    callback: { log:'call back',      say:'✓ Call back set for a week from today.',
                patch:function(){ return { stage:'contacted', next_action_date:plusDays(7) }; } },
    no:       { log:'not interested', say:'✓ Not interested. Off the call list.',
                patch:function(){ return { stage:'lost', next_action_date:null }; } }
  };

  // One outcome on one row of the call list, written to the log and the record.
  async function logOutcome(src, id, out){
    if(src === 'l') return JJPermitLeads.outcome(+id, out);
    var q = QUICK[out];
    if(!q) throw new Error('Unknown call outcome: ' + out);
    var r = await db.from('prospect_visits').insert({
      prospect_id: id, visited_on: today(), kind: 'call',
      spoke_to: out === 'noanswer' ? 'nobody in' : '', outcome: q.log, created_by: me()
    });
    if(r.error){ toast('Couldn’t log that: ' + r.error.message, 'error'); return false; }
    var r2 = await db.from('prospects').update(q.patch()).eq('id', id);
    if(r2.error){ toast('Logged, but the record didn’t update: ' + r2.error.message, 'error'); return false; }
    toast(q.say);
    return true;
  }

  var API = {
    async open(){
      S.screen = '';
      var el = host();
      styles();
      if(el && !S.loaded){
        el.innerHTML = '<div style="padding:60px;text-align:center;color:var(--jjp-dim);font-size:14px">Loading…</div>';
      }
      if(await load()) render();
    },
    setQ(v){ S.q=v; render(); },
    setCat(v){ S.cat=v; render(); },
    setBand(v){ S.band=v; render(); },
    setTown(v){ S.town=v; render(); },
    setTsort(v){ S.tsort=v; render(); },
    setDsort(v){ S.dsort=v; render(); },
    openTown(t){ S.town=t; render(); },
    back(){ S.town=''; render(); },
    clear(){ S.q=''; S.cat=''; S.band=''; S.town=''; render(); },

    // Today / Businesses / Follow-ups draw here; Permits is its own screen in
    // the same page. Coming back from it reloads, because calls were logged there.
    tabs(active){ return tabsHtml(active); },
    tab(key){
      if(key === 'permits'){ S.screen = 'permits'; JJPermitLeads.open(); return; }
      S.tab = key; S.town = '';
      if(S.screen === 'permits') API.open(); else render();
    },
    // A tap on a row: a business or a permit lead, either one opens in the card
    // beside the list.
    pickRow(src, id){
      if(src === 'l'){ S.selLead = +id; S.sel = null; render(); return; }
      API.select(id);
    },
    // One tap on Booked / No answer / Call back / Not interested.
    async quick(src, id, out){
      if(!(await logOutcome(src, id, out))) return;
      await API.reload();
    },
    // Something was logged: read the lists again, so the row that was dealt with
    // leaves and the next one opens. The permit card calls this too.
    async reload(){
      await API.open();
      API.badge();
    },
    // The phone app (jeff.html, Prospects tab) shows the same Today list and logs the
    // same four outcomes, without this page around them.
    async phoneRows(){ return (await load()) ? todayRows() : null; },
    phoneLog: logOutcome,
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
    select(id){ S.sel = id || null; S.selLead = null; render(); },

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
    edit(id){
      var p = S.rows.find(function(x){ return x.id===id; });
      if(p) editor(p);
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
      var r = await db.from('prospect_visits').insert(visit);
      if(r.error){ toast('Couldn’t log that: '+r.error.message,'error'); return; }

      // Stage and next date live on the prospect so the round can sort by them
      // without reading every visit.
      var patch = {};
      if(_v.outcome === 'wants a price')        patch.stage = 'quoted';
      else if(_v.outcome === 'not interested')  patch.stage = 'lost';
      else if(_v.outcome === 'happy with theirs') patch.stage = 'lost';
      else if(_v.dm !== 'none')                 patch.stage = 'contacted';
      if(_v.haul === '1') patch.self_hauls = true;
      var next = v('pv-next');
      if(next) patch.next_action_date = next;

      if(Object.keys(patch).length){
        var r2 = await db.from('prospects').update(patch).eq('id', id);
        if(r2.error){ toast('Logged, but the record didn’t update: '+r2.error.message,'error'); }
        else toast(_v.haul === '1' ? '✓ Logged — they haul their own, so they’re out of the round' : '✓ Logged');
      } else {
        toast('✓ Logged');
      }
      if(_v.haul === '1') S.sel = null;
      API.close();
      await API.open();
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

// Time clock: the office side of the crew's clock-in app (jwgcrew.app).
// One file for both the dashboard (index.html, #timeclock-page) and the phone app
// (jeff.html, the Time clock tab). Both are signed in already and set window.db and
// window.toast; everything here goes through the tc_admin_* calls, which the database
// only answers for the owner, lead and developer tiers. index.html loads it before app.js,
// because sign-in asks JJTimeClock.allowed() straight away.
//
// The calls are described in CONTRACT.md in the jwg-crew-app project. Hours only: this
// never shows pay or dollar amounts. All times are Toronto time.
//
//   JJTimeClock.allowed(role)   may this tier see it
//   JJTimeClock.open(host)      draw it into this element (again: refresh what is there)
//   JJTimeClock.day(crew, date) one person's clock times for a day, once it is open
//   JJTimeClock.watch(fn)       fn(count) now and every 10 minutes: things waiting in To do
//   JJTimeClock.refresh()       draw the current screen again
//   JJTimeClock.busy()          a form is open, so don't reload the page
(function () {
'use strict';

const TZ = 'America/Toronto';
let host = null;       // the element it is drawn into
let tab = 'today';
let weekStart = null;  // 'YYYY-MM-DD', a Sunday
let weekRows = [];
let inbox = null;      // {devices, review, timeoff, callouts}: what is waiting for the office
let onCount = null;
let drawn = 0;         // goes up on every show(); a slow answer for an older screen is dropped
let snowId = null;     // call-out whose snow list is showing
let snowOpen = {};     // site id -> detail open
let snowLeft = false;  // "Left to do" filter
let lastSnow = null;
let times = { when: '', by: 'site', only: '', from: '', to: '' };   // what the Site times report is showing
let jump = null;       // the card in To approve to open at, from a button on Today

const $ = (id) => document.getElementById('tc-' + id);
const onScreen = () => !!host && host.isConnected && host.offsetParent !== null && !document.hidden;

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function showError(text) {
  const box = $('sheet').open ? $('shMsg') : $('msg');
  box.textContent = text;
  box.hidden = false;
  box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function clearError() { $('msg').hidden = true; $('shMsg').hidden = true; }

function toTop() { (host.closest('#scroll') || window).scrollTo(0, 0); }

// A panel for one thing: from the bottom on a phone, from the right on a computer.
function openSheet(title, html) {
  $('shTitle').textContent = title;
  $('shBody').innerHTML = html;
  $('shMsg').hidden = true;
  if (!$('sheet').open) { $('sheet').showModal(); addStep(); }
  $('sheet').scrollTop = 0;
  return $('shBody');
}
const closeSheet = () => $('sheet').close();

// Back closes the panel and leaves you on this page. The step is taken off again when the panel closes any other way.
let dropping = false;   // the Back about to arrive is ours, not the person's
function addStep() {
  if (!dropping && !(history.state && history.state.tcSheet)) history.pushState({ ...history.state, tcSheet: 1 }, '');
}
function sheetClosed() {
  if ($('sheet').open) return;   // another one opened straight after
  $('shBody').innerHTML = '';
  if (history.state && history.state.tcSheet) { dropping = true; history.back(); }
}
function wentBack() {
  if (dropping) { dropping = false; if ($('sheet').open) addStep(); return; }
  if ($('ask').open) $('ask').close('');
  if ($('sheet').open) closeSheet();
}

// Yes or no, in our own words. Resolves true only on the yes button.
function ask(title, text, yes, bad) {
  $('askTitle').textContent = title;
  $('askText').textContent = text;
  $('askYes').textContent = yes;
  $('askYes').className = `tc-b big ${bad ? 'bad' : 'go'}`;
  $('ask').returnValue = '';
  $('ask').showModal();
  return new Promise((done) => $('ask').addEventListener('close', () => done($('ask').returnValue === 'yes'), { once: true }));
}

async function rpc(name, args) {
  const { data, error } = await window.db.rpc(name, args || {});
  if (error) throw new Error(error.message);
  return data;
}

// ---------- time helpers (America/Toronto) ----------
const partsFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const timeFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const dowFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' });
const mdFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' });
const longFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'long', month: 'short', day: 'numeric' });

function tzParts(d) {
  const p = {};
  for (const x of partsFmt.formatToParts(d)) p[x.type] = x.value;
  return p;
}
function torontoDate(d) { const p = tzParts(d); return `${p.year}-${p.month}-${p.day}`; }
function todayStr() { return torontoDate(new Date()); }

function ampm(s) { return s.replace(' AM', ' am').replace(' PM', ' pm'); }
function fmtTime(iso) { return ampm(timeFmt.format(new Date(iso))); }

// Time only if it's today, else "Thu 10:02 pm", else "Dec 12, 10:02 pm".
function fmtWhen(iso) {
  const d = new Date(iso);
  const day = torontoDate(d);
  if (day === todayStr()) return fmtTime(iso);
  if (daysBetween(day, todayStr()) < 7) return `${dowFmt.format(d)} ${fmtTime(iso)}`;
  return `${mdFmt.format(d)}, ${fmtTime(iso)}`;
}

// "07:00" -> "7:00 am"
function fmtClock(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

// Date-only strings ('YYYY-MM-DD') are handled as UTC midnights so no zone can shift them.
function dayUTC(s) { return new Date(s + 'T00:00:00Z'); }
function addDays(s, n) { const d = dayUTC(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function daysBetween(a, b) { return Math.round((dayUTC(b) - dayUTC(a)) / 86400000); }
function sundayOf(s) { return addDays(s, -dayUTC(s).getUTCDay()); }
function fmtDay(s) { return dayUTC(s).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }); }

// ISO -> "YYYY-MM-DDTHH:MM" Toronto wall time, for <input type="datetime-local">
function toLocalInput(iso) { const p = tzParts(new Date(iso)); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; }

// "YYYY-MM-DDTHH:MM" Toronto wall time -> ISO (UTC). Two passes settle the DST offset.
function fromLocalInput(v) {
  const [d, t] = v.split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi] = t.split(':').map(Number);
  const want = Date.UTC(y, mo - 1, da, h, mi);
  let ts = want;
  for (let i = 0; i < 2; i++) {
    const p = tzParts(new Date(ts));
    ts += want - Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  }
  return new Date(ts).toISOString();
}

// 8.5 -> "8h 30m"
function fmtHours(h) {
  if (h == null) return '—';
  const m = Math.round(Number(h) * 60);
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

const KIND = { clock_in: 'Clock in', clock_out: 'Clock out', break_start: 'Break start', break_end: 'Break end', truck: 'Switched vehicle' };
const FLAG = {
  outside_shop: 'Not at the shop', low_accuracy: 'Weak GPS', unscheduled: 'Not on the schedule', early: 'Came in early',
  truck_mismatch: 'Doesn’t match the vehicle', open_shift: 'Forgot to clock out?',
  open_long: 'Clocked in over 16 hours', long_shift: 'Shift over 16 hours', break_open: 'Break never ended',
};
const TRUCK_NOTE = 'Matched to truck back in yard';
const NOTES = ['unscheduled', 'early'];   // worth seeing in the week, nothing to decide
function flagWords(f) { return FLAG[f] || f.replace(/_/g, ' '); }

function fmtDistance(m) {
  if (m == null) return '';
  return m < 1000 ? `${Math.round(m)} m from the shop` : `${(m / 1000).toFixed(1)} km from the shop`;
}

// ---------- icons and small pieces ----------
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  snow: svg('<path d="M12 3v18M4.200 7.500l15.600 9M4.200 16.500l15.600-9M9.500 4.500 12 7l2.500-2.500M9.500 19.500 12 17l2.500 2.500"/>'),
  wheel: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.500"/><path d="M3.300 10.500 9.500 12M20.700 10.500 14.500 12M12 14.500V21"/>'),
  phone: svg('<rect x="7" y="3" width="10" height="18" rx="2.500"/><path d="M11 18h2"/>'),
  truck: svg('<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7z"/><circle cx="7.500" cy="17.500" r="1.800"/><circle cx="17" cy="17.500" r="1.800"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.900 4.900l1.400 1.400M17.700 17.700l1.400 1.400M4.900 19.100l1.400-1.400M17.700 6.300l1.400-1.400"/>'),
  look: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7.500v5.500M12 16.500v.01"/>'),
  late: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  check: svg('<path d="M5 12.500l4.500 4.500L19 7.500"/>'),
  go: svg('<path d="M9 5l7 7-7 7"/>'),
};
const initials = (n) => n.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const face = (n, on) => `<span class="tc-face${on ? ' on' : ''}" aria-hidden="true">${esc(initials(n))}</span>`;
const empty = (text) => `<p class="tc-empty">${text}</p>`;
const count = (n, tone) => n ? `<span class="tc-n ${tone || ''}">${n}</span>` : '';
// The numbers sit in the banner on a computer: [number, words, where a click goes].
function head(title, sub, stats) {
  $('title').textContent = title; $('sub').textContent = sub || '';
  $('stats').innerHTML = (stats || []).map(([n, words, go]) => { const tag = go ? 'button' : 'div'; return `<${tag} class="tc-stat${go && n !== 0 ? ' hot' : ''}"${go ? ` type="button" data-go="${go}"` : ''}><b>${esc(n)}</b><span>${esc(words)}</span></${tag}>`; }).join('');
}

// ---------- moving around ----------
const SCREENS = {
  today: { label: 'Today', draw: drawHome },
  week: { label: 'Hours', draw: drawWeek },
  approve: { label: 'To approve', draw: drawApprove },
  callouts: { label: 'Snow runs', draw: drawCallouts },
  sites: { label: 'Site times', draw: drawSites, under: 'callouts' },
  setup: { label: 'Setup', draw: drawSetup },
  vehicles: { label: 'Who drives what', icon: 'wheel', draw: drawVehicles, setup: 'Who is in the office, who has a set vehicle, and who picks their own.' },
  phones: { label: 'Phones', icon: 'phone', draw: drawPhones, setup: 'The shop code, and every phone and tablet in use.' },
  trucks: { label: 'Vehicle list', icon: 'truck', draw: drawTrucks, setup: 'Choose which vehicles the crew can pick when they clock in.' },
};

// The two pop-ups belong to the whole page, so they are made once.
function buildDialogs() {
  if ($('sheet')) return;
  document.body.insertAdjacentHTML('beforeend', `
    <dialog id="tc-sheet" class="tc-dlg"><div class="tc-sh-head"><h2 id="tc-shTitle"></h2><button class="tc-x" id="tc-shX" type="button" aria-label="Close">✕</button></div>
      <div class="tc-msg" id="tc-shMsg" role="alert" hidden></div><div id="tc-shBody"></div></dialog>
    <dialog id="tc-ask" class="tc-dlg tc-ask"><h2 id="tc-askTitle"></h2><p id="tc-askText"></p>
      <div class="tc-acts"><button class="tc-b big" id="tc-askNo" type="button">Cancel</button><button class="tc-b go big" id="tc-askYes" type="button"></button></div></dialog>`);
  $('shX').addEventListener('click', closeSheet);
  $('sheet').addEventListener('close', sheetClosed);
  $('askNo').addEventListener('click', () => $('ask').close(''));
  $('askYes').addEventListener('click', () => $('ask').close('yes'));
  window.addEventListener('popstate', wentBack);
}

function build() {
  buildDialogs();
  host.innerHTML = `<div class="tcl">
    <div class="tc-hero"><header class="tc-top"><button class="tc-back" id="tc-back" type="button" hidden>‹ Setup</button><h1 id="tc-title"></h1><p id="tc-sub"></p></header>
    <div class="tc-stats" id="tc-stats"></div>
    <nav class="tc-tabs" id="tc-nav" aria-label="Time clock">${Object.entries(SCREENS).filter(([, s]) => !s.setup && !s.under).map(([k, s]) =>
      `<button type="button" data-go="${k}"><span>${s.label}</span><i class="tc-n" data-n="${k}" hidden></i></button>`).join('')}</nav></div>
    <div class="tc-msg" id="tc-msg" role="alert" hidden></div>
    <section class="tc-view" id="tc-view"></section></div>`;
  host.firstElementChild.addEventListener('click', (e) => {
    const b = e.target.closest('[data-go]');
    if (!b) return;
    if (b.dataset.go === 'callouts') { snowId = null; lastSnow = null; }
    jump = b.dataset.item || null;
    toTop();
    show(b.dataset.go);
  });
  $('back').addEventListener('click', () => { toTop(); show(SCREENS[tab].under || 'setup'); });
}

async function show(name) {
  const mine = ++drawn, s = SCREENS[name], moved = tab !== name || !$('view').innerHTML;
  tab = name;
  const was = $('nav').querySelector('.on');
  $('nav').querySelectorAll('[data-go]').forEach((b) => {
    const on = b.dataset.go === name || (b.dataset.go === 'setup' && !!s.setup) || b.dataset.go === s.under;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  if (was) JJTouches.stretch($('nav'), was, $('nav').querySelector('.on'));
  $('back').hidden = !s.setup && !s.under;
  $('back').textContent = s.under ? '‹ Back' : '‹ Setup';
  if (moved) { clearError(); head(s.label); $('view').innerHTML = '<div class="tc-load"><i></i><i></i><i></i></div>'; }
  try {
    // Each draw function fetches, then returns a function that puts it on the page.
    const put = await s.draw();
    if (mine !== drawn || !host.isConnected) return;
    $('view').classList.toggle('tc-in', moved); // rise in when a screen opens, not each time it redraws
    put();
  } catch (err) {
    if (mine !== drawn || !host.isConnected) return;
    if (moved) $('view').innerHTML = `<section class="tc-card">${empty('This didn’t load.')}<button class="tc-b go" type="button" data-go="${name}">Try again</button></section>`;
    showError(err.message);
  }
}

async function loadInbox() {
  const [devices, review, timeoff, callouts] = await Promise.all([
    rpc('tc_admin_devices'), rpc('tc_admin_review'), rpc('tc_admin_timeoff'), rpc('tc_admin_callouts')]);
  inbox = { devices, review, timeoff, callouts };
  inbox.phones = devices.filter((d) => d.status === 'pending');
  inbox.off = timeoff.filter((t) => t.status === 'pending');
  inbox.open = callouts.filter((c) => !c.closed_at);
  const todo = inbox.phones.length + inbox.off.length + review.length;
  if (host && host.isConnected) {
    const badge = (k, n) => { const b = $('nav').querySelector(`[data-n="${k}"]`); b.textContent = n; b.hidden = !n; };
    badge('approve', todo);
    badge('callouts', inbox.open.length);
  }
  if (onCount) onCount(todo);
  return inbox;
}

// Run an action from a button: disable it, show any error, then draw again and say it worked.
async function act(btn, fn, reload, done) {
  clearError();
  btn.disabled = true;
  try {
    await fn();
    if (window.JWGClock) window.JWGClock.changed();   // the crew Schedule, on the computer only
    await reload();
    if (done) window.toast(done);
    if (tab !== 'today' && tab !== 'approve') await loadInbox();
  } catch (err) {
    btn.disabled = false;
    showError(err.message);
  }
}

// ---------- Today ----------
// Made for one quick look: who is working, what needs an answer, and tomorrow. Plain words, one button each.
const andList = (l) => l.join(', ').replace(/, ([^,]*)$/, ' and $1');
// A picture of what they are driving. Nobody in a vehicle gets their initials.
const RIDES = [[/^office$/i, 'menu-tiles/documents.webp'], [/l7/i, 'trucks/l7.webp', 1], [/hino/i, 'trucks/cabover.webp', 1], [/furniture|\bvan\b/i, 'trucks/van.webp', 1], [/tractor|kubota|loader|skid/i, 'trucks/tractor.svg'], [/./, 'trucks/pickup.svg']];
function ride(r) {
  if (!r.truck || /^no (vehicle|truck)$/i.test(r.truck)) return `<span class="tc-ride">${face(r.name, true)}</span>`;
  const [, src, wide] = RIDES.find(([re]) => re.test(r.truck));
  return `<span class="tc-ride"><img${wide ? ' class="wide"' : ''} src="assets/${src}" alt=""></span>`;
}
const itemKey = (r) => 'r' + (r.punch ? r.punch.id : r.crew_id);
function needsList(rows) {
  const { off, review, phones } = inbox, today = todayStr();
  const dayWord = (iso) => { const d = torontoDate(new Date(iso)), n = daysBetween(d, today); return n === 0 ? 'today' : n === 1 ? 'yesterday' : n < 7 ? dayUTC(d).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long' }) : fmtDay(d); };
  const short = (d) => dayUTC(d).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
  const why = (r) => { if (r.type === 'open') return 'Forgot to clock out?'; const f = (r.type === 'punch' && r.punch.flags) || r.flags || []; return f.length ? flagWords(f[0]) : 'Clock time to check'; };
  return [
    ...rows.filter((r) => r.late).map((r) => [`${r.name} isn’t in yet`, `Due ${fmtClock(r.scheduled.start)}`, 'Look', `data-crew="${esc(r.crew_id)}"`]),
    ...off.map((t) => [`${t.crew_name} wants time off`, `${t.kind_label || t.kind}, ${t.start === t.end ? fmtDay(t.start) : `${short(t.start)} to ${short(t.end)}`}`, 'Yes or no', `data-go="approve" data-item="o${esc(t.id)}"`]),
    ...review.map((r) => [`${r.crew_name}, ${dayWord(r.at)}`, why(r), r.type === 'open' ? 'Fix it' : 'Look', `data-go="approve" data-item="${esc(itemKey(r))}"`]),
    ...phones.map((d) => [d.truck_id ? `New tablet: ${d.crew_name}` : `${d.crew_name} has a new phone`, d.truck_id ? 'Did you just set it up?' : 'Is it really theirs?', 'Look', `data-go="approve" data-item="p${esc(d.id)}"`]),
  ];
}
const NEEDS_MAX = 5;
async function drawHome() {
  // From yesterday, so a night shift that is still going counts.
  const [rows, days, tmr] = await Promise.all([rpc('tc_admin_board'), rpc('tc_admin_week', { p_week_start: addDays(todayStr(), -1) }), rpc('tc_admin_tomorrow'), loadInbox()]);
  return () => {
    const now = new Date(), hour = Number(tzParts(now).hour);
    head(hour >= 4 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening', longFmt.format(now));
    const needs = needsList(rows);
    const on = rows.filter((r) => r.state !== 'off'), out = rows.filter((r) => r.state === 'off');
    const shift = (r) => { const w = days.find((d) => d.crew_id === r.crew_id); return w && w.days.filter((d) => !d.end).pop(); };
    const person = (r) => {
      const sh = shift(r), brk = r.state === 'break';
      return `<button type="button" class="tc-man" data-crew="${esc(r.crew_id)}">${ride(r)}<span class="tc-grow"><b>${esc(r.name)}</b><span title="${esc(r.truck || '')}">${esc(r.truck || 'No vehicle')}</span></span>
        <span class="tc-hrs">${sh ? `<b>${esc(fmtHours(sh.hours))}</b>` : ''}<span>${brk ? 'On break,' : 'In at'} ${esc(fmtWhen(brk || !sh ? r.since : sh.start))}</span></span></button>`;
    };
    const finished = (r) => r.last_punch && r.last_punch.kind === 'clock_out' && torontoDate(new Date(r.last_punch.at)) === todayStr();
    const done = out.filter(finished), due = out.filter((r) => !finished(r) && r.scheduled && !r.late), rest = out.filter((r) => !finished(r) && !r.scheduled);
    const line = (t, l, f) => l.length ? `<div class="tc-who"><span>${t}</span>${l.map((r) => `<button type="button" data-crew="${esc(r.crew_id)}"><b>${esc(r.name)}</b>${f ? ` ${esc(f(r))}` : ''}</button>`).join('')}</div>` : '';

    $('view').innerHTML = `
      <div class="tc-split"><div class="tc-side">
      ${needs.length ? `<section class="tc-card"><h2>${needs.length === 1 ? '1 thing needs you' : `${needs.length} things need you`}</h2><div class="tc-asks">${needs.slice(0, NEEDS_MAX).map(([t, sub, btn, go]) =>
        `<div class="tc-need"><span class="tc-grow"><b>${esc(t)}</b><span>${esc(sub)}</span></span><button type="button" class="tc-b ans" ${go}>${btn}</button></div>`).join('')}</div>
        ${needs.length > NEEDS_MAX ? `<button type="button" class="tc-b wide" data-go="approve">See the other ${needs.length - NEEDS_MAX}</button>` : ''}</section>`
        : `<section class="tc-card tc-clear"><span class="tc-ic">${ICON.check}</span><div><b>All caught up</b><span class="tc-muted">Nothing is waiting on you.</span></div></section>`}
      ${inbox.open.map((c) => `<button type="button" class="tc-run" ${c.kind === 'other' ? 'data-go="callouts"' : `data-snow="${esc(c.id)}"`}><span class="tc-ic">${ICON.snow}</span><span class="tc-grow"><b>${esc(CO_KIND[c.kind])} is on</b><span>Started ${esc(fmtWhen(c.starts_at))} · ${esc(c.clocked_in)} clocked in</span></span><span class="tc-chev">${ICON.go}</span></button>`).join('')}
      ${tomorrowCard(tmr)}
      </div><div class="tc-main">
      <section class="tc-card"><h2>${on.length === 1 ? '1 person working' : on.length ? `${on.length} people working` : 'Nobody is working right now'}</h2>
        ${on.length ? `<div class="tc-crew">${on.map(person).join('')}</div>` : ''}
        <div class="tc-whos">${line('Coming in:', due, (r) => fmtClock(r.scheduled.start))}${line('Finished today:', done, (r) => `out ${fmtTime(r.last_punch.at)}`)}${line('Not on today:', rest)}</div></section>
      </div></div>
      <p class="tc-foot">Click a person to see or fix their times today. This page updates by itself.</p>`;
    $('view').querySelectorAll('[data-crew]').forEach((b) => b.addEventListener('click', () => openDay(b.dataset.crew, todayStr())));
    wireSnow();
    wireTomorrow(tmr);
  };
}

// ---------- Tomorrow: start times and notes to the crew ----------
// The start set here beats the schedule for that person and day. The crew see it on their Clock screen, in a pop-up and as a 6 pm message.
// Said in sentences: "Everyone starts at 7:00 am." or "12 people start at 7:00 am. Drew and Sage start at 8:30 am."
function tomorrowCard(d) {
  const crew = d.people.filter((p) => !p.office || p.status === 'work'), by = (s) => crew.filter((p) => p.status === s), names = (l) => esc(andList(l.map((p) => p.name)));
  const work = by('work'), away = [...by('off'), ...by('away')], unset = by('unset');
  const starts = [...new Set(work.map((p) => p.start))].sort().map((t) => [t, work.filter((p) => p.start === t)]);
  const all = starts.length === 1 && !away.length && !unset.length;
  const say = ([t, l]) => `<p>${all ? 'Everyone starts' : l.length > 4 ? `${l.length} people start` : `${names(l)} start${l.length === 1 ? 's' : ''}`} at <b>${esc(fmtClock(t))}</b>.</p>`;
  const seen = (n) => n.people.filter((p) => p.seen).length;
  return `<section class="tc-card tc-tmr"><h2>Tomorrow, ${esc(dayUTC(d.date).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long' }))}</h2>
    <div class="tc-says">${starts.length ? starts.map(say).join('') : '<p>No start times yet.</p>'}${away.length ? `<p>Off: ${names(away)}.</p>` : ''}${starts.length && unset.length ? `<p class="org">No start time yet: ${names(unset)}.</p>` : ''}</div>
    <div class="tc-acts"><button class="tc-b go big" type="button" id="tc-setStart">${starts.length ? 'Change start time' : 'Set start time'}</button><button class="tc-b big" type="button" id="tc-newNote">Send a note</button></div>
    ${d.notes.length ? `<div class="tc-lines">${d.notes.map((n) => `<button type="button" class="tc-line" data-note="${esc(n.id)}"><span class="tc-grow"><b>${esc(n.text)}</b><span class="tc-muted">${esc(fmtWhen(n.at))}</span></span><span class="tc-pill ${seen(n) === n.people.length ? 'ok' : 'org'}">Seen by ${seen(n)} of ${n.people.length}</span></button>`).join('')}</div>` : ''}</section>`;
}
function wireTomorrow(d) {
  $('setStart').addEventListener('click', () => openStart(d));
  $('newNote').addEventListener('click', () => openNote(d));
  $('view').querySelectorAll('[data-note]').forEach((b) => b.addEventListener('click', () => openSeen(d.notes.find((n) => n.id === b.dataset.note))));
}
// "Everyone" or a list of names, the same as calling the crew in.
const whoField = (people, all, legend) => `<fieldset><legend>${legend}</legend><div class="tc-seg"><label><input type="radio" name="who" value="all" checked><span>${all}</span></label><label><input type="radio" name="who" value="pick"><span>Pick names</span></label></div>
  <div class="tc-names" hidden>${people.map((p) => `<label><input type="checkbox" name="crew" value="${esc(p.id)}"><span>${esc(p.name)}</span></label>`).join('')}</div></fieldset>`;
const picked = (f) => f.elements.who.value === 'pick' ? [...f.querySelectorAll('[name=crew]:checked')].map((x) => x.value) : null;
function wireSend(el, go, done, sure) {
  const f = el.querySelector('form'), box = el.querySelector('.tc-names');
  f.addEventListener('change', () => { box.hidden = f.elements.who.value !== 'pick'; });
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); clearError();
    const ids = picked(f);
    if (ids && !ids.length) { showError('Pick at least one name, or choose everyone.'); return; }
    if (sure && !await ask(...sure(f, ids))) return;
    act(f.querySelector('[type=submit]'), () => go(f, ids), async () => { closeSheet(); await show('today'); }, done(f));
  });
  return f;
}
function openStart(d) {
  const now = d.people.map((p) => p.start).filter(Boolean).sort()[0] || '07:00';
  const f = wireSend(openSheet('Set start time', `<form class="tc-form">
    <label>Which day?<input type="date" name="day" required value="${esc(d.date)}" min="${esc(todayStr())}" max="${esc(addDays(todayStr(), 14))}"></label>
    <fieldset><legend>Working?</legend><div class="tc-seg"><label><input type="radio" name="what" value="start" checked><span>Yes</span></label><label><input type="radio" name="what" value="off"><span>Day off</span></label><label><input type="radio" name="what" value="clear"><span>Clear it</span></label></div></fieldset>
    <label id="tc-startAt">Start time<input type="time" name="at" required step="300" value="${esc(now)}"></label>
    <p class="tc-muted" id="tc-undoSay" hidden>Takes back what you set here. The regular schedule counts again.</p>
    ${whoField(d.people, 'Whole crew', 'Who is it for?')}
    <p class="tc-muted">Whole crew leaves out anyone who already has that day off and anyone who’s always in the office. Their phones show it right away, with a message at 6 pm the night before, or within minutes if you change it after that.</p>
    <div class="tc-acts"><button class="tc-b go big" type="submit">Save</button></div></form>`),
  (g, ids) => rpc('tc_admin_start_set', { p_day: g.elements.day.value, p_what: g.elements.what.value, p_start: g.elements.what.value === 'start' ? g.elements.at.value : null, p_crew: ids }), () => 'Saved',
  (g, ids) => {
    const what = g.elements.what.value, who = ids ? andList(ids.map((i) => d.people.find((p) => p.id === i).name)) : 'The whole crew', day = fmtDay(g.elements.day.value);
    return what === 'start' ? ['Change the start time?', `${who}: ${fmtClock(g.elements.at.value)} on ${day}. Their phones show it right away.`, 'Yes, change it']
      : what === 'off' ? ['Give the day off?', `${who}: off on ${day}. Their phones show it right away.`, 'Yes, day off'] : ['Clear it?', `${who}: back to the regular schedule on ${day}.`, 'Yes, clear it'];
  });
  f.addEventListener('change', () => { const w = f.elements.what.value; $('startAt').hidden = w !== 'start'; f.elements.at.disabled = w !== 'start'; $('undoSay').hidden = w !== 'clear'; });
}
function openNote(d) {
  wireSend(openSheet('Send a note', `<form class="tc-form">
    <label>What do you want to say?<textarea name="text" rows="3" maxlength="200" required placeholder="Bring your winter boots"></textarea></label>
    ${whoField(d.people, 'Everyone', 'Who is it for?')}
    <label>Show it until the end of<input type="date" name="until" required value="${esc(d.date)}" min="${esc(todayStr())}" max="${esc(addDays(todayStr(), 31))}"></label>
    <p class="tc-muted">It pops up when they open the app, and you see who has seen it. For anything urgent, still text or call.</p>
    <div class="tc-acts"><button class="tc-b go big" type="submit">Send</button></div></form>`),
  (f, ids) => rpc('tc_admin_note_new', { p_text: f.elements.text.value, p_crew: ids, p_until: f.elements.until.value }), () => 'Note sent');
}
function openSeen(n) {
  const yes = n.people.filter((p) => p.seen), no = n.people.filter((p) => !p.seen);
  const el = openSheet('Note', `<div class="tc-form"><p class="tc-quote">${esc(n.text)}</p><p class="tc-muted">Sent ${esc(fmtWhen(n.at))}. Shows until the end of ${esc(fmtDay(n.until))}.</p>
    ${no.length ? `<h3>Not seen yet (${no.length})</h3><div class="tc-rows">${no.map((p) => `<div class="tc-row">${face(p.name)}<b class="tc-grow">${esc(p.name)}</b></div>`).join('')}</div>` : ''}
    ${yes.length ? `<h3>Seen (${yes.length})</h3><div class="tc-rows">${yes.map((p) => `<div class="tc-row">${face(p.name, true)}<b class="tc-grow">${esc(p.name)}</b><span class="tc-muted">${esc(fmtWhen(p.seen))}</span></div>`).join('')}</div>` : ''}
    <div class="tc-acts"><button class="tc-b no" type="button">Take it down</button></div></div>`);
  el.querySelector('.tc-b.no').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    if (!await ask('Take this note down?', 'It disappears from the crew’s phones.', 'Take it down', true)) return;
    act(b, () => rpc('tc_admin_note_remove', { p_id: n.id }), async () => { closeSheet(); await show('today'); }, 'Note taken down');
  });
}
function wireSnow() {
  $('view').querySelectorAll('[data-snow]').forEach((b) => b.addEventListener('click', () => {
    snowId = b.dataset.snow; snowOpen = {}; snowLeft = false; lastSnow = null; toTop(); show('callouts');
  }));
}

// ---------- Setup ----------
async function drawSetup() {
  return () => {
    head('Setup', 'Things you only change now and then.');
    $('view').innerHTML = `<section class="tc-card tc-doors"><div class="tc-lines">${Object.entries(SCREENS).filter(([, s]) => s.setup).map(([k, s]) =>
      `<button type="button" class="tc-line" data-go="${k}"><span class="tc-ic">${ICON[s.icon]}</span><span class="tc-grow"><b>${s.label}</b><span class="tc-muted">${s.setup}</span></span><span class="tc-chev">${ICON.go}</span></button>`).join('')}</div></section>`;
  };
}

// ---------- Phones ----------
async function drawPhones() {
  const [rows, cfg] = await Promise.all([rpc('tc_admin_devices'), rpc('tc_admin_settings')]);
  return () => {
    head('Phones', 'Every phone and tablet that uses the crew app.');
    const waiting = rows.filter((d) => d.status === 'pending').length, active = rows.filter((d) => d.status === 'active');
    const list = (l, none) => l.length ? `<div class="tc-rows">${l.map((d) => `<div class="tc-row">${d.truck_id ? `<span class="tc-face">${ICON.truck}</span>` : face(d.crew_name)}
      <span class="tc-grow"><b>${esc(d.crew_name)}</b><span class="tc-muted">${esc(d.label || 'Phone')}${d.approved_at ? ' · approved ' + esc(fmtWhen(d.approved_at)) : ''}</span></span>
      <button class="tc-b" type="button" data-reset="${esc(d.id)}" data-name="${esc(d.truck_id ? d.crew_name : d.crew_name + '’s phone')}">Reset</button></div>`).join('')}</div>` : empty(none);
    const people = active.filter((d) => !d.truck_id), tabs = active.filter((d) => d.truck_id);
    $('view').innerHTML = `
      ${waiting ? `<section class="tc-card"><div class="tc-lines"><button type="button" class="tc-line org" data-go="approve"><span class="tc-ic">${ICON.phone}</span><span class="tc-grow"><b>${waiting === 1 ? '1 new phone is' : `${waiting} new phones are`} waiting</b><span class="tc-muted">Say yes or no in To approve</span></span><span class="tc-chev">${ICON.go}</span></button></div></section>` : ''}
      <section class="tc-card tc-code"><div><h2>Shop code</h2><p class="tc-muted">Post this at the shop. A new phone asks for it once.</p></div><b>${esc(cfg.shop_code)}</b></section>
      <section class="tc-card"><h2>Phones ${count(people.length)}</h2>${list(people, 'No phones set up yet.')}</section>
      <section class="tc-card"><h2>Vehicle tablets ${count(tabs.length)}</h2>${list(tabs, 'No tablets set up yet.')}<p class="tc-muted">A tablet only shows its vehicle’s snow sites. It can’t clock anyone in.</p></section>
      <p class="tc-foot">Reset a phone when it’s lost, replaced or given to someone else. They set it up again and wait for your OK.</p>`;
    $('view').querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', async () => {
      if (!await ask(`Reset ${b.dataset.name}?`, 'It stops working until it’s set up again and you approve it.', 'Reset it', true)) return;
      act(b, () => rpc('tc_admin_device_set', { p_id: b.dataset.reset, p_status: 'revoked' }), () => show('phones'), 'Phone reset');
    }));
  };
}

// ---------- Vehicle list ----------
async function drawTrucks() {
  const trucks = await rpc('tc_admin_trucks');
  return () => {
    head('Vehicle list', 'Turn one off and the crew can’t pick it at clock-in.');
    $('view').innerHTML = truckKinds(trucks).map(([title, l]) => `<section class="tc-card"><h2>${title} ${count(l.length)}</h2><div class="tc-rows">${l.map((t) => `<div class="tc-row${t.hidden ? ' dim' : ''}"><span class="tc-face">${ICON.truck}</span>
      <span class="tc-grow"><b>${esc(t.name)}</b><span class="tc-muted">${[t.last_out ? `Left ${esc(fmtWhen(t.last_out))}` : '', t.last_back ? `Back ${esc(fmtWhen(t.last_back))}` : ''].filter(Boolean).join(' · ') || 'No trips yet'}</span></span>
      <button class="tc-sw${t.hidden ? '' : ' on'}" type="button" role="switch" aria-checked="${!t.hidden}" aria-label="Crew can pick ${esc(t.name)}" data-hide="${esc(t.id)}" data-to="${t.hidden ? '0' : '1'}"><i></i></button></div>`).join('')}</div></section>`).join('') + (trucks.length ? '' : `<section class="tc-card">${empty('No vehicles yet.')}</section>`) + `
      <p class="tc-foot">The list and the times come from Geotab every 5 minutes.</p>`;
    $('view').querySelectorAll('[data-hide]').forEach((b) => b.addEventListener('click', () =>
      act(b, () => rpc('tc_admin_truck_set', { p_id: b.dataset.hide, p_hidden: b.dataset.to === '1' }), () => show('trucks'), b.dataset.to === '1' ? 'Hidden from the crew' : 'The crew can pick it')));
  };
}

// Vehicles by kind, from the Geotab name. The crew app uses the same three groups.
const TRUCK_KINDS = [['Hinos', /hino/i], ['Trucks and vans', /^(?!.*(hino|tractor|loader|skid|kubota))/i], ['Tractors, loader and Kubotas', /^(?!.*hino).*(tractor|loader|skid|kubota)/i]];
const kindRank = (t) => /tractor/i.test(t.name) ? 0 : /kubota/i.test(t.name) ? 2 : 1;
const truckKinds = (l) => TRUCK_KINDS.map(([title, re]) => [title, l.filter((t) => re.test(t.name)).sort((a, b) => kindRank(a) - kindRank(b))]).filter(([, x]) => x.length);
const truckOpts = (l, cur) => truckKinds(l).map(([title, x]) => `<optgroup label="${title}">${x.map((t) => `<option value="${esc(t.id)}"${t.id === cur ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</optgroup>`).join('');

// ---------- Who drives what (015, office 017) ----------
const vehKind = (c) => c.office === 'none' ? 'none' : c.office ? 'office' : c.locked ? 'locked' : c.plow || c.salt || c.day ? 'usual' : 'own';
const WORK = [['plow', 'Plowing', 'When plowing'], ['salt', 'Salting', 'When only salting'], ['day', 'Daytime', 'Daytime work (bins, junk)']];
async function drawVehicles() {
  const data = await rpc('tc_admin_vehicles');
  return () => putVehicles(data);
}
function putVehicles(data) {
  head('Who drives what', 'What each person sees when they clock in.');
  const name = (id) => { const t = data.trucks.find((x) => x.id === id); return t ? t.name : 'Hidden or gone, pick another'; };
  const words = (c) => ({
    locked: () => `<span>${esc(name(c.locked))}</span>`,
    usual: () => WORK.filter(([k]) => c[k]).map(([k, w]) => `<span><i>${w}</i>${esc(name(c[k]))}</span>`).join(''),
    own: () => '',
    none: () => '',
    office: () => `<span>${c.office === 'always' ? 'Always' : 'Usually, picks a vehicle when driving'}</span>`,
  })[vehKind(c)]();
  const group = (k, title, text) => {
    const l = data.crew.filter((c) => vehKind(c) === k);
    return l.length ? `<section class="tc-card"><h2>${title} ${count(l.length)}</h2><p class="tc-muted">${text}</p><div class="tc-tiles">${l.map((c) =>
      `<button type="button" class="tc-tile" data-crew="${esc(c.id)}">${face(c.name)}<span class="tc-grow"><b>${esc(c.name)}</b>${words(c)}</span><span class="tc-chev">${ICON.go}</span></button>`).join('')}</div></section>` : '';
  };
  $('view').innerHTML = group('office', 'Office', 'Always: one tap, never asked about a vehicle. Usually: Office is already picked, and they can pick a vehicle instead.')
    + group('locked', 'Always the same vehicle', 'Nothing to pick. They go straight into it.')
    + group('usual', 'Depends on the work', 'The right one is already picked. They can still change it.')
    + group('own', 'Picks their own', 'Tap someone to give them a vehicle.')
    + group('none', 'Doesn’t clock in', 'Left out of hours, start times, notes and calling the crew in.')
    + '<p class="tc-foot">During a snow run that’s their plowing vehicle, and during a salt run their salting one. With neither on, 5 am to 5 pm is daytime work, and at night they pick. Office is only picked ahead in the daytime. Someone missing? Add them under Team first.</p>';
  $('view').querySelectorAll('[data-crew]').forEach((b) => b.addEventListener('click', () => openVehicle(data, data.crew.find((c) => c.id === b.dataset.crew))));
}
function openVehicle(data, c) {
  const k = vehKind(c);
  const opts = (cur, none) => `<option value="">${none}</option>` + truckOpts(data.trucks, cur)
    + (cur && !data.trucks.some((t) => t.id === cur) ? '<option value="" selected>Hidden or gone, pick another</option>' : '');
  const pick = (v, title, text, more) => `<div class="tc-opt"><label><input type="radio" name="vk" value="${v}"${k === v ? ' checked' : ''}><span><b>${title}</b><span class="tc-muted">${text}</span></span></label>${more ? `<div class="tc-more" data-for="${v}">${more}</div>` : ''}</div>`;
  const el = openSheet(c.name, `<form class="tc-form">
    ${pick('own', 'Picks their own', 'They choose from the list at clock-in.')}
    ${pick('none', 'Doesn’t clock in', 'For the bosses. No hours, start times or notes, and the crew app won’t open for them. They can still use this page.')}
    ${pick('office', 'Office', 'Not in a vehicle. No warnings for being off the crew schedule.', `<label>How often<select name="office"><option value="always">Always: never asked about a vehicle</option><option value="usual"${c.office === 'usual' ? ' selected' : ''}>Usually: can pick a vehicle instead</option></select></label>`)}
    ${pick('locked', 'Always the same vehicle', 'Nothing to pick. They go straight into it.', `<label>Vehicle<select name="locked">${opts(c.locked, 'Pick a vehicle')}</select></label>`)}
    ${pick('usual', 'Depends on the work', 'The right one is already picked. They can still change it.', WORK.map(([w, , l]) => `<label>${l}<select name="${w}">${opts(c[w], 'They pick')}</select></label>`).join(''))}
    <div class="tc-acts"><button class="tc-b go big" type="submit">Save</button></div></form>`);
  const f = el.querySelector('form'), el2 = f.elements;
  const paint = () => {
    f.querySelectorAll('.tc-more').forEach((s) => { s.hidden = s.dataset.for !== el2.vk.value; });
    f.querySelectorAll('.tc-opt').forEach((o) => o.classList.toggle('on', o.querySelector('[name=vk]').checked));
    el2.locked.setCustomValidity(''); el2.plow.setCustomValidity('');
  };
  f.addEventListener('change', paint); paint();
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const kind = el2.vk.value, v = (n, on) => kind === on && el2[n].value || null;
    const a = { p_crew: c.id, p_locked: v('locked', 'locked'), p_plow: v('plow', 'usual'), p_salt: v('salt', 'usual'), p_day: v('day', 'usual'), p_office: kind === 'none' ? 'none' : v('office', 'office') };
    if (kind === 'locked') el2.locked.setCustomValidity(a.p_locked ? '' : 'Pick the vehicle.');
    if (kind === 'usual') el2.plow.setCustomValidity(a.p_plow || a.p_salt || a.p_day ? '' : 'Pick at least one vehicle.');
    if (!f.reportValidity()) return;
    let fresh;
    act(f.querySelector('[type=submit]'), async () => { fresh = await rpc('tc_admin_vehicle_set', a); }, async () => { closeSheet(); if (tab === 'vehicles') putVehicles(fresh); }, `Saved for ${c.name}`);
  });
}

// ---------- To do: time off, punches to check, new phones ----------
async function drawApprove() {
  await loadInbox();
  return () => {
    const { off, review, phones, timeoff } = inbox;
    const total = off.length + review.length + phones.length;
    head('To approve', total ? 'Hours don’t change until you decide.' : 'Nothing is waiting on you.', [[off.length, 'time off'], [review.length, review.length === 1 ? 'clock time' : 'clock times'], [phones.length, phones.length === 1 ? 'new phone' : 'new phones']]);
    const answered = timeoff.filter((t) => t.status !== 'pending');
    $('view').innerHTML = `
      ${total ? '' : `<section class="tc-card tc-clear"><span class="tc-ic">${ICON.check}</span><div><b>All caught up</b><span class="tc-muted">New requests show up here by themselves.</span></div></section>`}
      ${total ? `<div class="tc-deck">${off.map(offCard).join('')}${review.map(reviewCard).join('')}${phones.map((d) => `<article class="tc-item" data-key="p${esc(d.id)}">${kindOf('phone', d.truck_id ? 'New tablet' : 'New phone')}
        <div class="tc-ihead">${d.truck_id ? `<span class="tc-face">${ICON.truck}</span>` : face(d.crew_name)}<span class="tc-grow"><b>${esc(d.crew_name)}</b><span class="tc-muted">${esc(d.label || 'Phone')} · asked ${esc(fmtWhen(d.created_at))}</span></span></div>
        <p>${d.truck_id ? 'Only approve it if you just set up a tablet for this vehicle.' : `Only approve it if ${esc(d.crew_name)} just set up this phone.`}</p>
        <div class="tc-acts"><button class="tc-b go" type="button" data-ok="${esc(d.id)}">Approve</button><button class="tc-b no" type="button" data-no="${esc(d.id)}">Not them</button></div></article>`).join('')}</div>` : ''}
      ${answered.length ? `<details class="tc-card tc-fold"><summary>Time off already answered ${count(answered.length)}</summary><div class="tc-rows">${answered.map((t) => `<div class="tc-row">${face(t.crew_name)}
        <span class="tc-grow"><b>${esc(t.crew_name)}</b><span class="tc-muted">${esc(t.kind_label || t.kind)} · ${esc(fmtRange(t.start, t.end))}${t.decision_note ? ` · “${esc(t.decision_note)}”` : ''}</span><span class="tc-muted">${esc(sentOn(t))}</span></span>
        ${t.status === 'approved' ? '<span class="tc-pill ok">Approved</span>' : '<span class="tc-pill bad">Said no</span>'}</div>`).join('')}</div></details>` : ''}`;
    $('view').querySelectorAll('[data-off]').forEach((c) => {
      wireOff(c, c.dataset.off);
      offWarning(c.dataset.off, off.find((t) => t.id === c.dataset.off).crew_name).then((h) => { c.querySelector('[data-warn]').innerHTML = h; }).catch((err) => showError(err.message));
    });
    $('view').querySelectorAll('[data-i]').forEach((c) => wireReview(c, review[+c.dataset.i]));
    $('view').querySelectorAll('[data-ok]').forEach((b) => b.addEventListener('click', () =>
      act(b, () => rpc('tc_admin_device_set', { p_id: b.dataset.ok, p_status: 'active' }), () => show('approve'), 'Phone approved')));
    $('view').querySelectorAll('[data-no]').forEach((b) => b.addEventListener('click', () =>
      act(b, () => rpc('tc_admin_device_set', { p_id: b.dataset.no, p_status: 'revoked' }), () => show('approve'), 'Phone turned away')));
    const card = jump && [...$('view').querySelectorAll('[data-key]')].find((c) => c.dataset.key === jump);
    jump = null;
    if (card) { card.classList.add('here'); card.scrollIntoView({ block: 'center' }); }
  };
}

function fmtRange(start, end) {
  const n = daysBetween(start, end) + 1;
  return start === end ? fmtDay(start) : `${fmtDay(start)} – ${fmtDay(end)} (${n} days)`;
}

// When a request came in, by the server's clock, and how long before the first day off.
const sentOn = (t) => `Sent ${fmtDay(torontoDate(new Date(t.created_at)))} at ${fmtTime(t.created_at)}`;
function sentAhead(t) {
  const n = daysBetween(torontoDate(new Date(t.created_at)), t.start);
  return n > 0 ? `<span class="tc-pill">${n === 1 ? '1 day' : `${n} days`} before</span>` : `<span class="tc-pill org">${n ? 'Sent after the day off' : 'Sent the same day'}</span>`;
}

// What saying yes runs into, one line a day. The bookings themselves stay in the person's name.
async function offWarning(id, name) {
  const days = await rpc('tc_admin_timeoff_check', { p_id: id });
  const some = (n, one, many) => n ? `${n} ${n === 1 ? one : many}` : '';
  const line = (d) => {
    const booked = [some(d.bins, 'bin', 'bins'), some(d.junk, 'junk removal', 'junk removals'), some(d.furniture, 'furniture job', 'furniture jobs'), some(d.other, 'other job', 'other jobs')].filter(Boolean);
    const has = booked.length ? `${name} has ${andList(booked)}. ` : d.jobs.length ? `${name} is down for ${andList(d.jobs)}. ` : '';
    const off = !d.off.length ? '' : d.off.length > 3 ? `${d.off.length} others are already off.` : `${andList(d.off)} ${d.off.length === 1 ? 'is' : 'are'} already off.`;
    return `<li><b>${esc(fmtDay(d.date))}:</b> ${esc(has + off)}</li>`;
  };
  if (!days.length) return '<p class="tc-warn ok">Nothing in the way: no jobs, and nobody else is off.</p>';
  const booked = days.some((d) => d.bins + d.junk + d.furniture + d.other);
  return `<div class="tc-warn"><b>Before you say yes</b><ul>${days.slice(0, 5).map(line).join('')}${days.length > 5 ? `<li>And ${days.length - 5} more days.</li>` : ''}</ul>${booked ? `<p>The bookings stay in ${esc(name)}’s name until you give them to someone else.</p>` : ''}</div>`;
}
const kindOf = (icon, words) => `<p class="tc-kind k-${icon}">${ICON[icon]}${words}</p>`;
const offCard = (t) => `<article class="tc-item" data-key="o${esc(t.id)}" data-off="${esc(t.id)}">${kindOf('sun', 'Time off')}
  <div class="tc-ihead">${face(t.crew_name)}<span class="tc-grow"><b>${esc(t.crew_name)}</b><span class="tc-muted">${esc(t.kind_label || t.kind)}</span></span></div>
  <p class="big">${esc(fmtRange(t.start, t.end))}</p>
  <p class="tc-sent">${esc(sentOn(t))} ${sentAhead(t)}</p>
  ${t.note ? `<p class="tc-quote">“${esc(t.note)}”</p>` : ''}
  <div data-warn></div>
  <div class="tc-acts tc-first"><button class="tc-b go" type="button" data-do="ok">Approve</button><button class="tc-b no" type="button" data-do="no">Say no</button></div>
  <form class="tc-edit" hidden><label><span class="tc-noteLabel"></span><textarea class="tc-note"></textarea></label>
    <p class="tc-muted tc-okText">This puts ${t.start === t.end ? 'the day' : 'the days'} in the schedule as away and tells ${esc(t.crew_name)}.</p>
    <div class="tc-acts"><button class="tc-b go" type="submit" data-do="save"></button><button class="tc-b" type="button" data-do="cancel">Cancel</button></div></form></article>`;

function wireOff(card, id) {
  const q = (s) => card.querySelector(s), edit = q('.tc-edit'), note = q('.tc-note'), save = q('[data-do="save"]');
  let ok = true;
  function open(isOk) {
    ok = isOk;
    note.setCustomValidity('');
    edit.hidden = false; q('.tc-first').hidden = true;
    q('.tc-noteLabel').textContent = isOk ? 'Note to them (optional)' : 'Tell them why';
    q('.tc-okText').hidden = !isOk;
    save.textContent = isOk ? 'Approve time off' : 'Say no';
    save.className = isOk ? 'tc-b go' : 'tc-b bad';
    (isOk ? save : note).focus();
  }
  q('[data-do="ok"]').addEventListener('click', () => open(true));
  q('[data-do="no"]').addEventListener('click', () => open(false));
  q('[data-do="cancel"]').addEventListener('click', () => { edit.hidden = true; q('.tc-first').hidden = false; note.value = ''; });
  note.addEventListener('input', () => note.setCustomValidity(''));
  edit.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = note.value.trim();
    note.setCustomValidity(ok || text ? '' : 'Write a short note first.');
    if (!edit.reportValidity()) return;
    act(save, () => rpc('tc_admin_timeoff_decide', { p_id: id, p_ok: ok, p_note: text || null }), () => show('approve'), ok ? 'Time off approved' : 'They’ve been told no');
  });
}

// Three kinds of item (CONTRACT.md phase 2): 'punch' = a flagged punch, 'truck' = a clock-out that doesn't match
// the vehicle's yard return (or a long shift / unended break), 'open' = still clocked in.
function reviewCard(r, i) {
  const p = r.punch, flags = r.type === 'punch' ? p.flags || [] : r.flags || [];
  const mismatch = r.type === 'truck' && flags.includes('truck_mismatch');
  const what = r.type === 'open' ? 'Still clocked in' : mismatch ? `Clocked out ${fmtTime(p.at)}` : r.type === 'truck' ? `${fmtWhen(r.clock_in)} to ${fmtTime(p.at)}` : `${KIND[p.kind] || p.kind} ${fmtTime(p.at)}`;
  const pills = flags.map((f) => `<span class="tc-pill org">${esc(flagWords(f) + (f === 'low_accuracy' && p && p.accuracy_m != null ? ` (±${Math.round(p.accuracy_m)} m)` : ''))}</span>`).join('');
  const facts = [
    r.type === 'open' ? ['Clocked in', esc(fmtWhen(r.clock_in))] : null,
    r.truck ? ['Vehicle', esc(r.truck)] : null,
    r.truck_back ? ['Back in the yard', esc(fmtTime(r.truck_back))] : null,
    r.type === 'punch' && p.dist_shop_m != null ? ['Where', `${esc(fmtDistance(p.dist_shop_m))}${p.lat != null && p.lng != null ? ` · <a href="https://www.google.com/maps?q=${encodeURIComponent(p.lat + ',' + p.lng)}" target="_blank" rel="noopener">Map</a>` : ''}`] : null,
    r.type === 'punch' ? ['Their reason', p.reason ? `“${esc(p.reason)}”` : 'None given'] : null,
  ].filter(Boolean).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  const b = (a, text, cls) => `<button class="tc-b ${cls || ''}" type="button" data-do="${a}">${esc(text)}</button>`;
  const acts = r.type === 'open'
    ? (r.suggested_at ? b('out', `Clock out at ${fmtTime(r.suggested_at)}`, 'go') + b('outAt', 'Another time') : b('outAt', 'Clock them out', 'go'))
    : mismatch ? b('truck', `Use the vehicle’s time (${fmtTime(r.truck_back)})`, 'go') + b('keep', `Keep ${fmtTime(p.at)}`)
    : r.type === 'truck' ? b('keep', 'It’s right, keep it', 'go') + b('time', 'Change clock-out')
    : b('ok', 'It’s fine', 'go') + (r.suggested_at ? b('truck', `Use the vehicle’s time (${fmtTime(r.suggested_at)})`) : '') + b('time', 'Change time') + b('reject', 'Don’t count it', 'no');
  return `<article class="tc-item" data-key="${esc(itemKey(r))}" data-i="${i}">${kindOf('late', 'Clock time to check')}
    <div class="tc-ihead">${face(r.crew_name)}<span class="tc-grow"><b>${esc(r.crew_name)}</b><span class="tc-muted">${esc(fmtDay(torontoDate(new Date(r.at))))}</span></span></div>
    <p class="big">${esc(what)}</p><div class="tc-pills">${pills}</div><dl>${facts}</dl>
    <div class="tc-acts tc-first">${acts}</div>
    <form class="tc-edit" hidden><label data-only="time">Time<input type="datetime-local" class="tc-newAt"></label>
      <label>Why? (kept in the history)<textarea class="tc-note" required></textarea></label>
      <div class="tc-acts"><button class="tc-b go" type="submit" data-do="save">Save</button><button class="tc-b" type="button" data-do="cancel">Cancel</button></div></form></article>`;
}

// Form modes: time (decide at a new time), reject, truck (decide at the yard time),
// out (office clock-out at the yard time), outAt (office clock-out at a time Barb picks).
function wireReview(card, r) {
  const id = r.punch ? r.punch.id : null;
  const edit = card.querySelector('.tc-edit');
  const newAt = card.querySelector('.tc-newAt');
  const note = card.querySelector('.tc-note');
  const save = card.querySelector('[data-do="save"]');
  let mode = '';

  const on = (name, fn) => { const b = card.querySelector(`[data-do="${name}"]`); if (b) b.addEventListener('click', fn); };

  on('ok', (e) => act(e.currentTarget, () => rpc('tc_admin_decide', { p_punch_id: id, p_ok: true, p_at: null, p_note: null }), () => show('approve'), 'Kept'));
  on('keep', (e) => act(e.currentTarget, () => rpc('tc_admin_decide', { p_punch_id: id, p_ok: true, p_at: null, p_note: null }), () => show('approve'), 'Kept'));

  const LABEL = {
    time: ['Save new time', 'tc-b go'], reject: ['Don’t count it', 'tc-b bad'], truck: [`Use ${fmtTime(r.suggested_at || r.at)}`, 'tc-b go'],
    out: [`Clock out at ${fmtTime(r.suggested_at || r.at)}`, 'tc-b go'], outAt: ['Clock out', 'tc-b go'],
  };
  function open(m) {
    mode = m;
    edit.hidden = false; card.querySelector('.tc-first').hidden = true;
    const pickTime = m === 'time' || m === 'outAt';
    card.querySelector('[data-only="time"]').hidden = !pickTime;
    newAt.required = pickTime;
    newAt.value = toLocalInput(m === 'outAt' ? (r.suggested_at || new Date().toISOString()) : (r.punch ? r.punch.at : r.at));
    note.value = m === 'truck' || m === 'out' ? TRUCK_NOTE : '';
    note.setCustomValidity('');
    save.textContent = LABEL[m][0];
    save.className = LABEL[m][1];
    (pickTime ? newAt : note).focus();
  }
  ['time', 'reject', 'truck', 'out', 'outAt'].forEach((m) => on(m, () => open(m)));
  on('cancel', () => { edit.hidden = true; card.querySelector('.tc-first').hidden = false; note.value = ''; });
  note.addEventListener('input', () => note.setCustomValidity(''));

  edit.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = note.value.trim();
    note.setCustomValidity(text ? '' : 'Write a short note first.');
    if (!edit.reportValidity()) return;
    const call = {
      time: () => rpc('tc_admin_decide', { p_punch_id: id, p_ok: true, p_at: fromLocalInput(newAt.value), p_note: text }),
      reject: () => rpc('tc_admin_decide', { p_punch_id: id, p_ok: false, p_at: null, p_note: text }),
      truck: () => rpc('tc_admin_decide', { p_punch_id: id, p_ok: true, p_at: r.suggested_at, p_note: text }),
      out: () => rpc('tc_admin_clock_out', { p_crew: r.crew_id, p_at: r.suggested_at, p_note: text }),
      outAt: () => rpc('tc_admin_clock_out', { p_crew: r.crew_id, p_at: fromLocalInput(newAt.value), p_note: text }),
    }[mode];
    act(save, call, () => show('approve'), 'Saved');
  });
}

// ---------- Hours ----------
async function drawWeek() {
  const ws = weekStart;
  const [rows] = await Promise.all([rpc('tc_admin_week', { p_week_start: ws }), loadInbox()]);
  return () => {
    weekRows = rows;
    const dates = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(ws, i)), isThis = ws === sundayOf(todayStr()), today = todayStr();
    head('Hours', 'Everyone’s week. Tap a day to see the times or fix one.', [[Math.round(rows.reduce((s, x) => s + Number(x.total_hours || 0), 0)), 'hours'], [rows.filter((x) => (x.days || []).length).length, 'people worked'], [inbox.review.length, 'to check', 'approve']]);
    const shiftsOn = (r, date) => (r.days || []).filter((d) => d.date === date);
    const cell = (l, done) => l.map((s) => `<b>${esc(fmtHours(s.hours))}</b><span><span>${esc(fmtTime(s.start))} –</span> <span>${s.end ? esc(fmtTime(s.end)) : 'now'}</span></span>${done ? '' : flagPill(s.flags || [])}`).join('');
    const flagPill = (f) => { const hard = f.filter((x) => !NOTES.includes(x)); return hard.length ? `<span class="tc-pill org" title="${esc(hard.map(flagWords).join(', '))}">Check</span>` : f.length ? `<span class="tc-pill">${f.includes('early') ? 'Early' : 'Not planned'}</span>` : ''; };
    const good = (r) => !!r.ok && Number(r.ok.hours) === Number(r.total_hours);
    const stuck = (r) => (r.days || []).some((d) => !d.end) || inbox.review.some((x) => x.crew_id === r.crew_id && torontoDate(new Date(x.at)) >= ws && torontoDate(new Date(x.at)) <= addDays(ws, 7));
    const worked = rows.filter((r) => (r.days || []).length), left = worked.filter((r) => !good(r)), ready = left.filter((r) => !stuck(r));
    const okBtn = (r) => !(r.days || []).length ? '' : good(r) ? `<button class="tc-b sm tc-good" type="button" data-wk="${esc(r.crew_id)}" data-on="1" title="Click to undo">${ICON.check} Checked</button>`
      : inbox.review.some((x) => x.crew_id === r.crew_id) && stuck(r) ? '<span class="tc-pill org">Fix first</span>' : stuck(r) ? '<span class="tc-muted">On the clock</span>' : `<button class="tc-b sm" type="button" data-wk="${esc(r.crew_id)}">Looks good</button>`;
    const attrs = (r, date) => `type="button" data-crew="${esc(r.crew_id)}" data-date="${date}" aria-label="${esc(r.name)}, ${esc(fmtDay(date))}"`;
    const n = inbox.review.length;

    $('view').innerHTML = `
      <div class="tc-bar"><div class="tc-step"><button type="button" id="tc-wkPrev" aria-label="Week before">‹</button><b>${esc(fmtDay(ws).slice(5))} – ${esc(fmtDay(dates[6]).slice(5))}</b><button type="button" id="tc-wkNext" aria-label="Week after">›</button></div>
        ${isThis ? '<span class="tc-pill ok">This week</span>' : '<button class="tc-b" type="button" id="tc-wkThis">Go to this week</button>'}<span class="tc-sp"></span>
        <button class="tc-b" type="button" id="tc-wkCsv"${rows.length ? '' : ' disabled'}>Spreadsheet</button><button class="tc-b go" type="button" id="tc-wkIif"${rows.length ? '' : ' disabled'}>QuickBooks file</button></div>
      ${n ? `<section class="tc-card slim"><div class="tc-lines"><button type="button" class="tc-line org" data-go="approve"><span class="tc-ic">${ICON.look}</span><span class="tc-grow"><b>${n === 1 ? '1 clock time' : `${n} clock times`} to check first</b><span class="tc-muted">Do ${n === 1 ? 'it' : 'them'} before you send hours to QuickBooks</span></span><span class="tc-chev">${ICON.go}</span></button></div></section>` : ''}
      ${worked.length ? `<section class="tc-card slim tc-wkAll"><span class="tc-grow"><b>${left.length ? `${worked.length - left.length} of ${worked.length} people checked` : 'Everyone is checked. Ready for payroll.'}</b><span class="tc-muted">${left.length ? 'Look each week over before payroll. If hours change later, it asks again.' : 'If hours change now, it asks again.'}</span></span>${ready.length > 1 ? `<button class="tc-b go" type="button" id="tc-wkAll">All ${ready.length} look good</button>` : ''}</section>` : ''}
      ${!rows.length ? `<section class="tc-card">${empty('No hours this week.')}</section>` : `
      <section class="tc-card tc-table"><table><thead><tr><th>Name</th>${dates.map((d) => `<th class="${d === today ? 'now' : ''}"><span>${esc(fmtDay(d).slice(0, 3))}</span>${+d.slice(8)}</th>`).join('')}<th>Total</th><th>Checked</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><th>${face(r.name)}<b>${esc(r.name)}</b></th>${dates.map((d) => { const l = shiftsOn(r, d); return `<td><button class="tc-cell${l.length ? '' : ' none'}" ${attrs(r, d)}>${l.length ? cell(l, good(r)) : '+'}</button></td>`; }).join('')}<td class="tc-tot">${esc(fmtHours(r.total_hours))}</td><td class="tc-wk">${okBtn(r)}</td></tr>`).join('')}</tbody></table></section>
      <div class="tc-folds">${rows.map((r) => `<details class="tc-card tc-fold"><summary>${face(r.name)}<b class="tc-grow">${esc(r.name)}</b><b>${esc(fmtHours(r.total_hours))}</b></summary>
        ${dates.map((d) => { const l = shiftsOn(r, d); return `<button class="tc-dline${l.length ? '' : ' none'}" ${attrs(r, d)}><span>${esc(fmtDay(d))}</span><span>${l.length ? cell(l, good(r)) : d > today ? '' : 'Off'}</span></button>`; }).join('')}<div class="tc-acts">${okBtn(r)}</div></details>`).join('')}</div>`}
      <details class="tc-help"><summary>How hours are counted</summary><p>Weeks run Sunday to Saturday. Hours are clock-in to clock-out, less any unpaid break. A night shift counts on the day it started. A shift that’s still open is left out of both files until it has a clock-out.</p>
        <p>QuickBooks: names must match QuickBooks exactly. Import it with File, Utilities, Import, IIF Files.</p></details>`;

    const go = (w) => { weekStart = w; show('week'); };
    $('wkPrev').addEventListener('click', () => go(addDays(ws, -7)));
    $('wkNext').addEventListener('click', () => go(addDays(ws, 7)));
    if (!isThis) $('wkThis').addEventListener('click', () => go(sundayOf(todayStr())));
    $('view').querySelectorAll('[data-crew]').forEach((c) => c.addEventListener('click', () => openDay(c.dataset.crew, c.dataset.date)));
    const tick = (b, ids, ok, said) => act(b, () => rpc('tc_admin_week_ok', { p_week_start: ws, p_crew: ids, p_ok: ok }), () => show('week'), said);
    $('view').querySelectorAll('[data-wk]').forEach((b) => b.addEventListener('click', () => tick(b, [b.dataset.wk], !b.dataset.on, b.dataset.on ? 'Not checked anymore' : 'Checked')));
    if ($('wkAll')) $('wkAll').addEventListener('click', async (e) => {
      const b = e.currentTarget;
      if (await ask(`All ${ready.length} look good?`, `${andList(ready.map((r) => `${r.name} ${fmtHours(r.total_hours)}`))}.`, 'Yes, all good')) tick(b, ready.map((r) => r.crew_id), true, 'Checked');
    });
    $('wkCsv').addEventListener('click', downloadCsv);
    $('wkIif').addEventListener('click', (e) => downloadIif(e.currentTarget));
  };
}

// ---------- One person's day (in the sheet) ----------
// Every punch that day (and the next morning, for overnight shifts). The office can change a time, remove a punch,
// put a removed one back, or add one that was missed. Every change needs a note and is kept in the history.
const PSTATUS = { ok: null, pending: ['Waiting in To approve', 'org'], approved: ['Approved', 'ok'], rejected: ['Not counted', ''] };
async function openDay(crew, date) {
  clearError();
  let d;
  try { d = await rpc('tc_admin_day', { p_crew: crew, p_date: date }); } catch (err) { showError(err.message); return; }
  if (!host.isConnected) return;
  const list = d.punches.length ? `<ol class="tc-time">${d.punches.map((p) => {
    const st = PSTATUS[p.status], gone = p.status === 'rejected';
    const sub = [p.truck ? esc(p.truck) : '', p.by_office ? 'Added by the office' : '', p.reason && !p.by_office ? `“${esc(p.reason)}”` : ''].filter(Boolean).join(' · ');
    return `<li class="${gone ? 'dim' : ''}"><div class="tc-when"><b>${esc(fmtTime(p.at))}</b>${torontoDate(new Date(p.at)) === date ? '' : `<span class="tc-muted">${esc(fmtDay(torontoDate(new Date(p.at))).slice(0, 3))}</span>`}</div>
      <div class="tc-grow"><b>${esc(KIND[p.kind] || p.kind)}</b>${st ? ` <span class="tc-pill ${st[1]}">${st[0]}</span>` : ''}${sub ? `<span class="tc-muted">${sub}</span>` : ''}
        ${(p.notes || []).map((n) => `<span class="tc-muted">${esc(fmtWhen(n.at))}: ${esc(n.note || n.action)}</span>`).join('')}
        <div class="tc-acts"><button class="tc-b sm" type="button" data-pm="change" data-id="${esc(p.id)}" data-at="${esc(p.at)}">Change time</button>
        ${gone ? `<button class="tc-b sm" type="button" data-pm="back" data-id="${esc(p.id)}">Put back</button>` : `<button class="tc-b sm no" type="button" data-pm="remove" data-id="${esc(p.id)}">Remove</button>`}</div></div></li>`;
  }).join('')}</ol>` : empty('No clock times this day.');
  const el = openSheet(d.name, `<p class="tc-shsub">${esc(fmtDay(date))}</p>${list}
    <button class="tc-b big wide" type="button" data-pm="add">Add a missed time</button>
    <form class="tc-form tc-boxed" id="tc-dayForm" hidden>
      <h3 id="tc-dfTitle"></h3>
      <label id="tc-dfKindL">Which one<select id="tc-dfKind">${['clock_in', 'clock_out', 'break_start', 'break_end'].map((k) => `<option value="${k}">${KIND[k]}</option>`).join('')}</select></label>
      <label id="tc-dfAtL">Time<input type="datetime-local" id="tc-dfAt"></label>
      <label id="tc-dfTruckL">Vehicle<select id="tc-dfTruck"><option value="">No vehicle</option>${truckOpts(d.trucks)}</select></label>
      <label>Why? (kept in the history)<textarea id="tc-dfNote" required></textarea></label>
      <div class="tc-acts"><button class="tc-b go" type="submit" id="tc-dfSave">Save</button><button class="tc-b" type="button" id="tc-dfCancel">Cancel</button></div>
    </form>`);
  const form = $('dayForm');
  let mode = '', id = null;
  const TITLE = { add: 'Add a missed time', change: 'Change the time', remove: 'Remove this time', back: 'Put this time back' };
  const showTruck = () => { $('dfTruckL').hidden = mode !== 'add' || $('dfKind').value !== 'clock_in'; };
  el.querySelectorAll('[data-pm]').forEach((b) => b.addEventListener('click', () => {
    mode = b.dataset.pm; id = b.dataset.id || null;
    form.hidden = false;
    $('dfTitle').textContent = TITLE[mode];
    $('dfKindL').hidden = mode !== 'add';
    const pick = mode === 'add' || mode === 'change';
    $('dfAtL').hidden = !pick;
    $('dfAt').required = pick;
    $('dfAt').value = mode === 'change' ? toLocalInput(b.dataset.at) : date === todayStr() ? toLocalInput(new Date().toISOString()) : `${date}T07:00`;
    $('dfNote').value = '';
    $('dfSave').className = mode === 'remove' ? 'tc-b bad' : 'tc-b go';
    $('dfSave').textContent = mode === 'remove' ? 'Remove it' : 'Save';
    showTruck();
    (pick ? $('dfAt') : $('dfNote')).focus();
    form.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }));
  $('dfKind').addEventListener('change', showTruck);
  $('dfCancel').addEventListener('click', () => { form.hidden = true; });
  $('dfNote').addEventListener('input', () => $('dfNote').setCustomValidity(''));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('dfNote').value.trim();
    $('dfNote').setCustomValidity(text ? '' : 'Write a short note first.');
    if (!form.reportValidity()) return;
    const was = d.punches.find((p) => p.id === id), at = $('dfAt').value && fmtWhen(fromLocalInput($('dfAt').value));
    const sure = {
      add: ['Add this time?', `${d.name}: ${KIND[$('dfKind').value].toLowerCase()}, ${at}.`, 'Yes, add it'],
      change: ['Change this time?', was && `${d.name}, ${KIND[was.kind].toLowerCase()}: ${fmtWhen(was.at)} becomes ${at}.`, 'Yes, change it'],
      remove: ['Remove this time?', was && `${d.name}, ${KIND[was.kind].toLowerCase()} ${fmtWhen(was.at)} won’t count.`, 'Yes, remove it', true],
      back: ['Put this time back?', was && `${d.name}, ${KIND[was.kind].toLowerCase()} ${fmtWhen(was.at)} counts again.`, 'Yes, put it back'],
    }[mode];
    if (!await ask(...sure)) return;
    const call = mode === 'add'
      ? () => rpc('tc_admin_punch_add', { p_crew: crew, p_kind: $('dfKind').value, p_at: fromLocalInput($('dfAt').value),
          p_truck: $('dfKind').value === 'clock_in' ? ($('dfTruck').value || null) : null, p_note: text })
      : () => rpc('tc_admin_punch_set', { p_id: id, p_at: mode === 'change' ? fromLocalInput($('dfAt').value) : null, p_remove: mode === 'remove', p_note: text, p_date: date });
    act($('dfSave'), call, async () => { await openDay(crew, date); await show(tab); }, 'Saved');
  });
}

function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function saveFile(text, type, name) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// One row per person: decimal hours for each day (several shifts in a day are added), then the week total.
function downloadCsv() {
  const dates = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(weekStart, i));
  const lines = [['Name', ...dates.map((d) => `${fmtDay(d).slice(0, 3)} ${d}`), 'Total hours']];
  for (const r of weekRows) {
    const sums = dates.map((date) => {
      const shifts = (r.days || []).filter((d) => d.date === date && d.end); // finished shifts only, same as the QuickBooks file
      return shifts.length ? shifts.reduce((a, s) => a + Number(s.hours || 0), 0).toFixed(2) : '';
    });
    lines.push([r.name, ...sums, sums.reduce((a, v) => a + Number(v || 0), 0).toFixed(2)]);
  }
  const csv = lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n';
  saveFile(csv, 'text/csv;charset=utf-8', `jwg-hours-week-of-${weekStart}.csv`);
}

// QuickBooks Desktop IIF: one TIMEACT row per finished shift (CONTRACT.md "QuickBooks IIF").
// Open shifts are left out. Warns first if a shift still has a flag waiting in To do.
async function downloadIif(btn) {
  clearError();
  btn.disabled = true;
  let cfg, review;
  try {
    [cfg, review] = await Promise.all([rpc('tc_admin_settings'), rpc('tc_admin_review')]);
  } catch (err) {
    btn.disabled = false;
    showError(err.message);
    return;
  }
  btn.disabled = false;

  const clean = (s) => String(s).replace(/[\t\r\n]/g, ' ');
  const lines = ['!TIMEACT\tDATE\tJOB\tEMP\tITEM\tPITEM\tDURATION\tPROJ\tNOTE\tXFERTOPAYROLL\tBILLINGSTATUS'];
  const open = [];
  const undecided = [];
  for (const r of weekRows) {
    for (const s of r.days || []) {
      const when = `${r.name}, ${fmtDay(s.date)}`;
      if (!s.end) { open.push(when); continue; }
      const a = Date.parse(s.start), b = Date.parse(s.end);
      if (s.flags && s.flags.length && review.some((x) => x.crew_id === r.crew_id && Date.parse(x.at) >= a && Date.parse(x.at) <= b)) undecided.push(when);
      const [y, m, d] = s.date.split('-');
      const mins = Math.round(Number(s.hours) * 60);
      const dur = `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`;
      lines.push(['TIMEACT', `${m}/${d}/${y}`, '', clean(r.name), '', clean(cfg.qb_item), dur, '', '', 'Y', '0'].join('\t'));
    }
  }
  if (lines.length === 1) { showError('No finished shifts this week, so there’s nothing to send to QuickBooks.'); return; }

  const warn = [];
  if (undecided.length) warn.push(`Still waiting in To approve:\n${undecided.join('\n')}`);
  const unseen = weekRows.filter((r) => (r.days || []).length && !(r.ok && Number(r.ok.hours) === Number(r.total_hours))).map((r) => r.name);
  if (unseen.length) warn.push(`Not checked yet: ${andList(unseen)}.`);
  if (open.length) warn.push(`Still clocked in, so left out of the file:\n${open.join('\n')}`);
  if (warn.length && !await ask('Download anyway?', warn.join('\n\n'), 'Download')) return;

  saveFile(lines.join('\r\n') + '\r\n', 'text/plain;charset=utf-8', `jwg-hours-${weekStart}.iif`);
}

// ---------- Snow runs (call-outs in the database) ----------
const CO_KIND = { snow: 'Snow run', salt: 'Salt run', other: 'Extra shift' };

async function drawCallouts() {
  if (snowId) {
    const id = snowId, data = await rpc('tc_admin_snow', { p_callout: id });
    return () => { lastSnow = data; renderSnow(); };
  }
  const [list, board] = await Promise.all([rpc('tc_admin_callouts'), rpc('tc_admin_board')]);
  return () => {
    const open = list.filter((c) => !c.closed_at), past = list.filter((c) => c.closed_at);
    head('Snow runs', open.length ? `${open.length === 1 ? 'One is' : `${open.length} are`} on right now.` : 'Nothing is on right now.');
    const by = (c) => c.note === 'Started by GPS' ? 'Started by itself: GPS saw the crew working at a site.' : c.note === 'Started by the first tick' ? 'Started by the crew' : `Who: ${c.crew ? c.crew.join(', ') : 'Everyone'}`;
    const step = (n, title, text) => `<li><i>${n}</i><span><b>${title}</b><span class="tc-muted">${text}</span></span></li>`;
    const now = open.map((c) => `<section class="tc-card on"><div class="tc-ihead"><span class="tc-ic">${ICON[c.kind === 'other' ? 'late' : 'snow']}</span><span class="tc-grow"><b>${esc(CO_KIND[c.kind])}</b><span class="tc-muted">${Date.parse(c.starts_at) > Date.now() ? 'Starts' : 'Started'} ${esc(fmtWhen(c.starts_at))}</span></span><span class="tc-pill ok">On now</span></div>
        <p>${esc(by(c))}</p>${c.note && !/^Started by (GPS|the first tick)$/.test(c.note) ? `<p class="tc-quote">“${esc(c.note)}”</p>` : ''}<p class="tc-muted">${esc(c.clocked_in)} clocked in for it</p>
        <div class="tc-acts">${c.kind !== 'other' ? `<button class="tc-b go" type="button" data-snow="${esc(c.id)}">See which sites are done</button>` : ''}<button class="tc-b no" type="button" data-close="${esc(c.id)}">End it</button></div></section>`).join('');
    const how = `<section class="tc-card tc-how"><h2>${open.length ? 'Need more people?' : 'Snow or salt tonight?'}</h2><p class="tc-muted">A snow run is one time out plowing or salting all the sites.</p>
        <ol>${step(1, 'You call the crew in', 'Pick the time and who’s coming.')}${step(2, 'They get a message', 'And they can clock in for it, even at night.')}${step(3, 'You watch it get done', 'Each site shows as done when the crew ticks it, or when GPS sees them come and go.')}</ol>
        <p class="tc-muted">If nobody calls one in, a run starts by itself when a plow works at a site.</p>
        <button class="tc-b ${open.length ? '' : 'go '}big wide" type="button" id="tc-coNew">${ICON.snow}Call the crew in</button></section>`;
    const was = `<section class="tc-card"><h2>Last two weeks</h2>${past.length ? `<div class="tc-rows">${past.map((c) => `<div class="tc-row"><span class="tc-face">${ICON[c.kind === 'other' ? 'late' : 'snow']}</span><span class="tc-grow"><b>${esc(CO_KIND[c.kind])}</b>
        <span class="tc-muted">${esc(fmtWhen(c.starts_at))} to ${esc(fmtWhen(c.closed_at))} · ${esc(c.clocked_in)} clocked in</span></span>${c.kind !== 'other' ? `<button class="tc-b" type="button" data-snow="${esc(c.id)}">Sites</button>` : ''}</div>`).join('')}</div>` : empty('No runs in the last two weeks.')}</section>`;
    const rep = `<button class="tc-run tc-report" type="button" data-times=""><span class="tc-ic">${ICON.late}</span><span class="tc-grow"><b>Site times</b><span>When each vehicle got to a site and left. Print it or save it.</span></span>${ICON.go}</button>`;
    const jobs = `<button class="tc-run tc-report" type="button" id="tc-jobs"><span class="tc-ic">${ICON.snow}</span><span class="tc-grow"><b>What each site gets</b><span>Turn plowing, walks or salt off at a site that doesn’t get it.</span></span>${ICON.go}</button>`;
    $('view').innerHTML = `${rep}${jobs}<div class="tc-split even"><div class="tc-main">${open.length ? now + was : how}</div><div class="tc-side">${open.length ? how : was}</div></div>`;
    wireSnow();
    wireTimes();
    $('view').querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', async () => {
      if (!await ask('End this run?', 'After this, clock-ins go back to the normal rules.', 'End it', true)) return;
      act(b, () => rpc('tc_admin_callout_close', { p_id: b.dataset.close }), () => show('callouts'), 'Run ended');
    }));
    $('coNew').addEventListener('click', () => openCallout(board));
    $('jobs').addEventListener('click', openSiteJobs);
  };
}
// Which jobs each site gets (024). One tap turns a job off or on, and it stays that way every run.
async function openSiteJobs() {
  clearError();
  let sites;
  try { sites = await rpc('tc_admin_site_jobs'); } catch (err) { showError(err.message); return; }
  const btn = (s, k, w) => `<button class="tc-job${s[k] ? ' on' : ''}" type="button" role="switch" aria-checked="${s[k]}" aria-label="${w} at ${esc(s.name)}" data-job="${k}" data-at="${esc(s.id)}">${w}<small>${s[k] ? 'Yes' : 'No'}</small></button>`;
  const el = openSheet('What each site gets', `<p class="tc-muted">Green means the site gets it. Tap to turn it off or on. It saves right away and stays that way.</p>
    <p class="tc-muted">For one night only, leave it on. The salt driver can press “Doesn’t need salt” at the site.</p>
    ${SNOW_GROUPS.map(([g, name]) => { const l = sites.filter((s) => s.group === g); return l.length ? `<h3 class="tc-jobh">${esc(name)}</h3>${l.map((s) => `<div class="tc-jobrow"><b>${esc(s.name)}</b><span>${STEP.map(([k, w]) => btn(s, k, w)).join('')}</span></div>`).join('')}` : ''; }).join('')}`);
  el.querySelectorAll('[data-job]').forEach((b) => b.addEventListener('click', async () => {
    const on = !b.classList.contains('on');
    clearError();
    b.disabled = true;
    try {
      await rpc('tc_admin_site_job_set', { p_location_id: b.dataset.at, p_step: b.dataset.job, p_on: on });
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', on);
      b.querySelector('small').textContent = on ? 'Yes' : 'No';
    } catch (err) { showError(err.message); }
    b.disabled = false;
  }));
}

function openCallout(board) {
  const seg = (name, l) => `<div class="tc-seg">${l.map(([v, t], i) => `<label><input type="radio" name="${name}" value="${v}"${i ? '' : ' checked'}><span>${t}</span></label>`).join('')}</div>`;
  const el = openSheet('Call the crew in', `<form class="tc-form">
    <fieldset><legend>What is it?</legend>${seg('kind', [['snow', 'Plow snow'], ['salt', 'Salt only'], ['other', 'Other work']])}</fieldset>
    <label>When does it start?<input type="datetime-local" name="at" required value="${esc(toLocalInput(new Date().toISOString()))}"></label>
    <fieldset><legend>Who’s coming in?</legend>${seg('who', [['all', 'Everyone'], ['pick', 'Pick names']])}
      <div class="tc-names" hidden>${board.map((b) => `<label><input type="checkbox" name="crew" value="${esc(b.crew_id)}"><span>${esc(b.name)}</span></label>`).join('')}</div></fieldset>
    <label>Note (optional)<input type="text" name="note" maxlength="300" placeholder="Plow everything, salt after"></label>
    <p class="tc-muted">They get a message on their phone, and can clock in from an hour before the start.</p>
    <div class="tc-acts"><button class="tc-b go big" type="submit">Call them in</button></div></form>`);
  const f = el.querySelector('form'), names = el.querySelector('.tc-names');
  f.addEventListener('change', () => { names.hidden = f.elements.who.value !== 'pick'; });
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    clearError();
    const pick = f.elements.who.value === 'pick', ids = [...names.querySelectorAll('input:checked')].map((x) => x.value);
    if (pick && !ids.length) { showError('Pick at least one name, or choose Everyone.'); return; }
    act(f.querySelector('[type=submit]'), () => rpc('tc_admin_callout_new', {
      p_kind: f.elements.kind.value, p_starts_at: fromLocalInput(f.elements.at.value),
      p_crew_ids: pick ? ids : null, p_note: f.elements.note.value.trim() || null,
    }), async () => { closeSheet(); await show('callouts'); }, 'The crew has been told');
  });
}

// ---------- Snow list (same look and words as the practice snow screen) ----------
const SNOW_GROUPS = [
  ['E', 'Downtown & East End', '#00732e'], ['N', 'North End', '#2563eb'], ['W', 'West End', '#9333ea'],
  ['A', 'Essa & Ardagh', '#db2777'], ['SB', 'South End · Bayview side', '#ea580c'], ['SV', 'South End · Veterans side', '#0891b2'],
];

async function loadSnow() {
  const id = snowId;
  let data;
  try { data = await rpc('tc_admin_snow', { p_callout: id }); } catch (err) { showError(err.message); return; }
  if (tab !== 'callouts' || snowId !== id) return;
  lastSnow = data;
  renderSnow();
}

// What GPS saw is never a tick: nobody pressed anything. It always looks different (dashed) and says GPS.
const STEP = [['plow', 'Plow', 'Plowed'], ['walk', 'Walks', 'Walks done'], ['salt', 'Salt', 'Salted']];
const NO_SALT = "Doesn't need salt"; // the salt driver's call at the site, for that run
const byGps = (t) => !t.at && !t.skip && !!t.gps && !t.gps.open;
const needs = (s) => STEP.map(([k]) => s.steps[k]).filter((t) => t.need);
const gpsDone = (s) => !s.done_at && needs(s).length > 0 && needs(s).every((t) => t.at || byGps(t));
const stepPills = (s) => STEP.filter(([k]) => s.steps[k].need).map(([k, w, done]) => {
  const t = s.steps[k];
  if (t.skip && t.skip.reason === NO_SALT) return '<i class="tc-st">No salt needed</i>';
  if (t.skip) return `<i class="tc-st skip">${w}: can’t</i>`;
  if (t.at) return `<i class="tc-st yes">✓ ${done} ${esc(fmtTime(t.at))}</i>`;
  if (byGps(t)) return `<i class="tc-st gps">GPS: ${done.toLowerCase()} ${esc(fmtTime(t.gps.depart))}</i>`;
  if (t.gps) return `<i class="tc-st here">${w}: there now</i>`;
  return `<i class="tc-st">${w}</i>`;
}).join('');

// Who ticked each step this site needs, or why it was skipped.
const stepLines = (s) => [['plow', 'Plow'], ['walk', 'Walks'], ['salt', 'Salt']].filter(([k]) => s.steps[k].need).map(([k, w]) => {
  const t = s.steps[k];
  return `<div><b>${w}</b> · ${t.skip && t.skip.reason === NO_SALT ? `not needed, said ${esc(t.skip.by)} at ${esc(fmtTime(t.skip.at))}` : t.skip ? `can’t do it: ${esc(t.skip.reason)} (${esc(t.skip.by)})` : t.at ? `${esc(fmtTime(t.at))}${t.mark ? ` by ${esc(t.mark.by)}` : ''}${t.again ? `, again at ${esc(fmtTime(t.again.at))}` : ''}` : byGps(t) ? `seen by GPS, not ticked: ${esc(t.gps.truck)}, ${esc(fmtTime(t.gps.at))} to ${esc(fmtTime(t.gps.depart))}` : '<span class="tc-muted">not yet</span>'}</div>`;
}).join('');

function snowMin(m) { return m < 1 ? `${Math.round(m * 60)} sec` : `${Math.round(m)} min`; }

function renderSnow() {
  const el = $('view');
  const { callout, synced_at, sites } = lastSnow;
  const done = sites.filter((s) => s.done_at).length;
  const nowCount = sites.filter((s) => s.now && s.now.length).length;
  const seen = sites.filter(gpsDone).length, left = sites.length - done - seen;
  const tally = STEP.map(([k, , word]) => {
    const on = sites.filter((s) => s.steps[k].need), ticked = on.filter((s) => s.steps[k].at).length, gps = on.filter((s) => byGps(s.steps[k])).length;
    if (!on.length) return '';
    return `<div class="tc-tally"><b>${ticked + gps}<small> of ${on.length}</small></b><span>${word}</span><div class="tc-sn-bar"><i style="width:${(ticked / on.length * 100).toFixed(1)}%"></i><i class="gps" style="width:${(gps / on.length * 100).toFixed(1)}%"></i></div>
      <span class="tc-muted">${ticked} ticked, ${gps} by GPS</span></div>`;
  }).join('');

  const groups = SNOW_GROUPS.map(([g, name, color]) => {
    const all = sites.filter((s) => s.group === g).sort((a, b) => a.stop - b.stop);
    if (!all.length) return '';
    const gd = all.filter((s) => s.done_at || gpsDone(s)).length;
    const rows = all.filter((s) => !snowLeft || !(s.done_at || gpsDone(s))).map((s) => {
      const here = s.now && s.now.length;
      let right = '<span class="tc-sn-st tc-sn-no">Not yet</span>', cls = '';
      if (here) {
        const v = s.now[0];
        right = `<span class="tc-sn-st tc-sn-now"><i></i>${esc(v.truck)} · ${Math.max(0, Math.round((Date.now() - Date.parse(v.since)) / 60000))}m</span>`;
        cls = s.done_at ? 'ok now' : 'now';
      } else if (s.done_at) {
        right = `<span class="tc-sn-st tc-sn-ok">✓ ${esc(fmtTime(s.done_at))}</span>`; cls = 'ok';
      } else if (gpsDone(s)) {
        right = '<span class="tc-sn-st tc-sn-gps">Done by GPS</span>'; cls = 'gps';
      } else if (needs(s).some((t) => t.at || byGps(t))) {
        right = '<span class="tc-sn-st tc-sn-past">Part done</span>';
      }
      const detail = snowOpen[s.id] ? `<div class="tc-sn-detail">${stepLines(s)}${s.visits && s.visits.length
        ? s.visits.map((v) => `<div><b>${esc(v.truck)}</b> · ${esc(fmtTime(v.arrive))}${v.open ? ', still there' : `–${esc(fmtTime(v.depart))}`} · ${esc(snowMin(Number(v.min)))}${v.counts ? '' : ' <span class="tc-muted">(too short to count)</span>'}</div>`).join('')
        : s.tapped_by ? '' : '<div class="tc-muted">No vehicle has stopped here yet.</div>'}${s.tapped_by ? `<div>Tapped “Salted” by <b>${esc(s.tapped_by)}</b></div>` : ''}
        <div class="tc-sn-note">${s.note ? `<span>“${esc(s.note)}”</span>` : ''}<button class="tc-b sm" type="button" data-note="${esc(s.id)}">${s.note ? 'Change the note' : 'Add a note for the crew'}</button></div></div>` : '';
      return `<button class="tc-sn-row ${cls}" type="button" data-site="${esc(s.id)}"><span class="tc-sn-code" style="background:${color}">${esc(s.code)}</span><span class="tc-sn-name">${esc(s.name)}<span class="tc-sts">${stepPills(s)}</span></span>${right}</button>${detail}`;
    }).join('');
    if (!rows) return '';
    return `<div class="tc-sn-group"><div class="tc-sn-gh"><span style="color:${color}">●</span> ${esc(name)}<span class="tc-muted">${gd} of ${all.length}</span></div>${rows}</div>`;
  }).join('');

  head('Snow sites', `${CO_KIND[callout.kind]}, started ${fmtWhen(callout.starts_at)}`);
  el.innerHTML = `<div class="tc-bar tc-two"><button class="tc-b" id="tc-snBack">‹ Snow runs</button><button class="tc-b" id="tc-snRefresh">Refresh</button><button class="tc-b go" type="button" data-times="${esc(callout.id)}">Site times</button><button class="tc-b" id="tc-snCsv">Save the record</button></div>
    <section class="tc-card">
    <div class="tc-tallies">${tally}</div>
    <p class="tc-key"><i class="tc-st yes">✓ Plowed</i> The crew pressed it. <i class="tc-st gps">GPS: plowed</i> Nobody pressed it. GPS saw the vehicle come and go.</p>
    ${nowCount ? `<p><b>${nowCount === 1 ? 'One site is' : `${nowCount} sites are`} being done right now.</b></p>` : ''}
    <p class="tc-muted">${callout.closed_at ? `Ended ${esc(fmtWhen(callout.closed_at))}. ` : ''}Vehicles last checked ${synced_at ? esc(fmtWhen(synced_at)) : 'never'}. This page refreshes every minute.</p>
    <div class="tc-chips"><button class="tc-chip ${snowLeft ? '' : 'on'}" type="button" data-left="">All sites</button><button class="tc-chip ${snowLeft ? 'on' : ''}" type="button" data-left="1">Left to do (${left})</button></div>
    <div class="tc-sn-list">${groups || '<p class="tc-empty">Nothing left.</p>'}</div>
    <p class="tc-muted">Tap a site to see which vehicles were there.</p>
  </section>`;

  $('snBack').addEventListener('click', () => { snowId = null; lastSnow = null; show('callouts'); });
  $('snRefresh').addEventListener('click', loadSnow);
  $('snCsv').addEventListener('click', downloadRun);
  wireTimes();
  el.querySelectorAll('[data-note]').forEach((b) => b.addEventListener('click', () => openSiteNote(sites.find((s) => s.id === b.dataset.note))));
  el.querySelectorAll('[data-left]').forEach((b) => b.addEventListener('click', () => { snowLeft = !!b.dataset.left; renderSnow(); }));
  el.querySelectorAll('[data-site]').forEach((b) => b.addEventListener('click', () => { snowOpen[b.dataset.site] = !snowOpen[b.dataset.site]; renderSnow(); }));
}

function openSiteNote(s) {
  const el = openSheet(s.name, `<form class="tc-form"><label>Note for the crew<textarea name="note" maxlength="300">${esc(s.note || '')}</textarea></label>
    <p class="tc-muted">The crew see it on this site, every run. Leave it empty to take it off.</p>
    <div class="tc-acts"><button class="tc-b go big" type="submit">Save</button></div></form>`);
  const f = el.querySelector('form');
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    act(f.querySelector('[type=submit]'), () => rpc('tc_admin_site_note_set', { p_location_id: s.id, p_note: f.elements.note.value.trim() }),
      async () => { closeSheet(); await loadSnow(); }, 'Note saved');
  });
}

// Everything known about a run, one line per site and step. This is what answers a customer
// who says nobody came, or a slip-and-fall claim, so it carries the exact times.
function downloadRun() {
  const { callout, sites } = lastSnow;
  const t = (iso) => iso ? `${torontoDate(new Date(iso))} ${fmtTime(iso)}` : '';
  const lines = [['Site', 'Code', 'Step', 'Done', 'Done by', 'Again', 'Can’t do it', 'Said by', 'Seen by GPS, not ticked', 'Vehicles on site (GPS)']];
  for (const s of sites) {
    const seen = (s.visits || []).map((v) => `${v.truck} ${t(v.arrive)} to ${v.open ? 'still there' : t(v.depart)}`).join('; ');
    for (const [k, w] of [['plow', 'Plow'], ['walk', 'Walks'], ['salt', 'Salt']]) {
      const x = s.steps[k];
      if (!x.need) continue;
      lines.push([s.name, s.code, w, t(x.at), x.mark ? x.mark.by : '', x.again ? x.again.list.map((a) => `${t(a.at)} ${a.by}`).join('; ') : '', x.skip ? x.skip.reason : '', x.skip ? x.skip.by : '', byGps(x) ? `${x.gps.truck} ${t(x.gps.at)} to ${t(x.gps.depart)}` : '', seen]);
    }
  }
  saveFile('\ufeff' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n', 'text/csv;charset=utf-8', `snow-record-${torontoDate(new Date(callout.starts_at))}.csv`);
}

// ---------- Site times: when each vehicle got to a site and left (GPS) ----------
const DOES = { plow: 'Plow', walk: 'Walks', salt: 'Salt' };
const secFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', second: '2-digit' });
// The seconds are on paper and in the file; on the screen they are only noise.
const exact = (iso) => ampm(secFmt.format(new Date(iso))).replace(/(:\d\d)( [ap]m)/, '<small class="tc-sec">$1</small>$2');
const spent = (m) => m < 60 ? snowMin(m) : fmtHours(m / 60);
const TIMES_BY = {
  site: { label: 'Site', all: 'All sites', key: (r) => r.site },
  truck: { label: 'Vehicle', all: 'All vehicles', key: (r) => r.truck },
  who: { label: 'Person', all: 'Everyone', key: (r) => r.who || 'Nobody clocked in on it' },
  time: { label: 'In order', key: () => 'In the order they arrived' },
};
const wireTimes = () => $('view').querySelectorAll('[data-times]').forEach((b) => b.addEventListener('click', () => {
  times = { ...times, when: b.dataset.times, only: '' };
  toTop();
  show('sites');
}));

// From and to as instants, and how to say it. A run covers from its start until it ended.
function timesRange(runs) {
  const t = todayStr(), run = runs.find((c) => c.id === times.when), at = (d) => fromLocalInput(`${d}T00:00`);
  if (run) return [run.starts_at, run.closed_at || new Date().toISOString(), `${CO_KIND[run.kind]}, ${fmtWhen(run.starts_at)} to ${run.closed_at ? fmtWhen(run.closed_at) : 'now'}`];
  if (times.when === 'season') {
    const y = +t.slice(0, 4) - (+t.slice(5, 7) < 10 ? 1 : 0);
    return [at(`${y}-10-01`), at(addDays(t, 1)), `Winter ${y} to ${y + 1}`];
  }
  const [a, b] = times.when === 'dates' ? [times.from, times.to] : [addDays(t, -6), t];
  const full = (d) => dayUTC(d).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });
  return [at(a), at(addDays(b, 1)), a === b ? full(a) : `${full(a)} to ${full(b)}`];
}

async function drawSites() {
  const runs = (await rpc('tc_admin_callouts')).filter((c) => c.kind !== 'other');
  if (!times.when) times.when = runs.length ? runs[0].id : 'week';
  if (!times.from) { times.from = addDays(todayStr(), -6); times.to = todayStr(); }
  const [from, to, words] = timesRange(runs);
  const { rows } = await rpc('tc_admin_site_times', { p_from: from, p_to: to });
  return () => renderTimes(runs, rows, words);
}

function renderTimes(runs, rows, words) {
  const by = TIMES_BY[times.by], names = times.by === 'time' ? [] : [...new Set(rows.map(by.key))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (!names.includes(times.only)) times.only = '';
  const shown = rows.filter((r) => !times.only || by.key(r) === times.only).sort((a, b) => Date.parse(a.arrive) - Date.parse(b.arrive));
  const groups = new Map((times.by === 'time' ? [by.key()] : names).map((n) => [n, []]));
  shown.forEach((r) => groups.get(by.key(r)).push(r));
  const cols = [['Vehicle', 'truck', (r) => esc(r.truck)], ['Driver', 'who', (r) => r.who ? esc(r.who) : '<span class="tc-muted">Not clocked in</span>'], ['Type', '', (r) => DOES[r.does] || ''], ['Site', 'site', (r) => `${esc(r.site)}${r.code ? ` <span class="tc-muted">${esc(r.code)}</span>` : ''}`]]
    .filter(([, k]) => k !== times.by).sort((a, b) => (b[1] === 'site') - (a[1] === 'site'));
  const old = shown.some((r) => r.old);
  const body = [...groups].filter(([, l]) => l.length).map(([name, l]) => {
    const place = times.by === 'site' && l[0].address ? `<span class="tc-muted">${esc(l[0].address)}</span>` : '';
    return `<section class="tc-card tc-tg"><header><h2>${esc(name)}</h2>${place}<span class="tc-pill">${l.length === 1 ? '1 visit' : `${l.length} visits`}</span></header>
      <table class="tc-tt"><thead><tr><th>Date</th><th>In</th><th>Out</th><th>Time there</th>${cols.map(([w]) => `<th>${w}</th>`).join('')}</tr></thead><tbody>${l.map((r) =>
        `<tr><td class="d">${esc(fmtDay(torontoDate(new Date(r.arrive))))}</td><td class="t">${exact(r.arrive)}</td><td class="t ${r.open ? '' : 'out'}">${r.open ? '<b class="tc-still">Still there</b>' : exact(r.depart)}${r.old ? ' *' : ''}</td><td class="m">${esc(spent(Number(r.min)))}</td>${cols.map(([w, , f]) => `<td class="c" data-l="${w}">${f(r)}</td>`).join('')}</tr>`).join('')}</tbody></table></section>`;
  }).join('');
  const notes = `Times come from the GPS in each vehicle: the moment it crossed into the site and the moment it left, in Ontario time. Passing through, and stops under 1.5 minutes (30 seconds for salt trucks), are left out. Type is what that vehicle is set up to do.${old ? ' Visits marked * were measured with a circle around the site instead of its drawn outline.' : ''}`;

  head('Site times', words);
  const opt = (v, text, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(text)}</option>`;
  $('view').innerHTML = `<section class="tc-card tc-tpick">
      <label>When<select id="tc-tmWhen">${runs.map((c) => opt(c.id, `${CO_KIND[c.kind]}, ${c.closed_at ? fmtWhen(c.starts_at) : `on now, since ${fmtWhen(c.starts_at)}`}`, times.when === c.id)).join('')}${opt('week', 'Last 7 days', times.when === 'week')}${opt('season', 'This winter', times.when === 'season')}${opt('dates', 'Pick dates', times.when === 'dates')}</select></label>
      ${times.when === 'dates' ? `<label>From<input type="date" id="tc-tmFrom" value="${times.from}" max="${todayStr()}"></label><label>To<input type="date" id="tc-tmTo" value="${times.to}" max="${todayStr()}"></label>` : ''}
      <div class="tc-tby"><span>List by</span><div class="tc-chips">${Object.entries(TIMES_BY).map(([k, b]) => `<button class="tc-chip ${times.by === k ? 'on' : ''}" type="button" data-by="${k}">${b.label}</button>`).join('')}</div></div>
      ${names.length ? `<label>Show<select id="tc-tmOnly">${opt('', by.all, !times.only)}${names.map((n) => opt(n, n, times.only === n)).join('')}</select></label>` : ''}
      <div class="tc-acts"><button class="tc-b go" type="button" id="tc-tmPrint"${shown.length ? '' : ' disabled'}>Print or PDF</button><button class="tc-b" type="button" id="tc-tmCsv"${shown.length ? '' : ' disabled'}>Excel</button></div>
    </section>${body || `<section class="tc-card">${empty('No vehicle was at a site in this time.')}</section>`}<p class="tc-foot">${notes}</p>`;

  const again = (change) => { times = { ...times, ...change }; show('sites'); };
  $('tmWhen').addEventListener('change', (e) => again({ when: e.target.value }));
  if (times.when === 'dates') {
    $('tmFrom').addEventListener('change', (e) => e.target.value && again({ from: e.target.value, to: e.target.value > times.to ? e.target.value : times.to }));
    $('tmTo').addEventListener('change', (e) => e.target.value && again({ to: e.target.value, from: e.target.value < times.from ? e.target.value : times.from }));
  }
  const redraw = (change) => { times = { ...times, ...change }; renderTimes(runs, rows, words); };
  $('view').querySelectorAll('[data-by]').forEach((b) => b.addEventListener('click', () => redraw({ by: b.dataset.by, only: '' })));
  if (names.length) $('tmOnly').addEventListener('change', (e) => redraw({ only: e.target.value }));
  $('tmPrint').addEventListener('click', () => printTimes(body, notes, `${words}${times.only ? `. ${by.label}: ${times.only}` : ''}`));
  $('tmCsv').addEventListener('click', () => {
    const t = (iso) => { const d = new Date(iso); return `${toLocalInput(iso).replace('T', ' ')}:${String(d.getUTCSeconds()).padStart(2, '0')}`; };
    const lines = [['Site', 'Code', 'Address', 'In', 'Out', 'Minutes there', 'Vehicle', 'Type', 'Driver', 'Measured with'],
      ...shown.map((r) => [r.site, r.code, r.address, t(r.arrive), r.open ? 'Still there' : t(r.depart), Number(r.min).toFixed(1), r.truck, DOES[r.does] || '', r.who || '', r.old ? 'GPS, circle around the site' : 'GPS, outline of the site'])];
    saveFile('\ufeff' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n', 'text/csv;charset=utf-8', `${timesName()}.csv`);
  });
}
const timesName = () => `site-times-${times.only ? `${times.only.replace(/[^\w]+/g, '-')}-` : ''}${todayStr()}`;

// Only the record goes on paper. The page's name becomes the PDF's name. Put back at the next touch of the page:
// a phone says it is done printing before it has taken its picture.
function printTimes(body, notes, words) {
  const was = document.title;
  document.body.insertAdjacentHTML('beforeend', `<div id="tc-print" class="tcl"><header><h1>Jeff White Group</h1><p><b>Site visit record</b></p><p>${esc(words)}</p></header>${body}<footer>${notes}<br>Printed ${esc(new Date().toLocaleString('en-CA', { timeZone: TZ, dateStyle: 'long', timeStyle: 'short' }))}</footer></div>`);
  document.documentElement.classList.add('tc-printing');
  document.title = timesName();
  window.print();
  setTimeout(() => document.addEventListener('pointerdown', () => { $('print').remove(); document.documentElement.classList.remove('tc-printing'); document.title = was; }, { once: true, capture: true }), 0);
}

// ---------- for the two pages that load this ----------
function open(el) {
  const fresh = host !== el || !el.firstElementChild;
  host = el;
  if (fresh) build();
  if (!weekStart) weekStart = sundayOf(todayStr());
  show(tab);
}
const busy = () => !!host && host.isConnected && ($('sheet').open || $('ask').open || !!host.querySelector('.tc-edit:not([hidden])'));

// Today redraws itself every minute. The other screens only get fresh counts, so nothing
// moves while someone is typing. The snow list is live too.
setInterval(() => {
  if (!onScreen() || busy()) return;
  if (tab === 'today') show('today');
  else if (tab === 'callouts' && snowId) loadSnow();
  else loadInbox().catch((err) => showError(err.message));
}, 60000);

window.JJTimeClock = {
  allowed: (role) => ['owner', 'lead', 'developer', 'office'].includes(role),   // the same list as tc_is_office in the database
  open,
  day: (crew, date) => openDay(crew, date),
  offWarning,
  watch(fn) {
    onCount = fn;
    const look = () => { if (!document.hidden) loadInbox().catch((err) => console.error('time clock count:', err.message)); };
    look();
    setInterval(look, 600000);
  },
  refresh() { if (onScreen() && !busy()) return show(tab); },
  busy,
};
})();

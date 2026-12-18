/* Dashboard layout switch (Jake, 2026-12-10). The arrangement from the Dec 7 draft as an
   option beside today's, placements only: same cards, same colours, same buttons.

     left    Needs you, Review follow-ups, Entered today
     middle  Bins available now (the four bins), Today's jobs
     right   Crew and vehicles, Waiting on a call, Maybe
     bottom  Bins currently out, full width, where it already is

   The real cards are MOVED into three columns and put back, never rebuilt, so every
   button and every render keeps working (they all find their boxes by id). Each card
   leaves a comment where it stood, which is how it finds its way home.

   The choice is per computer (localStorage), and only on a screen wide enough for three
   columns. Since the phone look (app-desk-look.js, 2026-12-17) this is the default: the
   columns come dressed in that look, and "Classic layout" brings back today's page. Narrower than that the page is today's layout
   whatever was picked, and the switch is hidden. */
(function(){
  var KEY = 'jj-layout';
  var WIDE = window.matchMedia('(min-width: 1400px)');
  var COLS = {
    left:  ['dash-needs-you', 'dash-review-followups', 'sec-bookings'],
    mid:   ['card-binavail', 'card-today-jobs'],
    right: ['card-fleetcrew', 'card-will-call', 'card-maybe-jobs']
  };
  // The search box sits on the date's line in this layout (app-layout.css), too short
  // for the full wording, so it gets a shorter one there.
  var search = document.getElementById('global-search-input');
  if (!search) throw new Error('app-layout.js: #global-search-input is missing from the dashboard');
  var SEARCH_LONG = search.placeholder;
  var SEARCH_SHORT = 'Customer calling? Name, phone or address';

  function chosen(){ try { return localStorage.getItem(KEY) !== 'classic'; } catch (e) { return true; } }

  // Today's jobs and Waiting on a call are ids on the card INSIDE their row; the row is
  // what moves, so its spacing and entrance animation come along.
  function section(id){
    var el = document.getElementById(id);
    if (!el) throw new Error('app-layout.js: #' + id + ' is missing from the dashboard');
    return el.closest('.dash-section') || el;
  }

  function on(){
    if (document.getElementById('jjl-grid')) return;
    var bar = document.querySelector('#view-dashboard > .djj-jumpbar');
    if (!bar) throw new Error('app-layout.js: the jump bar is missing, the columns have nowhere to go');
    var grid = document.createElement('div');
    grid.id = 'jjl-grid';
    grid.className = 'jjl-grid';
    Object.keys(COLS).forEach(function(col){
      var c = document.createElement('div');
      c.className = 'jjl-col jjl-' + col;
      COLS[col].forEach(function(id){
        var el = section(id);
        el.parentNode.insertBefore(document.createComment('jjl:' + id), el);
        c.appendChild(el);
      });
      grid.appendChild(c);
    });
    bar.parentNode.insertBefore(grid, bar.nextSibling);
    DeskLook.on();
  }

  function off(){
    var grid = document.getElementById('jjl-grid');
    if (!grid) return;
    DeskLook.off();
    var view = document.getElementById('view-dashboard');
    var walker = document.createTreeWalker(view, NodeFilter.SHOW_COMMENT);
    var marks = [], n;
    while ((n = walker.nextNode())) if (n.nodeValue.indexOf('jjl:') === 0) marks.push(n);
    marks.forEach(function(m){
      m.parentNode.replaceChild(section(m.nodeValue.slice(4)), m);
    });
    grid.remove();
  }

  function apply(){
    if (chosen() && WIDE.matches) on(); else off();
    search.placeholder = document.getElementById('jjl-grid') ? SEARCH_SHORT : SEARCH_LONG;
    var b = document.getElementById('jjl-toggle');
    if (b) b.lastChild.textContent = chosen() ? 'Classic layout' : 'New layout';
  }

  window.toggleDashLayout = function(){
    try { localStorage.setItem(KEY, chosen() ? 'classic' : 'new'); } catch (e) {}
    apply();
  };

  var strip = document.getElementById('dash-strip');
  if (!strip) throw new Error('app-layout.js: #dash-strip is missing, the layout switch has nowhere to go');
  var b = document.createElement('button');
  b.type = 'button'; b.id = 'jjl-toggle'; b.className = 'jjl-toggle';
  b.title = 'Switch the dashboard between today\'s layout and the three-column one. Only changes this computer.';
  b.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18"/></svg><span></span>';
  b.addEventListener('click', window.toggleDashLayout);
  strip.appendChild(b);

  WIDE.addEventListener('change', apply);
  apply();
})();

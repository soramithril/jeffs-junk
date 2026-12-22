// ── WINTER BOOK (printed) ────────────────────────────────────────────────
// The printed winter book (Jake, 2026-10-15): one US Letter page per snow site in
// the "Dossier" style he picked from the mockups — white paper, Jeff White Group
// green and logo, the site's aerial photo with its numbered drop zones (DZ-01...)
// and the sidewalks we plow (SW-01..., blue lines). The book opens with a black
// "Snow & Ice · Task Force" cover, then a contents page (every site by code,
// nickname and address), then the sites area by area behind a divider page.
// The codes only find a page: the crew picks the order (Jake, 2026-12-22).
//
// Swapping pages: when pages go into the books, "These are in the books now" saves
// what each one said (jwg_winter_book_pages). choose() compares today's pages with
// those and offers only the ones that differ. Who changed what, and when, is
// written by database triggers into jwg_winter_book_log and shown under History.
//
// It opens as a preview in its own window with a Print button on top, so the
// dashboard behind it is untouched. Photos come from the private 'winter-sites' bucket through signed
// links that last an hour — plenty to print. Everything is laid out in cqw (1% of
// the page width) so the page keeps its proportions on screen and on paper.
window.WinterBook = (function(){
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]; }); }
  var TICK = '<svg viewBox="0 0 20 20" width="78%" height="78%"><path d="M4 10.5l4 4 8-9" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="square"/></svg>';

  function season(d){ var y = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1; return y + '–' + String(y + 1).slice(2); }
  function isoDay(d){ return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  // The history started this day; a site not changed since then shows it as its date.
  var LOG_START = '2026-12-22T12:00:00';

  function sitesByGroup(W, groups){
    var by = {};
    groups.forEach(function(g){
      by[g.code] = W.locations.filter(function(l){ return l.winter_group === g.code && l.winter_stop; })
        .sort(function(a, b){ return a.winter_stop - b.winter_stop; });
    });
    return by;
  }
  function nickOf(l){ return l.client_name && l.client_name !== l.address ? l.client_name : ''; }

  // ── what each page says ──
  // JSON with its keys sorted: the database hands marks back in its own key order.
  function stable(v){
    if(Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if(v && typeof v === 'object') return '{' + Object.keys(v).sort().map(function(k){ return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  // Every page of the whole book in binder order: {page, code, label, snap}. snap is
  // what the page shows, under the words used to say what changed.
  function pagesOf(W){
    var by = sitesByGroup(W, W.groups), s = season(new Date()), out = [];
    var row = function(l){ return [WinterRoutes.code(l), nickOf(l), l.address]; };
    out.push({page: 'cover', code: 'Cover', label: 'Front cover', snap: {'Season': s, 'Site count': stable(W.groups.map(function(g){ return [g.code, g.name, by[g.code].length]; }))}});
    out.push({page: 'contents', code: 'Contents', label: 'The list of every site', snap: {'Site list': stable(W.groups.map(function(g){ return [g.code, g.name, by[g.code].map(row)]; }))}});
    W.groups.forEach(function(g){
      out.push({page: 'area-' + g.code, code: g.code, label: g.name + ' area page', snap: {'Area name': g.name, 'Site list': stable(by[g.code].map(row))}});
      by[g.code].forEach(function(l){
        out.push({page: l.id, code: WinterRoutes.code(l), label: nickOf(l) || l.address, snap: {
          'Season': s, 'Page code': WinterRoutes.code(l), 'Area name': g.name, 'Nickname': nickOf(l), 'Address': l.address, 'City': l.city || '', 'Notes': l.notes || '',
          'Services': stable(servicesOf(l, W)), 'Map marks': stable(l.site_marks || []), 'Photo': l.photo_path || ''
        }});
      });
    });
    return out;
  }
  // printed: rows of jwg_winter_book_pages. Returns {swap: [page + why], out: [rows with no page any more]}.
  function compare(pages, printed){
    var was = {}, now = {};
    printed.forEach(function(r){ was[r.page] = r; });
    var swap = [];
    pages.forEach(function(p){
      now[p.page] = true;
      var old = was[p.page];
      if(!old){ swap.push(Object.assign({why: 'New page'}, p)); return; }
      var diff = Object.keys(p.snap).filter(function(k){ return p.snap[k] !== old.snap[k]; });
      if(diff.length) swap.push(Object.assign({why: diff.join(', ') + ' changed'}, p));
    });
    return {swap: swap, out: printed.filter(function(r){ return !now[r.page]; })};
  }

  // The pages to swap, on top of the chooser.
  function swapHtml(pages, printed){
    if(!printed.length) return '<div class="wb-note">Print the whole book once and press "These are in the books now". After that, this window lists only the pages that changed.</div>';
    var d = compare(pages, printed);
    if(!d.swap.length && !d.out.length) return '<div class="wb-note ok">The books are up to date. Nothing to reprint.</div>';
    return '<div class="wb-note warn">' + (d.swap.length ? d.swap.length + ' page' + (d.swap.length === 1 ? '' : 's') + ' changed since the books were printed' : 'Pages to take out of the books') + '</div>'
      + '<div class="wb-swap">' + d.swap.map(function(p){
          return '<label><input type="checkbox" class="wb-pg" value="' + esc(p.page) + '" checked><b>' + esc(p.code) + '</b><span>' + esc(p.label) + '<small>' + esc(p.why) + '</small></span></label>';
        }).join('')
      + d.out.map(function(r){ return '<div class="gone"><b>Take out</b><span>' + esc(r.label) + '<small>No longer in the book</small></span></div>'; }).join('') + '</div>'
      + (d.swap.length ? '<button class="si-action-btn" onclick="WinterBook.printPicked()">Print the ticked pages</button>'
          : '<button class="si-action-btn" onclick="WinterBook.tookOut()">They are out of the books</button>');
  }

  // Print window: the pages to swap, the whole book, or one group's pages.
  async function choose(){
    var W = JWG.WIN;
    var printed;
    try { printed = await JWG.sbF('GET', 'jwg_winter_book_pages?select=*'); }
    catch(e){ JWG.toast('Could not check which pages changed: ' + e.message, 'error'); throw e; }
    var by = sitesByGroup(W, W.groups);
    var count = function(c){ return by[c].length; };
    var total = W.groups.reduce(function(n, g){ return n + count(g.code); }, 0);
    // A site without a code has no place in a run, so it has no page. Name them so
    // the book never quietly drifts from the site list.
    var missing = W.locations.filter(function(l){ return !(l.winter_group && l.winter_stop); });
    JWG.openModal('<div style="display:flex;flex-direction:column;gap:8px">'
      + '<h3 style="margin-bottom:6px">Print the winter book</h3>'
      + '<div style="font-size:13px;color:var(--fg-muted);margin-bottom:6px">One page per site, grouped by area. It opens in a new window to look over, with a Print button on top.</div>'
      + (missing.length ? '<div style="font-size:13px;font-weight:600;color:#c2410c;margin-bottom:6px">Not in the book — no code yet: ' + missing.map(function(l){ return esc(l.client_name); }).join(', ') + '. Place the pin on the Route map or pick a group in Edit.</div>' : '')
      + swapHtml(pagesOf(W), printed)
      + '<button class="si-action-btn' + (printed.length ? ' secondary' : '') + '" onclick="WinterBook.print(null)">Whole book · ' + total + ' sites</button>'
      + W.groups.map(function(g){
          return '<button class="si-action-btn secondary wb-pick" onclick="WinterBook.print(\'' + g.code + '\')"><span class="wr-code" style="background:' + g.color + '">' + g.code + '</span> ' + esc(g.name) + ' · ' + count(g.code) + '</button>';
        }).join('')
      + '<button class="si-action-btn secondary wb-pick" onclick="WinterBook.print(null, true)">Test print · the cover and one site page</button>'
      + '<div style="font-size:12.5px;color:var(--fg-muted)">Two pages, to check the printer settings before the whole book goes through.</div>'
      + '<div class="si-modal-actions"><button class="modal-cancel" onclick="WinterBook.history()">History</button><button class="modal-cancel" onclick="JWG.closeModal()">Cancel</button></div></div>', '460px');
  }

  // Every change to the sites, newest first.
  async function history(){
    var rows;
    try { rows = await JWG.sbF('GET', 'jwg_winter_book_log?select=*&order=changed_at.desc,id.desc&limit=200'); }
    catch(e){ JWG.toast('Could not load the history: ' + e.message, 'error'); throw e; }
    JWG.openModal('<h3 style="margin-bottom:6px">Winter book history</h3>'
      + '<div style="font-size:13px;color:var(--fg-muted);margin-bottom:10px">What changed on each site, newest first' + (rows.length === 200 ? ' (the last 200)' : '') + '.</div>'
      + '<div class="wb-log">' + (rows.map(function(r){
          var d = new Date(r.changed_at);
          var what = r.old_value === null && r.new_value === null ? (r.what === 'Photo' ? 'Photo changed' : r.what)
            : r.what === 'Service' ? (r.new_value ? r.new_value + ' added' : r.old_value + ' taken off')
            : r.what + ': ' + (r.old_value === r.new_value ? 'redrawn' : (r.old_value || 'blank') + ' → ' + (r.new_value || 'blank'));
          return '<div><b>' + esc(r.code || '—') + '</b><span>' + esc(r.site_name) + '<small>' + esc(what) + '</small></span><i>' + d.toLocaleDateString('en-CA', {month: 'short', day: 'numeric'}) + '<br>' + esc(r.changed_by) + '</i></div>';
        }).join('') || '<p>No changes yet.</p>') + '</div>'
      + '<div class="si-modal-actions"><button class="modal-cancel" onclick="WinterBook.choose()">Back</button></div>', '520px');
  }

  function printPicked(){
    var picked = [].map.call(document.querySelectorAll('.wb-pg:checked'), function(b){ return b.value; });
    if(!picked.length){ JWG.toast('Tick at least one page.', 'error'); return; }
    return print(null, false, picked);
  }

  // ── the books now hold these pages ──
  async function saveInBooks(pages, clearOut){
    if(pages.length) await JWG.sbF('POST', 'jwg_winter_book_pages?on_conflict=page', pages.map(function(p){
      return {page: p.page, label: (p.code + ' ' + p.label).trim(), snap: p.snap, printed_at: new Date().toISOString()};
    }));
    if(clearOut) await clearGone();
  }
  async function clearGone(){
    var gone = compare(pagesOf(JWG.WIN), await JWG.sbF('GET', 'jwg_winter_book_pages?select=*')).out;
    for(var r of gone) await JWG.sbF('DELETE', 'jwg_winter_book_pages?page=eq.' + encodeURIComponent(r.page));
  }
  async function tookOut(){
    try { await clearGone(); } catch(e){ JWG.toast('Could not save that: ' + e.message, 'error'); throw e; }
    await choose();
  }

  // test: only the cover and one site page (Jake, 2026-11-20), so a printer's
  // settings can be tried on two sheets, not on the whole book.
  // picked: only these pages of the whole book (the ones that changed).
  async function print(groupCode, test, picked){
    // Opened inside the click so the browser allows the window; filled once the
    // photos are ready.
    var win = window.open('', '_blank');
    if(!win){ JWG.toast('The browser blocked the print window. Allow pop-ups for this site and try again.', 'error'); return; }
    win.document.write('<p style="font:16px system-ui;padding:40px">Building the winter book…</p>');
    JWG.closeModal();
    try {
      var W = JWG.WIN;
      var groups = W.groups.filter(function(g){ return !groupCode || g.code === groupCode; });
      var bySite = sitesByGroup(W, groups);
      var sites = [].concat.apply([], groups.map(function(g){ return bySite[g.code]; }));
      // The test page is the first site that has a photo: it shows the most.
      var sample = test ? (sites.find(function(l){ return l.photo_path; }) || sites[0]) : null;
      if(test && !sample) throw new Error('there is no site with a stop number to print');
      var wanted = function(page){ return !picked || picked.indexOf(page) >= 0; };
      var photos = await loadPhotos(test ? [sample] : sites.filter(function(l){ return wanted(l.id); }));
      var last = {};
      (await JWG.sbF('GET', 'jwg_winter_book_last?select=*')).forEach(function(r){ last[r.location_id] = r.changed_at; });
      var updated = function(l){ return isoDay(new Date(last[l.id] || LOG_START)); };
      var today = new Date();
      var sampleGroup = sample && groups.find(function(g){ return g.code === sample.winter_group; });
      var pages = test ? cover(groups, bySite, sites.length, today) + sitePage(sample, sampleGroup, photos[sample.id], W, today, updated(sample))
        : (wanted('cover') ? cover(groups, bySite, sites.length, today) : '')
        // one area's book has its divider for a list, so only the whole book has contents
        + (!groupCode && wanted('contents') ? contents(groups, bySite) : '')
        + groups.map(function(g){
        return (wanted('area-' + g.code) ? divider(g, bySite[g.code]) : '')
          + bySite[g.code].filter(function(l){ return wanted(l.id); }).map(function(l){ return sitePage(l, g, photos[l.id], W, today, updated(l)); }).join('');
      }).join('');
      // What goes in the books if these are kept, as it reads now. One area's cover
      // lists only that area, so it never stands in for the book's cover.
      var kept = test ? [] : pagesOf(W).filter(function(p){
        if(!groupCode) return wanted(p.page);
        return p.page === 'area-' + groupCode || bySite[groupCode].some(function(l){ return l.id === p.page; });
      });
      win.document.open();
      win.document.write(bookHtml(pages, test ? 'Test print' : picked ? 'Changed pages' : groupCode ? groups[0].name : 'Whole book', sites.length, test, picked && picked.length));
      win.document.close();
      // The preview's own button. Printing cannot tell us it worked (Cancel looks the
      // same), so a person says when the pages are in the binders.
      win.inBooks = async function(btn){
        btn.disabled = true;
        btn.textContent = 'Saving…';
        try { await saveInBooks(kept, !groupCode); btn.textContent = 'Saved ✓'; }
        catch(e){ btn.disabled = false; btn.textContent = 'Not saved. Try again'; throw e; }
      };
      win.focus();
    } catch(e){
      win.close();
      JWG.toast('Could not build the winter book: ' + (e.message || e), 'error');
      throw e;
    }
  }

  // Signed links for every photo, plus each photo's shape (the page sizes the
  // picture to fit the space left, so it needs width ÷ height before layout).
  async function loadPhotos(sites){
    var withPhoto = sites.filter(function(l){ return l.photo_path; });
    if(!withPhoto.length) return {};
    var r = await db.storage.from('winter-sites').createSignedUrls(withPhoto.map(function(l){ return l.photo_path; }), 3600);
    if(r.error) throw r.error;
    var out = {};
    await Promise.all(withPhoto.map(function(l, i){
      var url = r.data[i].signedUrl;
      return new Promise(function(res, rej){
        var img = new Image();
        img.onload = function(){ out[l.id] = {url: url, ar: img.naturalWidth / img.naturalHeight}; res(); };
        img.onerror = function(){ rej(new Error('photo for ' + l.address + ' did not load')); };
        img.src = url;
      });
    }));
    return out;
  }

  function servicesOf(loc, W){
    return W.serviceTypes.map(function(t){
      return {name: t.name, on: W.locationServices.some(function(s){ return s.location_id === loc.id && s.service_type_id === t.id; })};
    });
  }

  // Cover (Jake picked it from 18 mockups, 2026-10-20): black page, two green
  // bands slashed across it, the logo in a white badge, WINTER OPERATIONS in
  // condensed caps, "SNOW & ICE · TASK FORCE" (the Canva book's own name), the
  // site count as a promise, then the route groups as ringed codes. A one-group
  // book lists just that group.
  function cover(groups, bySite, n, today){
    var one = groups.length === 1 ? groups[0] : null;
    var pages = n + groups.length + (one ? 1 : 2);   // the cover, and the whole book's contents
    return '<section class="page cover">'
      + '<div class="cv-band"></div><div class="cv-band thin"></div><div class="cv-band line"></div>'
      + '<div class="cv-head"><span>JEFF WHITE GROUP</span><span>SEASON ' + season(today) + (one ? ' · GROUP ' + one.code : '') + '</span></div>'
      + '<div class="cv-badge"><img src="' + new URL('assets/jwg-logo.png', location.href).href + '" alt=""></div>'
      + '<div class="cv-title">WINTER<br>OPERATIONS</div>'
      + '<div class="cv-force">SNOW &amp; ICE · TASK FORCE</div>'
      + '<div class="cv-promise">' + n + ' site' + (n === 1 ? '' : 's') + '. Cleared by morning.</div>'
      + '<div class="cv-sp"></div>'
      + '<div class="cv-groups">' + groups.map(function(g){
          var k = bySite[g.code].length;
          return '<div><b>' + g.code + '</b><span>' + esc(g.name) + '</span><i>' + k + ' SITE' + (k === 1 ? '' : 'S') + '</i></div>';
        }).join('') + '</div>'
      + '<div class="cv-foot"><span>FILE JWG-W-' + (one ? one.code : 'BOOK') + '</span><span>ISSUED ' + isoDay(today) + '</span><span>' + pages + ' PAGES</span><span>BASE 92 DAVIDSON ST</span></div>'
      + '</section>';
  }

  // Contents (Jake, 2026-12-22): regulars know a site by its nickname, new guys need
  // the address, and the code finds the page. One sheet: the rows shrink as sites are added.
  function contents(groups, bySite){
    var units = groups.reduce(function(n, g){ return n + bySite[g.code].length + 1.6; }, 0);
    return '<section class="page contents" style="--u:' + Math.min(2.6, 90 / units).toFixed(3) + 'cqw">'
      + '<div class="class">WINTER OPS // CREW EYES ONLY</div>'
      + '<div class="ct-body"><div class="ct-title">Find your site</div>'
      + '<p>The codes are only for finding the page. They are <b>not an order</b>.</p>' + CREW_CALL
      + '<div class="ct-r ct-h"><b>Page</b><span>What we call it</span><span>Address</span></div>'
      + groups.map(function(g){
          return '<div class="ct-g" style="background:' + g.color + '">' + g.code + ' · ' + esc(g.name) + '</div>'
            + bySite[g.code].map(function(l){
                return '<div class="ct-r"><b style="color:' + g.color + '">' + WinterRoutes.code(l) + '</b><span class="nk">' + (esc(nickOf(l)) || '—') + '</span><span>' + esc(l.address) + '</span></div>';
              }).join('');
        }).join('') + '</div>'
      + '<div class="foot"><span>Jeff White Group</span><span>Winter operations</span><span>Contents</span></div></section>';
  }
  // On the contents and every area page, in a box nobody can miss (Jake, 2026-12-22).
  var CREW_CALL = '<div class="call"><b>Your crew’s call</b><span>There is no set order. Start at any site, go where you want next, and split the sites up however works for your crew.</span></div>';

  function divider(g, stops){
    return '<section class="page divider" style="--g:' + g.color + '">'
      + '<div class="class">WINTER OPS // CREW EYES ONLY</div>'
      + '<div class="dv-body"><div class="dv-code">' + g.code + '</div><div class="dv-name">' + esc(g.name) + '</div>'
      + '<div class="dv-count">' + stops.length + ' site' + (stops.length === 1 ? '' : 's') + '</div>'
      + CREW_CALL
      + '<ol class="dv-list">' + stops.map(function(l){
          return '<li><b>' + WinterRoutes.code(l) + '</b><span>' + esc(l.address) + (l.client_name && l.client_name !== l.address ? ' <i>· ' + esc(l.client_name) + '</i>' : '') + '</span></li>';
        }).join('') + '</ol></div>'
      + '<div class="foot"><span>Jeff White Group</span><span>Winter operations</span><span>Group ' + g.code + '</span></div>'
      + '<div class="class">WINTER OPS // CREW EYES ONLY // DO NOT LEAVE ON DASH</div></section>';
  }

  // Where the map goes on a site page, in printed inches: the slot's width is fixed by
  // the page; its height moves a little with a long address, so this is a close guess
  // used only to pick how heavy the marks are drawn (the CSS does the real fitting).
  var SLOT_W = 5.24, SLOT_H = 8.5;

  // Every sheet reads upright, like the cover and the dividers (Jake, 2026-11-13). The
  // map takes the left of the page from header to footer; a photo that is wider than
  // tall is turned a quarter turn clockwise so its long side runs down the sheet, which
  // prints it about 70% bigger than the old across-the-middle slot. Services, key and
  // notes sit in a column beside it.
  function sitePage(l, g, photo, W, today, updated){
    var code = WinterRoutes.code(l);
    var marks = l.site_marks || [];
    var svc = servicesOf(l, W);
    var nick = nickOf(l);
    // With a site boundary drawn, the page shows only the box round it (fr, as shares of
    // the photo), so the site itself fills the map. No boundary: the whole photo.
    var fr = WinterSitePlan.frame(marks, photo ? photo.ar : 1);
    var shown = photo ? photo.ar * fr[2] / fr[3] : 1;           // the shown part's shape
    var turned = !!photo && shown > 1;
    var r = turned ? 1 / shown : shown;                         // the photo box's shape on the page
    // A turned photo's marks turn with it, point by point, so their codes still read
    // upright: the picture's top edge becomes the box's right edge.
    var placed = turned ? marks.map(function(m){ return Object.assign({}, m, {p: m.p.map(function(q){ return [1 - q[1], q[0]]; })}); }) : marks;
    // The marks are drawn by the site plan editor's own draw(), so the book and the
    // editor cannot disagree about what a mark looks like. size keeps them at one
    // printed weight whatever the box's width (1.1 on the old 7.3in-wide photo).
    // view is the shown part, measured on the picture as it lies on the page.
    var view = turned ? [1 - fr[1] - fr[3], fr[0], fr[3], fr[2]] : fr;
    var zones = photo && marks.length ? WinterSitePlan.svg(placed, turned ? 1 / photo.ar : photo.ar, {view: view, size: 8 / Math.min(SLOT_W, SLOT_H * r) * view[2]}).replace('<svg ', '<svg class="mk" ') : '';
    // The picture is sized and slid so the shown part exactly fills the box. Turned, it
    // is as wide as the box is tall (cqw and cqh here are the photo box's own).
    var pic = turned
      ? 'width:calc(100cqh / ' + fr[2] + ');height:calc(100cqw / ' + fr[3] + ');left:' + (fr[1] + fr[3] - .5) / fr[3] * 100 + '%;top:' + (.5 - fr[0]) / fr[2] * 100 + '%'
      : 'width:' + 100 / fr[2] + '%;height:' + 100 / fr[3] + '%;left:' + -fr[0] / fr[2] * 100 + '%;top:' + -fr[1] / fr[3] * 100 + '%';
    var used = WinterSitePlan.tally(marks), said = WinterSitePlan.notes(marks);
    var letters = function(cls, list){ return '<div class="' + cls + '">' + list.map(function(c){ return '<span>' + c + '</span>'; }).join('') + '</div>'; };
    // The page wears its area's colour (Jake, 2026-11-11), so a loose sheet says
    // which run it belongs to: a band down the edge, the site number, the area name.
    return '<section class="page site" style="--g:' + g.color + '">'
      + '<div class="class">WINTER OPS // CREW EYES ONLY // SEASON ' + season(today) + '</div>'
      + '<div class="shd"><div class="num"><small>SITE</small>' + code + '</div>'
      // Long multi-number addresses step the type down so they stay on two lines.
      + '<div class="sad"><b' + (l.address.length > 32 ? ' class="long"' : '') + '>' + esc(l.address) + '</b>'
      + '<span>' + esc((l.city || '').toUpperCase()) + ' · <span class="area">' + esc(g.name.toUpperCase()) + '</span>' + (nick ? ' · ' + esc(nick.toUpperCase()) : '') + '</span></div>'
      + '<div class="sfile"><b>FILE</b> JWG-W-' + code + '<br><b>UPDATED</b> ' + updated + '</div></div>'
      + '<div class="sbody"><div class="smap">' + (photo
          ? '<div class="grid">' + letters('gx', 'ABCDEF'.split('')) + letters('gy', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
            + '<div class="photo' + (turned ? ' turned' : '') + '" style="--r:' + r + '"><img src="' + photo.url + '" alt="" style="' + pic + '">' + zones + '<i class="brk"></i></div></div>'
          : '<div class="nophoto">No photo yet. Add one on Snow &amp; Ice under Site plan.</div>') + '</div>'
      + '<div class="side"><div><div class="h">Services</div><div class="sv">' + svc.map(function(s){
          return '<div class="' + (s.on ? 'yes' : 'no') + '"><span class="box">' + (s.on ? TICK : '') + '</span>' + esc(s.name.toUpperCase()) + '</div>';
        }).join('') + '</div></div>'
      + '<div><div class="h">Map key</div><div class="legend">'
      + used.map(function(u){ return '<div><i style="background:' + u.kind.color + ';border-color:' + u.kind.color + '"></i><span><b>' + esc(u.kind.name) + ' (' + u.kind.code + ').</b> ' + u.kind.key + ' ' + u.n + ' on this site.</span></div>'; }).join('')
      + (WinterSitePlan.toCheck(marks) ? '<div><i class="u"></i><span><b>Dashed, with ?</b> Not confirmed yet. Check it on site and tell the office.</span></div>' : '')
      + '<div><i class="x"></i><span><b>Never pile</b> on hydrants, doors, drains or neighbours\' lots.</span></div></div></div>'
      + '<div class="notes"><div class="h">Field notes</div>' + (l.notes ? '<p>' + esc(l.notes) + '</p>' : '')
      + said.map(function(n){ return '<p><b>' + n.code + '</b> ' + esc(n.text) + '</p>'; }).join('')
      + '<div class="lines">' + new Array(11).join('<i></i>') + '</div></div>'
      + (photo ? '<div class="credit">Imagery © Google</div>' : '') + '</div></div>'
      + '<div class="foot"><span>File JWG-W-' + code + '</span><span>Base: 92 Davidson St</span><span>Updated ' + updated + '</span></div></section>';
  }

  // The book opens as a preview; the bar on top prints it and never prints itself.
  function bookHtml(pages, label, n, test, nPicked){
    return '<!doctype html><html><head><meta charset="utf-8"><title>Winter book · ' + esc(label) + '</title>'
      + '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;600;700;800&family=Saira+Stencil+One&family=Bebas+Neue&family=IBM+Plex+Mono:wght@500;600&display=swap">'
      + '<style>' + BOOK_CSS + '</style></head><body>'
      + '<div class="bar"><b>Winter book · ' + esc(label) + '</b><span>' + (test ? 'The cover and one site page.' : nPicked ? nPicked + ' page' + (nPicked === 1 ? '' : 's') + ' to swap into the books.' : n + ' site page' + (n === 1 ? '' : 's') + ' plus the front pages and one for each area.')
      + ' Letter paper, Margins: None, Background graphics: on. For colour right to the edge of the paper, turn on Borderless in your printer settings.</span>'
      + '<button onclick="print()">Print</button>' + (test ? '' : '<button class="done" onclick="inBooks(this)">These are in the books now</button>') + '</div>'
      + pages + '</body></html>';
  }

  // Letter pages; 1cqw = 1% of the 8.5in page width.
  var BOOK_CSS = [
    '@page{size:letter;margin:0}',
    ':root{--deep:#012b1f;--forest:#00732e;--logo:#33a661;--mint:#a2d1a3;--wash:#eaf5ec;--pile:#ffd60a;--ink:#3d3200;--walk:#2f80ed;',
    '  --ui:"Archivo",system-ui,sans-serif;--stencil:"Saira Stencil One","Archivo",Impact,sans-serif;--condensed:"Bebas Neue",Impact,"Arial Narrow",sans-serif;--mono:"IBM Plex Mono",ui-monospace,Consolas,monospace}',
    '*{box-sizing:border-box;margin:0;padding:0}',
    'html,body{background:#d9dfdb}',
    'body{-webkit-print-color-adjust:exact;print-color-adjust:exact}',
    '.page{width:8.5in;height:11in;margin:24px auto;background:#fff;color:#14201a;container-type:inline-size;display:flex;flex-direction:column;overflow:hidden;font-family:var(--ui);font-size:1.75cqw;line-height:1.35;page-break-after:always;break-after:page;box-shadow:0 8px 30px rgba(0,0,0,.18)}',
    '.bar{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:16px;padding:12px 20px;background:var(--deep);color:#e6f2ea;font:14px var(--ui)}',
    '.bar span{flex:1;opacity:.8}',
    '.bar button{font:700 14px var(--ui);background:#22c55e;color:#012b1f;border:0;border-radius:8px;padding:9px 22px;cursor:pointer}',
    '.bar .done{background:#fff;white-space:nowrap}.bar .done:disabled{opacity:.75;cursor:default}',
    '@media print{html,body{background:#fff}.page{margin:0;box-shadow:none}.bar{display:none}}',
    // The safe zone (Jake, 2026-11-20: "WINTER OPS at the top was cut off"). A desk
    // printer cannot print the outer quarter inch of a sheet, and the first and last
    // strips sat inside it. Their colour still runs to the paper's edge, so a borderless
    // printer or a print shop gives a page that bleeds like a book's; their words now
    // sit .3in in, where every printer can reach. Sides were already .31in clear.
    '.page>.class:first-child{padding-top:.3in}',
    '.page>.class:last-child,.page>.foot:last-child{padding-bottom:.3in}',
    '.class{flex:none;background:var(--deep);color:#e6f2ea;font-family:var(--mono);font-weight:600;font-size:1.35cqw;letter-spacing:.32em;text-align:center;padding:.9cqw 2cqw;white-space:nowrap;overflow:hidden}',
    // ── site page (Jake, 2026-11-13): a compact header, then the map as big as the sheet
    // allows with services, key and notes in a column beside it ──
    '.shd{flex:none;display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:2.6cqw;align-items:center;padding:1.5cqw 3.6cqw 1.2cqw}',
    '.num{border:.39cqw solid var(--deep);color:var(--deep);font-family:var(--stencil);font-size:4.66cqw;line-height:1;padding:.52cqw 1.3cqw .26cqw;text-align:center;white-space:nowrap}',
    '.num small{display:block;font-family:var(--ui);font-weight:700;font-size:1.1cqw;letter-spacing:.24em;border-bottom:.26cqw solid var(--deep);padding-bottom:.32cqw;margin-bottom:.39cqw}',
    '.sad{min-width:0}.sad b{display:block;font-weight:800;font-size:3.24cqw;line-height:1.05;letter-spacing:-.01em;color:var(--deep);text-wrap:balance}.sad b.long{font-size:2.59cqw}',
    '.sad>span{display:block;margin-top:.58cqw;font-family:var(--mono);font-size:1.36cqw;letter-spacing:.05em;color:#26332c}',
    '.sfile{font-family:var(--mono);font-size:1.16cqw;letter-spacing:.12em;color:var(--deep);border:.23cqw solid var(--deep);padding:.58cqw 1.3cqw;line-height:1.55;white-space:nowrap}.sfile b{font-weight:600}',
    // a site page in its area's colour
    '.site{border-left:2.2cqw solid var(--g)}',
    '.site .num{background:var(--g);border-color:var(--g);color:#fff}.site .num small{border-bottom-color:rgba(255,255,255,.7)}',
    '.site .area{background:var(--g);color:#fff;font-weight:600;padding:.1cqw 1cqw;letter-spacing:.06em}',
    '.site .foot span:last-child{color:var(--g)}',
    '.sbody{flex:1;min-height:0;display:flex;gap:2.4cqw;padding-right:3.6cqw}',
    // The map's slot is a size container, so inside it cqw and cqh mean the SLOT and the
    // photo can take min(slot width, slot height x its shape). Lengths in there are in
    // inches (the page is always 8.5in wide) because cqw no longer means the page. If
    // the side column or the margins change, SLOT_W in sitePage changes with them.
    '.smap{flex:1;min-width:0;min-height:0;margin:.4cqw 0 .6cqw 3.6cqw;container-type:size;display:flex;justify-content:center;align-items:center}',
    '.grid{display:grid;grid-template-columns:.17in auto;grid-template-rows:.17in auto;gap:.05in}',
    '.gx,.gy{display:flex;justify-content:space-around;font-family:var(--mono);font-size:.095in;font-weight:600;color:var(--forest)}',
    '.gy{flex-direction:column;align-items:center}.gx{grid-column:2;grid-row:1}.gy{grid-column:1;grid-row:2}.grid .photo{grid-column:2;grid-row:2}',
    '.photo{position:relative;overflow:hidden;container-type:size;aspect-ratio:var(--r);width:min(100cqw - .3in,(100cqh - .3in)*var(--r));outline:.02in solid var(--deep);outline-offset:.04in}',
    // the picture's size and place come from sitePage (it may show only part of the photo)
    '.photo img{display:block;position:absolute;max-width:none}',
    // a wide photo lies on its side, placed by its middle
    '.photo.turned img{transform:translate(-50%,-50%) rotate(90deg)}',
    '.mk{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}',
    '.brk{position:absolute;inset:0;pointer-events:none;--l:.24in;--w:.04in;background:',
    '  linear-gradient(var(--logo),var(--logo)) 0 0/var(--l) var(--w) no-repeat,linear-gradient(var(--logo),var(--logo)) 0 0/var(--w) var(--l) no-repeat,',
    '  linear-gradient(var(--logo),var(--logo)) 100% 0/var(--l) var(--w) no-repeat,linear-gradient(var(--logo),var(--logo)) 100% 0/var(--w) var(--l) no-repeat,',
    '  linear-gradient(var(--logo),var(--logo)) 0 100%/var(--l) var(--w) no-repeat,linear-gradient(var(--logo),var(--logo)) 0 100%/var(--w) var(--l) no-repeat,',
    '  linear-gradient(var(--logo),var(--logo)) 100% 100%/var(--l) var(--w) no-repeat,linear-gradient(var(--logo),var(--logo)) 100% 100%/var(--w) var(--l) no-repeat}',
    '.nophoto{width:calc(100cqw - .3in);height:calc(100cqh - .3in);border:.03in dashed #b5bfba;display:grid;place-items:center;text-align:center;padding:.3in;color:#7d8984;font-size:.15in}',
    '.side{flex:none;width:23cqw;display:flex;flex-direction:column;gap:2.4cqw;padding:2.4cqw 0 1cqw;min-height:0}',
    '.h{font-family:var(--mono);font-weight:600;font-size:1.25cqw;letter-spacing:.24em;text-transform:uppercase;color:var(--forest);border-bottom:.2cqw solid var(--forest);padding-bottom:.4cqw;margin-bottom:.9cqw}',
    '.sv{display:grid;gap:.52cqw;font-family:var(--mono);font-weight:600;font-size:1.23cqw;letter-spacing:.03em}',
    '.sv div{display:flex;align-items:center;gap:.9cqw}.sv .box{width:2.07cqw;height:2.07cqw;flex:none;border:.26cqw solid var(--deep);display:grid;place-items:center}',
    '.sv .yes .box{background:var(--forest);border-color:var(--forest)}.sv .no{color:#8a958f}.sv .no .box{border-color:#b5bfba}',
    '.legend{display:grid;gap:.6cqw;font-size:1.42cqw}.legend div{display:flex;align-items:flex-start;gap:1cqw}',
    '.legend i{width:2.85cqw;height:1.75cqw;flex:none;margin-top:.1cqw;background:rgba(255,214,10,.55);border:.26cqw solid var(--pile);box-shadow:0 0 0 1px rgba(1,43,31,.55)}',
    '.legend i.u{background:rgba(255,214,10,.22);border-style:dashed;border-color:#d97706}',
    '.legend i.x{background:#fff;border:.3cqw solid #c53030;box-shadow:none;position:relative}',
    '.legend i.x::after{content:"";position:absolute;inset:0;background:linear-gradient(45deg,transparent 45%,#c53030 45% 55%,transparent 55%),linear-gradient(-45deg,transparent 45%,#c53030 45% 55%,transparent 55%)}',
    '.notes{flex:1;min-height:0;overflow:hidden}.notes p{margin-bottom:.65cqw;font-size:1.42cqw}.lines{display:grid;gap:2.6cqw;margin-top:1.9cqw}.lines i{display:block;border-bottom:1px solid #b9c4be}',
    '.credit{flex:none;font-size:1cqw;color:#7d8984}',
    '.foot{display:flex;justify-content:space-between;gap:2cqw;padding:1.1cqw 5.5cqw;border-top:.5cqw double var(--forest);color:var(--forest);font-family:var(--mono);font-size:1.15cqw;letter-spacing:.16em;text-transform:uppercase;font-weight:600}',
    // contents page: --u is one row's height
    '.ct-body{flex:1;min-height:0;padding:3cqw 6cqw 1cqw;font-size:calc(var(--u)*.72)}',
    '.ct-title{font-weight:800;font-size:4.6cqw;line-height:1.1;color:var(--deep)}.ct-body p{font-size:1.75cqw;margin:.6cqw 0 1cqw}',
    '.ct-r{display:grid;grid-template-columns:8cqw 30cqw minmax(0,1fr);gap:2cqw;align-items:center;height:var(--u);border-bottom:1px solid #d8e0db;white-space:nowrap}',
    '.ct-r b{font-family:var(--mono)}.ct-r .nk{font-weight:700}.ct-h{color:#56655d;border:0}.ct-h b{font-family:var(--ui);font-weight:400}',
    '.ct-g{height:calc(var(--u)*1.2);margin-top:calc(var(--u)*.4);display:flex;align-items:center;padding:0 1cqw;color:#fff;font-weight:700}',
    '.call{background:var(--pile);color:#14201a;border:.4cqw solid #14201a;padding:1.3cqw 2cqw;display:grid;grid-template-columns:auto minmax(0,1fr);gap:2.4cqw;align-items:center;font-size:1.9cqw;font-weight:600;line-height:1.3}',
    '.call b{font-family:var(--condensed);font-weight:400;font-size:4.4cqw;line-height:1;white-space:nowrap}.divider .call{margin:-1.6cqw 0 3cqw}.contents .call{margin-bottom:.8cqw}',
    // group divider page: the group's colour as a wide band, its sites listed under it
    '.divider .dv-body{flex:1;padding:5cqw 8cqw 2cqw;border-left:5cqw solid var(--g)}',
    '.dv-code{font-family:var(--stencil);font-size:18cqw;line-height:.9;color:var(--g)}',
    '.dv-name{font-weight:800;font-size:5cqw;color:var(--deep);margin-top:1cqw}',
    '.dv-count{font-family:var(--mono);font-size:1.5cqw;letter-spacing:.14em;text-transform:uppercase;color:var(--forest);margin:1.5cqw 0 4cqw}',
    '.dv-list{list-style:none;display:grid;gap:1.2cqw;font-size:2cqw}',
    '.dv-list li{display:grid;grid-template-columns:10cqw minmax(0,1fr);gap:2cqw;border-bottom:1px solid #d8e0db;padding-bottom:1cqw}',
    '.dv-list b{font-family:var(--mono);color:var(--g)}.dv-list i{color:#56655d;font-style:normal}',
    // cover page: black, two green bands slashed across, everything else centred; the group codes ringed in green
    '.cover{background:#0d0d0d;color:#f4f4f4;position:relative;padding:5.4cqw 6.6cqw 4.4cqw;align-items:center;text-align:center}',
    '.cv-band{position:absolute;left:-24.5cqw;top:30.6cqw;width:160cqw;height:18.4cqw;background:var(--logo);transform:rotate(-18deg);opacity:.95}',
    '.cv-band.thin{top:52.7cqw;height:2.7cqw;opacity:.7}.cv-band.line{top:24.5cqw;height:1.2cqw;background:#fff;opacity:.35}',
    '.cover>*:not(.cv-band){position:relative}',
    '.cv-head{display:flex;justify-content:space-between;width:100%;font-family:var(--mono);font-weight:600;font-size:1.3cqw;letter-spacing:.36em;color:#9a9a9a}',
    '.cv-badge{margin-top:6.6cqw;width:26cqw;height:26cqw;border-radius:50%;background:#fff;display:grid;place-items:center;box-shadow:0 0 0 .85cqw #0d0d0d,0 0 0 1.35cqw #fff}',
    '.cv-badge img{width:24.8cqw;height:24.8cqw;border-radius:50%}',
    '.cv-title{font-family:var(--condensed);font-size:20.6cqw;line-height:.86;color:#fff;letter-spacing:.01em;margin-top:5.4cqw}',
    '.cv-force{font-family:var(--condensed);font-size:5.6cqw;line-height:1;letter-spacing:.12em;color:var(--logo);margin-top:1.2cqw}',
    '.cv-promise{font-size:2cqw;font-weight:600;color:#fff;letter-spacing:.04em;margin-top:1cqw}',
    '.cv-sp{flex:1}',
    '.cv-groups{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1.5cqw 4.9cqw;width:100%;text-align:left}',
    '.cv-groups div{display:flex;align-items:center;gap:1.5cqw}',
    '.cv-groups b{width:5.1cqw;height:5.1cqw;flex:none;border-radius:50%;border:.37cqw solid var(--logo);display:grid;place-items:center;font-family:var(--condensed);font-size:2.45cqw;line-height:1;color:#fff}',
    '.cv-groups span{font-size:1.6cqw;font-weight:600;color:#f4f4f4}',
    '.cv-groups i{font-family:var(--mono);font-style:normal;font-weight:600;font-size:1.25cqw;letter-spacing:.1em;color:#9a9a9a;margin-left:auto}',
    '.cv-foot{display:flex;justify-content:space-between;width:100%;font-family:var(--mono);font-weight:600;font-size:1.15cqw;letter-spacing:.22em;color:#9a9a9a;margin-top:3.2cqw;border-top:.25cqw solid var(--logo);padding-top:1.5cqw}'
  ].join('\n');

  return {choose: choose, print: print, printPicked: printPicked, history: history, tookOut: tookOut};
})();

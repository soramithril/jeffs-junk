/* Small touches on the office screens and the quote visit form (quotes.html) (Jake, mockups
   approved 2027-01-01). Each one shows
   where something went or what just happened:
     words(btn, text)        a button's words change: letters both words share slide over,
                             the rest fade. Save Job, Saving, Saved (_setSaveJobLock)
     fly(from, to, text)     a label curves from one thing to another: the bin number to
                             its customer (app-bin-board.js). Resolves when it lands
     land(face, spots)       a driver's initials land on each stop they were just given
                             (toggleAssignCrew)
     stretch(seg, from, to)  the coloured part of a switch stretches as it slides
                             (app-maybe.js, app-timeclock.js)
     glow(host, on)          green light round the edges of host while it waits; the whole
                             screen when host is the body (quotes.html, aiJobSearch)
     regroup(list)           things that changed piles fly there, the rest slide over
                             (quotes.html, app-quote-followup.js)
   As on the Dashboard, Reduce Motion is obeyed on touch screens only, so a PC with Windows
   animations off (Jake's) still sees them. */
window.JJTouches = (function(){
  var STILL = matchMedia('(prefers-reduced-motion: reduce) and (pointer: coarse)').matches;
  var EASE = 'cubic-bezier(.2,.8,.2,1)';

  // By the clock, not the animation's own end, which a tab in the background never reaches.
  function after(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }

  // Where each letter stands, from the middle of the button: the words are centred, so that
  // holds while the button changes width.
  function letters(btn){
    var mid = btn.getBoundingClientRect(), list = [], w = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT), t, r = document.createRange();
    mid = mid.left + mid.width / 2;
    while((t = w.nextNode())){
      if(t.parentNode.className === 'gone') continue;
      var at = 0;
      Array.from(t.data).forEach(function(c){ r.setStart(t, at); r.setEnd(t, at += c.length); var b = r.getBoundingClientRect(); list.push({c:c, x:b.left - mid, top:b.top}); });
    }
    return list;
  }
  function words(btn, text){
    if(btn.textContent === text) return;
    var wide = btn.offsetWidth;
    if(STILL || !wide){ btn.textContent = text; return; }
    var old = letters(btn), from = 0, run = btn._words = {};
    btn.classList.add('tch-words');
    btn.setAttribute('aria-label', text);
    btn.textContent = '';
    Array.from(text).forEach(function(c){ var s = document.createElement('span'); s.textContent = c; btn.appendChild(s); });
    var box = btn.getBoundingClientRect(), now = letters(btn), spans = [].slice.call(btn.children), o = {duration:380, easing:EASE, fill:'backwards'};
    now.forEach(function(n, i){
      var k = -1;
      for(var j = from; j < Math.min(old.length, from + 3); j++) if(old[j].c === n.c){ k = j; break; }
      if(k < 0){ spans[i].animate([{opacity:0, transform:'translateY(12px)'}, {opacity:1, transform:'none'}], Object.assign({delay:60}, o)); return; }
      old[k].kept = true; from = k + 1;
      spans[i].animate([{transform:'translateX(' + (old[k].x - n.x) + 'px)'}, {transform:'none'}], o);
    });
    old.forEach(function(l){
      if(l.kept || l.c === ' ') return;
      var g = document.createElement('span');
      g.className = 'gone'; g.textContent = l.c; g.setAttribute('aria-hidden', 'true');
      g.style.left = 'calc(50% + ' + l.x + 'px)'; g.style.top = (l.top - box.top - btn.clientTop) + 'px';
      btn.appendChild(g);
      g.animate([{opacity:1, transform:'none'}, {opacity:0, transform:'translateY(-12px)'}], {duration:200, easing:EASE, fill:'both'});
    });
    btn.animate([{width:wide + 'px'}, {width:box.width + 'px'}], {duration:380, easing:EASE});
    // Plain words again once it has settled, unless they have changed since.
    setTimeout(function(){
      if(btn._words !== run) return;
      btn.classList.remove('tch-words');
      btn.removeAttribute('aria-label');
      if(btn.children.length) btn.textContent = text;
    }, 480);
  }

  function fly(from, to, text){
    if(STILL) return Promise.resolve();
    var a = from.getBoundingClientRect(), b = to.getBoundingClientRect(), el = document.createElement('div'), f = [];
    el.className = 'tch-fly';
    el.textContent = text;
    el.style.minWidth = a.width + 'px'; el.style.minHeight = a.height + 'px';
    document.body.appendChild(el);
    var x1 = a.left, y1 = a.top, x2 = b.left + b.width / 2 - el.offsetWidth / 2, y2 = b.top + b.height / 2 - el.offsetHeight / 2;
    var cx = (x1 + x2) / 2, cy = Math.min(y1, y2) - 120 - Math.abs(x2 - x1) * .12;
    for(var i = 0; i <= 24; i++){
      var t = i / 24, u = 1 - t, up = Math.sin(Math.PI * t);
      f.push({transform:'translate(' + (u*u*x1 + 2*u*t*cx + t*t*x2) + 'px,' + (u*u*y1 + 2*u*t*cy + t*t*y2) + 'px) rotate(' + (-9 * up) + 'deg) scale(' + (1 + .3 * up - .3 * t) + ')'});
    }
    el.animate(f, {duration:620, easing:'cubic-bezier(.45,.05,.4,1)', fill:'both'});
    return after(620).then(function(){ el.remove(); });
  }

  // A driver's initials (face) curve onto the right end of each spot, one after the other, and
  // stay a moment. Resolves when they can go.
  function land(face, spots){
    if(STILL) return Promise.resolve();
    var a = face.getBoundingClientRect(), gap = Math.min(90, 450 / spots.length);
    var faces = spots.map(function(s, n){
      var b = s.getBoundingClientRect(), el = face.cloneNode(true), f = [];
      el.classList.add('tch-land');
      el.style.width = a.width + 'px'; el.style.height = a.height + 'px';
      document.body.appendChild(el);
      var x1 = a.left, y1 = a.top, x2 = b.right - a.width - 8, y2 = b.top + b.height / 2 - a.height / 2, cx = (x1 + x2) / 2, cy = Math.min(y1, y2) - 70;
      for(var i = 0; i <= 24; i++){
        var t = i / 24, u = 1 - t;
        f.push({transform:'translate(' + (u*u*x1 + 2*u*t*cx + t*t*x2) + 'px,' + (u*u*y1 + 2*u*t*cy + t*t*y2) + 'px) scale(' + (1 + .3 * Math.sin(Math.PI * t)) + ')'});
      }
      el.animate(f, {duration:520, delay:n * gap, easing:'cubic-bezier(.45,.05,.4,1)', fill:'both'});
      return el;
    });
    return after(520 + gap * (spots.length - 1) + 350).then(function(){ faces.forEach(function(el){ el.remove(); }); });
  }

  function stretch(seg, from, to){
    if(STILL || from === to || !to.offsetWidth) return;
    var old = seg.querySelector('.tch-thumb');
    if(old){ old.remove(); seg.classList.remove('tch-sliding'); }
    var look = getComputedStyle(to), th = document.createElement('i');
    th.className = 'tch-thumb';
    ['backgroundColor', 'boxShadow', 'borderRadius'].forEach(function(k){ th.style[k] = look[k]; });
    seg.classList.add('tch-sliding');
    th.style.left = to.offsetLeft + 'px'; th.style.top = to.offsetTop + 'px';
    th.style.width = to.offsetWidth + 'px'; th.style.height = to.offsetHeight + 'px';
    var d = from.offsetLeft - to.offsetLeft;
    seg.appendChild(th);
    th.animate([{transform:'translateX(' + d + 'px)'}, {transform:'translateX(' + d / 2 + 'px) scale(1.3,.8)', offset:.35}, {transform:'scale(.95,1.06)', offset:.68}, {transform:'scale(1.02,.98)', offset:.85}, {transform:'none'}], {duration:520, easing:'ease-out'});
    after(520).then(function(){ if(!th.isConnected) return; th.remove(); seg.classList.remove('tch-sliding'); });
  }

  function glow(host, on){
    var g = host.querySelector(':scope > .tch-glow');
    if(!g){
      if(!on || STILL) return;
      g = document.createElement('div');
      g.className = 'tch-glow';
      g.setAttribute('aria-hidden', 'true');
      g.innerHTML = '<i></i>';
      host.appendChild(g);
      void g.offsetWidth;            // drawn dark first, so it fades in
    }
    g.classList.toggle('on', on);
  }

  // After a redraw. list: {el, was: the box it came from, moved: it went to another pile}
  function regroup(list){
    if(STILL) return;
    var n = 0, gap = Math.min(80, 400 / list.filter(function(p){ return p.moved; }).length);
    list.forEach(function(p){
      var r = p.el.getBoundingClientRect(), f = [];
      var dx = p.was.left + p.was.width / 2 - r.left - r.width / 2, dy = p.was.top + p.was.height / 2 - r.top - r.height / 2;
      if(!dx && !dy) return;
      if(!p.moved){ p.el.animate([{transform:'translate(' + dx + 'px,' + dy + 'px)'}, {transform:'none'}], {duration:420, easing:EASE}); return; }
      for(var i = 0; i <= 20; i++){
        var t = i / 20, up = Math.sin(Math.PI * t);
        f.push({zIndex:5, transform:'translate(' + (dx * (1 - t) + 50 * up) + 'px,' + (dy * (1 - t) - 46 * up) + 'px) rotate(' + 6 * up + 'deg) scale(' + (1 + .16 * up) + ')'});
      }
      p.el.animate(f, {duration:620, delay:n++ * gap, easing:'cubic-bezier(.45,.05,.4,1)', fill:'backwards'});
    });
  }

  return {words:words, fly:fly, land:land, stretch:stretch, glow:glow, regroup:regroup};
})();

/* Dragging a quote photo into its pile on the phone (Jake, 2026-12-30). Used by quotes.html
   (the visit) and jeff.html (Photos tab). Hold a photo for a moment and it lifts; three big
   boxes come up at the bottom, and letting go over one calls onDrop(photo element, kind,
   the box on the screen where it was let go).
   A quick swipe still scrolls the page and a quick tap still picks the photo. */
(function(){
  'use strict';
  var HOLD_MS = 280, SLOP = 10;
  var KINDS = [['junk', 'Junk', '#15803d'], ['fb', 'Furniture Bank', '#6d28d9'], ['both', 'Both', '#c2410c']];

  function attach(root, selector, onDrop){
    root.addEventListener('contextmenu', function(e){ if(e.target.closest(selector)) e.preventDefault(); });
    root.addEventListener('touchstart', function(e){
      var el = e.target.closest(selector);
      if(!el || e.touches.length !== 1) return;
      hold(el, e.touches[0], onDrop);
    }, {passive: true});
  }

  // Listeners sit on the photo itself: a touch keeps going to the element it started on,
  // even when the page redraws under it.
  function hold(el, start, onDrop){
    var ghost = null, bar = null, over = null;
    var timer = setTimeout(lift, HOLD_MS);
    function lift(){
      var r = el.getBoundingClientRect(), s = Math.min(r.width, 110);
      ghost = document.createElement('div');
      ghost.style.cssText = 'position:fixed;left:0;top:0;z-index:100001;width:' + s + 'px;height:' + s + 'px;border-radius:14px;pointer-events:none;box-shadow:0 14px 30px rgba(0,0,0,.4);background:center/cover no-repeat;opacity:.95';
      ghost.style.backgroundImage = getComputedStyle(el).backgroundImage;
      bar = document.createElement('div');
      bar.className = 'pdrag-bar';
      bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:100000;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;padding:12px 12px calc(env(safe-area-inset-bottom,0px) + 14px);background:rgba(15,25,20,.88)';
      bar.innerHTML = KINDS.map(function(k){
        return '<div data-kind="' + k[0] + '" style="display:flex;align-items:center;justify-content:center;text-align:center;min-height:120px;border-radius:18px;border:3px dashed rgba(255,255,255,.75);background:' + k[2] + ';color:#fff;font-size:17px;font-weight:800;line-height:1.15;padding:6px">' + k[1] + '</div>';
      }).join('');
      document.body.appendChild(bar); document.body.appendChild(ghost);
      el.style.opacity = '.35';
      if(navigator.vibrate) navigator.vibrate(15);
      place(start.clientX, start.clientY);
    }
    function place(x, y){
      ghost.style.transform = 'translate(' + (x - ghost.offsetWidth / 2) + 'px,' + (y - ghost.offsetHeight * 0.75) + 'px) rotate(-3deg)';
      over = null;
      [].forEach.call(bar.children, function(b){
        var r = b.getBoundingClientRect(), hit = x >= r.left && x <= r.right && y >= r.top;
        b.style.borderStyle = hit ? 'solid' : 'dashed';
        b.style.borderColor = hit ? '#fff' : 'rgba(255,255,255,.75)';
        b.style.transform = hit ? 'scale(1.05)' : '';
        if(hit) over = b.getAttribute('data-kind');
      });
    }
    function move(e){
      var t = e.touches[0];
      // A lifted photo is not a pull-to-refresh (phone-motion.js listens on the scroller).
      if(ghost){ e.preventDefault(); e.stopPropagation(); place(t.clientX, t.clientY); return; }
      if(Math.abs(t.clientX - start.clientX) > SLOP || Math.abs(t.clientY - start.clientY) > SLOP) stop();   // scrolling
    }
    function end(e){
      var lifted = !!ghost, kind = over, at = lifted && ghost.getBoundingClientRect();
      stop();
      if(!lifted) return;
      e.preventDefault();   // no tap after a drag
      if(kind) onDrop(el, kind, at);
    }
    function stop(){
      clearTimeout(timer);
      if(ghost){ ghost.remove(); bar.remove(); ghost = null; el.style.opacity = ''; }
      el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', stop);
    }
    el.addEventListener('touchmove', move, {passive: false});
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', stop);
  }

  window.PhotoDrag = { attach: attach };
})();

// ── ONE QUESTION, BIG BUTTONS (Jake, 2026-12-31) ─────────────────────────────
// The small pop-up behind "Did you press Send?", "Is this from the quote?" and "Who drove
// the Hino 2016?". A little guy, one question, and buttons that say what they do.
//   var v = await jjAsk({guy:'bin', title:'...', html:'...', buttons:[{t:'Yes', v:'yes', cls:'go'}]});
// A button can carry html (a face) before its words and a sub line under them; wide:true makes
// room for a comparison. Resolves to the button's v, or null when it was closed without an answer. html is trusted
// markup: escape anything that came from a person before passing it in.
var _askDone = null;

function _askSettle(v){
  var done = _askDone;
  _askDone = null;
  if(done) done(v);
}
function askPick(v){
  _askSettle(v);
  closeM('ask-modal');
}
function jjAsk(o){
  _askSettle(null);   // a second question replaces the first
  var m = document.getElementById('ask-modal');
  if(!m){
    m = document.createElement('div');
    m.id = 'ask-modal';
    m.className = 'modal-overlay';
    m.onclick = function(e){ if(e.target === m) closeM('ask-modal'); };
    document.body.appendChild(m);
    // Escape and Back close pop-ups by taking the class off, so that counts as "no answer".
    new MutationObserver(function(){ if(!m.classList.contains('open')) _askSettle(null); })
      .observe(m, {attributes:true, attributeFilter:['class']});
  }
  m.innerHTML = '<div class="modal ask-card' + (o.wide ? ' wide' : '') + '" role="dialog" aria-labelledby="ask-title">'
    + '<button type="button" class="modal-close" aria-label="Close" onclick="closeM(\'ask-modal\')">&#x2715;</button>'
    + '<div class="ask-head">' + mascotHTML(o.guy, 92) + '<h2 id="ask-title">' + escHtml(o.title) + '</h2></div>'
    + '<div class="ask-body">' + (o.html || '') + '</div><div class="ask-btns"></div></div>';
  var row = m.querySelector('.ask-btns');
  o.buttons.forEach(function(b){
    var el = document.createElement('button');
    el.type = 'button';
    el.className = b.cls || '';
    el.innerHTML = (b.html || '') + '<span>' + escHtml(b.t) + (b.sub ? '<small>' + escHtml(b.sub) + '</small>' : '') + '</span>';
    el.onclick = function(){ askPick(b.v); };
    row.appendChild(el);
  });
  return new Promise(function(resolve){
    _askDone = resolve;
    m.classList.add('open');
  });
}
// Runs fn once the person is back from the mail program. It takes a moment to jump in front of
// the dashboard; if it opened without taking focus, fn runs straight away.
function jjOnReturn(fn){
  setTimeout(function(){
    if(!document.hidden && document.hasFocus()){ fn(); return; }
    function back(){
      if(document.hidden || !document.hasFocus()) return;
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
      setTimeout(fn, 250);
    }
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
  }, 1200);
}

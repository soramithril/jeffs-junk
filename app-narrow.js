/* A computer window shrunk to phone size opens the phone app (Jake, 2026-12-28: "we are
   using that new phone layout"). Widening it again comes back here; that half is in
   jeff.html. Phones are not touched: they pick their page at sign-in (app.js).
     sessionStorage jjShrunk  this window is in the phone app because it was shrunk
     sessionStorage jjFull    "Full dashboard" was tapped there: stay here until widened
   It only leaves from the Dashboard itself, with no pop-up open and nothing typed in the
   search box, so shrinking the window never loses work. */
(function(){
  if (window.JJPhoneMode) return;   // the phone app is using this page's booking form
  var NARROW = matchMedia('(pointer: fine) and (max-width: 900px)');
  var search = document.getElementById('global-search-input');
  var timer = 0;

  function idle(){
    return document.body.classList.contains('signed-in')
      && document.getElementById('view-dashboard').classList.contains('active')
      && !document.querySelector('.modal-overlay.open')
      && !search.value;
  }
  function look(){
    if (sessionStorage.getItem('jjFull') || !idle()) return;
    clearInterval(timer);
    sessionStorage.setItem('jjShrunk', '1');
    location.replace('jeff.html');
  }
  function apply(){
    clearInterval(timer);
    if (NARROW.matches) timer = setInterval(look, 500);
    else sessionStorage.removeItem('jjFull');
  }
  NARROW.addEventListener('change', apply);
  apply();
})();

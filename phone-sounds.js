// phone-sounds.js — little sounds for the phone app's wins (Jake, 2026-12-17).
// Only ever right after someone taps something that worked: a door logged, a price sent,
// a quote visit sent, a photo saved. Never on anything that happens by itself
// (see the "sound as reward" rule). Made with the phone's own sound chip, so there are
// no files to load. One switch, kept on this phone: JJSound.toggle().
(function(){
  var KEY = 'jjSounds';
  var ctx = null;
  function on(){ try { return localStorage.getItem(KEY) !== 'off'; } catch(e){ return true; } }
  function audio(){
    if(!ctx){
      var C = window.AudioContext || window.webkitAudioContext;
      if(!C) throw new Error('This phone has no Web Audio');
      ctx = new C();
    }
    if(ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  // One soft bell note: freq Hz, starting `at` seconds from now, for `len` seconds.
  function note(freq, at, len, vol, type){
    var a = audio(), t = a.currentTime + at;
    var o = a.createOscillator(), g = a.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.18, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g); g.connect(a.destination);
    o.start(t); o.stop(t + len + 0.05);
  }
  var SOUNDS = {
    // A door logged: two quick plucks, up.
    log: function(){ note(659, 0, .18, .16, 'triangle'); note(880, .09, .28, .16, 'triangle'); },
    // A door that booked a bin: the till, then a bright chord.
    booked: function(){ note(1318, 0, .09, .14, 'square'); note(1760, .07, .14, .12, 'square');
      [523, 659, 784, 1047].forEach(function(f, i){ note(f, .2 + i*.07, .7, .13); }); },
    // Your price sent: a coin.
    price: function(){ note(988, 0, .1, .15, 'square'); note(1319, .08, .4, .14); },
    // A quote visit sent: a rising four-note chime.
    quote: function(){ [523, 659, 784, 1047].forEach(function(f, i){ note(f, i*.09, .55, .15); }); note(1568, .36, .8, .07); },
    // A photo saved, or the price picked for the office: one soft pop.
    pop: function(){ note(740, 0, .12, .14, 'triangle'); note(1109, .05, .16, .08); }
  };
  function play(name){
    var s = SOUNDS[name];
    if(!s) throw new Error('No sound called ' + name);
    if(!on()) return;
    try { s(); } catch(e){ console.error('sound:', e); }
  }
  function toggle(){
    var now = !on();
    try { localStorage.setItem(KEY, now ? 'on' : 'off'); } catch(e){}
    if(now) play('pop');
    return now;
  }
  window.JJSound = { play:play, on:on, toggle:toggle };
})();

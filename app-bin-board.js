/* The bin board (Jake, mockups approved 2026-12-31): pick a bin by its number.
   Three ways in, one pop-up (#assign-bin-modal):
     assign(job)  from a job or a list: openAssignBinPicker in app.js
     home(id)     the Assign button on the Dashboard: pick one and the next customer who
                  still needs a bin that day comes straight up, then back to the Dashboard
     form()       the booking form's green card (app-job-look.js)
   Which bins are free is binClashForWindow's answer, and the saving is doAssignBin /
   _confirmReassignBinFromJob / selectBinFromPicker, all in app.js. Nothing is saved here.
   Phone mode keeps its own plain list. */
window.JJBinBoard = (function(){
  var modal = document.getElementById('assign-bin-modal'), body = document.getElementById('assign-bin-body');
  if(!modal || !body) throw new Error('app-bin-board.js: #assign-bin-modal is missing');
  var cur = null;                 // what the open board is for, see forJob() and form()
  var run = null;                 // from the Dashboard: {list:[{id, num}], i, busy, saved}
  var flt = 'all', qry = '';

  function bin(bid){ return binItems.find(function(b){ return b.bid === bid; }); }
  function job(id){ return jobs.find(function(j){ return j.id === id; }); }
  function day(s){ return new Date(s + 'T12:00:00').toLocaleDateString('en-CA', {weekday:'short', month:'short', day:'numeric'}); }
  function street(j){ return [(j.address || '').split(',')[0], j.city].filter(Boolean).join(', '); }

  // Free or not over the dates of this rental. With no drop-off date there is nothing to
  // judge, so where the bin is right now is the only honest answer.
  function clash(b){
    return cur.drop ? binClashForWindow(b.bid, cur.drop, cur.pick, cur.except)
                    : (b.status === 'out' ? binCurrentJob(b.bid) : null);
  }
  function fleet(){
    return binItems.filter(function(b){ return binInService(b) && (!cur.size || b.size === cur.size); }).map(function(b){
      var held = clash(b);
      return {b:b, held:held, then:!held && b.status === 'out', low:_binIsLow(b), blk:b.color === 'black', note:b.damage === 'damage' || !!b.notes};
    }).sort(function(a, z){ return (a.b.num || '').localeCompare(z.b.num || '', undefined, {numeric:true, sensitivity:'base'}); });
  }
  function idle(b){
    if(!binLastReturn[b.bid]) return '';
    var n = binIdleDays(b);
    return n + (n === 1 ? ' day' : ' days');
  }
  function backWord(){ return !cur.drop ? 'Out now' : cur.drop <= todayStr() ? 'Back today' : 'Back by then'; }

  // ── the bin with its number on the side ──
  function photoHtml(){ return '<div class="bigbin"><div><img alt=""><div class="num"><span></span></div></div></div>'; }
  function paint(box, size, color, text){
    var y = parseInt(size, 10), img = box.querySelector('img'), num = box.querySelector('.num'), t = num.firstChild;
    var src = 'assets/bins/blank-' + y + '-' + (color === 'black' ? 'black' : 'green') + '.webp';
    if(img.getAttribute('src') !== src) img.src = src;
    if(box.className !== 'bigbin y' + y) box.className = 'bigbin y' + y;
    if(t.textContent === text) return;
    t.textContent = text;
    t.style.fontSize = '';
    var room = num.clientWidth * .96;
    if(t.offsetWidth > room) t.style.fontSize = Math.floor(196 * room / t.offsetWidth) + 'px';
    num.classList.remove('hit'); void num.offsetWidth; num.classList.add('hit');
  }

  // ── drawing the board ──
  var TABS = [['all','All'], ['free','Free'], ['held','Held by another job'], ['green','Green','#1fa04e'], ['black','Black','#1b1f1d'], ['reg','Regular'], ['low','Low-Wide']];
  function passes(x, f){
    return f === 'all' || (f === 'free' ? !x.held : f === 'held' ? !!x.held : f === 'green' ? !x.blk : f === 'black' ? x.blk : f === 'low' ? x.low : !x.low);
  }
  function keyHtml(x){
    var n = x.b.num, cut = n.indexOf('-') + 1, on = x.b.bid === cur.on;
    return '<button type="button" class="kk' + (x.blk ? ' blk' : '') + (x.held ? ' held' : x.then ? ' then' : '') + (x.note ? ' note' : '') + (on ? ' on' : '')
      + '" data-bid="' + escHtml(x.b.bid) + '" aria-label="Bin ' + escHtml(n) + '"><b><small>' + escHtml(n.slice(0, cut)) + '</small>' + escHtml(n.slice(cut)) + '</b><i>'
      + (on ? 'Picked' : x.held ? 'Held' : x.then ? backWord() : idle(x.b) || 'In the yard') + '</i></button>';
  }
  function keysHtml(all){
    var L = all.filter(function(x){ return passes(x, flt) && x.b.num.toLowerCase().indexOf(qry.toLowerCase()) > -1; }), html = '';
    var sizes = L.map(function(x){ return x.b.size; }).filter(function(s, i, a){ return a.indexOf(s) === i; }).sort(function(a, z){ return parseInt(a) - parseInt(z); });
    sizes.forEach(function(s){ [false, true].forEach(function(low){
      var g = L.filter(function(x){ return x.b.size === s && x.low === low; });
      if(!g.length) return;
      var free = g.filter(function(x){ return !x.held; }), held = g.filter(function(x){ return x.held; });
      html += '<div class="bf-g">' + (cur.size ? '' : escHtml(s) + ' ') + (low ? 'Low-Wide' : 'Regular') + ' <span>' + g.length + (g.length === 1 ? ' bin, ' : ' bins, ') + free.length + ' free</span></div>'
        + '<div class="key">' + free.concat(held).map(keyHtml).join('') + '</div>';
    }); });
    return html || '<div class="bf-none">No bin matches. Clear the search or press All.</div>';
  }
  function tabsHtml(all){
    return '<div class="bf">' + TABS.map(function(f){
      var n = all.filter(function(x){ return passes(x, f[0]); }).length;
      if(!n && f[0] !== 'free') return '';
      if(f[0] === 'reg' && n === all.length) return '';      // a 20 yard has no Low-Wide, so there is nothing to choose
      return '<button type="button" data-f="' + f[0] + '"' + (f[0] === flt ? ' class="on"' : '') + '>' + (f[2] ? '<u style="background:' + f[2] + '"></u>' : '') + f[1] + ' <em>' + n + '</em></button>';
    }).join('') + '<input type="text" placeholder="Search bin #" aria-label="Search bin number">'
      + (all.some(function(x){ return x.note; }) ? '<span class="lg">Has a note</span>' : '') + '</div>';
  }
  function queueHtml(){
    if(!run) return '';
    var left = run.list.filter(function(x){ return !x.num; }).length, today = run.date === todayStr();
    return '<div class="que"><span>' + (left > 1 ? (today ? 'Today\u2019s bins' : 'Bins for ' + day(run.date)) + ', ' + left + ' to go' : 'Last one for ' + (today ? 'today' : day(run.date))) + '</span><div>'
      + run.list.map(function(x, i){
        return '<button type="button" data-q="' + i + '"' + (x.num ? ' disabled class="ok"' : i === run.i ? ' class="cur" aria-current="true"' : '') + '>'
          + (x.num ? '\u2713 ' : '') + escHtml(job(x.id).name) + (x.num ? ' <b>' + escHtml(x.num) + '</b>' : '') + '</button>';
      }).join('') + '</div></div>';
  }
  function redrawKeys(){ body.querySelector('.bf-out').innerHTML = keysHtml(fleet()); }
  function draw(){
    var all = fleet();
    body.innerHTML = '<div class="yd"><div class="yd-l"><h2>' + escHtml(cur.title) + '</h2><p>' + cur.who + '</p>' + photoHtml()
      + '<div class="yd-now" aria-live="polite"><b></b><span></span></div></div><div class="yd-r">' + queueHtml() + tabsHtml(all) + '<div class="bf-out">' + keysHtml(all) + '</div></div></div>'
      + '<button type="button" class="bb-x" aria-label="Close">\u2715</button>';
    look(cur.on);
  }
  // The left side says what the number being pointed at is.
  function look(bid){
    var box = body.querySelector('.bigbin'), b = bid && bin(bid), head = body.querySelector('.yd-now b'), line = body.querySelector('.yd-now span');
    if(!b){
      paint(box, cur.size || '14 yard', 'green', (cur.size || 'Pick one').toUpperCase());
      head.textContent = 'Point at a number'; line.className = '';
      line.textContent = 'The bin shows up here. Click to ' + (cur.form ? 'pick it.' : 'assign it.');
      return;
    }
    var mine = b.bid === cur.on, held = !mine && clash(b), then = !mine && !held && b.status === 'out', days = idle(b);
    paint(box, b.size, b.color, b.num);
    head.textContent = 'Bin ' + b.num;
    line.className = held ? 'r' : then ? 'w' : '';
    line.textContent = (held ? held.name + ' has it' + (held.binPickup ? ' until ' + day(held.binPickup) : '') + '. Click to move it here.'
        : (b.color === 'black' ? 'Black' : 'Green') + (mine ? ', picked for this job.' : then ? ', out now. ' + (cur.drop ? backWord() + '.' : '') : ', in the yard' + (days ? ' ' + days : '') + '.'))
      + (b.damage === 'damage' ? ' Damaged.' : '') + (b.notes ? ' ' + b.notes : '');
  }

  function open(c){
    cur = c; flt = 'all'; qry = '';
    draw();
    modal.classList.add('bb', 'open');
    if(!Object.keys(binLastReturn).length) loadBinReturns().then(function(){ if(modal.classList.contains('open')) redrawKeys(); });
  }
  function forJob(j, choose){
    var line = [j.binDropoff ? 'Drops off ' + (j.binDropoff === todayStr() ? 'today' : day(j.binDropoff)) + (j.binDropoffTime ? ', ' + ft(j.binDropoffTime) : '') : 'No drop-off date yet'];
    if(j.binPickup) line.push('Comes back ' + day(j.binPickup));
    return {size:j.binSize, drop:j.binDropoff, pick:j.binPickup, except:j.id, on:j.binBid, title:'Pick a ' + (j.binSize ? j.binSize + ' ' : '') + 'bin',
      who:'<b>' + escHtml(j.name) + '</b><br>' + escHtml(street(j)) + '<br>' + line.map(escHtml).join('<br>'), choose:choose};
  }

  function assign(j){
    run = null;
    open(forJob(j, function(x){
      if(x.held) _confirmReassignBinFromJob(x.b.bid, j.id); else doAssignBin(j.id, x.b.bid);
    }));
  }

  // ── from the Dashboard: one after the other ──
  async function home(id){
    var date = dashSelectedDate();
    // Fresh from the database: a bin somebody else just picked must not be picked over.
    var r = await db.from('jobs').select('*').eq('service', 'Bin Rental').neq('status', 'Cancelled')
      .or('bin_dropoff.eq.' + date + ',and(bin_dropoff.is.null,date.eq.' + date + '),job_id.eq.' + id);
    if(r.error){ toast('Could not load the bins: ' + r.error.message, 'error'); return; }
    var fresh = r.data.map(dbToJob);
    fresh.forEach(function(j){ var i = jobs.findIndex(function(x){ return x.id === j.id; }); if(i < 0) jobs.push(j); else jobs[i] = j; });
    var me = fresh.find(function(j){ return j.id === id; });
    if(!me){ toast('That job was cancelled.', 'warn'); refresh(); return; }
    if(me.binBid){ toast(me.name + ' already has a bin.', 'warn'); refresh(); return; }
    var need = fresh.filter(function(j){
      return !j.binBid && !j.binLiveLoad && j.status !== 'Maybe' && (j.binDropoff || j.binPickup !== date);   // the same rows the Dashboard shows an Assign button on
    }).sort(function(a, z){ return (a.binDropoffTime || '99').localeCompare(z.binDropoffTime || '99'); });
    run = {date:date, list:need.map(function(j){ return {id:j.id, num:''}; }), i:need.indexOf(me), busy:false, saved:false};
    if(run.i < 0) throw new Error('JJBinBoard.home: job ' + id + ' does not need a bin on ' + date);
    step();
  }
  function step(){
    var id = run.list[run.i].id;
    open(forJob(job(id), function(x){
      if(run.busy) return;
      if(x.held){ _confirmReassignBinFromJob(x.b.bid, id); return; }
      run.busy = true;
      doAssignBin(id, x.b.bid, true).then(function(r){ done(id, r.error ? null : x.b.bid); });
    }));
  }
  // The pick is in the database. Or it failed: patchJob has said so, and the customer stays up.
  function done(id, bid){
    if(!run){ refresh(); return; }         // closed while it was saving
    if(!bid){ run.busy = false; step(); return; }
    // From its own button, or from the big bin when a search has hidden that button since.
    var from = body.querySelector('.kk[data-bid="' + CSS.escape(bid) + '"]') || body.querySelector('.bigbin .num');
    var flown = JJTouches.fly(from, body.querySelector('.que .cur'), bin(bid).num);
    run.list[run.i].num = bin(bid).num;
    run.saved = run.busy = true;
    cur.on = bid;
    redrawKeys();
    look(bid);
    body.querySelector('.yd-now span').textContent = 'Assigned to ' + job(id).name + '.';
    var mine = run;
    // The number lands on the customer, who gets the tick there and then.
    flown.then(function(){
      if(run !== mine) return;
      body.querySelector('.que').outerHTML = queueHtml();
      body.querySelectorAll('.que button')[run.i].classList.add('got');
    });
    setTimeout(function(){
      if(run !== mine) return;
      run.busy = false;
      if(run.list.every(function(x){ return x.num; })){ closeM('assign-bin-modal'); return; }
      do { run.i = (run.i + 1) % run.list.length; } while(run.list[run.i].num);
      step();
    }, 1150);
  }
  function running(id){ return !!run && modal.classList.contains('open') && run.list[run.i].id === id; }

  // ── from the booking form ──
  function form(){
    run = null;
    function val(id){ return document.getElementById(id).value; }
    var size = val('f-bsize'), drop = val('f-bdrop'), pick = val('f-bpick'), who = document.querySelector('#f-names-wrap .f-name-inp').value.trim();
    var where = [val('f-addr').split(',')[0], val('f-city')].filter(Boolean).join(', ');
    open({form:true, size:size, drop:drop, pick:pick, except:editId || null, on:getPickedBinBid(), title:'Pick a ' + (size ? size + ' ' : '') + 'bin',
      who:[who && '<b>' + escHtml(who) + '</b>', escHtml(where), drop ? escHtml(day(drop) + (pick ? ' to ' + day(pick) : '')) : 'No drop-off date yet, so this is what is in the yard now'].filter(Boolean).join('<br>'),
      choose:function(x){
        selectBinFromPicker(x.b.bid);                       // asks first when another job has it
        if(getPickedBinBid() !== x.b.bid) return;
        if(size !== x.b.size) selectBinSize(x.b.size, document.querySelector('.bsz-btn[data-sz="' + x.b.size + '"]'));
        closeM('assign-bin-modal');
      }});
  }

  modal.addEventListener('click', function(e){
    if(!modal.classList.contains('bb')) return;
    if(e.target === modal || e.target.closest('.bb-x')){ closeM('assign-bin-modal'); return; }
    var k = e.target.closest('.kk');
    if(k){ cur.choose(fleet().find(function(x){ return x.b.bid === k.dataset.bid; })); return; }
    var q = e.target.closest('[data-q]');
    if(q){ if(!run.busy){ run.i = +q.dataset.q; step(); } return; }
    var f = e.target.closest('[data-f]');
    if(f){
      flt = f.dataset.f;
      body.querySelectorAll('.bf button').forEach(function(x){ x.classList.toggle('on', x === f); });
      redrawKeys();
    }
  });
  modal.addEventListener('input', function(e){
    if(!e.target.matches('.bf input')) return;
    qry = e.target.value.trim();
    redrawKeys();
  });
  function still(){ return !!run && run.busy; }      // a pick is being shown: the mouse doesn't change it
  ['mouseover', 'focusin'].forEach(function(ev){ modal.addEventListener(ev, function(e){ var k = e.target.closest('.kk'); if(k && !still()) look(k.dataset.bid); }); });
  modal.addEventListener('mouseout', function(e){ var k = e.target.closest('.key'); if(k && !k.contains(e.relatedTarget) && !still()) look(cur.on); });
  // Closed any way at all (the X, Escape, Back, the last pick): the Dashboard shows what was picked.
  new MutationObserver(function(){
    if(modal.classList.contains('open') || !run) return;
    var saved = run.saved;
    run = null;
    if(saved) refresh();
  }).observe(modal, {attributes:true, attributeFilter:['class']});

  return {assign:assign, home:home, form:form, running:running, done:done, photoHtml:photoHtml, paint:paint};
})();

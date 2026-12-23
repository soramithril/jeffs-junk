/* Phone mode (2026-12-20): the phone app (jeff.html) books and edits jobs through the
   office's own booking form and job pop-up, so every check, job number and email stays
   exactly the one the office uses. jeff.html opens index.html?phone=...; this file shows
   only the asked-for pop-up, in the app's look (app-phone-mode.css), and goes back to the
   app once the last pop-up closes.
     ?phone=book&svc=Bin%20Rental   new booking of that kind
     ?phone=edit&id=40740           the job's edit form
     ?phone=job&id=40740            the job's office pop-up, every button on it
     ?phone=job&id=40740&do=pickup  that pop-up, then one of its buttons (DO below)
   Loaded in <head>, before app.js, so the dashboard never flashes up first. */
(function(){
  var q = new URLSearchParams(location.search);
  var mode = q.get('phone');
  if(!mode) return;
  document.documentElement.classList.add('jj-phone');
  window.JJPhoneMode = { mode:mode, id:q.get('id'), svc:q.get('svc'), act:q.get('do') };

  var BACK = 'jeff.html#jobs';
  var DO = {
    pickup:  function(id){ openBinPickup(id); },
    dropped: function(id){ markDropped(id); },
    email:   function(id){ openEmailModal(id); },
    swap:    function(id){ swapOutBin(id); }
  };

  function goBack(){ location.replace(BACK); }

  async function run(){
    var p = window.JJPhoneMode;
    // The phone asked for this on purpose; the old phone layout's "tap to enable editing" lock doesn't apply.
    editingEnabled = true;
    await Promise.all([_phoneForm, p.id ? loadJobClient(p.id) : null]);
    if(p.mode==='book'){
      if(!p.svc) throw new Error('phone mode: book needs svc');
      newJob();
      setFormSvc(p.svc);
    } else if(p.mode==='edit'){
      await openEdit(p.id);
    } else if(p.mode==='job'){
      await openDetail(p.id);
      if(p.act){
        if(!DO[p.act]) throw new Error('phone mode: unknown do='+p.act);
        DO[p.act](p.id);
      }
    } else {
      throw new Error('phone mode: unknown phone='+p.mode);
    }
    // Seconds from the tap to the form, shown to Jake only while we speed this up (2026-12-22).
    if(currentUser.displayName === 'Jake') toast('Opened in ' + (performance.now()/1000).toFixed(1) + ' s');
    watchForDone();
  }

  // This job's own customer, so its name, email and blacklist strip are right even though
  // the full client list is still on its way (loadForPhoneMode in app.js).
  async function loadJobClient(id){
    var j = await db.from('jobs').select('client_cid').eq('job_id', id).single();
    if(j.error) throw new Error('could not load job ' + id + ' (' + j.error.message + ')');
    if(!j.data.client_cid) return;
    var c = await db.from('clients').select(CLIENT_LIST_COLS).eq('cid', j.data.client_cid);
    if(c.error) throw new Error('could not load the customer (' + c.error.message + ')');
    c.data.forEach(function(row){
      if(!clients.some(function(x){ return x.cid === row.cid; })) clients.push(dbToClient(row));
    });
  }

  // Back to the app once no pop-up has been open for a moment. The moment matters:
  // saving closes the form and opens the saved job 400 ms later (saveJob).
  function watchForDone(){
    var quiet = 0;
    setInterval(function(){
      if(document.querySelector('.modal-overlay.open')){ quiet = 0; return; }
      quiet += 250;
      if(quiet >= 1500) goBack();
    }, 250);
  }

  document.addEventListener('DOMContentLoaded', function(){
    var t = setInterval(function(){
      if(!document.body.classList.contains('signed-in')) return;
      clearInterval(t);
      run().catch(function(e){
        console.error(e);
        alert('This didn\'t open: ' + e.message + '\n\nCheck the internet connection and try again.');
        goBack();
      });
    }, 50);
  });
})();

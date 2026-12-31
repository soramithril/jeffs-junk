/* Big tools that only some pages use load when they are first opened, not with the dashboard
   (Jake, 2026-12-31: make the office computers open faster). Each one sits in index.html
   inside <template id="tool-NAME">, which the browser keeps but does not download:
   pdf, charts, maps, dispatch. The numbers after ?v= are bumped there like any other file.

   await needTool('pdf') carries on once it is in. Asking again costs nothing. A load that
   failed (no internet) says so on screen and is forgotten, so the next try starts over. */
(function(){
  var asked = {};
  function add(el){
    return new Promise(function(ok, fail){
      var tag = document.createElement(el.localName);
      [].forEach.call(el.attributes, function(a){ tag.setAttribute(a.name, a.value); });
      tag.onload = ok;
      tag.onerror = function(){ tag.remove(); fail(new Error('Part of the app did not load. Check the internet and try again.')); };
      document.head.appendChild(tag);
    });
  }
  window.needTool = function(name){
    if(!asked[name]){
      var box = document.getElementById('tool-' + name);
      if(!box) throw new Error('needTool: no <template id="tool-' + name + '"> on this page');
      asked[name] = [].reduce.call(box.content.children, function(before, el){
        return before.then(function(){ return add(el); });
      }, Promise.resolve());
      asked[name].catch(function(e){ delete asked[name]; toast('⚠ ' + e.message, 'error'); });
    }
    return asked[name];
  };
})();

/* phone-truck3d.js: the spinning 3D truck on the phone app's Trucks page (Jake, 2026-12-15).
   Drag sideways to spin it; on its own it turns slowly. With reduced motion (and the phone's
   own setting) it holds still at a three-quarter view.
   Three models cover the fleet, all made in Blender (Jake, 2026-12-18) by the scripts in
   scripts/blender/ and saved in assets/trucks/: 'cabover' (the Hino 195 bin trucks),
   'l7' (Hino L7, with a hood) and 'van' (the Furniture Bank box van). (A photo wrapped on a
   3D body was tried for the 195 and taken back the same day: Jake prefers this Blender look
   for every truck, 2026-12-18.) They load with
   three's GLTFLoader and are lit with a reflection room so the paint and chrome shine.
   Use: PhoneTruck3D.mount(bayElement, kind). One canvas is kept and moved into the new
   .bay on every redraw, so the page's innerHTML redraws never rebuild the 3D scene. */
window.PhoneTruck3D = (function(){
  // 0.147 is the last three.js that ships its add-ons as plain scripts (GLTFLoader, RoomEnvironment).
  var THREE_BASE = 'https://cdn.jsdelivr.net/npm/three@0.147.0/';
  var MODEL = { l7:'assets/trucks/l7.glb?v=1', cabover:'assets/trucks/hino195.glb?v=1', van:'assets/trucks/van.glb?v=1' };
  var SHADOW = { l7:[8.8, 3.8], cabover:[7.6, 3.5], van:[8.0, 3.6] };
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var loading = null, renderer, scene, camera, canvas, current = null, kindNow = null;
  var angle = -0.6, speed = 0, dragging = false, lastX = 0, lastT = 0, running = false;
  var H = 196;

  function script(url){
    return new Promise(function(ok, fail){
      var s = document.createElement('script');
      s.src = url; s.onload = ok;
      s.onerror = function(){ fail(new Error('Did not load '+url)); };
      document.head.appendChild(s);
    });
  }
  function loadThree(){
    if(loading) return loading;
    loading = script(THREE_BASE+'build/three.min.js').then(function(){
      return Promise.all([script(THREE_BASE+'examples/js/loaders/GLTFLoader.js'), script(THREE_BASE+'examples/js/environments/RoomEnvironment.js')]);
    });
    return loading;
  }
  // A Blender truck: loaded once, sign-writing drawn crisp over the paint, a soft shadow under it.
  var fileLoads = {};
  function loadModel(kind){
    if(fileLoads[kind]) return fileLoads[kind];
    fileLoads[kind] = new THREE.GLTFLoader().loadAsync(MODEL[kind]).then(function(gltf){
      var g = new THREE.Group();
      gltf.scene.traverse(function(o){
        if(o.isMesh && /^Decal/.test(o.material.name)){ o.material.transparent = true; o.material.alphaTest = .4; o.material.depthWrite = false; }
      });
      g.add(gltf.scene);
      shadow(g, SHADOW[kind][0], SHADOW[kind][1]);
      return centred(g);
    });
    return fileLoads[kind];
  }

  function shadow(g, len, wid){
    var c = document.createElement('canvas'); c.width = c.height = 128;
    var k = c.getContext('2d'), gr = k.createRadialGradient(64, 64, 4, 64, 64, 64);
    gr.addColorStop(0, 'rgba(0,0,0,.65)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    k.fillStyle = gr; k.fillRect(0, 0, 128, 128);
    var m = new THREE.Mesh(new THREE.PlaneGeometry(len, wid), new THREE.MeshBasicMaterial({ map:new THREE.CanvasTexture(c), transparent:true, depthWrite:false }));
    m.rotation.x = -Math.PI/2; m.position.y = .01; g.add(m);
  }

  // Spin round the truck's own middle, not the point the shapes were measured from.
  function centred(g){
    var mid = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3());
    g.children.forEach(function(c){ c.position.x -= mid.x; c.position.z -= mid.z; });
    return g;
  }

  // ---------- scene ----------
  function setup(){
    canvas = document.createElement('canvas');
    canvas.className = 'truck3d';
    renderer = new THREE.WebGLRenderer({ canvas:canvas, antialias:true, alpha:true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputEncoding = THREE.sRGBEncoding;
    scene = new THREE.Scene();
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new THREE.RoomEnvironment(), .04).texture;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x1c2a20, .75));
    var sun = new THREE.DirectionalLight(0xffffff, 1.25); sun.position.set(6, 9, 7); scene.add(sun);
    var rim = new THREE.DirectionalLight(0x9fd0ff, .7); rim.position.set(-7, 4, -6); scene.add(rim);
    camera = new THREE.PerspectiveCamera(26, 2, .1, 100);
    camera.position.set(0, 3.1, 13.2); camera.lookAt(0, 1.35, 0);
    canvas.addEventListener('pointerdown', function(e){ dragging = true; lastX = e.clientX; lastT = performance.now(); speed = 0; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', function(e){
      if(!dragging) return;
      var now = performance.now(), dx = e.clientX - lastX;
      angle += dx * .012; speed = dx * .012 / Math.max(8, now - lastT) * 16;
      lastX = e.clientX; lastT = now;
      if(still) draw();
    });
    var up = function(){ dragging = false; };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  }
  function size(){
    var w = canvas.parentNode.clientWidth || 360;
    renderer.setSize(w, H, false);
    canvas.style.width = '100%'; canvas.style.height = H+'px';
    camera.aspect = w / H; camera.updateProjectionMatrix();
  }
  function draw(){ current.rotation.y = angle; renderer.render(scene, camera); }
  function loop(){
    if(!canvas.offsetParent || document.hidden){ running = false; return; }
    if(!dragging){
      speed *= .94;
      angle += speed + (Math.abs(speed) < .004 ? .0045 : 0);
    }
    draw();
    requestAnimationFrame(loop);
  }

  function mount(bay, kind){
    if(!MODEL[kind]) throw new Error('PhoneTruck3D: no truck model called '+kind);
    return loadThree().then(function(){
      if(!renderer) setup();
      return loadModel(kind);
    }).then(function(model){
      if(!bay.isConnected) return;
      if(kindNow !== kind){
        if(current) scene.remove(current);
        current = model;
        scene.add(current); kindNow = kind;
        if(still) angle = -0.6;
      }
      bay.appendChild(canvas);
      size();
      draw();
      if(!still && !running){ running = true; requestAnimationFrame(loop); }
    });
  }
  document.addEventListener('visibilitychange', function(){
    if(!document.hidden && canvas && canvas.isConnected && !still && !running){ running = true; requestAnimationFrame(loop); }
  });
  function kindOf(name, type){ return /L7/i.test(name) ? 'l7' : /van|furniture/i.test(name+' '+type) ? 'van' : 'cabover'; }

  return { mount:mount, kindOf:kindOf };
})();

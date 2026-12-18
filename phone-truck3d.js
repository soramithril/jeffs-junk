/* phone-truck3d.js: the spinning 3D truck on the phone app's Trucks page (Jake, 2026-12-15).
   Built in code from simple shapes with three.js, in Jeff's green, so nothing is bought or
   downloaded. Drag sideways to spin it; on its own it turns slowly. With reduced motion
   (and the phone's own setting) it holds still at a three-quarter view.
   Three shapes cover the fleet: 'cabover' (Hino bin trucks), 'l7' (Hino L7, with a hood)
   and 'van' (the Furniture Bank box van).
   The Hino L7 is a proper model made in Blender (scripts/blender/build_l7.py, Jake
   2026-12-18): assets/trucks/l7.glb, loaded with three's GLTFLoader and lit with a
   reflection room so the paint and chrome shine. The others are still built here.
   Use: PhoneTruck3D.mount(bayElement, kind). One canvas is kept and moved into the new
   .bay on every redraw, so the page's innerHTML redraws never rebuild the 3D scene. */
window.PhoneTruck3D = (function(){
  // 0.147 is the last three.js that ships its add-ons as plain scripts (GLTFLoader, RoomEnvironment).
  var THREE_BASE = 'https://cdn.jsdelivr.net/npm/three@0.147.0/';
  var MODEL = { l7:'assets/trucks/l7.glb?v=1' };
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var loading = null, renderer, scene, camera, canvas, models = {}, current = null, kindNow = null;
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
      shadow(g, 8.8, 3.8);
      return centred(g);
    });
    return fileLoads[kind];
  }

  // ---------- materials ----------
  var M;
  function materials(){
    var std = function(c, metal, rough, extra){ return new THREE.MeshStandardMaterial(Object.assign({ color:c, metalness:metal, roughness:rough }, extra||{})); };
    M = {
      green: std(0x1f8f3a, .25, .42), bin: std(0x1b8034, .2, .55), white: std(0xf2f4f3, .1, .5),
      black: std(0x141618, .2, .8), tire: std(0x111213, 0, .95), chrome: std(0xdfe4e8, .55, .28),
      glass: std(0x0c1319, .4, .12), lamp: std(0xfff6d8, 0, .3, { emissive:0xfff1c0, emissiveIntensity:.8 }),
      amber: std(0xffa31a, 0, .4, { emissive:0xff8a00, emissiveIntensity:.5 }), red: std(0xd42020, 0, .4, { emissive:0x8a0000, emissiveIntensity:.4 })
    };
  }

  // ---------- shape helpers (x = along the truck, front is +x; y = up; z = across) ----------
  function box(g, w, h, d, mat, x, y, z){
    var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); g.add(m); return m;
  }
  // A side profile (list of [x,y]) pushed out to a width, with soft rounded edges.
  function profile(g, pts, width, mat, bevel){
    var sh = new THREE.Shape();
    sh.moveTo(pts[0][0], pts[0][1]);
    for(var i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
    var geo = new THREE.ExtrudeGeometry(sh, { depth:width - 2*bevel, bevelEnabled:true, bevelSize:bevel, bevelThickness:bevel, bevelSegments:4, curveSegments:6 });
    geo.translate(0, 0, -(width - 2*bevel)/2);
    var m = new THREE.Mesh(geo, mat); g.add(m); return m;
  }
  function wheel(g, x, z, r, dual){
    var w = dual ? .52 : .32;
    var tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 28), M.tire);
    tire.rotation.x = Math.PI/2; tire.position.set(x, r, z); g.add(tire);
    var side = z > 0 ? 1 : -1;
    var hub = new THREE.Mesh(new THREE.CylinderGeometry(r*.58, r*.58, .04, 24), M.chrome);
    hub.rotation.x = Math.PI/2; hub.position.set(x, r, z + side*(w/2 + .01)); g.add(hub);
    var cap = new THREE.Mesh(new THREE.CylinderGeometry(r*.2, r*.24, .08, 16), M.black);
    cap.rotation.x = Math.PI/2; cap.position.set(x, r, z + side*(w/2 + .05)); g.add(cap);
  }
  function axle(g, x, r, dual, half){ wheel(g, x, half, r, dual); wheel(g, x, -half, r, dual); }
  function glassPane(g, x0, y0, x1, y1, width){
    var len = Math.hypot(x1 - x0, y1 - y0);
    var p = box(g, .03, len, width, M.glass, (x0 + x1)/2 + .035, (y0 + y1)/2, 0);
    p.rotation.z = Math.atan2(x0 - x1, y1 - y0);
  }
  function mirrors(g, x, y, half){
    [1, -1].forEach(function(s){
      box(g, .05, .05, .32, M.black, x, y + .25, s*(half + .14));
      box(g, .08, .42, .16, M.black, x - .02, y, s*(half + .32));
    });
  }
  // White sign-writing on the sides, drawn on a canvas (no picture files needed).
  function decal(g, w, h, x, y, z, lines, flip){
    var c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512*h/w);
    var k = c.getContext('2d'); k.fillStyle = '#fff'; k.textAlign = 'center';
    lines.forEach(function(l){ k.font = '900 '+Math.round(l[1]*c.height)+'px Geist, Arial, sans-serif'; k.fillText(l[0], c.width/2, l[2]*c.height); });
    var tex = new THREE.CanvasTexture(c); tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 4;
    var m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map:tex, transparent:true, roughness:.5, depthWrite:false }));
    m.position.set(x, y, z); if(flip) m.rotation.y = Math.PI; g.add(m);
  }
  var SIGN = [["JEFF'S JUNK.ca", .2, .36], ['BIN RENTAL', .13, .62], ['705-333-7767', .12, .86]];
  // The open-top roll-off bin, with its ribs and top rail.
  function bin(g, x0, x1, y0, y1, half){
    var L = x1 - x0, cx = (x0 + x1)/2, H2 = y1 - y0, cy = (y0 + y1)/2, t = .06;
    box(g, L, .1, half*2, M.bin, cx, y0 + .05, 0);
    box(g, L, H2, t, M.bin, cx, cy, half - t/2); box(g, L, H2, t, M.bin, cx, cy, -half + t/2);
    box(g, t, H2, half*2, M.bin, x0 + t/2, cy, 0); box(g, t, H2, half*2, M.bin, x1 - t/2, cy, 0);
    [half + .03, -half - .03].forEach(function(z){
      box(g, L + .08, .1, .1, M.bin, cx, y1 - .04, z);
      for(var x = x0 + .25; x < x1 - .1; x += L/6) box(g, .08, H2 - .05, .06, M.bin, x, cy, z);
    });
    box(g, .1, .1, half*2 + .12, M.bin, x0 + .02, y1 - .04, 0); box(g, .1, .1, half*2 + .12, M.bin, x1 - .02, y1 - .04, 0);
    // The rear doors' hinges and latch bars.
    box(g, .05, H2*.9, .08, M.black, x0 - .03, cy, half*.5); box(g, .05, H2*.9, .08, M.black, x0 - .03, cy, -half*.5);
    decal(g, L*.62, H2*.66, cx + L*.08, cy + .02, half + .075, SIGN, false);
    decal(g, L*.62, H2*.66, cx - L*.08, cy + .02, -half - .075, SIGN, true);
  }
  function frame(g, x0, x1, y){
    box(g, x1 - x0, .22, .16, M.black, (x0 + x1)/2, y, .45); box(g, x1 - x0, .22, .16, M.black, (x0 + x1)/2, y, -.45);
    box(g, x1 - x0 - .4, .12, .9, M.black, (x0 + x1)/2, y - .05, 0);
  }
  function shadow(g, len, wid){
    var c = document.createElement('canvas'); c.width = c.height = 128;
    var k = c.getContext('2d'), gr = k.createRadialGradient(64, 64, 4, 64, 64, 64);
    gr.addColorStop(0, 'rgba(0,0,0,.65)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    k.fillStyle = gr; k.fillRect(0, 0, 128, 128);
    var m = new THREE.Mesh(new THREE.PlaneGeometry(len, wid), new THREE.MeshBasicMaterial({ map:new THREE.CanvasTexture(c), transparent:true, depthWrite:false }));
    m.rotation.x = -Math.PI/2; m.position.y = .01; g.add(m);
  }

  // ---------- the three trucks ----------
  function cabover(){
    var g = new THREE.Group(), r = .44, half = 1.0;
    shadow(g, 8.2, 3.6);
    frame(g, -3.2, 2.9, .78);
    profile(g, [[1.3,.72],[3.05,.72],[3.08,1.55],[2.88,2.56],[1.36,2.62]], 2.0, M.green, .09);
    glassPane(g, 3.1, 1.62, 2.9, 2.48, 1.72);
    [1, -1].forEach(function(s){ box(g, .62, .66, .02, M.glass, 2.5, 2.05, s*1.005); });
    box(g, .16, .34, 2.06, M.black, 3.14, .62, 0);
    box(g, .04, .3, 1.2, M.black, 3.12, 1.2, 0);
    [.78, -.78].forEach(function(z){ box(g, .04, .2, .3, M.lamp, 3.13, 1.02, z); box(g, .04, .08, .14, M.amber, 3.1, 1.32, z); });
    mirrors(g, 3.0, 1.9, half);
    box(g, .7, .3, .5, M.black, .3, .55, .78); // fuel tank
    bin(g, -3.25, 1.2, .95, 2.72, 1.04);
    [.7, -.7].forEach(function(z){ box(g, .04, .14, .22, M.red, -3.3, .78, z); });
    axle(g, 2.25, r, false, half - .06); axle(g, -1.75, r, true, half - .14);
    return g;
  }
  function van(){
    var g = new THREE.Group(), r = .4, half = 1.0;
    shadow(g, 8.0, 3.6);
    frame(g, -2.7, 3.4, .72);
    profile(g, [[1.9,.62],[3.62,.62],[3.64,1.24],[3.34,1.46],[2.82,1.6],[2.38,2.42],[1.95,2.5]], 2.0, M.white, .09);
    glassPane(g, 2.84, 1.64, 2.42, 2.36, 1.72);
    [1, -1].forEach(function(s){ box(g, .42, .52, .02, M.glass, 2.2, 1.95, s*1.005); });
    box(g, .16, .3, 2.04, M.black, 3.68, .6, 0);
    box(g, .04, .3, 1.0, M.black, 3.66, 1.0, 0);
    [.74, -.74].forEach(function(z){ box(g, .04, .16, .28, M.lamp, 3.66, 1.08, z); });
    mirrors(g, 2.75, 1.75, half);
    profile(g, [[-2.75,.78],[1.88,.78],[1.88,3.22],[-2.75,3.22]], 2.3, M.white, .06);
    box(g, 4.4, .14, 2.34, M.green, -.43, .86, 0);
    [.7, -.7].forEach(function(z){ box(g, .04, .14, .22, M.red, -2.82, .9, z); });
    axle(g, 2.85, r, false, half - .06); axle(g, -1.6, r, true, half - .1);
    return g;
  }
  var BUILD = { cabover:cabover, van:van };
  // Spin round the truck's own middle, not the point the shapes were measured from.
  function centred(g){
    var mid = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3());
    g.children.forEach(function(c){ c.position.x -= mid.x; c.position.z -= mid.z; });
    return g;
  }

  // ---------- scene ----------
  function setup(){
    materials();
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
    if(!canvas.isConnected || document.hidden){ running = false; return; }
    if(!dragging){
      speed *= .94;
      angle += speed + (Math.abs(speed) < .004 ? .0045 : 0);
    }
    draw();
    requestAnimationFrame(loop);
  }

  function mount(bay, kind){
    if(!BUILD[kind] && !MODEL[kind]) throw new Error('PhoneTruck3D: no truck shape called '+kind);
    return loadThree().then(function(){
      if(!renderer) setup();
      return MODEL[kind] ? loadModel(kind) : (models[kind] || (models[kind] = centred(BUILD[kind]())));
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

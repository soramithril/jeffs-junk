/* phone-truck3d.js: the spinning 3D truck on the phone app's Trucks page (Jake, 2026-12-15).
   Drag sideways to spin it; on its own it turns slowly. With reduced motion (and the phone's
   own setting) it holds still at a three-quarter view.
   'cabover' (the Hino 195 bin trucks) is the real side photo wrapped onto a truck-shaped
   body, with straight-on front and back drawings on its ends (Jake chose this 2026-12-18:
   it looks exactly like the photo). 'l7' (Hino L7) and
   'van' (Furniture Bank box van) are Blender models from scripts/blender/ until there are
   straight side photos of them; they load with three's GLTFLoader and keep spinning.
   Use: PhoneTruck3D.mount(bayElement, kind). One canvas is kept and moved into the new
   .bay on every redraw, so the page's innerHTML redraws never rebuild the 3D scene. */
window.PhoneTruck3D = (function(){
  // 0.147 is the last three.js that ships its add-ons as plain scripts (GLTFLoader, RoomEnvironment).
  var THREE_BASE = 'https://cdn.jsdelivr.net/npm/three@0.147.0/';
  var MODEL = { l7:'assets/trucks/l7.glb?v=1', van:'assets/trucks/van.glb?v=1' };
  var SHADOW = { l7:[8.8, 3.8], van:[8.0, 3.6] };
  // A photo truck: the side picture, its width in metres, and the boxes of lettering that are
  // turned back round on the far side so it still reads.
  // front and rear are straight-on drawings (ChatGPT, from the side photo, 2026-12-18), with the
  // columns of the body itself so the mirrors fall outside it.
  // cab: the photo column where the cab ends and the bin starts. The cab's corners and roof edge
  // are rounded; the bin stays nearly square, like the real thing.
  var WRAP = { cabover:{ src:'assets/trucks/hino195-side.webp?v=1', width:2.35, cab:395, round:{ cab:.42, roof:.16, bin:.04 }, letters:[[440,70,760,205],[222,215,315,268]],
    front:{ src:'assets/trucks/hino195-front.webp?v=1', body:[33,428] }, rear:{ src:'assets/trucks/hino195-rear.webp?v=1', body:[0,397] } } };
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

  function loadWrap(kind){
    if(fileLoads[kind]) return fileLoads[kind];
    var spec = WRAP[kind];
    fileLoads[kind] = Promise.all([picture(spec.src), picture(spec.front.src), picture(spec.rear.src)])
      .then(function(p){ return wrapTruck(p[0], p[1], p[2], spec); });
    return fileLoads[kind];
  }
  function picture(src){
    return new Promise(function(ok, fail){
      var img = new Image();
      img.onload = function(){ ok(img); };
      img.onerror = function(){ fail(new Error('Did not load '+src)); };
      img.src = src;
    });
  }

  // The photo's outline (top and bottom of the truck in each column) becomes the body: the
  // photo on the near side, the mirrored photo on the far side, each a fine grid that curls in
  // near the front, back and roof so the corners are round. The edges between the sides that
  // face forward or back show the front and rear drawings; the rest (roof, under the chassis)
  // are coloured from just inside the outline.
  function wrapTruck(img, frontImg, rearImg, spec){
    var W = img.width, Hp = img.height, S = 1/100, D = spec.width;
    var cv = document.createElement('canvas'); cv.width = W; cv.height = Hp;
    var cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
    var a = cx.getImageData(0, 0, W, Hp).data;
    var mv = document.createElement('canvas'); mv.width = W; mv.height = Hp;
    var m = mv.getContext('2d'); m.translate(W, 0); m.scale(-1, 1); m.drawImage(img, 0, 0); m.setTransform(1, 0, 0, 1, 0, 0);
    spec.letters.forEach(function(r){
      var w = r[2]-r[0], h = r[3]-r[1];
      m.clearRect(W-r[2], r[1], w, h); m.drawImage(img, r[0], r[1], w, h, W-r[2], r[1], w, h);
    });

    // where the truck is: top and bottom of each column, front and back of each row
    var colTop = [], colBot = [], rowF = [], rowR = [], x, y;
    for(y = 0; y < Hp; y++){ rowF[y] = -1; rowR[y] = -1; }
    for(x = 0; x < W; x++){
      colTop[x] = -1; colBot[x] = -1;
      for(y = 0; y < Hp; y++) if(a[(y*W+x)*4+3] > 200){
        if(colTop[x] < 0) colTop[x] = y; colBot[x] = y;
        if(rowF[y] < 0) rowF[y] = x; rowR[y] = x;
      }
    }
    var top = [], bot = [];
    for(x = 0; x < W; x += 3) if(colTop[x] >= 0){ top.push([x, colTop[x], 1]); bot.push([x, colBot[x], -1]); }
    if(!top.length) throw new Error('PhoneTruck3D: no truck in '+spec.src);
    var pts = top.concat(bot.reverse());
    var mx = (top[0][0] + top[top.length-1][0]) / 2, gy = Math.max.apply(null, bot.map(function(p){ return p[1]; }));
    var X = function(px){ return (px - mx) * S; }, Y = function(py){ return (gy - py) * S; };
    var tex = function(c){ var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 8; return t; };
    var near = tex(cv), far = tex(mv);

    // Half the body's width at a point of the photo: full width in the middle, curling in over
    // the last r metres before the front, back or roof (a quarter circle seen from above).
    var R = spec.round;
    function curl(d, r){ d = Math.min(Math.max(d, 0), r); return D/2 - r + Math.sqrt(r*r - (r-d)*(r-d)); }
    function half(px, py){
      px = Math.min(Math.max(Math.round(px), 0), W-1); py = Math.min(Math.max(Math.round(py), 0), Hp-1);
      var cab = px < spec.cab, far = 1e9;
      var dF = rowF[py] < 0 ? far : (px - rowF[py]) * S, dR = rowR[py] < 0 ? far : (rowR[py] - px) * S;
      var dT = colTop[px] < 0 ? far : (py - colTop[px]) * S;
      return Math.min(curl(dF, cab ? R.cab : R.bin), curl(dR, R.bin), curl(dT, cab ? R.roof : R.bin));
    }
    var STEP = 5, gx0 = top[0][0] - STEP, gx1 = top[top.length-1][0] + STEP;
    var gy0 = Math.min.apply(null, top.map(function(p){ return p[1]; })) - STEP;
    function side(sign, mirror, map){
      var P = [], U = [], I = [], at = {};
      function v(px, py){
        var k = px+','+py;
        if(at[k] === undefined){
          at[k] = P.length/3;
          P.push(X(px), Y(py), sign*half(px, py)); U.push((mirror ? W-px : px)/W, 1 - py/Hp);
        }
        return at[k];
      }
      for(var py = gy0; py < gy + STEP; py += STEP) for(var px = gx0; px < gx1; px += STEP){
        var any = false;
        for(var c = Math.max(px, 0); c <= Math.min(px+STEP, W-1) && !any; c++) any = colTop[c] >= 0 && colTop[c] <= py+STEP && colBot[c] >= py;
        if(!any) continue;
        var tl = v(px, py), tr = v(px+STEP, py), bl = v(px, py+STEP), br = v(px+STEP, py+STEP);
        if(sign > 0) I.push(bl, br, tr, bl, tr, tl); else I.push(bl, tr, br, bl, tl, tr);
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      geo.setIndex(I);
      return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map:map, alphaTest:.5 }));
    }
    // Front faces look along +X at the drawing (its left is -Z), rear faces along -X (its left is +Z).
    var tall = Y(Math.min.apply(null, top.map(function(p){ return p[1]; })));
    var ends = {
      front:{ img:frontImg, body:spec.front.body, flip:false },
      rear:{ img:rearImg, body:spec.rear.body, flip:true }
    };
    var faces = { edge:{ P:[], U:[], N:[] }, front:{ P:[], U:[], N:[] }, rear:{ P:[], U:[], N:[] } };
    for(var i = 0; i < pts.length; i++){
      var p = pts[i], q = pts[(i+1) % pts.length];
      var ax = X(p[0]), ay = Y(p[1]), bx = X(q[0]), by = Y(q[1]);
      var l = Math.hypot(bx-ax, by-ay) || 1, nx = -(by-ay)/l, ny = (bx-ax)/l;
      var which = nx < -.5 ? 'front' : nx > .5 ? 'rear' : 'edge', f = faces[which];
      var uv;
      if(which === 'edge'){
        var ua = [p[0]/W, 1-(p[1]+p[2]*5)/Hp], ub = [q[0]/W, 1-(q[1]+q[2]*5)/Hp];
        uv = function(x, y, z){ return x === ax && y === ay ? ua : ub; };
      } else {
        var e = ends[which], b0 = e.body[0]/e.img.width, b1 = e.body[1]/e.img.width;
        uv = function(x, y, z){ var s = (e.flip ? -z : z)/D + .5; return [b0 + s*(b1-b0), y/tall]; };
      }
      var ha = half(p[0], p[1]), hb = half(q[0], q[1]);
      [[ax,ay,ha],[bx,by,hb],[bx,by,-hb],[ax,ay,ha],[bx,by,-hb],[ax,ay,-ha]].forEach(function(v){
        var t = uv(v[0], v[1], v[2]);
        f.P.push(v[0], v[1], v[2]); f.U.push(t[0], t[1]); f.N.push(nx, ny, 0);
      });
    }
    function mesh(f, mat){
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(f.P, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(f.U, 2));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(f.N, 3));
      return new THREE.Mesh(geo, mat);
    }

    var g = new THREE.Group();
    g.add(side(1, false, near), side(-1, true, far),
      mesh(faces.edge, new THREE.MeshStandardMaterial({ map:near, roughness:.55, metalness:.1, side:THREE.DoubleSide })),
      mesh(faces.front, new THREE.MeshBasicMaterial({ map:tex(frontImg), alphaTest:.5, side:THREE.DoubleSide })),
      mesh(faces.rear, new THREE.MeshBasicMaterial({ map:tex(rearImg), alphaTest:.5, side:THREE.DoubleSide })));
    shadow(g, (top[top.length-1][0] - top[0][0]) * S * 1.15, D * 1.9);
    g.userData.start = .75;   // its front is at -X, so this is the three-quarter front view of the photo side
    return g;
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
    if(!canvas.isConnected || document.hidden){ running = false; return; }
    if(!dragging){
      speed *= .94;
      angle += speed + (Math.abs(speed) < .004 ? .0045 : 0);
    }
    draw();
    requestAnimationFrame(loop);
  }

  function mount(bay, kind){
    if(!MODEL[kind] && !WRAP[kind]) throw new Error('PhoneTruck3D: no truck model called '+kind);
    return loadThree().then(function(){
      if(!renderer) setup();
      return WRAP[kind] ? loadWrap(kind) : loadModel(kind);
    }).then(function(model){
      if(!bay.isConnected) return;
      if(kindNow !== kind){
        if(current) scene.remove(current);
        current = model;
        scene.add(current); kindNow = kind;
        angle = current.userData.start || -0.6; speed = 0;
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

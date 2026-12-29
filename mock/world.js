// The scene: a dune sea under a low, hazy sun. z is up, metres.
globalThis.makeWorld = canvas => {
  const G = GNC, { sub, norm, clamp } = G.m, T = THREE, BONE = 0xf0dfc0, DARK = 0x2b2019, BLUE = 0x2f80ff, RUST = 0xb5401c;
  const SUN = new T.Vector3(0.05, 0.98, 0.178).normalize();
  // one sky function colours both the sky and the haze, so distance dissolves into the light behind it
  const SKY = `vec3 skyc(vec3 v){v=normalize(v);float z=max(v.z,0.),s=max(dot(v,vec3(${SUN.x.toFixed(4)},${SUN.y.toFixed(4)},${SUN.z.toFixed(4)})),0.);
    vec3 c=mix(vec3(.83,.67,.49),vec3(.56,.42,.31),smoothstep(0.,.24,z));c=mix(c,vec3(.21,.155,.125),smoothstep(.14,.62,z));return c+vec3(1.,.78,.52)*(pow(s,5.)*.13+pow(s,40.)*.22);}`;
  const C = T.ShaderChunk;
  C.fog_pars_vertex = 'varying vec3 fD;'; C.fog_vertex = 'fD=(vec4(mvPosition.xyz,0.)*viewMatrix).xyz;';
  C.fog_pars_fragment = 'varying vec3 fD;uniform float fogDensity;' + SKY; C.fog_fragment = 'gl_FragColor.rgb=mix(skyc(vec3(fD.xy,max(fD.z,0.)*.5)),gl_FragColor.rgb,exp(-pow(length(fD)*fogDensity,1.15)));';
  const r = new T.WebGLRenderer({ canvas, antialias: true }); r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(50, 1, 0.1, 2600), rnd = new G.m.Rng(11); scene.fog = new T.FogExp2(0xcc9966, 0.0019); cam.up.set(0, 0, 1);
  const lam = (c, o) => new T.MeshLambertMaterial({ color: c, ...o }), stone = lam(0x6b4c36), dark = lam(DARK);
  const put = (geo, m, x, y, z, up = true) => { const o = new T.Mesh(geo, m); if (up) o.rotation.x = Math.PI / 2; o.position.set(x, y, z); scene.add(o); return o; };
  const sun = new T.DirectionalLight(0xffdfb8, 1.0); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; Object.assign(sun.shadow.camera, { left: -44, right: 44, top: 26, bottom: -26, near: 1, far: 220 });
  scene.add(new T.HemisphereLight(0xbda48a, 0x8f6f52, 0.74), sun, sun.target);

  scene.add(new T.Mesh(new T.SphereGeometry(1900, 64, 40), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 d;${SKY}float moon(vec3 v,vec3 m,float r){float a=acos(clamp(dot(v,m),-1.,1.));return 1.-smoothstep(r-.0025,r+.0025,a);}
    void main(){vec3 v=normalize(d),c=skyc(v);float a=acos(clamp(dot(v,vec3(${SUN.x.toFixed(4)},${SUN.y.toFixed(4)},${SUN.z.toFixed(4)})),-1.,1.));c=mix(c,vec3(1.,.90,.70),(1.-smoothstep(.052,.058,a))*.92);
    vec3 m=normalize(vec3(-.55,-.8,.36)),n=normalize(vec3(-.30,-.92,.24));c+=vec3(.30,.23,.17)*(moon(v,m,.075)-.75*moon(v,normalize(m+vec3(.02,.0,.03)),.072)*moon(v,m,.075));c+=vec3(.24,.18,.13)*moon(v,n,.026);
    gl_FragColor=vec4(c,1.);}` })));

  // ---------- sand ----------
  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b; };
  const ss = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  // a dune: long windward slope, knife crest, short slip face; crests wander and break
  const dune = (x, y, L, o) => { const u = (x * 0.86 + y * 0.5) / L + 1.5 * vn(x / L / 2.1 + o, y / L / 2.1) + 0.35 * vn(x / L * 1.3, y / L * 1.3 + o), f = u - Math.floor(u), h = f < 0.72 ? Math.pow(f / 0.72, 1.5) : 1 - ss(0, 1, (f - 0.72) / 0.28); return h * (0.35 + 0.65 * vn(x / L / 1.4 + 9 + o, y / L / 1.4)); };
  // inside the course the sand stays below z = 0, where the simulator's ground is
  const H = (x, y) => { const R = Math.hypot(x, y), t = ss(62, 330, R) * (1 - 0.72 * ss(0.8, 0.98, y / (R + 1))); return 2.8 * (dune(x, y, 24, 3) - 1) + (t > 0 ? t * (dune(x, y, 165, 0) * 62 - 5) : 0); };
  {
    const N = 640, M = 270, pos = new Float32Array((N + 1) * M * 3), nor = new Float32Array(pos.length), col = new Float32Array(pos.length), idx = [], n = new T.Vector3(), lit = [0.93, 0.735, 0.52], shd = [0.52, 0.375, 0.27];
    for (let i = 0; i <= N; i++) for (let k = 0; k < M; k++) {
      const a = i / N * 2 * Math.PI, R = 0.5 + 62 * (k / 130) + (k > 110 ? 1.6 * (Math.pow(1.0445, k - 110) - 1) : 0), x = R * Math.cos(a), y = R * Math.sin(a), h = H(x, y), e = Math.max(0.12, R * 0.004), q = 3 * (i * M + k);
      n.set(H(x - e, y) - H(x + e, y), H(x, y - e) - H(x, y + e), 2 * e).normalize(); let sh = 1; const far = R > 90;
      for (let j = 1; j <= 7; j++) { const d = (far ? 7 : 1.3) * j * j ** 0.45, z = h + d * SUN.z / 0.984; sh = Math.min(sh, clamp(1 - (H(x + d * SUN.x, y + d * SUN.y) - z) / (0.05 * d + 0.12), 0, 1)); }
      pos.set([x, y, h], q); nor.set([n.x, n.y, n.z], q); for (let c = 0; c < 3; c++) col[q + c] = shd[c] + (lit[c] - shd[c]) * sh;
      if (i < N && k < M - 1) { const b = i * M + k; idx.push(b, b + 1, b + M, b + 1, b + M + 1, b + M); }
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setAttribute('color', new T.BufferAttribute(col, 3)); g.setIndex(idx);
    const m = new T.MeshPhongMaterial({ vertexColors: true, shininess: 6, specular: 0x2a1c10, side: T.DoubleSide }), sand = new T.Mesh(g, m); sand.receiveShadow = true; scene.add(sand); m.userData.t = { value: 0 }; m.userData.w = { value: new T.Vector2(1, 0) }; makeWorld.sand = m.userData;
    m.onBeforeCompile = s => {
      s.uniforms.uT = m.userData.t; s.uniforms.uW = m.userData.w; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 wp;varying float vFlat;').replace('#include <begin_vertex>', '#include <begin_vertex>\nwp=position;vFlat=normal.z;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 wp;varying float vFlat;uniform float uT;uniform vec2 uW;float hh(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5);}float nn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y);}
        float rip(vec2 p){float w=nn(p*.35)*5.+nn(p*1.1)*1.6;return sin((p.x*.86+p.y*.5)*8.+w*2.)*.5+.5*sin((p.x*.7+p.y*.7)*19.+w*3.)*.35;}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {float d=length(vViewPosition),k=1.-smoothstep(12.,60.,d);if(k>0.){float e=.02,r0=rip(wp.xy);vec2 g=vec2(rip(wp.xy+vec2(e,0.))-r0,rip(wp.xy+vec2(0.,e))-r0)/e;normal=normalize(normal-(viewMatrix*vec4(g*.028*k,0.,0.)).xyz);}}`)
        .replace('#include <fog_fragment>', `float L=length(uW);vec2 W=uW/max(L,.01);vec2 q=vec2(dot(wp.xy,W),dot(wp.xy,vec2(-W.y,W.x)));float st=nn(vec2(q.x*.06-uT*L*.05,q.y*.8+nn(q*.05)*4.))*nn(vec2(q.x*.2-uT*L*.16,q.y*2.6));
        gl_FragColor.rgb+=vec3(.95,.70,.45)*smoothstep(.34,.75,st)*.17*min(1.,L*.12)*smoothstep(.93,.99,vFlat);
        #include <fog_fragment>`);
    };
  }
  // ---------- stone: a stepped citadel under the sun, slabs and far mesas elsewhere ----------
  const block = (x, y, w, d, h, taper, z = -6, m = stone, yaw = 0) => { const g = new T.CylinderGeometry(taper * Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1); g.rotateY(Math.PI / 4); g.rotateX(Math.PI / 2); g.scale(w, d, 1); const p = g.toNonIndexed(); p.computeVertexNormals(); const o = new T.Mesh(p, m); o.scale.z = h; o.rotation.z = yaw; o.position.set(x, y, z + h / 2); scene.add(o); };
  const cy = 520, cx = 27;
  block(cx, cy, 330, 150, 34, 0.9, 0); block(cx, cy, 220, 120, 62, 0.86, 0); block(cx, cy, 120, 96, 98, 0.78, 0); block(cx, cy, 44, 60, 128, 0.7, 0);
  for (const s of [1, -1]) { block(cx + s * 118, cy - 20, 40, 60, 78, 0.82, 0); block(cx + s * 196, cy, 54, 70, 50, 0.84, 0); block(cx + s * 270, cy - 40, 30, 40, 66, 0.7, 0); for (let i = 0; i < 5; i++) block(cx + s * (22 + i * 17), cy - 62, 5, 8, 48 - i * 4, 0.9, 0, dark); }
  for (let i = 1; i < 6; i++) { const a = Math.PI / 2 + i * Math.PI / 3 + 0.1, R = 250 + 110 * rnd.u(), x = R * Math.cos(a), y = R * Math.sin(a), n = 3 + (i % 3); for (let k = 0; k < n; k++) { const t = (k - (n - 1) / 2) * 34, h = 60 + 70 * rnd.u(); block(x - t * Math.sin(a), y + t * Math.cos(a), 11, 26, h, 0.72, -4, stone, a + 0.12 * (rnd.u() - 0.5)); } }
  { // mesas around the horizon
    const N = 720, M = 7, pos = [], idx = []; for (let i = 0; i <= N; i++) for (let k = 0; k < M; k++) { const a = i / N * 2 * Math.PI, R = 1050, x = R * Math.cos(a), y = R * Math.sin(a), b = vn(x / 260 + 5, y / 260), h = 210 * ss(0.42, 0.6, b) + 80 * ss(0.3, 0.36, vn(x / 90, y / 90)) * ss(0.36, 0.5, b) + 14 * vn(x / 16, y / 16), u = k / (M - 1) * (1 - ss(0.75, 0.93, Math.sin(a))), q = R + 26 * u * (0.6 + vn(x / 30 + u * 3, y / 30)); pos.push(q * Math.cos(a), q * Math.sin(a), h * u - 10); }
    for (let i = 0; i < N; i++) for (let k = 0; k < M - 1; k++) { const a = i * M + k; idx.push(a, a + 1, a + M, a + 1, a + M + 1, a + M); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); scene.add(new T.Mesh(g, lam(0x7a543a, { side: T.DoubleSide })));
  }

  // ---------- drone, twice real size as in the current app ----------
  const mk = ghost => {
    const g = new T.Group(), m = (c, s = 40) => ghost ? new T.MeshBasicMaterial({ color: BONE, transparent: true, opacity: 0.45, depthWrite: false }) : new T.MeshPhongMaterial({ color: c, shininess: s, specular: 0x8a6a48 }), add = (geo, mat, x, y, z) => { const o = new T.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = !ghost; g.add(o); return o; };
    const hull = add(new T.SphereGeometry(0.1, 32, 20), m(0x8a7258), 0.01, 0, 0.01); hull.scale.set(1.1, 0.4, 0.32); const tail = add(new T.ConeGeometry(0.022, 0.2, 12), m(0x5a4736), -0.15, 0, 0.014); tail.rotation.z = Math.PI / 2;
    const eye = add(new T.SphereGeometry(0.03, 20, 14), ghost ? m(0) : new T.MeshBasicMaterial({ color: BLUE }), 0.092, 0, 0.012); eye.scale.set(0.8, 0.9, 0.5);
    for (const s of [1, -1]) { const a = add(new T.BoxGeometry(0.25, 0.014, 0.008), m(0x241b15), 0, 0, 0.012); a.rotation.z = s * Math.PI / 4; }
    G.vehicle.mx.forEach((x, i) => { const y = G.vehicle.my[i], X = x * 0.092, Y = y * 0.092; add(new T.TorusGeometry(0.064, 0.0045, 10, 48), m(0x7a624a), X, Y, 0.022); const p = add(new T.CircleGeometry(0.06, 32), new T.MeshBasicMaterial({ color: ghost ? BONE : 0xffe2b4, transparent: true, opacity: 0.2, side: T.DoubleSide, depthWrite: false }), X, Y, 0.024); p.castShadow = false; const h = add(new T.CylinderGeometry(0.012, 0.014, 0.022, 14), m(0x1c1510), X, Y, 0.016); h.rotation.x = Math.PI / 2; });
    g.scale.setScalar(2); scene.add(g); return g;
  };
  const drone = mk(false), ghost = mk(true);
  const line = (n, c, o, type = T.Line) => { const g = new T.BufferGeometry(), a = new Float32Array(n * 3); g.setAttribute('position', new T.BufferAttribute(a, 3)); const l = new type(g, new T.LineBasicMaterial({ color: c, transparent: true, opacity: o, fog: false })); l.frustumCulled = false; scene.add(l); return { a, g }; };
  const wire = (N, c, o) => { const { a, g } = line(N, c, o); return pts => { const n = Math.min(N, pts.length), k = pts.length - n; for (let i = 0; i < n; i++) a.set(pts[k + i], i * 3); g.attributes.position.needsUpdate = true; g.setDrawRange(0, n); }; };
  const ribbon = (N, c) => { const g = new T.BufferGeometry(), a = new Float32Array(N * 6), ix = []; for (let i = 0; i < N - 1; i++) ix.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2); g.setAttribute('position', new T.BufferAttribute(a, 3)); g.setIndex(ix); const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: c, side: T.DoubleSide, fog: false })); m.frustumCulled = false; scene.add(m);
    return (pts, w) => { const n = Math.min(N, pts.length), off = pts.length - n; for (let i = 0; i < n; i++) { const p = pts[off + i], b = pts[off + Math.max(0, i - 1)], e = pts[off + Math.min(n - 1, i + 1)], x = e[0] - b[0], y = e[1] - b[1], l = Math.hypot(x, y) || 1, k = w * Math.min(1, i / 60), nx = -y / l * k, ny = x / l * k; a.set([p[0] - nx, p[1] - ny, p[2], p[0] + nx, p[1] + ny, p[2]], i * 6); } g.attributes.position.needsUpdate = true; g.setDrawRange(0, Math.max(0, n - 1) * 6); }; };
  const plan = wire(1600, 0x2a1a10, 0.6), trail = ribbon(500, BLUE), thread = wire(500, BLUE, 1);
  const fix = new T.InstancedMesh(new T.SphereGeometry(0.03, 10, 8), new T.MeshBasicMaterial({ color: BONE }), 40); fix.frustumCulled = false; scene.add(fix);
  const pad = put(new T.CylinderGeometry(1.5, 2.3, 4, 8), stone, 0, 0, -1.95), padR = put(new T.TorusGeometry(1.1, 0.035, 8, 64), new T.MeshBasicMaterial({ color: BONE }), 0, 0, 0.06, false); pad.castShadow = true;
  for (const [x, y, z] of G.beacons) { const b = H(x, y), o = put(new T.CylinderGeometry(0.05, 0.16, z - b, 6), dark, x, y, (z + b) / 2); o.castShadow = true; put(new T.OctahedronGeometry(0.26), new T.MeshBasicMaterial({ color: BONE }), x, y, z); }
  // sand carried on the simulated wind
  const NS = 420, S = line(NS * 2, 0xffdcae, 0.34, T.LineSegments), grains = Array.from({ length: NS }, () => [rnd.u() * 44 - 22, rnd.u() * 44 - 22, rnd.u() * rnd.u() * 9 - 2]);

  const O = G.gateSize.outer, I = G.gateSize.inner, sh = new T.Shape(); sh.moveTo(-O, -O); sh.lineTo(O, -O); sh.lineTo(O, O); sh.lineTo(-O, O); const ho = new T.Path(); ho.moveTo(-I, -I); ho.lineTo(-I, I); ho.lineTo(I, I); ho.lineTo(I, -I); sh.holes.push(ho);
  const frame = new T.ExtrudeGeometry(sh, { depth: 0.34, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.03, bevelSegments: 1 }); frame.translate(0, 0, -0.17); frame.rotateY(Math.PI / 2); frame.rotateX(Math.PI / 2);
  let gates = [], off = null, yaw = 0, pitch = 0, orbit = 0, sx = 0, sy = 0, dist = 1, clock = 0, drag = null;
  canvas.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (!drag) return; yaw -= (e.clientX - drag[0]) * 0.005; pitch = Math.min(0.8, Math.max(-0.3, pitch + (e.clientY - drag[1]) * 0.004)); drag = [e.clientX, e.clientY]; });
  for (const x of ['pointerup', 'pointercancel']) canvas.addEventListener(x, () => { drag = null; });

  const load = race => {
    for (const g of gates) scene.remove(g.o); off = null; yaw = pitch = 0;
    gates = race.course.gates.map(g => { const o = new T.Group(), m = lam(DARK), f = new T.Mesh(frame, m); f.castShadow = true; o.add(f); const b = H(g.p[0], g.p[1]) - 0.3, len = g.p[2] - O - b; for (const s of [1, -1]) { const leg = new T.Mesh(new T.BoxGeometry(0.2, 0.13, len), dark); leg.position.set(0, s * (O - 0.15), -O - len / 2); leg.castShadow = true; o.add(leg); } o.position.set(...g.p); o.rotation.z = g.yaw; scene.add(o); return { o, m }; });
    plan(Array.from({ length: 1600 }, (_, i) => race.traj.at(race.traj.total * i / 1599).p)); const s = race.course.start; pad.position.set(s[0], s[1], -1.95); padR.position.set(s[0], s[1], 0.06);
  };
  const o3 = new T.Object3D(), v = new T.Vector3(), set = (o, p, q) => { o.position.set(...p); o.quaternion.set(q[1], q[2], q[3], q[0]); };
  // view: brief | chase | fpv | over. free = screen edges covered by panels
  const draw = (race, dt, fixes, path, view, free, spin) => {
    const w = innerWidth, h = innerHeight, dpr = Math.min(2, devicePixelRatio), key = w + 'x' + h + dpr, p = race.quad.p, e = race.ekf, tick = race.calm ? dt : Math.min(0.1, spin), wide = view === 'brief' || view === 'over';
    if (canvas.dataset.k !== key) { canvas.dataset.k = key; r.setPixelRatio(dpr); r.setSize(w, h, false); cam.aspect = w / h; }
    set(drone, p, race.quad.q); set(ghost, e.p, e.q); drone.visible = view !== 'fpv'; ghost.visible = drone.visible && norm(sub(e.p, p)) > 0.1;
    gates.forEach((g, i) => { const bad = race.hitGate === i || race.results.some(x => !x.ok && x.gate % gates.length === i), next = race.next < race.total && race.next % gates.length === i; g.m.color.set(bad ? RUST : next ? 0x0c2a66 : DARK); g.m.emissive.set(bad ? 0x4a1204 : next ? 0x1f63e0 : 0); });
    fixes = fixes.filter(x => Math.hypot(x[0] - cam.position.x, x[1] - cam.position.y, x[2] - cam.position.z) > 6); fixes.forEach((x, i) => { o3.position.set(...x); o3.updateMatrix(); fix.setMatrixAt(i, o3.matrix); }); fix.count = fixes.length; fix.instanceMatrix.needsUpdate = true; trail(path, 0.028); thread(path);
    const cx = wide ? 0 : p[0], cy = wide ? 0 : p[1]; sun.position.set(cx, cy, 0).addScaledVector(SUN, 110); sun.target.position.set(cx, cy, 0);
    const k = 1 - Math.exp(-Math.min(0.1, spin) * 5), narrow = Math.max(1, 1.45 / ((w - free.r) / Math.max(200, h - free.b))); sx += (free.r / 2 - sx) * k; sy += (free.b / 2 - sy) * k; dist += (narrow - dist) * k;
    if (view === 'fpv') { cam.clearViewOffset(); const R = G.m.rotm(race.quad.q), c = Math.cos(0.35), s = Math.sin(0.35), f = [0, 1, 2].map(i => R[3 * i] * c + R[3 * i + 2] * s); cam.fov = 92; cam.up.set(...[0, 1, 2].map(i => R[3 * i + 2] * c - R[3 * i] * s)); cam.position.set(...p.map((x, i) => x + 0.15 * f[i])); cam.lookAt(v.set(...p.map((x, i) => x + 5 * f[i]))); }
    else if (wide) { if (!drag) orbit += tick * 0.01 * (view === 'brief' && !race.calm); const top = view === 'over', a = -Math.PI / 2 + orbit + yaw, el = Math.max(0.03, (top ? 0.6 : 0.095) + pitch), R = (top ? 62 : 58) * Math.min(1.9, dist); cam.fov = top ? 44 : 40; cam.up.set(0, 0, 1); cam.position.set(R * Math.cos(a) * Math.cos(el), R * Math.sin(a) * Math.cos(el), R * Math.sin(el)); cam.position.z = Math.max(cam.position.z, H(cam.position.x, cam.position.y) + 3); cam.lookAt(0, 0, top ? 2 : cam.position.z + R * 0.085); }
    else { const a = (race.yawRef ?? race.course.yaw) + yaw, el = Math.max(-0.1, 0.13 + pitch), D = 4.6 * Math.min(1.35, dist); v.set(-D * Math.cos(a) * Math.cos(el), -D * Math.sin(a) * Math.cos(el), D * Math.sin(el)); off = off ? off.lerp(v, 1 - Math.exp(-dt * 5)) : v.clone(); if (drag) off.copy(v); cam.fov = 58; cam.up.set(0, 0, 1); cam.position.set(...p).add(off); cam.position.z = Math.max(0.35, cam.position.z); cam.lookAt(p[0] + 1.6 * Math.cos(a), p[1] + 1.6 * Math.sin(a), p[2] + 0.45); }
    if (view !== 'fpv') cam.setViewOffset(w, h, sx, sy, w, h); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const wd = race.t && race.windModel.now ? race.windModel.now : [race.cfg.wind * Math.cos(race.cfg.windDir), race.cfg.wind * Math.sin(race.cfg.windDir), 0], ws = Math.hypot(wd[0], wd[1]); clock += tick; makeWorld.sand.t.value = clock; makeWorld.sand.w.value.set(race.cfg.wind * Math.cos(race.cfg.windDir), race.cfg.wind * Math.sin(race.cfg.windDir));
    const c = cam.position; grains.forEach((s, i) => { for (let j = 0; j < 3; j++) { s[j] += wd[j] * tick; if (j < 2) { while (s[j] < c.getComponent(j) - 22) s[j] += 44; while (s[j] > c.getComponent(j) + 22) s[j] -= 44; } } if (s[2] > 7 || s[2] < -2.6) s[2] = -2 + 7 * rnd.u() * rnd.u(); S.a.set([s[0], s[1], s[2], s[0] + wd[0] * 0.05, s[1] + wd[1] * 0.05, s[2] + wd[2] * 0.05], i * 6); }); S.g.attributes.position.needsUpdate = true; S.g.setDrawRange(0, ws < 0.5 ? 0 : 2 * Math.round(NS * Math.min(1, 0.25 + ws / 14)));
    r.render(scene, cam);
  };
  const where = p => { v.set(...p).project(cam); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, front: v.z < 1 }; };
  return { load, draw, where };
};

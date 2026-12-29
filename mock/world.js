// The scene: a mirrored salt flat at midday. z is up, metres.
globalThis.makeWorld = canvas => {
  const G = GNC, { sub, norm } = G.m, T = THREE, HZ = 0xeae6df, INK = 0x0b0f12, HOT = 0xff4a1f, EST = 0x1546e0;
  const r = new T.WebGLRenderer({ canvas, antialias: true });
  r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
  const scene = new T.Scene(), world = new T.Group(), cam = new T.PerspectiveCamera(50, 1, 0.1, 2400), rnd = new G.m.Rng(11);
  scene.fog = new T.Fog(HZ, 60, 1150); scene.add(world); cam.up.set(0, 0, 1);
  const lam = (c, o) => new T.MeshLambertMaterial({ color: c, ...o }), white = lam(0xf7f7f4, { emissive: 0x36383a });
  const put = (geo, m, x, y, z, up = true) => { const o = new T.Mesh(geo, m); if (up) o.rotation.x = Math.PI / 2; o.position.set(x, y, z); world.add(o); return o; };
  const sun = new T.DirectionalLight(0xfff0dc, 0.62); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 140 });
  world.add(new T.HemisphereLight(0xe9f3fb, 0xb9c2c6, 0.62), sun, sun.target);

  // sky
  world.add(new T.Mesh(new T.SphereGeometry(1600, 48, 32), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, vertexShader: 'varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 d;float h(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
    void main(){vec3 v=normalize(d);float z=max(v.z,0.);vec3 c=mix(vec3(.918,.902,.875),vec3(.72,.835,.90),smoothstep(0.,.2,z));c=mix(c,vec3(.36,.60,.78),smoothstep(.12,.75,z));
    vec2 p=v.xy/(z+.12);p=vec2(p.x*.55+p.y*.25,p.y*2.2-p.x*.4);float s=n(p)*.5+n(p*2.3)*.3+n(p*5.1)*.2;c=mix(c,vec3(1.),smoothstep(.5,.85,s)*.6*smoothstep(.02,.22,z));gl_FragColor=vec4(c,1.);}` })));

  // three mountain ranges, paler with distance
  const range = (R, top, seed, lit, dark) => {
    const N = 720, M = 16, pos = [], col = [], idx = [], A = new T.Color(lit), B = new T.Color(dark), c = new T.Color();
    const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7 + seed * 17.3) * 43758.5453; return s - Math.floor(s); }, vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b; };
    const hgt = (x, y) => { let s = 0, w = 0.5, f = 1 / 210, g = 1; for (let i = 0; i < 6; i++) { const q = (1 - Math.abs(2 * vn(x * f, y * f) - 1)) ** 2 * g; s += q * w; g = Math.min(1, q * 1.6); w *= 0.5; f *= 2.1; } return s; };
    for (let i = 0; i <= N; i++) for (let k = 0; k < M; k++) { const a = i / N * 2 * Math.PI, u = k / (M - 1), rr = R + 210 * u, h = top * 1.45 * hgt(rr * Math.cos(a), rr * Math.sin(a)) * Math.sin(u * Math.PI / 2) ** 0.8; pos.push(rr * Math.cos(a), rr * Math.sin(a), h - 0.5); }
    for (let i = 0; i < N; i++) for (let k = 0; k < M - 1; k++) { const a = i * M + k; idx.push(a, a + 1, a + M, a + 1, a + M + 1, a + M); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const n = g.attributes.normal; for (let i = 0; i < n.count; i++) { const s = n.getZ(i) < 0 ? -1 : 1, d = s * (n.getX(i) * -0.75 + n.getY(i) * -0.3 + n.getZ(i) * 0.45); c.copy(B).lerp(A, Math.min(1, Math.max(0, 0.42 + 0.95 * d))); col.push(c.r, c.g, c.b); }
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); world.add(new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, fog: false })));
  };
  range(900, 235, 3, 0xe2e5e5, 0xb9cad6); range(660, 100, 8, 0xd9dedf, 0x9fb5c4);

  // the settlement on the far shore: one great ring, spires, terraces with trees
  const ring = new T.Mesh(new T.TorusGeometry(92, 2.6, 20, 200), white); ring.position.set(-120, 470, 58); ring.rotation.set(Math.PI / 2, 0.42, 0, 'XYZ'); world.add(ring);
  const spire = (x, y, h, w) => { const p = [[w, 0], [w * 0.55, h * 0.25], [w * 0.34, h * 0.6], [w * 0.2, h * 0.9], [0.02, h]].map(q => new T.Vector2(...q)); put(new T.LatheGeometry(new T.SplineCurve(p).getPoints(20), 20), white, x, y, 0); if (h > 60) put(new T.CylinderGeometry(w * 1.5, w * 0.7, 2.2, 32), white, x, y, h * 0.62); };
  const crown = new T.IcosahedronGeometry(1, 2), leaf = lam(0x6d8f74);
  const isle = (x, y, R, trees) => { put(new T.CylinderGeometry(R, R * 1.04, 2.4, 64), white, x, y, 1.2); put(new T.CylinderGeometry(R * 0.8, R * 0.8, 2, 64), white, x, y, 3.2); for (let i = 0; i < trees * 2.4; i++) { const a = rnd.u() * 6.28, q = R * (0.3 + 0.6 * rnd.u()), s = R * 0.035 + 0.7 + 1.5 * rnd.u() ** 2, o = put(crown, leaf, x + q * Math.cos(a), y + q * Math.sin(a), (q > R * 0.8 ? 2.4 : 4.2) + s * 0.7, false); o.scale.set(s, s, s * (1 + 0.9 * rnd.u())); } };
  for (let i = 0; i < 6; i++) { // clusters around the whole horizon, so every heading has something to see
    const a = Math.PI / 2 - 0.12 + i * Math.PI / 3, R = 330 + 90 * rnd.u(), cx = R * Math.cos(a), cy = R * Math.sin(a), n = i ? 4 : 8;
    isle(cx, cy, i ? 34 : 52, i ? 26 : 40);
    for (let k = 0; k < n; k++) spire(cx + (rnd.u() - 0.5) * 80, cy + (rnd.u() - 0.5) * 60, 28 + 92 * rnd.u() ** 1.6, 2.6 + 2.2 * rnd.u());
  }
  for (const [x, y, R, n] of [[-88, 72, 11, 9], [96, 60, 14, 12], [74, -92, 10, 8], [-100, -58, 13, 10]]) isle(x, y, R, n);

  // ground: reflection rendered from a flipped world, sampled in screen space
  const rt = new T.WebGLRenderTarget(4, 4), U = { m: { value: rt.texture }, s: { value: new T.Vector2(1, 1) } };
  const ground = new T.Mesh(new T.PlaneGeometry(3200, 3200), new T.ShaderMaterial({
    uniforms: U, extensions: { derivatives: true }, vertexShader: 'varying vec3 w;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
    fragmentShader: `uniform sampler2D m;uniform vec2 s;varying vec3 w;
    vec2 h(vec2 p){return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453);}
    float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i).x,h(i+vec2(1,0)).x,f.x),mix(h(i+vec2(0,1)).x,h(i+vec2(1,1)).x,f.x),f.y);}
    float edge(vec2 x){vec2 i=floor(x),f=fract(x),mg,mr;float md=8.;for(int a=-1;a<=1;a++)for(int b=-1;b<=1;b++){vec2 g=vec2(a,b),r=g+h(i+g)*.8-f;float d=dot(r,r);if(d<md){md=d;mr=r;mg=g;}}md=8.;for(int a=-2;a<=2;a++)for(int b=-2;b<=2;b++){vec2 g=mg+vec2(a,b),r=g+h(i+g)*.8-f;if(dot(mr-r,mr-r)>.00001)md=min(md,dot(.5*(mr+r),normalize(r-mr)));}return md;}
    void main(){vec3 e=cameraPosition-w;float d=length(e),c=e.z/d;float pool=smoothstep(.38,.62,n(w.xy*.035)*.65+n(w.xy*.11)*.35);
    vec2 q=w.xy*.3+.25*vec2(n(w.xy*.9),n(w.xy*.9+7.));float px=fwidth(q.x)+fwidth(q.y),v=edge(q),l=(1.-smoothstep(.002,.018+px*.8,v))*(1.-smoothstep(.12,.9,px));
    vec2 uv=gl_FragCoord.xy/s;uv.y+=(n(w.xy*2.)-.5)*.006*(1.-pool);vec3 R=texture2D(m,uv).rgb;
    float k=mix(.34,.80,pool)*mix(1.,.62,c)*(1.-l*.55);k=mix(k,.86,smoothstep(40.,260.,d));
    vec3 salt=vec3(.895,.905,.905)-.035*n(w.xy*1.7);vec3 o=mix(salt,R*vec3(.95,.975,.985),k)+l*mix(.03,.07,pool);
    gl_FragColor=vec4(mix(o,vec3(.918,.902,.875),smoothstep(500.,1500.,d)*.6),1.);}` }));
  const shade = new T.Mesh(new T.PlaneGeometry(200, 200), new T.ShadowMaterial({ color: 0x24404f, opacity: 0.3 })); shade.position.z = 0.01; shade.receiveShadow = true;
  scene.add(ground, shade);

  // drone, twice real size as in the current app
  const mk = ghost => {
    const g = new T.Group(), m = (c, s = 60) => ghost ? new T.MeshBasicMaterial({ color: EST, transparent: true, opacity: 0.5, depthWrite: false }) : new T.MeshPhongMaterial({ color: c, shininess: s, specular: 0x5c6a72 }), add = (geo, mat, x, y, z) => { const o = new T.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = !ghost; g.add(o); return o; };
    const hull = add(new T.SphereGeometry(0.1, 32, 20), m(0xf3f4f2), 0, 0, 0.012); hull.scale.set(1.15, 0.42, 0.3);
    const belly = add(new T.SphereGeometry(0.1, 32, 20), m(0x14191d), 0.004, 0, 0.002); belly.scale.set(1.13, 0.43, 0.3);
    const fin = add(new T.BoxGeometry(0.075, 0.007, 0.03), m(HOT), -0.055, 0, 0.044); fin.rotation.y = -0.3; add(new T.SphereGeometry(0.018, 16, 12), m(0x0a1016, 200), 0.105, 0, 0.01);
    for (const s of [1, -1]) { const a = add(new T.BoxGeometry(0.25, 0.013, 0.008), m(0x1b2227), 0, 0, 0.012); a.rotation.z = s * Math.PI / 4; }
    G.vehicle.mx.forEach((x, i) => { const y = G.vehicle.my[i], X = x * 0.092, Y = y * 0.092; add(new T.TorusGeometry(0.064, 0.0042, 10, 48), m(x > 0 ? 0xf3f4f2 : HOT), X, Y, 0.022); const p = add(new T.CircleGeometry(0.06, 32), new T.MeshBasicMaterial({ color: ghost ? EST : 0x33424b, transparent: true, opacity: ghost ? 0.15 : 0.2, side: T.DoubleSide, depthWrite: false }), X, Y, 0.024); p.castShadow = false; const h = add(new T.CylinderGeometry(0.012, 0.014, 0.022, 14), m(0x1b2227), X, Y, 0.016); h.rotation.x = Math.PI / 2; });
    g.scale.setScalar(2); world.add(g); return g;
  };
  const drone = mk(false), ghost = mk(true);
  const ribbon = (N, c, o) => { const g = new T.BufferGeometry(), a = new Float32Array(N * 6), ix = []; for (let i = 0; i < N - 1; i++) ix.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2); g.setAttribute('position', new T.BufferAttribute(a, 3)); g.setIndex(ix); const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: c, side: T.DoubleSide, transparent: true, opacity: o, fog: false })); m.frustumCulled = false; world.add(m);
    return (pts, w) => { const n = Math.min(N, pts.length), off = pts.length - n; for (let i = 0; i < n; i++) { const p = pts[off + i], b = pts[off + Math.max(0, i - 1)], e = pts[off + Math.min(n - 1, i + 1)], x = e[0] - b[0], y = e[1] - b[1], l = Math.hypot(x, y) || 1, k = w * Math.min(1, i / 60), nx = -y / l * k, ny = x / l * k; a.set([p[0] - nx, p[1] - ny, p[2], p[0] + nx, p[1] + ny, p[2]], i * 6); } g.attributes.position.needsUpdate = true; g.setDrawRange(0, Math.max(0, n - 1) * 6); }; };
  // one-pixel lines keep the paths visible at a distance; the ribbon gives the trail weight up close
  const wire = (N, c, o) => { const g = new T.BufferGeometry(), a = new Float32Array(N * 3); g.setAttribute('position', new T.BufferAttribute(a, 3)); const l = new T.Line(g, new T.LineBasicMaterial({ color: c, transparent: true, opacity: o, fog: false })); l.frustumCulled = false; world.add(l); return pts => { const n = Math.min(N, pts.length), k = pts.length - n; for (let i = 0; i < n; i++) a.set(pts[k + i], i * 3); g.attributes.position.needsUpdate = true; g.setDrawRange(0, n); }; };
  const plan = wire(1600, INK, 0.6), trail = ribbon(500, HOT, 0.95), thread = wire(500, HOT, 1);
  const fix = new T.InstancedMesh(new T.SphereGeometry(0.032, 10, 8), new T.MeshBasicMaterial({ color: INK }), 40); fix.frustumCulled = false; world.add(fix);
  const pad = put(new T.CylinderGeometry(1.5, 1.6, 0.1, 64), white, 0, 0, 0.05), padR = put(new T.TorusGeometry(1.05, 0.04, 8, 64), lam(HOT), 0, 0, 0.1, false);
  for (const [x, y, z] of G.beacons) { put(new T.CylinderGeometry(0.04, 0.12, z, 12), white, x, y, z / 2); put(new T.SphereGeometry(0.2, 20, 14), new T.MeshBasicMaterial({ color: EST }), x, y, z); }

  const rr = (P, h, q) => { P.moveTo(-h + q, -h); P.lineTo(h - q, -h); P.quadraticCurveTo(h, -h, h, -h + q); P.lineTo(h, h - q); P.quadraticCurveTo(h, h, h - q, h); P.lineTo(-h + q, h); P.quadraticCurveTo(-h, h, -h, h - q); P.lineTo(-h, -h + q); P.quadraticCurveTo(-h, -h, -h + q, -h); return P; };
  const sh = rr(new T.Shape(), G.gateSize.outer, 0.22); sh.holes.push(rr(new T.Path(), G.gateSize.inner, 0.1));
  const frame = new T.ExtrudeGeometry(sh, { depth: 0.2, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 8 }); frame.translate(0, 0, -0.1); frame.rotateY(Math.PI / 2); frame.rotateX(Math.PI / 2);
  let gates = [], off = null, yaw = 0, pitch = 0, orbit = 0, sx = 0, sy = 0, dist = 1;
  let drag = null; canvas.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (!drag) return; yaw -= (e.clientX - drag[0]) * 0.005; pitch = Math.min(0.8, Math.max(-0.3, pitch + (e.clientY - drag[1]) * 0.004)); drag = [e.clientX, e.clientY]; });
  for (const x of ['pointerup', 'pointercancel']) canvas.addEventListener(x, () => { drag = null; });

  const load = race => {
    for (const g of gates) world.remove(g.o); off = null; yaw = pitch = 0;
    gates = race.course.gates.map(g => { const o = new T.Group(), m = lam(0xffffff), f = new T.Mesh(frame, m); f.castShadow = true; o.add(f); const len = g.p[2] - 1.3, leg = new T.Mesh(new T.CylinderGeometry(0.035, 0.06, len, 12), white); leg.rotation.x = Math.PI / 2; leg.position.z = -1.3 - len / 2; leg.castShadow = true; o.add(leg); o.position.set(...g.p); o.rotation.z = g.yaw; world.add(o); return { o, m }; });
    plan(Array.from({ length: 1600 }, (_, i) => race.traj.at(race.traj.total * i / 1599).p));
    const s = race.course.start; pad.position.set(s[0], s[1], 0.05); padR.position.set(s[0], s[1], 0.1);
  };
  const o3 = new T.Object3D(), v = new T.Vector3(), set = (o, p, q) => { o.position.set(...p); o.quaternion.set(q[1], q[2], q[3], q[0]); };
  // view: brief | chase | fpv | over. free = screen rectangle left clear of panels
  const draw = (race, dt, fixes, path, view, free, spin) => {
    const w = innerWidth, h = innerHeight, dpr = Math.min(2, devicePixelRatio), key = w + 'x' + h + dpr;
    if (canvas.dataset.k !== key) { canvas.dataset.k = key; r.setPixelRatio(dpr); r.setSize(w, h, false); rt.setSize(Math.round(w * dpr * 0.6), Math.round(h * dpr * 0.6)); U.s.value.set(w * dpr, h * dpr); cam.aspect = w / h; }
    const p = race.quad.p, e = race.ekf; set(drone, p, race.quad.q); set(ghost, e.p, e.q); drone.visible = view !== 'fpv'; ghost.visible = drone.visible && norm(sub(e.p, p)) > 0.1;
    gates.forEach((g, i) => { const bad = race.hitGate === i || race.results.some(x => !x.ok && x.gate % gates.length === i), next = race.next < race.total && race.next % gates.length === i; g.m.color.set(bad ? INK : next ? HOT : 0xffffff); g.m.emissive.set(bad ? 0 : next ? 0x5a1200 : 0x4a4c4e); });
    fixes = fixes.filter(x => Math.hypot(x[0] - cam.position.x, x[1] - cam.position.y, x[2] - cam.position.z) > 6); fixes.forEach((x, i) => { o3.position.set(...x); o3.updateMatrix(); fix.setMatrixAt(i, o3.matrix); }); fix.count = fixes.length; fix.instanceMatrix.needsUpdate = true; trail(path, 0.032); thread(path);
    const cx = view === 'brief' || view === 'over' ? 0 : p[0], cy = view === 'brief' || view === 'over' ? 0 : p[1]; sun.position.set(cx - 30, cy - 22, 52); sun.target.position.set(cx, cy, 0);
    const k = 1 - Math.exp(-Math.min(0.1, spin) * 5), narrow = Math.max(1, 1.45 / ((w - free.r) / Math.max(200, h - free.b)));
    sx += (free.r / 2 - sx) * k; sy += (free.b / 2 - sy) * k; dist += (narrow - dist) * k; if (view === 'fpv') cam.clearViewOffset(); 
    if (view === 'fpv') { const R = G.m.rotm(race.quad.q), c = Math.cos(0.35), s = Math.sin(0.35), f = [0, 1, 2].map(i => R[3 * i] * c + R[3 * i + 2] * s); cam.fov = 92; cam.up.set(...[0, 1, 2].map(i => R[3 * i + 2] * c - R[3 * i] * s)); cam.position.set(...p.map((x, i) => x + 0.15 * f[i])); cam.lookAt(v.set(...p.map((x, i) => x + 5 * f[i]))); }
    else if (view === 'brief' || view === 'over') { if (!drag) orbit += Math.min(0.1, spin) * 0.025 * (view === 'brief' && !race.calm); const top = view === 'over', a = -Math.PI / 2 + 0.25 + orbit + yaw, el = Math.max(0.05, (top ? 0.62 : 0.17) + pitch), R = (top ? 62 : 56) * Math.min(1.9, dist); cam.fov = 44; cam.up.set(0, 0, 1); cam.position.set(R * Math.cos(a) * Math.cos(el), R * Math.sin(a) * Math.cos(el), R * Math.sin(el)); cam.lookAt(0, 0, top ? 2 : 4); }
    else { const a = (race.yawRef ?? race.course.yaw) + yaw, el = Math.max(-0.1, 0.17 + pitch), D = 4.4 * Math.min(1.35, dist); v.set(-D * Math.cos(a) * Math.cos(el), -D * Math.sin(a) * Math.cos(el), D * Math.sin(el)); off = off ? off.lerp(v, 1 - Math.exp(-dt * 5)) : v.clone(); if (drag) off.copy(v); cam.fov = 58; cam.up.set(0, 0, 1); cam.position.set(...p).add(off); cam.position.z = Math.max(0.35, cam.position.z); cam.lookAt(p[0] + 1.6 * Math.cos(a), p[1] + 1.6 * Math.sin(a), p[2] + 0.35); }
    if (view !== 'fpv') cam.setViewOffset(w, h, sx, sy, w, h); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    ground.visible = shade.visible = false; world.scale.z = -1; r.setRenderTarget(rt); r.render(scene, cam);
    ground.visible = shade.visible = true; world.scale.z = 1; r.setRenderTarget(null); r.shadowMap.needsUpdate = true; r.render(scene, cam);
  };
  const where = p => { v.set(...p).project(cam); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, front: v.z < 1 }; };
  return { load, draw, where };
};

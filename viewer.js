{
const G = GNC, $ = id => document.getElementById(id), { sub, norm } = G.m;
const dark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- settings ----------
const cfg = { ...G.defaults };
const presets = {
  'Race day': {}, 'Storm': { wind: 14, gust: 12 }, 'Noisy, no camera': { camera: false, noise: 3 },
  'Raw GPS': { nav: 'raw' }, 'Flat out': { pace: 2.2, wind: 8 }, 'Bad sensors': { surprise: 4 },
};
const live = new Set(['wind', 'gust', 'nav', 'gps', 'camera', 'baro', 'mag', 'radio']);
const units = { pace: x => x.toFixed(1) + '×', wind: x => x + ' m/s', gust: x => x + ' m/s', noise: x => x + '×', surprise: x => x === 1 ? 'no' : x + '×' };
$('course').innerHTML = Object.entries(G.courseNames).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
$('nav').innerHTML = Object.entries(G.steering).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
$('presets').innerHTML = Object.keys(presets).map(k => `<button type="button" data-p="${k}">${k}</button>`).join('');
const keys = ['course', 'laps', 'pace', 'wind', 'gust', 'noise', 'surprise', 'nav', 'gps', 'camera', 'baro', 'mag', 'radio', 'seed'];
const show = () => {
  for (const k of keys) { const e = $(k); if (e.type === 'checkbox') e.checked = cfg[k]; else e.value = cfg[k]; if (units[k]) $('o-' + k).textContent = units[k](cfg[k]); }
  for (const b of $('presets').children) { const want = { ...G.defaults, ...presets[b.dataset.p] }; b.setAttribute('aria-pressed', keys.every(k => k === 'seed' || k === 'course' || k === 'laps' || want[k] === cfg[k])); }
};
for (const k of keys) $(k).addEventListener(units[k] ? 'input' : 'change', () => {
  const e = $(k); let v = e.type === 'checkbox' ? e.checked : k === 'course' || k === 'nav' ? e.value : +e.value;
  if (k === 'seed') v = Math.min(99999, Math.max(1, Math.round(v) || 1));
  cfg[k] = v; show();
  if (live.has(k)) race.cfg[k] = v; else restart();
});
$('presets').addEventListener('click', e => { const p = e.target.dataset.p; if (p) { Object.assign(cfg, G.defaults, presets[p], { seed: cfg.seed, course: cfg.course, laps: cfg.laps }); restart(); } });
$('panel').addEventListener('submit', e => e.preventDefault());
$('dice').onclick = () => { cfg.seed = 1 + Math.floor(Math.random() * 9999); restart(); };
$('again').onclick = () => restart();
$('retry').onchange = () => { if (!$('retry').checked && next) { next = null; say(); setPlay(false); } };
$('forget').onclick = () => { lessons = null; restart(); };
$('play').onclick = () => { if (next) { fly(); setPlay(true); } else if (race.done) restart(); else setPlay(!playing); };
const setPlay = p => { playing = p; $('play').textContent = next ? 'Try it now' : race.done ? 'Fly again' : p ? 'Pause' : 'Play'; };

// ---------- scene ----------
let gl = null, playing = !calm, race, tried = [], next = null; // tried: failed attempts at this race; next: when to fly it again
let lessons = null, knows = ''; // what the drone has learned, and the settings it learned under
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const makeScene = () => {
  const r = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true });
  r.setPixelRatio(Math.min(2, devicePixelRatio));
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
  const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(62, 1, 0.05, 600); cam.up.set(0, 0, 1);
  const mat = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });
  const box = (w, d, h, m) => { const x = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), m); x.castShadow = true; return x; };
  const hemi = new THREE.HemisphereLight(0xffffff, 0x6a8a5a, 0.75), sun = new THREE.DirectionalLight(0xfff1d8, 0.75);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 120 });
  sc.add(hemi, sun, sun.target);
  // mown airfield
  const tex = document.createElement('canvas'); tex.width = tex.height = 256; const tx = tex.getContext('2d');
  tx.fillStyle = '#fff'; tx.fillRect(0, 0, 256, 256); tx.fillStyle = '#e6ebe0'; tx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 1500; i++) { tx.fillStyle = i % 2 ? '#0000000d' : '#ffffff30'; tx.fillRect(Math.random() * 256, Math.random() * 256, 2, 5); }
  const map = new THREE.CanvasTexture(tex); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(70, 70); map.anisotropy = 8;
  const turf = mat(0x5f9950, { map }), ground = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), turf); ground.receiveShadow = true; sc.add(ground);
  // tree line and hills
  const leaf = mat(0x3f7448), trunk = mat(0x6b4f3a), hill = mat(0x86ab8a), rnd = new G.m.Rng(5);
  for (let i = 0; i < 90; i++) {
    const a = i / 90 * Math.PI * 2 + rnd.u() * 0.05, R = 62 + 26 * rnd.u(), s = 3 + 3.5 * rnd.u(), t = new THREE.Group();
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(s * 0.62, 1), leaf); crown.position.z = s * 1.05; crown.scale.z = 1.3;
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, s, 6), trunk); st.rotation.x = Math.PI / 2; st.position.z = s / 2;
    t.add(crown, st); t.position.set(R * Math.cos(a), R * Math.sin(a), 0); sc.add(t);
  }
  for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2, h = new THREE.Mesh(new THREE.SphereGeometry(60, 20, 12), hill); h.scale.z = 0.25 + 0.2 * rnd.u(); h.position.set(230 * Math.cos(a), 230 * Math.sin(a), -4); sc.add(h); }
  // drone, drawn at twice real size so it can be seen; the referee uses the real 15 cm radius
  const mkDrone = ghost => {
    const g = new THREE.Group(), m = c => ghost ? new THREE.MeshBasicMaterial({ color: 0x2f86f0, transparent: true, opacity: 0.45, depthWrite: false }) : mat(c);
    const body = box(0.17, 0.075, 0.05, m(0x20262a)), pod = box(0.09, 0.06, 0.035, m(0xff5a1f)); pod.position.set(0.015, 0, 0.04); g.add(body, pod);
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), m(0x9fd8ff)); lens.position.set(0.09, 0, 0.02); g.add(lens);
    for (const s of [1, -1]) { const arm = box(0.26, 0.018, 0.014, m(0x2c3438)); arm.rotation.z = s * Math.PI / 4; g.add(arm); }
    G.vehicle.mx.forEach((x, i) => {
      const y = G.vehicle.my[i], p = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.004, 24), new THREE.MeshBasicMaterial({ color: ghost ? 0x2f86f0 : x > 0 ? 0xffffff : 0xff5a1f, transparent: true, opacity: ghost ? 0.3 : 0.6, depthWrite: false }));
      p.rotation.x = Math.PI / 2; p.position.set(x * 0.09, y * 0.09, 0.034); g.add(p);
      const mt = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.035, 10), m(0x8b979c)); mt.rotation.x = Math.PI / 2; mt.position.set(x * 0.09, y * 0.09, 0.012); g.add(mt);
    });
    if (ghost) g.traverse(o => { o.castShadow = false; }); g.scale.setScalar(2); sc.add(g); return g;
  };
  const drone = mkDrone(false), ghost = mkDrone(true);
  const line = (n, c, o) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: o })); l.frustumCulled = false; sc.add(l); return l; };
  const plan = line(1500, 0x14231b, 0.35);
  // flown path as a ribbon-like tube of quads: plain GL lines are one pixel wide
  const TR = 900, trailG = new THREE.BufferGeometry(), trailP = new Float32Array(TR * 6), idx = [];
  for (let i = 0; i < TR - 1; i++) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  trailG.setAttribute('position', new THREE.BufferAttribute(trailP, 3)); trailG.setIndex(idx);
  const trail = new THREE.Mesh(trailG, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })); trail.frustumCulled = false; sc.add(trail);
  // paths of earlier failed tries, joined end to end with the joins left out
  const scar = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xd3212c, transparent: true, opacity: 0.8 })); scar.frustumCulled = false; sc.add(scar);
  const scars = runs => { const v = []; for (const r of runs) for (let i = 1; i < r.length; i++) v.push(...r[i - 1], ...r[i]); scar.geometry.dispose(); scar.geometry = new THREE.BufferGeometry(); scar.geometry.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); };
  const fix = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffd21f }), 40); fix.frustumCulled = false; sc.add(fix);
  const NW = 70, streak = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 })), sp = new Float32Array(NW * 6), seeds = Array.from({ length: NW }, () => [Math.random() * 24 - 12, Math.random() * 24 - 12, Math.random() * 8 - 3]);
  streak.geometry.setAttribute('position', new THREE.BufferAttribute(sp, 3)); streak.frustumCulled = false; sc.add(streak);
  // launch pad and windsock
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.08, 40), mat(0x2b3a40)); pad.rotation.x = Math.PI / 2; pad.receiveShadow = true;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.05, 8, 40), mat(0xffffff)); ring.position.z = 0.05;
  const sock = new THREE.Group(), pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 4, 8), mat(0xe8eeea)); pole.rotation.x = Math.PI / 2; pole.position.z = 2; pole.castShadow = true;
  const cloth = new THREE.Group(); for (let i = 0; i < 5; i++) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.3 - 0.045 * (i + 1), 0.3 - 0.045 * i, 0.42, 14, 1, true), mat(i % 2 ? 0xffffff : 0xff5a1f, { side: THREE.DoubleSide })); c.rotation.z = -Math.PI / 2; c.position.x = 0.21 + 0.42 * i; c.castShadow = true; cloth.add(c); }
  cloth.position.z = 3.9; sock.add(pole, cloth);
  const padG = new THREE.Group(); padG.add(pad, ring); sc.add(padG, sock);
  // radio beacons: posts with a head that lights up while the filter is using them
  const heads = mat(0x2f86f0, { emissive: 0x2f86f0 });
  for (const [x, y, z] of G.beacons) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, z, 8), mat(0xdfe6e1)), head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), heads);
    post.rotation.x = Math.PI / 2; post.position.set(x, y, z / 2); post.castShadow = true; head.position.set(x, y, z); sc.add(post, head);
  }
  let gates = [], course = null, camPos = null, yaw = 0, pitch = 0, trailN = 0;
  const number = n => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.beginPath(); x.arc(64, 64, 60, 0, 7); x.fill(); x.fillStyle = '#14231b'; x.font = '800 74px Overpass,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(n, 64, 70); const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) })); s.scale.setScalar(0.95); return s; };
  const paint = () => {
    const d = dark(), sky = d ? 0x24404c : 0xc6e4ef; sc.background = new THREE.Color(sky); sc.fog = new THREE.Fog(sky, 70, 330);
    hemi.intensity = d ? 0.8 : 0.85; sun.intensity = d ? 0.6 : 0.75; sun.color.set(d ? 0xbfd6ff : 0xfff1d8); turf.color.set(d ? 0x3d6b48 : 0x6aa557); plan.material.color.set(d ? 0xffffff : 0x14231b);
  };
  paint();
  let drag = null;
  $('gl').addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; $('gl').setPointerCapture(e.pointerId); });
  $('gl').addEventListener('pointermove', e => { if (drag) { yaw -= (e.clientX - drag[0]) * 0.006; pitch = Math.min(0.9, Math.max(-0.35, pitch + (e.clientY - drag[1]) * 0.005)); drag = [e.clientX, e.clientY]; } });
  for (const x of ['pointerup', 'pointercancel']) $('gl').addEventListener(x, () => { drag = null; });

  const load = race => {
    if (course) for (const g of gates) sc.remove(g.g);
    course = race.course; camPos = null; trailN = 0; yaw = 0; pitch = 0;
    gates = course.gates.map((g, i) => {
      const o = new THREE.Group(), m = mat(0xff5a1f, { emissive: 0x3a1200 }), S = G.gateSize, mid = (S.inner + S.outer) / 2, w = S.outer - S.inner;
      for (const s of [1, -1]) { const v = box(0.16, w, 2 * S.outer, m), h = box(0.16, 2 * S.inner, w, m); v.position.y = s * mid; h.position.z = s * mid; o.add(v, h); const len = g.p[2] - S.outer; if (len > 0) { const leg = box(0.09, 0.09, len, mat(0xdfe6e1)); leg.position.set(0, s * mid, -S.outer - len / 2); o.add(leg); } }
      const n = number(i + 1); n.position.z = S.outer + 0.65; o.add(n); o.position.set(...g.p); o.rotation.z = g.yaw; sc.add(o); return { g: o, m };
    });
    const a = plan.geometry.attributes.position; for (let i = 0; i < 1500; i++) a.setXYZ(i, ...race.traj.at(race.traj.total * i / 1499).p); a.needsUpdate = true;
    padG.position.set(course.start[0], course.start[1], 0.0); sock.position.set(course.start[0] - 2, course.start[1] + 3, 0);
  };
  const obj = new THREE.Object3D(), tmp = V3(0, 0, 0);
  const draw = (race, dt, fixes, path) => {
    const w = $('stage').clientWidth, h = $('stage').clientHeight; if (r.domElement.dataset.s !== w + 'x' + h) { r.setSize(w, h, false); r.domElement.dataset.s = w + 'x' + h; cam.aspect = w / h; cam.updateProjectionMatrix(); }
    const q = race.quad, e = race.ekf, p = q.p, set = (o, p, q) => { o.position.set(...p); o.quaternion.set(q[1], q[2], q[3], q[0]); };
    set(drone, p, q.q); set(ghost, e.p, e.q);
    heads.color.set(race.cfg.radio ? 0x2f86f0 : 0x5b6a63); heads.emissive.set(race.cfg.radio ? 0x1a4f96 : 0x000000);
    const view = $('view').value; drone.visible = view !== 'fpv'; ghost.visible = view !== 'fpv' && norm(sub(e.p, p)) > 0.1;
    gates.forEach((g, i) => { const bad = race.hitGate === i || race.results.some(x => !x.ok && x.gate % gates.length === i); g.m.color.set(bad ? 0xb3122a : race.next < race.total && race.next % gates.length === i ? 0xffc21a : 0xff5a1f); });
    fixes.forEach((x, i) => { obj.position.set(...x); obj.updateMatrix(); fix.setMatrixAt(i, obj.matrix); }); fix.count = fixes.length; fix.instanceMatrix.needsUpdate = true;
    const n = Math.min(TR, path.length), off = path.length - n; for (let i = 0; i < n; i++) { const a = path[off + i], u = 0.035; trailP.set([a[0], a[1], a[2] - u, a[0], a[1], a[2] + u], i * 6); }
    trailG.attributes.position.needsUpdate = true; trailG.setDrawRange(0, Math.max(0, n - 1) * 6);
    const wd = race.windModel.now, ws = Math.hypot(wd[0], wd[1]); cloth.rotation.set(0, Math.max(0.05, 1.35 - ws * 0.14), Math.atan2(wd[1], wd[0]), 'ZYX');
    seeds.forEach((s, i) => { for (let k = 0; k < 3; k++) { const span = k === 2 ? 8 : 24; s[k] += wd[k] * dt; const c = p[k] + (k === 2 ? 1 : 0); while (s[k] < c - span / 2) s[k] += span; while (s[k] > c + span / 2) s[k] -= span; } const z = Math.max(0.1, s[2]); sp.set([s[0], s[1], z, s[0] + wd[0] * 0.09, s[1] + wd[1] * 0.09, z + wd[2] * 0.09], i * 6); }); streak.geometry.attributes.position.needsUpdate = true; streak.visible = ws > 0.5 && view !== 'over';
    sun.position.set(p[0] - 18, p[1] - 26, 48); sun.target.position.set(p[0], p[1], 0);
    if (view === 'fpv') {
      const R = G.m.rotm(q.q), c = Math.cos(0.35), s = Math.sin(0.35), f = [0, 1, 2].map(i => R[3 * i] * c + R[3 * i + 2] * s), u = [0, 1, 2].map(i => R[3 * i + 2] * c - R[3 * i] * s);
      cam.fov = 95; cam.up.set(...u); cam.position.set(p[0] + f[0] * 0.15, p[1] + f[1] * 0.15, p[2] + f[2] * 0.15); cam.lookAt(tmp.set(p[0] + 5 * f[0], p[1] + 5 * f[1], p[2] + 5 * f[2]));
    } else if (view === 'over') {
      const a = -Math.PI / 2 + yaw, el = 0.75 + pitch * 0.8, R = 58 / Math.min(1, Math.max(0.55, cam.aspect / 1.5)); cam.fov = 48; cam.up.set(0, 0, 1);
      cam.position.set(R * Math.cos(a) * Math.cos(el), R * Math.sin(a) * Math.cos(el), Math.max(3, R * Math.sin(el))); cam.lookAt(0, 0, 1);
    } else {
      const hd = race.yawRef ?? course.yaw, a = hd + yaw, el = 0.25 + pitch, D = 4.2, want = V3(p[0] - D * Math.cos(a) * Math.cos(el), p[1] - D * Math.sin(a) * Math.cos(el), Math.max(0.3, p[2] + D * Math.sin(el)));
      // ease the direction, not the position, so the drone stays the same size at any speed
      const rel = want.sub(tmp.set(...p)); camPos = camPos ? camPos.lerp(rel, 1 - Math.exp(-dt * 5)) : rel.clone();
      cam.fov = 66; cam.up.set(0, 0, 1); cam.position.set(...p).add(camPos); cam.position.z = Math.max(0.25, cam.position.z); cam.lookAt(p[0] + 1.6 * Math.cos(a), p[1] + 1.6 * Math.sin(a), p[2] + 0.25);
    }
    cam.updateProjectionMatrix(); r.render(sc, cam);
  };
  return { load, draw, paint, scars };
};
try { gl = makeScene(); } catch (e) { $('msg').hidden = false; $('msg').textContent = 'The 3D view needs WebGL and the three.js library. The race and charts still run.'; }

// ---------- charts ----------
const defs = [
  { title: 'Position error: GPS and filter', unit: 'm', dp: 2, min: 1, s: [['GPS fix error', 'gps', '--raw'], ['Filter error', 'est', '--est']] },
  { title: 'Filter error against its own bound', unit: 'cm', k: 100, dp: 0, min: 20, area: ['Its own 3-sigma bound', 'sig', '--band', 3], s: [['Filter error', 'est', '--est']] },
  { title: 'Wind: actual and worked out from drag', unit: 'm/s', dp: 1, min: 4, s: [['Actual', 'wind', '--raw'], ['Drone’s estimate', 'windEst', '--est']] },
];
$('charts').innerHTML = defs.map((d, i) => `<div><h3>${d.title}</h3><div class="leg" id="leg${i}"></div><canvas id="ch${i}" role="img" aria-label="${d.title}, over race time"></canvas></div>`).join('');
let hover = null;
defs.forEach((d, i) => { const c = $('ch' + i); c.addEventListener('pointermove', e => { const b = c.getBoundingClientRect(); hover = (e.clientX - b.left - 34) / (b.width - 42); charts(); }); c.addEventListener('pointerleave', () => { hover = null; charts(); }); });
const charts = () => {
  const L = race.log, probe = document.createElement('span'); document.body.append(probe);
  const col = v => { probe.style.color = `var(${v})`; return getComputedStyle(probe).color; }, C = Object.fromEntries(['--raw', '--est', '--band', '--line', '--mute', '--bg', '--ink'].map(v => [v, col(v)])); probe.remove();
  const tEnd = Math.max(8, L.length ? L[L.length - 1].t : 0), at = hover === null ? L.length - 1 : Math.min(L.length - 1, Math.max(0, Math.round(hover * tEnd * 50)));
  defs.forEach((d, i) => {
    const c = $('ch' + i), W = c.clientWidth, H = c.clientHeight, dpr = Math.min(2, devicePixelRatio), k = d.k || 1; if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H); x.font = '13px Overpass,sans-serif';
    const all = [...d.s.map(s => [s[1], 1]), ...(d.area ? [[d.area[1], d.area[3]]] : [])]; let top = d.min; for (const r of L) for (const [f, m] of all) top = Math.max(top, (r[f] || 0) * m * k);
    const nice = [1, 2, 4, 5, 10].map(n => n * 10 ** Math.floor(Math.log10(top))).find(n => n >= top); top = nice;
    const X = t => 34 + t / tEnd * (W - 42), Y = v => H - 22 - v / top * (H - 34);
    x.strokeStyle = C['--line']; x.fillStyle = C['--mute']; x.lineWidth = 1; x.textAlign = 'right'; x.textBaseline = 'middle';
    for (const f of [0, 0.5, 1]) { const y = Math.round(Y(top * f)) + 0.5; x.beginPath(); x.moveTo(34, y); x.lineTo(W - 8, y); x.stroke(); x.fillText(String(+(top * f).toFixed(2)), 28, y); }
    x.textBaseline = 'alphabetic'; x.textAlign = 'left'; x.fillText('0 s', 34, H - 4); x.textAlign = 'right'; x.fillText(tEnd.toFixed(0) + ' s', W - 8, H - 4);
    const step = Math.max(1, Math.floor(L.length / W / 1.5));
    if (d.area && L.length > 1) { x.fillStyle = C['--band']; x.beginPath(); x.moveTo(X(L[0].t), Y(0)); for (let j = 0; j < L.length; j += step) x.lineTo(X(L[j].t), Y(L[j][d.area[1]] * d.area[3] * k)); x.lineTo(X(L[L.length - 1].t), Y(0)); x.fill(); }
    for (const [, f, v] of d.s) { x.strokeStyle = C[v]; x.lineWidth = 2; x.lineJoin = 'round'; x.beginPath(); let on = false; for (let j = 0; j < L.length; j += step) { const val = L[j][f]; if (val === null) { on = false; continue; } x[on ? 'lineTo' : 'moveTo'](X(L[j].t), Y(val * k)); on = true; } x.stroke(); }
    const r = L[at]; if (r && hover !== null) { x.strokeStyle = C['--ink']; x.lineWidth = 1; x.beginPath(); x.moveTo(X(r.t), 10); x.lineTo(X(r.t), H - 22); x.stroke(); }
    const items = [...d.s, ...(d.area ? [d.area] : [])];
    $('leg' + i).innerHTML = items.map(s => { const v = r?.[s[1]]; return `<span><i style="background:var(${s[2]})"></i>${s[0]} ${v == null ? '–' : (v * k * (s[3] || 1)).toFixed(d.dp) + ' ' + d.unit}</span>`; }).join('') + (r && hover !== null ? `<span>at ${r.t.toFixed(1)} s</span>` : '');
  });
};

// ---------- race loop ----------
let acc = 0, fixes = [], path = [], lastFix = null, tick = 0, lastDraw = 0;
// Lessons last while the settings stay the same. A new seed keeps only those that hold for any race on the course.
const settings = seed => JSON.stringify({ ...cfg, seed: seed ? cfg.seed : 0 });
const restart = () => {
  if (lessons && knows !== settings(true)) lessons = JSON.stringify({ ...JSON.parse(knows), seed: 0 }) === settings(false) ? G.carryOver(cfg, lessons) : null;
  knows = settings(true); tried = []; fly();
};
const fly = () => {
  next = null; race = new G.Race({ ...cfg, lessons: $('retry').checked ? lessons : null }); acc = 0; fixes = []; path = []; lastFix = null; $('msg').hidden = !!gl; playing = playing || !calm; gl?.load(race); gl?.scars(tried); setPlay(playing); show(); hud(); charts();
};
const say = () => {
  const r = race, m = $('msg'); m.hidden = false;
  const best = r.lapTimes.length ? `, best lap ${Math.min(...r.lapTimes).toFixed(2)} s` : '';
  const how = { clean: `Clean race: ${r.time?.toFixed(2)} s${best}.`, missed: `Finished in ${r.time?.toFixed(2)} s with ${r.results.filter(x => !x.ok).length} gates missed.`, crash: `Crashed: ${r.why} after ${Math.max(0, r.t - G.HOLD).toFixed(1)} s.`, timeout: 'Ran out of time.' }[r.outcome];
  const n = tried.length, clean = r.outcome === 'clean', lines = [n > 1 || (n && clean) ? `Try ${clean ? n + 1 : n}: ${how}` : how];
  if (!clean && $('retry').checked) {
    if (lessons?.note) lines.push(lessons.note);
    if (next) lines.push('Flying again.'); else if (r.cfg.nav === 'raw') lines.push(`Still failing after ${n} tries. Raw GPS jumps around too much to fit through a gate, and differently each time, so there is no steady error to learn.`); else if (n >= G.learning.tries) lines.push(`Still failing after ${n} tries. Fly again to keep learning.`);
  } else if (clean && n) lines.push(`It learned from ${n} failed ${n > 1 ? 'tries' : 'try'}.`);
  m.replaceChildren(...lines.map(s => { const p = document.createElement('p'); p.textContent = s; return p; }));
};
const hud = () => {
  const r = race, t = r.time ?? Math.max(0, r.t - G.HOLD), w = r.windModel.now, e = norm(sub(r.ekf.p, r.quad.p));
  $('h-p').textContent = `${tried.length + (r.done && r.outcome !== 'clean' && tried.length ? 0 : 1)}${r.cfg.lessons ? ', learned path' : ''}`; $('h-t').textContent = r.t < G.HOLD ? 'Ready' : t.toFixed(1) + ' s'; $('h-g').textContent = `${r.results.filter(x => x.ok).length} / ${r.total}`;
  $('h-s').textContent = norm(r.quad.v).toFixed(1) + ' m/s'; $('h-e').textContent = e >= 10 ? e.toFixed(0) + ' m' : (e * 100).toFixed(0) + ' cm'; $('h-w').textContent = Math.hypot(w[0], w[1]).toFixed(1) + ' m/s';
};
const frame = now => {
  const dt = Math.min(0.05, (now - lastDraw) / 1000 || 0); lastDraw = now; let adv = 0;
  if (playing && !race.done) {
    acc += dt * +$('rate').value;
    while (acc >= G.DT && !race.done) {
      race.step(); acc -= G.DT; adv += G.DT;
      if (race.k % 10 === 0) path.push(race.quad.p.slice());
      if (race.lastGps && race.lastGps !== lastFix) { lastFix = race.lastGps; if (race.t > G.HOLD) fixes.push(lastFix.p); if (fixes.length > 25) fixes.shift(); }
    }
    if (race.done) {
      if (race.outcome !== 'clean') {
        tried.push(path);
        if ($('retry').checked) { lessons = G.learn(race, race.cfg.lessons); knows = settings(true); if (tried.length < G.learning.tries) next = { at: now + 5000 }; } // time to read what it learned
      }
      say(); setPlay(false); charts(); hud(); gl?.scars(tried);
    }
    if (++tick % 6 === 0) { hud(); charts(); }
  }
  gl?.draw(race, adv, fixes, path); if (next && now >= next.at) fly(), setPlay(true); requestAnimationFrame(frame);
};

// ---------- 40-race batch ----------
let job = 0;
$('run').onclick = () => {
  const id = ++job, c = { ...cfg }, learn = $('retry').checked, out = []; let known = null; $('cells').innerHTML = ''; $('run').textContent = 'Start over';
  const go = () => {
    if (id !== job) return; const seed = out.length + 1, from = known, all = learn ? G.attempts({ ...c, seed }, known) : { runs: [new G.Race({ ...c, seed }).run()] }, runs = all.runs, r = runs[runs.length - 1]; r.tries = runs.length; known = G.carryOver(c, all.lessons); out.push(r);
    const b = document.createElement('button'), ok = r.outcome === 'clean'; b.className = !ok ? 'no' : r.tries > 1 ? 'again' : 'ok'; b.textContent = (!ok ? '✕ ' : r.tries > 1 ? '↻ ' : '✓ ') + seed; b.title = b.ariaLabel = `Seed ${seed}: ` + runs.map((x, i) => `${runs.length > 1 ? `try ${i + 1} ` : ''}${x.outcome === 'clean' ? `clean, ${x.time.toFixed(2)} s` : x.why}`).join('; ');
    b.onclick = () => { Object.assign(cfg, c, { seed }); lessons = from; knows = settings(true); restart(); setPlay(true); $('app').scrollIntoView({ behavior: calm ? 'auto' : 'smooth' }); }; $('cells').append(b);
    const good = out.filter(x => x.outcome === 'clean'), t = good.map(x => x.time).sort((a, b) => a - b);
    const saved = good.filter(x => x.tries > 1).length;
    $('sum').textContent = `${good.length} of ${out.length} clean` + (saved ? `, ${saved} of them (↻) after learning from a failed try` : '') + (t.length ? `, median ${t[t.length >> 1].toFixed(2)} s` : '') + `. Average filter error ${(100 * out.reduce((a, x) => a + x.est, 0) / out.length).toFixed(0)} cm.`;
    if (out.length < 40) setTimeout(go, 0); else $('run').textContent = 'Run 40 races again';
  };
  go();
};

// ---------- filter comparison ----------
let bout = 0;
$('versus').onclick = () => {
  const id = ++bout, c = { ...cfg }, N = 20, cmp = G.comparison(c, Array.from({ length: N }, (_, i) => i + 1)); let i = 0;
  $('versus').textContent = 'Start over'; $('vwrap').hidden = false;
  const draw = () => {
    $('vrows').innerHTML = cmp.table().map(r => `<tr><td><button type="button" data-nav="${r.nav}">${r.name}</button></td><td><i style="--n:${r.races ? 100 * r.clean / r.races : 0}%"></i>${r.clean} of ${r.races}</td><td>${r.gates === null ? '–' : (100 * r.gates).toFixed(0) + '%'}</td><td>${r.err === null ? '–' : (100 * r.err).toFixed(0) + ' cm'}</td><td>${r.time === null ? '–' : r.time.toFixed(2) + ' s'}</td></tr>`).join('');
    $('vsum').textContent = i < cmp.queue.length ? `Race ${Math.floor(i / Object.keys(G.steering).length) + 1} of ${N}` : 'Done. A race is clean when the drone passes every gate without a crash.';
  };
  const go = () => {
    if (id !== bout) return; cmp.fly(cmp.queue[i++]); if (i % Object.keys(G.steering).length === 0) draw();
    if (i < cmp.queue.length) setTimeout(go, 0); else $('versus').textContent = 'Compare again';
  };
  $('vrows').onclick = e => { const nav = e.target.dataset.nav; if (nav) { Object.assign(cfg, c, { nav }); restart(); setPlay(true); $('app').scrollIntoView({ behavior: calm ? 'auto' : 'smooth' }); } };
  draw(); setTimeout(go, 0);
};

const boot = d => {
  if (d?.cfg) Object.assign(cfg, d.cfg); if (d?.view) $('view').value = d.view; if (d?.rate) $('rate').value = d.rate;
  if (d?.retry === false) $('retry').checked = false;
  restart(); requestAnimationFrame(frame);
};
new MutationObserver(() => { gl?.paint(); charts(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { gl?.paint(); charts(); });
const chartSize = new ResizeObserver(() => race && charts()); chartSize.observe($('charts'));
window.claude?.hot?.snapshot(() => ({ cfg, view: $('view').value, rate: $('rate').value, retry: $('retry').checked }));
if (window.claude?.hot?.ready) window.claude.hot.ready(boot); else boot(window.claude?.hot?.data);
}

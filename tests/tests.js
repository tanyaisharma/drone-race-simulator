// Runs under Node, or under the JavaScriptCore shell that ships with macOS. See run.sh.
const isNode = typeof process !== 'undefined' && !!process.versions?.node;
const args = isNode ? process.argv.slice(2) : [...arguments], say = isNode ? console.log : print;
for (const f of ['math', 'vehicle', 'ekf', 'guidance', 'control', 'race']) {
  if (isNode) (0, eval)(require('fs').readFileSync(__dirname + '/../sim/' + f + '.js', 'utf8')); else load('sim/' + f + '.js');
}
const G = globalThis.GNC, { sub, norm, dot, rotm, rmul, rtmul, qexp, qmul } = G.m;
let bad = 0;
const check = (name, ok, info = '') => { if (!ok) bad++; say(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`); };
const still = { wind: 0, gust: 0, noise: 0, windDir: 0 };

const unit = () => {
  const v = [1, -2, 3], q = qexp([0.3, -0.5, 0.9]);
  check('quaternion rotation round-trips', norm(sub(rtmul(rotm(q), rmul(rotm(q), v)), v)) < 1e-12);
  const y = rmul(rotm(G.m.qyaw(Math.PI / 2)), [1, 0, 0]); check('90 deg yaw sends x to y', norm(sub(y, [0, 1, 0])) < 1e-12);

  const quiet = { n: () => 0 }, fall = new G.Quad([0, 0, 0], 0, quiet); fall.p = [0, 0, 100]; fall.f = [0, 0, 0, 0];
  const V = { ...G.vehicle }; Object.assign(G.vehicle, { c1: 0, c2: 0, fmin: 0 });
  for (let i = 0; i < 500; i++) fall.step([0, 0, 0, 0], [0, 0, 0], G.DT);
  check('free fall matches g t^2 / 2', Math.abs(fall.p[2] - (100 - G.g / 2)) < 1e-6, fall.p[2].toFixed(4) + ' m');
  Object.assign(G.vehicle, V);
  const drop = new G.Quad([0, 0, 0], 0, quiet); drop.p = [0, 0, 1e4];
  for (let i = 0; i < 10000; i++) drop.step([0, 0, 0, 0], [0, 0, 0], G.DT);
  const F = (V.c1 + V.c2 * -drop.v[2]) * -drop.v[2] + 4 * V.fmin;
  check('terminal velocity balances weight', Math.abs(F - V.m * G.g) < 0.01, (-drop.v[2]).toFixed(1) + ' m/s');

  const ctl = new G.Controller(), T = 9, t = [0.12, -0.09, 0.02], f = ctl.mix(T, t), a = V.a;
  check('mixer reproduces thrust and torque', Math.abs(f.reduce((x, y) => x + y) - T) < 1e-9 && Math.abs(f.reduce((s, x, i) => s + a * V.my[i] * x, 0) - t[0]) < 1e-9
    && Math.abs(f.reduce((s, x, i) => s - a * V.mx[i] * x, 0) - t[1]) < 1e-9 && Math.abs(f.reduce((s, x, i) => s + V.c * V.ms[i] * x, 0) - t[2]) < 1e-9);
  check('mixer stays inside motor limits', [[40, [2, 2, 1]], [0, [-1, 3, -1]], [28, [0, 0, 1]]].every(([T, t]) => ctl.mix(T, t).every(x => x > V.fmin - 1e-9 && x < V.fmax + 1e-9)));

  for (const id of ['paddock', 'slalom', 'tower']) {
    const c = G.course(id), tr = G.plan(c, 2, 1); let jump = 0, miss = 0;
    for (let i = 1; i < tr.n; i++) { for (let k = 0; k < 5; k++) jump = Math.max(jump, norm(sub(tr.seg(i - 1, 1, k), tr.seg(i, 0, k)))); miss = Math.max(miss, norm(sub(tr.seg(i, 0, 0), c.gates[(i - 1) % c.gates.length].p))); }
    check(`${id}: line hits every gate centre, smooth through snap`, jump < 1e-4 && miss < 1e-6, `largest jump ${jump.toExponential(1)}`);
    let pf = 0, pv = 0, z = 9; for (let t = 0; t < tr.total; t += 0.01) { const r = tr.at(t); pf = Math.max(pf, norm([r.a[0], r.a[1], r.a[2] + G.g])); pv = Math.max(pv, norm(r.v)); if (r.i > 0) z = Math.min(z, r.p[2]); }
    check(`${id}: line respects limits`, pf < 2.04 * G.g && pv < 14.2 && z > 0.6, `${(pf / G.g).toFixed(2)} g, ${pv.toFixed(1)} m/s, lowest ${z.toFixed(1)} m`);
  }
  // Filter Jacobians against finite differences of the true measurement functions
  const e = new G.EKF([1, 2, 3], 0.4, 1); e.q = qmul(e.q, qexp([0.3, -0.4, 0.2])); e.v = [3, -2, 1];
  const grab = fn => { let H; const u = e.update; e.update = (n, h, y) => { H = { h, y }; }; fn(); e.update = u; return H; };
  const probe = (label, fn) => {
    const base = grab(fn); let err = 0; const P = e.p.slice(), Q = e.q.slice();
    for (let c = 0; c < 9; c++) {
      if (c > 2 && c < 6) continue; const d = [0, 0, 0]; d[c % 3] = 1e-6;
      if (c < 3) e.p = G.m.add(P, d); else e.q = qmul(Q, qexp(d));
      const y = grab(fn).y; e.p = P; e.q = Q;
      base.h.forEach((row, i) => { const an = row.filter(x => x[0] === c).reduce((s, x) => s + x[1], 0); err = Math.max(err, Math.abs(-(y[i] - base.y[i]) / 1e-6 - an)); });
    }
    check(`${label} Jacobian matches finite differences`, err < 1e-4, err.toExponential(1));
  };
  probe('camera', () => e.camera([5, 1, 0], [6, 4, 3.5], 0)); probe('magnetometer', () => e.mag([0, 0, 0], 0));

  probe('radio beacon', () => e.radio(30, 1, 0));
  const r1 = new G.Race({ seed: 3 }).run(), r2 = new G.Race({ seed: 3 }).run(), r3 = new G.Race({ seed: 4 }).run();
  check('same seed gives the same race', JSON.stringify(r1) === JSON.stringify(r2)); check('different seed gives a different race', r1.est !== r3.est);
  const p = new G.Race({ ...still, nav: 'truth' }).run(); check('perfect sensors, no wind: clean', p.outcome === 'clean' && p.trk < 0.15, `tracking ${p.trk.toFixed(3)} m`);
};

const delays = () => {
  const l = new G.DelayLine(1), got = []; // camera readings 40 ms late, on a 4 ms flight software tick
  for (let k = 0; k < 60; k += 2) { if (k % 16 === 0) l.send('camera', k, G.DT, 2, k); for (const m of l.receive('camera', k)) got.push([m.z, m.taken, k]); }
  check('readings arrive in order, 40 ms after they are taken', got.length === 3 && got.every(([z, taken, k], i) => z === 16 * i && taken === z && k === z + 20), JSON.stringify(got));
  const now = new G.DelayLine(0); now.send('gps', 50, G.DT, 2, 1); check('zero delay delivers on the same tick', now.receive('gps', 50).length === 1);
  const odd = new G.DelayLine(0.3); odd.send('camera', 0, G.DT, 2, 1); // 12 ms is exactly three ticks: rounding must not make it four
  check('a delay of whole ticks is not rounded up', odd.receive('camera', 4).length === 0 && odd.receive('camera', 6).length === 1);

  const race = new G.Race({ seed: 5 }), old = []; let gap = 0; const e = race.ekf, up = e.update; e.update = () => true; // predictions only
  e.v = [3, -2, 1];
  for (let i = 0; i < 100; i++) { e.predict({ a: [2 * Math.sin(i / 9), 1, 10], w: [3, -2 * Math.cos(i / 7), 1] }, 0.004); old.push([e.p, e.v, e.q]); }
  for (const n of [0, 1, 10, 60]) { const s = e.at(n * 0.004), o = old[99 - n]; gap = Math.max(gap, norm(sub(s.p, o[0])), norm(sub(s.v, o[1])), Math.hypot(...s.q.map((x, i) => x - o[2][i]))); }
  check('looking back retraces the prediction', gap < 1e-9, gap.toExponential(1));
  e.update = up;
  // Jacobian of a late camera reading against finite differences of the present state
  let H; e.update = (n, h, y) => { H = { h, y }; }; const age = 0.04, look = () => { e.camera([5, 1, 0], [6, 4, 3.5], 0, age); return H; };
  const base = look(), P = e.p, V = e.v, Q = e.q; let err = 0;
  for (let c = 0; c < 9; c++) {
    const d = [0, 0, 0]; d[c % 3] = 1e-6; if (c < 3) e.p = G.m.add(P, d); else if (c < 6) e.v = G.m.add(V, d); else e.q = qmul(Q, qexp(d));
    const y = look().y; e.p = P; e.v = V; e.q = Q;
    base.h.forEach((row, i) => { const an = row.filter(x => x[0] === c).reduce((s, x) => s + x[1], 0); err = Math.max(err, Math.abs((base.y[i] - y[i]) / 1e-6 - an)); });
  }
  check('late camera Jacobian matches finite differences', err < 0.02, err.toExponential(1)); // looser: it leaves out second-order terms in age

  const a = new G.Race({ seed: 3, delay: 0 }).run(), b = new G.Race({ seed: 3, delay: 0, allowDelay: false }).run(), d = new G.Race({ seed: 3, delay: 1 }).run();
  check('with no delay, allowing for it changes nothing', JSON.stringify(a) === JSON.stringify(b)); check('delay changes the race', a.est !== d.est);
  // Fingerprint of a default race recorded before delay existed. If the flight code or physics changes on purpose, record it again.
  check('default race matches the one before delay was added', Math.abs(a.est - 0.035506439965) < 1e-6 && Math.abs(a.time - 20.72) < 1e-6, `${a.est}, ${a.time}`);
};

// Regressions for crashes seen with the sliders turned up.
const regress = () => {
  let worst = 0; for (let s = 101; s < 121; s++) { const r = new G.Race({ seed: s, noise: 5 }); while (r.t < G.HOLD) r.step(); worst = Math.max(worst, norm(sub(r.ekf.p, r.quad.p))); }
  check('estimate stays put on the pad at 5x noise', worst < 0.05, `worst ${(worst * 100).toFixed(1)} cm`);
  const bump = new G.Quad([0, 0, 0.12], 0, { n: () => 0 }); bump.p[2] = 0.1205; bump.v = [0.8, 0, -0.9]; let felt = [0, 0, 0];
  for (let i = 0; i < 4; i++) { bump.step([0, 0, 0, 0], [0, 0, 0], G.DT); const f = bump.readAccel(); felt = [felt[0] + f[0] * G.DT, felt[1], felt[2] + (f[2] - G.g) * G.DT]; }
  check('accelerometer feels a bump on the pad', Math.abs(felt[0] + 0.8) < 0.02 && Math.abs(felt[2] - 0.9) < 0.02, `felt ${felt[0].toFixed(2)}, ${felt[2].toFixed(2)} m/s`);
  const ctl = new G.Controller(); let extra = 0;
  for (const t of [[0.6, 0, 0], [0, -0.6, 0.1], [0.5, 0.5, 0], [-0.4, 0.6, -0.1]]) for (const T of [2, 3, 5]) extra = Math.max(extra, ctl.mix(T, t).reduce((x, y) => x + y) - T);
  check('hard turns at low thrust add little lift', extra <= 4 * G.gains.air + 1e-6, `at most ${extra.toFixed(1)} N`);
  for (const id of ['paddock', 'slalom', 'tower']) {
    const tr = G.plan(G.course(id), 2, 2.2); let top = 0, low = 99;
    for (let t = 0; t < tr.total; t += 0.01) { const r = tr.at(t), T = sub([r.a[0], r.a[1], r.a[2] + G.g], G.drag(r.v).map(x => x / G.vehicle.m)); top = Math.max(top, norm(T)); low = Math.min(low, T[2]); }
    check(`${id}: fastest line leaves thrust in reserve`, top < 3 * G.g && low > G.dive - 0.4, `${(top / G.g).toFixed(2)} g of ${(4 * G.vehicle.fmax / G.vehicle.m / G.g).toFixed(1)} g, least lift ${low.toFixed(1)} m/s2`);
  }
};

// Monte Carlo on seeds 101 and up; gains were tuned on seeds 1 to 60 and 201 to 210.
const N = 40;
const mc = (label, cfg, judge) => {
  const R = []; for (let s = 101; s < 101 + N; s++) R.push(new G.Race({ ...cfg, seed: s }).run());
  const avg = k => R.reduce((a, r) => a + (r[k] ?? 0), 0) / N, clean = R.filter(r => r.outcome === 'clean').length / N;
  const o = { clean, est: avg('est'), trk: avg('trk'), nees: avg('nees'), gps: avg('gps'), wind: avg('wind') };
  check(label.padEnd(26), judge(o), `clean ${(clean * 100).toFixed(1)}%, nav error ${o.est.toFixed(2)} m, tracking ${o.trk.toFixed(2)} m, NEES ${o.nees.toFixed(2)}, GPS error ${o.gps.toFixed(2)} m, wind error ${o.wind.toFixed(1)} m/s`);
};
const max = { noise: 5, pace: 2.2, wind: 16, gust: 14 }, all = ['paddock', 'slalom', 'tower', 'random'];
const suites = {
  unit: () => { unit(); regress(); delays(); },
  noisy: () => { for (const c of all) mc(`noise 5x, ${c}`, { course: c, noise: 5 }, o => o.clean >= 0.95 && o.nees < 4.5); },
  fastRandom: () => mc('pace 2.2x, random', { course: 'random', pace: 2.2 }, o => o.clean >= 0.95 && o.nees < 4.5),
  fast: () => { for (const c of all.slice(0, 3)) mc(`pace 2.2x, ${c}`, { course: c, pace: 2.2 }, o => o.clean >= 0.95 && o.nees < 4.5); },
  noCamera: () => { for (const c of all) mc(`no camera, noise 3x, ${c}`, { course: c, camera: false, noise: 3 }, o => o.clean >= 0.95 && o.nees < 4.5); },
  noCameraMax1: () => { for (const c of ['paddock', 'slalom']) mc(`no camera, all at max, ${c}`, { course: c, camera: false, ...max }, o => o.clean >= 0.8); },
  noCameraMax2: () => { for (const c of ['tower', 'random']) mc(`no camera, all at max, ${c}`, { course: c, camera: false, ...max }, o => o.clean >= 0.8); },
  windy: () => { for (const c of all) mc(`wind 16, gusts 14, ${c}`, { course: c, wind: 16, gust: 14 }, o => o.clean >= 0.95 && o.nees < 4.5); },
  max1: () => { for (const c of ['paddock', 'slalom']) mc(`everything at max, ${c}`, { course: c, ...max }, o => o.clean >= 0.85); },
  max2: () => { for (const c of ['tower', 'random']) mc(`everything at max, ${c}`, { course: c, ...max }, o => o.clean >= 0.85); },
  courses: () => { for (const c of ['paddock', 'slalom']) mc(c, { course: c }, o => o.clean >= 0.95 && o.nees > 2 && o.nees < 4.2); },
  courses2: () => { for (const c of ['tower', 'random']) mc(c, { course: c }, o => o.clean >= 0.95 && o.nees > 2 && o.nees < 4.2); },
  stress: () => {
    mc('wind 10 m/s, gusts 8', { wind: 10, gust: 8 }, o => o.clean >= 0.9);
    mc('double sensor noise', { noise: 2 }, o => o.clean >= 0.9);
    mc('pace 1.5', { pace: 1.5 }, o => o.clean >= 0.9);
  },
  delay: () => {
    mc('delay 1x', { delay: 1 }, o => o.clean >= 0.95);
    mc('delay 3x', { delay: 3 }, o => o.clean >= 0.9);
    mc('delay 3x, not allowed for', { delay: 3, allowDelay: false }, o => o.clean < 0.3); // expected to lose the race
  },
  ablation: () => {
    mc('no GPS', { gps: false }, o => o.clean >= 0.9);
    mc('no camera or beacons', { camera: false, radio: false }, o => o.est > 0.1);
    mc('raw GPS, no filter', { nav: 'raw' }, o => o.clean < 0.3); // these two are expected to lose the race
    mc('IMU only', { gps: false, camera: false, baro: false, mag: false, radio: false }, o => o.clean < 0.3);
  },
};
if (!suites[args[0]]) { say('usage: tests.js ' + Object.keys(suites).join('|')); bad++; } else suites[args[0]]();
if (isNode) process.exitCode = bad ? 1 : 0; else if (bad) quit(1);

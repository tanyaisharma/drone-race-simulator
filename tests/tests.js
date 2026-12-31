// Runs under Node, or under the JavaScriptCore shell that ships with macOS. See run.sh.
const isNode = typeof process !== 'undefined' && !!process.versions?.node;
const args = isNode ? process.argv.slice(2) : [...arguments], say = isNode ? console.log : print;
for (const f of ['math', 'vehicle', 'ekf', 'filters', 'guidance', 'control', 'damage', 'feelers', 'race', 'learn', 'compare', 'mountain']) {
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
  // Raw GPS mode must not borrow the filter's position or velocity, even when GPS never gives a fix.
  const blind = new G.Race({ seed: 101, nav: 'raw', gps: false }); blind.run();
  check('raw GPS mode with GPS off stays on the pad', blind.outcome === 'grounded' && blind.t < G.HOLD + 0.01 && norm(sub(blind.quad.p, blind.course.start)) < 0.05, `${blind.outcome}: ${blind.why}`);
  const swap = new G.Race({ seed: 101, gps: false }); while (swap.t < G.HOLD + 2) swap.step();
  swap.cfg.nav = 'raw'; let own = true; for (let i = 0; i < 250 && !swap.done; i++) { swap.step(); if (swap.k % 2 === 1) own &&= norm(sub(swap.est.p, swap.course.start)) === 0 && norm(swap.est.v) === 0; }
  check('switching to raw GPS in flight without a fix does not steer by the filter', own && norm(sub(swap.ekf.p, swap.course.start)) > 1);
};

// Learning from failed races.
const learning = () => {
  const c = G.course('paddock'), n = c.gates.length, aim = Array.from({ length: 2 * n }, (_, k) => k === 3 ? [0.5, -0.4] : [0, 0]), care = c.gates.map((_, g) => g === 3 ? 1.3 : 1);
  const base = G.plan(c, 2, 1), tr = G.adapt(c, 2, 1, null, { aim, care }), at = k => { const x = sub(tr.at(tr.gateT[k]).p, c.gates[k % n].p); return [dot(x, c.gates[k % n].l), x[2]]; };
  check('a lesson moves only the gate it is about', Math.hypot(at(3)[0] - 0.5, at(3)[1] + 0.4) < 1e-6 && aim.every((_, k) => k === 3 || Math.hypot(...at(k)) < 1e-6));
  check('care slows the drone at its gate', norm(tr.at(tr.gateT[3]).v) < 0.95 * norm(base.at(base.gateT[3]).v));
  const same = G.adapt(c, 2, 1, null, { aim: [], care: [] }); check('no lessons, no change', Math.abs(same.total - base.total) < 1e-9);

  // A made-up race that clipped gate 2, 0.9 m to the left of its centre
  const fake = nav => ({ course: c, total: 2 * n, next: 1, outcome: 'crash', hitGate: 1, results: [{ gate: 0, ok: true }], cross: [{ miss: [0.1, 0], nav: [0, 0] }, { miss: [0.9, 0], nav: [nav, 0] }] });
  const lost = G.learn(fake(-0.9)), pushed = G.learn(fake(0));
  check('a miss is corrected the other way', lost.aim[1][0] < -0.5 && lost.aim[0][0] === 0, lost.note);
  check('it slows down when pushed, not when lost', pushed.care[1] > 1 && lost.care.every(x => x === 1), pushed.note);
  check('lessons for another race keep care and drop aim', G.carryOver({ course: 'paddock' }, pushed).aim.length === 0 && G.carryOver({ course: 'paddock' }, pushed).care[1] > 1 && G.carryOver({ course: 'random' }, pushed) === null);

  const hard = { ...max, camera: false }, raw = { nav: 'raw', seed: 101 }, a = G.attempts({ seed: 3 }).runs, b = G.attempts(raw).runs;
  check('a clean race is flown once', a.length === 1 && a[0].outcome === 'clean'); check('it stops after its last try', b.length === G.learning.tries && b.every(x => x.outcome !== 'clean'));
  check('the first try is the ordinary race', b[0].est === new G.Race(raw).run().est);
  let far = 0, first = 0, end = 0, tries = 0, same2 = 0; const lostCfg = { camera: false, radio: false, noise: 3 };
  for (let s = 101; s < 125; s++) { const { runs } = G.attempts({ ...lostCfg, seed: s }); first += runs[0].outcome === 'clean'; end += runs[runs.length - 1].outcome === 'clean'; runs.forEach((r, i) => { for (const a of r.lessons?.aim || []) far = Math.max(far, ...a.map(Math.abs)); if (i && r.outcome !== 'clean') { tries++; same2 += r.why === runs[i - 1].why && r.passed === runs[i - 1].passed; } }); }
  check('learning rescues races lost to position error', end >= 22 && end > first + 4, `${first} of 24 clean first time, ${end} after learning`);
  check('it does not repeat the same failure', same2 <= tries / 4, `${same2} of ${tries} failed retries`); check('aim stays within its limit', far <= G.learning.far);
  let known = null; for (let s = 1; s <= 8; s++) known = G.carryOver({ course: 'paddock' }, G.attempts({ ...hard, seed: s }, known).lessons);
  check('races teach something that carries to the next', known && known.care.some(x => x > 1), known && known.care.map(x => x.toFixed(2)).join(' '));
};

// Hitting something solid: a made-up wall beside or across the line, on flat ground.
const damage = () => {
  const c = G.course('paddock'), g = c.gates[1], floor = (x, y, z) => -z - 0.3;
  const wall = d => () => (x, y, z) => { const a = (x - g.p[0]) * g.n[0] + (y - g.p[1]) * g.n[1], b = (x - g.p[0]) * g.l[0] + (y - g.p[1]) * g.l[1]; return Math.max(floor(x, y, z), Math.min(0.4 - Math.abs(a), b - d, 6 - b)); };
  const fly = (rock, o) => { const r = new G.Race({ nav: 'truth', wind: 0, gust: 0, laps: 1, rock, ...o }); r.out = r.run(); return r; };
  const open = fly(() => floor, { feel: false }), plain = new G.Race({ nav: 'truth', wind: 0, gust: 0, laps: 1 }).run();
  check('nothing to hit, nothing changes', open.out.outcome === 'clean' && open.out.time === plain.time && open.hull.marks.length === 0);
  const head = fly(wall(-3)); check('flying straight into a wall wrecks it', head.out.outcome === 'crash' && !head.hull.verdict.ok && head.hull.hits[0].speed > 5, `${head.out.why}; ${head.hull.verdict?.why}`);
  let into = 0; const probe = fly(wall(-3)); for (const h of probe.hull.hits) into = Math.max(into, h.p.reduce((s, x, i) => s + (i < 2 ? (x - g.p[i]) * g.n[i] : 0), 0)); check('it does not pass through the wall', into < 0.4);
  const graze = [0.26, 0.28, 0.3].map(d => fly(wall(d))).find(r => r.hull.hits.length); check('a graze marks it and wears a rotor, and it flies on', graze?.out.outcome === 'scraped' && graze.hull.marks.length > 0 && Math.min(...graze.out.damage.lift) < 1, graze && `${graze.out.damage.scratches} scratches, weakest rotor ${(100 * Math.min(...graze.out.damage.lift)).toFixed(0)}%`);
  const again = fly(wall(-3)); check('same race, same damage', JSON.stringify(again.out) === JSON.stringify(head.out));

  // The verdict: every rotor has to hold up a quarter of the weight
  const r = new G.Race({ nav: 'truth', rock: () => floor }), h = r.hull; r.quad.p = [c.start[0], c.start[1], 0.3];
  check('an undamaged drone can take off again', h.assess().ok); h.wear[2] = 0.7; check('one worn rotor can be enough', h.assess().ok); h.wear[2] = 0.9; check('snapped blades are not', !h.assess().ok && h.assess().rotor === 2);
  h.wear[2] = 0; h.motor[1] = false; check('nor is a dead motor', !h.assess().ok); h.motor[1] = true; h.frame = 1; check('nor a broken frame', !h.assess().ok);

  // Knocked upside down on open ground, it rights itself, climbs back and finishes
  const flip = new G.Race({ nav: 'ekf', laps: 1, seed: 3, rock: () => floor }); while (flip.next < 2) flip.step(); flip.quad.v = [0, 0, 0]; flip.hull.hits.push({ t: flip.t - G.HOLD, end: flip.t, speed: 1, part: 'side', parts: ['side'], gate: 2, p: flip.quad.p }); flip.hull.falls.push({ t: flip.t - G.HOLD, gate: 2 }); flip.hull.go('fall', flip.t);
  flip.run(); check('a fall it can recover from does not end the race', ['scraped', 'missed'].includes(flip.outcome) && flip.hull.falls[0].verdict.ok, `${flip.outcome}, fell ${flip.hull.falls.length} time, ${flip.hull.falls[0].verdict?.why}`);
  const more = G.learn(head, null), k = head.hull.cause().gate; check('it learns from the knock that brought it down', Math.hypot(...more.aim[k]) > 0 || more.care[k % c.gates.length] > 1, more.note);
};
// The real mountain, as the app flies it.
const mountain = () => {
  for (const course of ['paddock', 'slalom', 'tower', 'random']) {
    const r = new G.Race({ course, rock: G.rock }), solid = G.rock(r); let near = 9; for (let i = 60; i <= 1500; i++) { const p = r.traj.at(r.traj.total * i / 1500).p; for (let a = 0; a < 6; a++) for (const d of [0.5, 0.8]) { const x = p.slice(); x[a >> 1] += a & 1 ? d : -d; if (x[2] > 0.3 && solid(...x) > 0) near = Math.min(near, d); } }
    let ok = 0; for (let s = 1; s <= 6; s++) ok += new G.Race({ course, seed: s, rock: G.rock }).run().outcome === 'clean';
    check(`${course}: the racing line clears the rock, and default races are clean`, near === 9 && ok === 6, `${ok} of 6 clean`);
  }
  const cfg = { camera: false, radio: false, noise: 5, rock: G.rock }; let first = 0, end = 0; const fin = r => r.outcome === 'clean' || r.outcome === 'scraped';
  for (let s = 1; s <= 30; s++) { const { runs } = G.attempts({ ...cfg, seed: s }); first += fin(runs[0]); end += fin(runs[runs.length - 1]); }
  check('learning gets it past the rock', end >= 28 && end > first, `${first} of 30 finished first time, ${end} after learning`);
};
// The app's own presets, through the mountain, with learning. `min`: how many of the races must be finished.
const finishes = (name, cfg, seeds, min) => {
  let end = 0, first = 0, tries = 0; for (const seed of seeds) { const { runs } = G.attempts({ ...cfg, seed, rock: G.rock }), ok = r => ['clean', 'scraped'].includes(r.outcome); first += ok(runs[0]); end += ok(runs[runs.length - 1]); tries += runs.length; }
  check(`${name}: finishes despite the conditions`, end >= min, `${first} of ${seeds.length} first time, ${end} after learning, ${(tries / seeds.length).toFixed(1)} tries each`);
};
const six = [201, 202, 203, 204, 205, 206], worst = course => finishes(`everything maxed, ${course}`, { ...G.presets['Everything maxed'], course }, six, 5);
const preset = name => finishes(name, G.presets[name], six, 5);
// How a flight ends when it should not go on, and what the drone does about bad sensors.
const limits = () => {
  const plain = o => new G.Race({ nav: 'truth', wind: 0, gust: 0, ...o }), away = plain({ rock: G.rock }); while (away.t < G.HOLD + 2) away.step();
  away.quad.p = [away.edge.c[0] + away.edge.r + 0.5, away.edge.c[1], 5]; away.step(); check('leaving the course ends the flight as a crash', away.done && away.outcome === 'crash' && /off the course/.test(away.why), away.why);
  const open = plain(); while (open.t < G.HOLD + 2) open.step(); open.quad.p = [0, 0, open.edge.r + 1]; open.step(); check('so does flying far too high, and without rock', open.outcome === 'crash', open.why);
  let room = 99; for (const course of ['paddock', 'slalom', 'tower', 'random']) { const r = plain({ course, pace: 2.2 }); while (!r.done) { r.step(); room = Math.min(room, r.edge.r - norm(sub(r.quad.p, r.edge.c))); } } check('a good race never comes near the edge', room > 10, `${room.toFixed(0)} m to spare`);
  const dive = rock => { const r = plain({ rock }); while (r.quad.p[2] < 1.5) r.step(); r.quad.v = [0, 0, -14]; r.quad.p = [r.quad.p[0], r.quad.p[1] - 6, 2.5]; let low = 9; while (!r.done && r.t < 20) { r.step(); low = Math.min(low, r.quad.p[2] - (rock ? r.hull.solid.ground(r.quad.p[0], r.quad.p[1]) : 0)); } return { r, low }; };
  const a = dive(G.rock), b = dive(); check('flying into the sand is a crash, and it does not sink in', a.r.outcome === 'crash' && /ground/.test(a.r.why) && a.low > -0.1, `${a.r.why}, lowest ${a.low.toFixed(2)} m`); check('hitting the ground is a crash without the mountain too', b.r.outcome === 'crash' && /ground/.test(b.r.why), b.r.why);
  const slow = plain({ nav: 'ekf' }); while (slow.t < G.HOLD + 0.5) slow.step(); slow.quad.p[2] = slow.quad.pad + 0.9; slow.step(); slow.quad.p[2] = slow.quad.pad - 0.01; slow.quad.v = [0, 0, -0.5]; slow.step(); check('even a gentle touch of the ground in flight is a crash', slow.outcome === 'crash', slow.why);
  // On the pad it measures how bad its sensors are
  const pad = o => { const r = new G.Race({ rock: G.rock, ...o }); while (r.t < G.HOLD) r.step(); return r; }, good = pad({}), bad = pad({ noise: 5, surprise: 5 });
  check('it trusts sensors that match their datasheet', good.trust === 1 && !good.slowed); check('it measures sensors that do not', Math.abs(bad.trust - 25) < 2.5, `measured ${bad.trust.toFixed(1)}x, really 25x`);
  check('and flies slower on the same path', bad.traj.top() < 7.5 && Math.abs(norm(sub(bad.traj.at(bad.traj.gateT[4]).p, bad.course.gates[4].p))) < 1e-6, `at most ${bad.traj.top().toFixed(1)} m/s`);
  // Motor commands carried through the equations of motion bridge the delay of the motion sensor
  const r = new G.Race({ noise: 0, wind: 0, gust: 0, delay: 4, pace: 2.2 }); let was = 0, now = 0; while (r.t < G.HOLD + 6) { r.step(); if (r.t > G.HOLD + 1 && r.k % 2 === 1) { was = Math.max(was, norm(sub(r.ekf.p, r.quad.p))); now = Math.max(now, norm(sub(r.est.p, r.quad.p))); } }
  check('it works out where it is now from late readings', now < was / 3, `off by ${(now * 100).toFixed(0)} cm instead of ${(was * 100).toFixed(0)} cm`);
  // Distance sensors: one wall to the left
  const f = new G.Feelers((x, y) => y - 1, 0, 1), q = { p: [0, 0, 5], q: [1, 0, 0, 0] }, est = { v: [0, 0, 0], q: q.q }; f.track(est, 0.004, 0); for (let i = 0; i < 60; i++) { f.hear(f.read(q), 0, i * 0.02); f.shift([[0, 0, 0]], 25, i * 0.02, 0.02); }
  check('distance sensors push the path away from a wall', f.x[1] < -0.5 && Math.abs(f.x[0]) < 0.3, f.x.map(x => x.toFixed(2)).join(', ')); const o = new G.Feelers(() => -9, 0, 1); check('and see nothing in open air', o.read(q).every(d => d === null));
};
// The filters that can stand in for the EKF.
const filters = () => {
  const twin0 = f => f.standard(); // the scaled start covariance, in the EKF's terms
  const kinds = Object.keys(G.filters), P0 = f => [...f.P], gap = (a, b) => Math.max(...a.map((x, i) => Math.abs(x - b[i])));
  // With tiny errors every equation is close to a straight line, and there the unscented filter must agree with the EKF.
  const twin = ['ekf', 'ukf', 'invariant'].map(k => { const f = G.startFilter(k, [1, 2, 3], 0.4, 1); for (let i = 0; i < f.P.length; i++) f.P[i] *= 1e-6; f.v = [3, -2, 1]; if (k === 'invariant') { f.P.set(twin0(f)); f.adopt(); } for (let i = 0; i < 50; i++) f.predict({ a: [1, -0.5, 10], w: [0.5, -1, 0.3] }, 0.004); return f; });
  check('unscented prediction matches the EKF for small errors', gap(twin[0].p, twin[1].p) < 1e-4 && gap(P0(twin[0]), P0(twin[1])) < 1e-6);
  const same = () => { const a = twin[0].P, b = twin[2].standard(); let w = 0; for (let i = 0; i < 19; i++) for (let j = 0; j < 19; j++) w = Math.max(w, Math.abs(a[i * 19 + j] - b[i * 19 + j]) / Math.sqrt(a[i * 20] * a[j * 20])); return w; };
  check('invariant prediction carries the same uncertainty as the EKF', gap(twin[0].p, twin[2].p) < 1e-9 && same() < 0.02, `largest gap ${(100 * same()).toFixed(2)}% of a sigma`);
  const gate = [6, 4, 3.5], see = f => rtmul(rotm(f.q), sub(gate, f.p)).map((x, i) => x + [0.02, -0.03, 0.01][i]);
  for (const f of twin) { f.camera(see(twin[0]), gate, 0); f.radio(norm(sub(f.p, G.beacons[1])) + 0.05, 1, 0); f.mag(rtmul(rotm(f.q), G.magField), 0); }
  check('unscented camera, beacon and compass updates match the EKF', gap(twin[0].p, twin[1].p) < 1e-4 && gap(twin[0].q, twin[1].q) < 1e-4);
  check('invariant camera, beacon and compass updates match the EKF', gap(twin[0].p, twin[2].p) < 1e-4 && gap(twin[0].q, twin[2].q) < 1e-4 && same() < 0.05, `largest gap ${(100 * same()).toFixed(2)}% of a sigma`);
  const en = G.startFilter('enkf', [1, 2, 3], 0.4, 1), ref = G.startFilter('ekf', [1, 2, 3], 0.4, 1); for (const f of [en, ref]) for (let i = 0; i < 250; i++) f.predict({ a: [1, -0.5, 10], w: [0.5, -1, 0.3] }, 0.004);
  check('ensemble spread is close to the EKF uncertainty', en.sigma().every((x, i) => Math.abs(x / ref.sigma()[i] - 1) < 0.3), en.sigma().map((x, i) => (x / ref.sigma()[i]).toFixed(2)).join(', '));
  const lq = G.riccati([[0, 1], [0, 0]], [0, 1], [1, 0], 1, 0.001); check('LQR matches the textbook answer for a double integrator', Math.abs(lq[0] - 1) < 0.01 && Math.abs(lq[1] - Math.SQRT2) < 0.01, lq.map(x => x.toFixed(3)).join(', '));
  const lqg = new G.Race({ nav: 'lqg' }), own = lqg.ctl.K; lqg.cfg.nav = 'ekf'; lqg.step(); check('LQG brings its own controller, and gives it back', own !== G.gains && lqg.ctl.K === G.gains);
  const rob = ['ekf', 'robust'].map(k => G.startFilter(k, [0, 0, 5], 0, 1)); for (const f of rob) f.baro(5.1, 0);
  check('robust filter treats a normal reading like the EKF', rob[0].p[2] === rob[1].p[2]); const z = rob[1].p[2];
  for (const f of rob) f.baro(15, 0); check('robust filter bends a little toward a wild reading', rob[1].p[2] > z && rob[1].p[2] - z < 0.1, `moved ${((rob[1].p[2] - z) * 100).toFixed(1)} cm of 10 m`);
  for (const nav of kinds) {
    const a = new G.Race({ seed: 3, nav }).run(), b = new G.Race({ seed: 3, nav }).run(); check(`${nav}: same seed gives the same race`, JSON.stringify(a) === JSON.stringify(b));
    const r = new G.Race({ seed: 5, noise: 2, nav }); while (r.t < G.HOLD) r.step(); check(`${nav}: stays put on the pad`, norm(sub(r.ekf.p, r.quad.p)) < 0.05);
  }
  let jump = 0; const swap = new G.Race({ seed: 5 }), order = [...kinds, 'raw', ...kinds.slice().reverse()]; while (swap.t < G.HOLD + 3) swap.step();
  for (const nav of order) { const p = swap.ekf.p; swap.cfg.nav = nav; swap.step(); jump = Math.max(jump, norm(sub(swap.ekf.p, p))); for (let i = 0; i < (nav === 'raw' ? 20 : 500); i++) swap.step(); }
  swap.run(); check('filters can be swapped in flight', swap.outcome === 'clean' && jump < 0.4, `${swap.outcome}, largest jump ${(jump * 100).toFixed(0)} cm`);
  const c = G.comparison({ laps: 1 }, [1, 2], ['ekf', 'comp']); c.queue.forEach(q => c.fly(q)); check('comparison flies every filter on every seed', c.table().every(r => r.races === 2 && r.clean === 2));
};
const filterRaces = () => {
  mc('unscented', { nav: 'ukf' }, o => o.clean >= 0.95 && o.nees > 2 && o.nees < 4.2);
  mc('robust', { nav: 'robust' }, o => o.clean >= 0.95 && o.nees > 2 && o.nees < 4.2);
  mc('invariant', { nav: 'invariant' }, o => o.clean >= 0.95 && o.nees > 2 && o.nees < 4.2);
  mc('LQG', { nav: 'lqg' }, o => o.clean >= 0.95 && o.nees > 2 && o.nees < 4.2);
  mc('complementary', { nav: 'comp' }, o => o.clean >= 0.9);
};

// Filters that cannot look back get late readings brought up to date. With no errors, that must land on what a prompt reading says.
const catchUp = () => {
  const f = G.startFilter('ukf', [1, 2, 3], 0.4, 1), past = []; f.v = [6, -2, 1]; let then; const gate = [9, 4, 3];
  const see = () => ({ gps: { p: f.p.slice(), v: f.v.slice() }, baro: f.p[2], radio: norm(sub(f.p, G.beacons[2])), mag: rtmul(rotm(f.q), G.magField), camera: rtmul(rotm(f.q), sub(gate, f.p)) });
  for (let i = 0; i < 60; i++) { if (i === 35) then = see(); const imu = { a: [1, -0.5, 10], w: [0.5, -1, 0.3] }; f.predict(imu, 0.004); past.push({ ...imu, dt: 0.004 }); }
  const now = see(), flat = x => [].concat(...(x.p ? [x.p, x.v] : [x])); let worst = 0; for (const k of Object.keys(now)) { const a = flat(G.catchUp(f, past, 0.1, k, then[k], 2)), b = flat(now[k]); worst = Math.max(worst, ...a.map((x, i) => Math.abs(x - b[i]))); }
  check('late readings are brought up to date for the other filters', worst < 2e-3, `largest error ${(worst * 1000).toFixed(2)} mm`);
};
const lateRaces = () => { for (const nav of ['ukf', 'invariant', 'robust', 'lqg']) mc(`delay 1x, ${nav}`, { nav, delay: 1 }, o => o.clean >= 0.9); };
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
  unit: () => { unit(); regress(); delays(); catchUp(); },
  learning, damage, mountain, limits,
  worst1: () => worst('paddock'), worst2: () => worst('slalom'), worst3: () => worst('tower'), worst4: () => worst('random'),
  presets1: () => { for (const n of ['Storm', 'Bad sensors', 'Lost signals']) preset(n); }, presets2: () => { preset('No GPS or camera'); finishes('No position signals', G.presets['No position signals'], six, 3); finishes('Good conditions', G.presets['Good conditions'], six, 6); },
  lateRaces,
  noisy: () => { for (const c of all) mc(`noise 5x, ${c}`, { course: c, noise: 5 }, o => o.clean >= 0.95 && o.nees < 4.5); },
  fastRandom: () => mc('pace 2.2x, random', { course: 'random', pace: 2.2 }, o => o.clean >= 0.95 && o.nees < 4.5),
  fast: () => { for (const c of all.slice(0, 3)) mc(`pace 2.2x, ${c}`, { course: c, pace: 2.2 }, o => o.clean >= 0.95 && o.nees < 4.5); },
  noCamera: () => { for (const c of all) mc(`no camera, noise 3x, ${c}`, { course: c, camera: false, noise: 3 }, o => o.clean >= 0.95 && o.nees < 4.5); },
  noCameraMax1: () => { for (const c of ['paddock', 'slalom']) mc(`no camera, all at max, ${c}`, { course: c, camera: false, ...max }, o => o.clean >= 0.8); },
  noCameraMax2: () => { for (const c of ['tower', 'random']) mc(`no camera, all at max, ${c}`, { course: c, camera: false, ...max }, o => o.clean >= 0.8); },
  windy: () => { for (const c of all) mc(`wind 16, gusts 14, ${c}`, { course: c, wind: 16, gust: 14 }, o => o.clean >= 0.95 && o.nees < 4.5); },
  max1: () => { for (const c of ['paddock', 'slalom']) mc(`everything at max, ${c}`, { course: c, ...max }, o => o.clean >= 0.85); },
  max2: () => { for (const c of ['tower', 'random']) mc(`everything at max, ${c}`, { course: c, ...max }, o => o.clean >= 0.85); },
  filters, filterRaces,
  ensemble: () => mc('ensemble', { nav: 'enkf' }, o => o.clean >= 0.95 && o.nees > 2 && o.nees < 5),
  particle: () => mc('particle', { nav: 'particle' }, o => o.clean >= 0.9),
  surprise: () => { // sensors three times worse than the filter was told
    mc('surprise 3x, EKF', { surprise: 3 }, o => o.est < 1); mc('surprise 3x, robust', { surprise: 3, nav: 'robust' }, o => o.clean >= 0.9); mc('surprise 3x, complementary', { surprise: 3, nav: 'comp' }, o => o.clean >= 0.9);
  },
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
    mc('raw GPS, no filter', { nav: 'raw' }, o => o.clean < 0.3); // these three are expected to lose the race
    mc('raw GPS mode, GPS off', { nav: 'raw', gps: false }, o => o.clean === 0);
    mc('IMU only', { gps: false, camera: false, baro: false, mag: false, radio: false }, o => o.clean < 0.3);
  },
};
if (!suites[args[0]]) { say('usage: tests.js ' + Object.keys(suites).join('|')); bad++; } else suites[args[0]]();
if (isNode) process.exitCode = bad ? 1 : 0; else if (bad) quit(1);

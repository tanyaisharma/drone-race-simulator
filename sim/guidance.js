// Courses and the minimum-snap racing line.
(() => {
const G = globalThis.GNC, { sub, dot, norm, clamp, solve } = G.m;
G.gateSize = { inner: 1.0, outer: 1.3 }; // half-widths (m): 2.0 m opening, 0.3 m frame

const loops = {
  paddock: { name: 'Paddock', start: [-7, -13, 0], g: [[6, -13, 2.2], [21, -10, 3], [27, 2, 4.5], [17, 11, 3], [4, 7, 2], [-9, 13, 3.5], [-22, 8, 5], [-21, -7, 3]] },
  slalom: { name: 'Slalom', start: [-30, -9, 0], g: [[-18, -9, 2.2], [-8, -14, 2.5], [2, -8, 2.2], [12, -14, 3], [25, -7, 4], [25, 7, 3], [12, 13, 2.2], [1, 7, 3], [-10, 13, 2.2], [-24, 8, 3.5], [-29, -2, 3]] },
  tower: { name: 'Tower', start: [-9, -14, 0], g: [[4, -14, 2.5], [18, -8, 6], [19, 6, 10], [6, 13, 12], [-8, 8, 8.5], [-20, 11, 5], [-24, -4, 2.5]] },
};
G.courseNames = { paddock: 'Paddock', slalom: 'Slalom', tower: 'Tower', random: 'Random' };

G.course = (id, seed = 1) => {
  let c = loops[id];
  if (!c) { // seeded random loop
    const r = new G.m.Rng(seed + 9000), n = 8, g = [];
    for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (i + 0.5 * (r.u() - 0.5)) * 2 * Math.PI / n, R = 15 + 10 * r.u(); g.push([1.25 * R * Math.cos(a), R * Math.sin(a), 2.2 + 4 * r.u()]); }
    c = { name: 'Random', start: [g[0][0] - 11, g[0][1] - 2, 0], g };
  }
  const s = c.start.slice(); s[2] = 0.12;
  const yaws = faces(s, c.g.map(p => ({ p })));
  const gates = c.g.map((p, i) => ({ p, yaw: yaws[i], n: [Math.cos(yaws[i]), Math.sin(yaws[i]), 0], l: [-Math.sin(yaws[i]), Math.cos(yaws[i]), 0] }));
  return { id, name: c.name, gates, start: s, yaw: Math.atan2(gates[0].p[1] - s[1], gates[0].p[0] - s[0]) };
};

const FACT = (n, k) => { let f = 1; for (let i = 0; i < k; i++) f *= n - i; return f; };

// 7th-order pieces through every waypoint. Minimising snap is equivalent to continuity up to the
// 6th derivative at interior points, with rest (v = a = jerk = 0) at both ends: one square solve.
class Trajectory {
  constructor(pts, T) {
    this.pts = pts; this.n = pts.length - 1; this.T = T.slice(); this.fit(); this.clock();
  }
  clock() { this.t0 = [0]; this.T.forEach((x, i) => this.t0.push(this.t0[i] + x)); this.total = this.t0[this.n]; }
  // Smallest uniform slow-down that respects the thrust, speed and body-rate limits. Stretching time
  // by x keeps the path and divides velocity, acceleration and jerk by x, x^2 and x^3.
  slowdown(lim) {
    const s = [];
    for (let i = 0; i < this.n; i++) for (let q = 0; q < 10; q++) s.push([this.seg(i, q / 10, 1), this.seg(i, q / 10, 2), norm(this.seg(i, q / 10, 3))]);
    const ok = x => s.every(([v, a, j]) => {
      const A = [a[0] / x ** 2, a[1] / x ** 2, a[2] / x ** 2 + G.g], f = norm(A), V = v.map(k => k / x);
      if (norm(V) > lim.v || f > lim.f || j / x ** 3 > lim.w * f || A[2] < lim.dive) return false;
      const T = sub(A, G.drag(V).map(k => k / G.vehicle.m)), n = norm(T); // thrust must also overcome drag
      return n <= lim.t && T[2] >= lim.up * n && T[2] >= lim.dive;
    });
    let lo = 0.2, hi = 1; while (!ok(hi)) { lo = hi; hi *= 1.5; }
    for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (ok(m)) hi = m; else lo = m; }
    return hi;
  }
  fit() {
    const n = this.n, T = this.T, A = [], B = [], zero = [0, 0, 0];
    const row = () => new Float64Array(8 * n);
    const put = (r, s, k, end, sign) => { for (let j = k; j < 8; j++) if (end || j === k) r[8 * s + j] = sign * FACT(j, k) * Math.pow(T[s], -k); };
    for (let k = 1; k < 4; k++) { const r = row(); put(r, 0, k, false, 1); A.push(r); B.push(zero.slice()); }
    for (let s = 0; s < n; s++) {
      let r = row(); put(r, s, 0, false, 1); A.push(r); B.push(this.pts[s].slice());
      r = row(); put(r, s, 0, true, 1); A.push(r); B.push(this.pts[s + 1].slice());
      if (s < n - 1) for (let k = 1; k < 7; k++) { r = row(); put(r, s, k, true, 1); put(r, s + 1, k, false, -1); A.push(r); B.push(zero.slice()); }
    }
    for (let k = 1; k < 4; k++) { const r = row(); put(r, n - 1, k, true, 1); A.push(r); B.push(zero.slice()); }
    this.C = solve(A, B, 32);
  }
  seg(i, u, k) { // k-th derivative at normalised time u of segment i
    const o = [0, 0, 0], h = Math.pow(this.T[i], -k); let up = 1;
    for (let j = k; j < 8; j++) { const f = FACT(j, k) * up * h, c = this.C[8 * i + j]; o[0] += f * c[0]; o[1] += f * c[1]; o[2] += f * c[2]; up *= u; }
    return o;
  }
  at(t) {
    t = clamp(t, 0, this.total);
    let i = 0; while (i < this.n - 1 && t >= this.t0[i + 1]) i++;
    const u = (t - this.t0[i]) / this.T[i];
    return { p: this.seg(i, u, 0), v: this.seg(i, u, 1), a: this.seg(i, u, 2), j: this.seg(i, u, 3), i };
  }
}
G.Trajectory = Trajectory;

// First guess at segment times: corner speed from turn angle and gate spacing, then distance / speed.
const guess = (pts, lim) => {
  const d = pts.slice(1).map((p, i) => sub(p, pts[i])), v = pts.map((_, i) => {
    if (i === 0 || i === pts.length - 1) return 0.3 * lim.v;
    const a = d[i - 1], b = d[i], c = clamp(dot(a, b) / (norm(a) * norm(b)), -0.99, 1), tan = Math.sqrt((1 - c) / (1 + c));
    return clamp(Math.sqrt(0.8 * Math.sqrt(lim.f ** 2 - G.g ** 2) * Math.min(norm(a), norm(b)) / (2 * tan + 1e-3)), 3, 0.85 * lim.v);
  });
  return d.map((x, i) => 2 * norm(x) / (v[i] + v[i + 1]));
};
// Margins held back for corrections: t is about three quarters of full thrust, up limits tilt, and dive is the
// least upward thrust (m/s^2). Near free fall the motors idle and steadying the drone would push it upward.
G.dive = 5;
const limits = pace => ({ f: G.g * (1 + pace), v: 14 * Math.sqrt(pace), w: 5 + 1.5 * pace, t: 2.9 * G.g, up: 0.3, dive: G.dive });
const line = (start, g, laps, via) => {
  const last = g[(laps * g.length - 1) % g.length], prev = g[g.length - 2].p, pts = [start];
  for (let l = 0; l < laps; l++) g.forEach((x, i) => { if (via && l + i > 0) pts.push(via[i]); pts.push(x.p); });
  const out = last.n || G.m.unit([last.p[0] - prev[0], last.p[1] - prev[1], 0]);
  pts.push([last.p[0] + 9 * out[0], last.p[1] + 9 * out[1], Math.max(2, last.p[2] - 0.5)]);
  return pts;
};

// Flight paths to choose from. All go through every gate in order; the others bend away from the racing line
// between gates, by `out` metres to the outside of the turn (negative: inside).
G.paths = {
  racing: { name: 'Racing line' },
  wide: { name: 'Wide line', out: 1.5 },
  tight: { name: 'Tight line', out: -1 },
};
// One extra waypoint per leg: the middle of the racing line's leg into gate i, moved sideways.
const bend = (course, base, path, size) => course.gates.map((g, i) => {
  const n = course.gates.length, k = n + i, p = base.seg(k, 0.5, 0), v = base.seg(k, 0.5, 1), a = base.seg(k, 0.5, 2), h = Math.hypot(v[0], v[1]) || 1;
  const left = [-v[1] / h, v[0] / h], side = a[0] * left[0] + a[1] * left[1] > 0 ? -1 : 1; // the outside is away from the turn
  return [p[0] + side * size * path.out * left[0], p[1] + side * size * path.out * left[1], Math.max(1.6, p[2])];
});

// Coordinate search over segment times. A change is kept only if it lowers lap time plus penalties for
// flying low or entering a gate at a steep angle.
const optimise = (start, g, lim, via) => {
  const m = via ? 2 : 1, n = m * g.length, pts = line(start, g, 2, via).slice(0, n + 3 * m + 1), best = { J: Infinity };
  const cost = T => {
    const tr = new Trajectory(pts, T), x = tr.slowdown(lim); let pen = 0;
    for (let i = 0; i < tr.n; i++) {
      for (let q = 0; q < 12; q++) { const z = tr.seg(i, q / 12, 0)[2], lo = i === 0 ? Math.min(1, 0.1 + q / 4 * (q / 12)) : 1.3; if (z < lo) pen += (lo - z) * 0.3; }
      if (i > 0 && (i - 1) % m === 0) { const v = tr.seg(i, 0, 1), c = dot(v, g[(i - 1) / m % g.length].n) / norm(v); pen += Math.max(0, 0.87 - c) * 4; }
    }
    return { J: tr.total * x + pen, T, x };
  };
  Object.assign(best, cost(guess(pts, lim)));
  // Lap 2 repeats lap 1, so segments that share a pair of gates share one duration.
  const groups = [[0], [pts.length - 2], ...Array.from({ length: n }, (_, i) => [i + 1, i + 1 + n].filter(k => k < pts.length - 2))];
  for (let step = 0.2; step > 0.02; step *= 0.6) for (let pass = 0; pass < 3; pass++) {
    let won = false;
    for (const grp of groups) for (const f of [1 + step, 1 / (1 + step)]) {
      const c = cost(best.T.map((t, i) => grp.includes(i) ? t * f : t));
      if (c.J < best.J - 1e-4) { Object.assign(best, c); won = true; }
    }
    if (!won) break;
  }
  return best.T;
};

// Course layout: gates are turned to face the natural line through them, as a course designer would.
const faces = (start, g) => {
  const lim = limits(1), pts = line(start, g, 3), tr = new Trajectory(pts, guess(pts, lim)), n = g.length;
  return g.map((_, i) => { const v = tr.seg(n + i + 1, 0, 1); return Math.atan2(v[1], v[0]); });
};

// Does the planned line keep the drone, plus some room for error, off the ground and every gate frame?
const clear = (tr, gates) => {
  const lo = G.gateSize.inner - G.vehicle.radius - 0.35, hi = G.gateSize.outer + G.vehicle.radius + 0.35; let a = tr.at(0).p;
  for (let t = 0.02; t < tr.total; t += 0.02) {
    const b = tr.at(t).p; if (b[2] < (t < tr.gateT[0] ? tr.pts[0][2] - 0.02 : 1)) return false;
    for (const g of gates) {
      const da = dot(sub(a, g.p), g.n), db = dot(sub(b, g.p), g.n); if (da * db > 0 || da === db) continue;
      const x = sub(b, g.p), off = Math.max(Math.abs(dot(x, g.l)), Math.abs(x[2])); if (off > lo && off < hi) return false;
    }
    a = b;
  }
  return true;
};

const cache = new Map(); // batch runs reuse the same line
G.plan = (course, laps, pace, key, path = 'racing') => {
  if (path === 'racing') return build(course, laps, pace, key);
  const k = key && key + ',' + path; if (k && cache.has(k)) return cache.get(k);
  const base = build(course, 2, pace, key && 'base,' + key); let tr;
  for (const size of [1, 0.7, 0.4, 0.2]) { tr = build(course, laps, pace, null, bend(course, base, G.paths[path], size)); if (clear(tr, course.gates)) break; } // a smaller bend if the full one would brush a gate or the ground
  if (k) cache.set(k, tr);
  return tr;
};
const build = (course, laps, pace, key, via) => {
  if (key && cache.has(key)) return cache.get(key);
  const g = course.gates, lim = limits(pace), m = via ? 2 : 1, n = m * g.length; // m: segments per leg
  const T1 = optimise(course.start, g, lim, via), pts = line(course.start, g, laps, via);
  const T = pts.slice(1).map((_, i) => i === 0 ? T1[0] : T1[1 + (i - 1) % n]); // start leg, then the lap repeated
  // Run-off: brake after the last gate, bending away if straight on would meet another gate or the ground.
  const last = g[(laps * g.length - 1) % g.length], far = 0.055 * lim.v ** 2; let tr, best = -Infinity, x0 = 0;
  search: for (const [time, up] of [[2.5, 0.5], [2, 3], [1.6, 5]]) for (const turn of [0, 0.6, -0.6, 1.2, -1.2]) {
    pts[pts.length - 1] = [last.p[0] + far * Math.cos(last.yaw + turn), last.p[1] + far * Math.sin(last.yaw + turn), Math.max(3, last.p[2] + up)];
    T[T.length - 1] = time * far / lim.v + 0.5;
    const raw = new Trajectory(pts.slice(), T), x = raw.slowdown(lim), c = new Trajectory(raw.pts, T.map(t => t * x));
    x0 = x0 || x;
    let room = 3; // metres clear of other gates, or height above 1 m below ground level
    for (let q = 0; q <= 40; q++) { const p = c.seg(c.n - 1, q / 40, 0); room = Math.min(room, p[2] + 1); for (const y of g) if (y !== last) room = Math.min(room, norm(sub(p, y.p))); }
    room -= 20 * Math.max(0, x / x0 - 1.005); // a tidy stop must not slow the race down
    if (room > best) { best = room; tr = c; }
    if (room > 2.4) break search;
  }
  tr.gateT = Array.from({ length: laps * g.length }, (_, i) => tr.t0[1 + i * m]); // when the plan reaches each gate
  if (key) { if (cache.size > 60) cache.clear(); cache.set(key, tr); }
  return tr;
};
})();

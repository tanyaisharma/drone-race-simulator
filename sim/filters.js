// Other ways to work out where the drone is, to race against the Kalman filter in ekf.js.
// All of them read the same sensors through the same methods, so the race can swap one for another.
(() => {
const G = globalThis.GNC, { add, sub, mul, dot, cross, norm, clamp, qmul, qnorm, qexp, qyaw, rotm, rmul, rtmul, Rng } = G.m;
const N = 19;
const GATE = { 1: 10.8, 3: 16.3, 6: 22.5 }, SOFT = { 1: 3.84, 3: 7.81, 6: 12.6 }; // 99.9% and 95% chi-square bounds
const KEEP = ['p', 'v', 'q', 'ba', 'bg', 'bb', 'gb', 'cal', 'w', 'sf']; // what one filter hands to the next in flight
const offset = c => { // a beacon's fixed error, measured on the pad; the median shrugs off echoes
  if (c.length && !c.offset) { const s = c.slice().sort((a, b) => a - b); c.offset = s[s.length >> 1]; }
  return c.offset || 0;
};

// ---------- robust Kalman filter ----------
// The EKF throws away a reading that does not fit. This one keeps it, but trusts it less the worse it fits (Huber weighting).
class RobustEKF extends G.EKF {
  update(name, H, y, Rm, t) {
    const P = this.P, m = y.length;
    const S = H.map((h, a) => H.map((g, b) => { let s = Rm[a][b]; for (const [i, x] of h) for (const [j, z] of g) s += x * P[i * N + j] * z; return s; }));
    const x = G.m.solve(S.map(r => r.slice()), y.map(v => [v])), nis = y.reduce((s, v, i) => s + v * x[i][0], 0), f = nis / SOFT[m];
    return super.update(name, H, y, f > 1 ? Rm.map((r, a) => r.map((v, b) => v + (f - 1) * S[a][b])) : Rm, t);
  }
}

// ---------- unscented Kalman filter ----------
// Same 19 error states as the EKF, but no derivatives: 38 sample points around the estimate go through the real equations.
class UKF extends G.EKF {
  points() { // columns of the Cholesky factor of P, scaled by sqrt(N): each gives a +/- pair of equally weighted points
    const P = this.P, L = this.L ||= new Float64Array(N * N), out = []; L.fill(0);
    for (let j = 0; j < N; j++) for (let i = j; i < N; i++) {
      let s = P[i * N + j]; for (let k = 0; k < j; k++) s -= L[i * N + k] * L[j * N + k];
      L[i * N + j] = i === j ? Math.sqrt(Math.max(s, 1e-14)) : s / L[j * N + j];
    }
    const r = Math.sqrt(N);
    for (let j = 0; j < N; j++) for (const g of [r, -r]) { const d = new Float64Array(N); for (let i = j; i < N; i++) d[i] = g * L[i * N + j]; out.push(d); }
    return out;
  }
  predict(imu, dt) {
    const S = G.sensorSpec, k = this.k, P = this.P, l = Math.exp(-dt / S.gpsTau), pts = this.points();
    const p0 = this.p, v0 = this.v, q0 = this.q, a0 = this.sf = sub(imu.a, this.ba), w0 = this.w = sub(imu.w, this.bg);
    const go = (p, v, q, a, w) => {
      const acc = rmul(rotm(q), a); acc[2] -= G.g;
      return { p: p.map((x, i) => x + v[i] * dt + acc[i] * dt * dt / 2), v: add(v, mul(acc, dt)), q: qnorm(qmul(q, qexp(mul(w, dt)))) };
    };
    const c = go(p0, v0, q0, a0, w0), inv = [c.q[0], -c.q[1], -c.q[2], -c.q[3]];
    for (const d of pts) { // push each point through the motion, then write it as an error about the centre
      const s = go([p0[0] + d[0], p0[1] + d[1], p0[2] + d[2]], [v0[0] + d[3], v0[1] + d[4], v0[2] + d[5]], qmul(q0, qexp([d[6], d[7], d[8]])),
        [a0[0] - d[9], a0[1] - d[10], a0[2] - d[11]], [w0[0] - d[12], w0[1] - d[13], w0[2] - d[14]]);
      const e = qmul(inv, s.q), h = e[0] < 0 ? -2 : 2;
      for (let i = 0; i < 3; i++) { d[i] = s.p[i] - c.p[i]; d[3 + i] = s.v[i] - c.v[i]; d[6 + i] = h * e[1 + i]; d[16 + i] *= l; }
    }
    const m = new Float64Array(N), W = 1 / pts.length;
    for (const d of pts) for (let i = 0; i < N; i++) m[i] += W * d[i];
    for (let i = 0; i < N; i++) for (let j = i; j < N; j++) { let s = 0; for (const d of pts) s += (d[i] - m[i]) * (d[j] - m[j]); P[i * N + j] = P[j * N + i] = s * W; }
    const q = (i, x) => { for (let j = 0; j < 3; j++) P[(i + j) * (N + 1)] += x; };
    q(3, (S.acc * k * dt) ** 2); q(6, (S.gyro * k * dt) ** 2); q(9, (S.accWalk * k) ** 2 * dt); q(12, (S.gyroWalk * k) ** 2 * dt); q(16, (S.gpsDrift * k) ** 2 * (1 - l * l));
    this.p = add(c.p, [m[0], m[1], m[2]]); this.v = add(c.v, [m[3], m[4], m[5]]); this.q = qnorm(qmul(c.q, qexp([m[6], m[7], m[8]]))); this.gb = mul(this.gb, l);
  }
  // h(p, q): the reading expected from a drone there. GPS, barometer and pad are linear, so the EKF's update is already exact for them.
  sample(name, z, h, Rm, t) {
    const P = this.P, m = z.length, pts = this.points(), W = 1 / pts.length, st = this.stats[name];
    const Z = pts.map(d => h([this.p[0] + d[0], this.p[1] + d[1], this.p[2] + d[2]], qmul(this.q, qexp([d[6], d[7], d[8]]))));
    const mean = z.map((_, a) => Z.reduce((s, x) => s + W * x[a], 0)), y = z.map((x, a) => x - mean[a]);
    const S = z.map((_, a) => z.map((_, b) => Z.reduce((s, x) => s + W * (x[a] - mean[a]) * (x[b] - mean[b]), Rm[a][b])));
    const C = Array.from({ length: N }, (_, i) => z.map((_, a) => { let s = 0; for (let n = 0; n < pts.length; n++) s += W * pts[n][i] * (Z[n][a] - mean[a]); return s; }));
    const Si = G.m.solve(S.map(r => r.slice()), z.map((_, i) => z.map((_, j) => +(i === j))));
    let nis = 0; for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) nis += y[a] * Si[a][b] * y[b];
    st.dim = m;
    if (nis > GATE[m]) { st.rejected++; if (++st.run >= 8) for (let i = 0; i < 9; i++) P[i * (N + 1)] *= 1.5; return false; }
    st.run = 0; st.used++; st.nis += nis; st.last = t;
    const K = C.map(r => z.map((_, b) => r.reduce((s, x, a) => s + x * Si[a][b], 0))), dx = K.map(r => r.reduce((s, x, a) => s + x * y[a], 0));
    for (let i = 0; i < N; i++) for (let j = i; j < N; j++) { let s = 0; for (let a = 0; a < m; a++) s += K[i][a] * C[j][a]; P[i * N + j] = P[j * N + i] = P[i * N + j] - s; }
    for (let i = 0; i < N; i++) if (P[i * (N + 1)] < 1e-12) P[i * (N + 1)] = 1e-12;
    const g = i => [dx[i], dx[i + 1], dx[i + 2]];
    this.p = add(this.p, g(0)); this.v = add(this.v, g(3)); this.q = qnorm(qmul(this.q, qexp(g(6))));
    this.ba = add(this.ba, g(9)); this.bg = add(this.bg, g(12)); this.bb += dx[15]; this.gb = add(this.gb, g(16));
    return true;
  }
  mag(z, t) { const r = (G.sensorSpec.mag * this.k) ** 2; return this.sample('mag', z, (p, q) => rtmul(rotm(q), G.magField), [[r, 0, 0], [0, r, 0], [0, 0, r]], t); }
  radio(z, i, t) { const o = offset(this.cal[i]); return this.sample('radio', [z], p => [norm(sub(p, G.beacons[i])) + o], [[(G.sensorSpec.radio * this.k) ** 2 * 1.2]], t); }
  camera(z, gate, t) {
    const S = G.sensorSpec, k = this.k, h = (p, q) => rtmul(rotm(q), sub(gate, p)), c = h(this.p, this.q), L = norm(c), u = mul(c, 1 / L);
    const a = (k * (S.camLat * L + 0.02)) ** 2, b = (k * (S.camRange * L + 0.03)) ** 2;
    return this.sample('camera', z, h, u.map((x, i) => u.map((y, j) => (i === j ? a : 0) + (b - a) * x * y)), t);
  }
}

// ---------- complementary filter ----------
// The classic light-weight design: trust the motion sensor from moment to moment, and let every other sensor pull the answer
// back by a fixed fraction. It keeps no measure of its own uncertainty, so those fractions suit some conditions better than others.
const C = G.complementary = { gps: 0.03, gpsV: 0.12, baro: 0.03, radio: 0.12, camera: 0.12, mag: 0.03, v: 1.2, tilt: 0.5, bias: 0.02, far: 1.5 };
class Complementary {
  constructor(p, yaw) {
    this.p = p.slice(); this.v = [0, 0, 0]; this.q = qyaw(yaw); this.w = [0, 0, 0]; this.sf = [0, 0, G.g];
    this.ba = [0, 0, 0]; this.bg = [0, 0, 0]; this.bb = 0; this.gb = [0, 0, 0]; this.cal = G.beacons.map(() => []);
    this.idle = 0; this.n = {}; this.miss = {}; // idle: motion readings since the pad last held the drone still
  }
  get still() { return this.idle < 15; }
  learn(key, x) { // running average of an offset while standing still
    const n = this.n[key] = (this.n[key] || 0) + 1; this[key] = Array.isArray(x) ? this[key].map((o, i) => o + (x[i] - o) / n) : this[key] + (x - this[key]) / n;
  }
  predict(imu, dt) {
    this.idle++;
    if (this.still) { this.learn('bg', imu.w); this.learn('ba', sub(imu.a, rtmul(rotm(this.q), [0, 0, G.g]))); }
    const a = this.sf = sub(imu.a, this.ba), w = this.w = sub(imu.w, this.bg), acc = rmul(rotm(this.q), a); acc[2] -= G.g;
    this.p = this.p.map((x, i) => x + this.v[i] * dt + acc[i] * dt * dt / 2); this.v = add(this.v, mul(acc, dt)); this.q = qnorm(qmul(this.q, qexp(mul(w, dt))));
  }
  turn(phi) { const b = rtmul(rotm(this.q), phi); this.q = qnorm(qmul(this.q, qexp(b))); this.bg = sub(this.bg, mul(b, C.bias)); } // phi in world axes
  // A velocity error builds up when the thrust is thought to point the wrong way, so it also says which way to tilt.
  push(ev) { this.v = add(this.v, ev); const f = rmul(rotm(this.q), this.sf); this.turn(mul(cross(f, ev), C.tilt / Math.max(50, dot(f, f)))); }
  pull(name, e, k) { if (this.still) return false; // move a fixed share of the way toward a reading, unless it is absurdly far off
    if (norm(e) > C.far && (this.miss[name] = (this.miss[name] || 0) + 1) < 8) return false;
    this.miss[name] = 0; const x = mul(e, k * Math.min(1, C.far / (norm(e) || 1))); this.p = add(this.p, x); this.push(mul(x, C.v)); return true;
  }
  onPad(pad) { this.idle = 0; this.p = pad.slice(); this.v = [0, 0, 0]; this.pad = pad; }
  gps(z) { if (this.still) return this.learn('gb', sub(z.p, this.p)); this.push(mul(sub(z.v, this.v), C.gpsV)); return this.pull('gps', sub(sub(z.p, this.gb), this.p), C.gps); }
  baro(z) { return this.still ? this.learn('bb', z - this.p[2]) : this.pull('baro', [0, 0, z - this.bb - this.p[2]], C.baro); }
  mag(z) { this.turn(mul(cross(rmul(rotm(this.q), z), G.magField), this.still ? 0.1 : C.mag)); return true; }
  calibrate(z, i, pad) { this.cal[i].push(z - norm(sub(pad, G.beacons[i]))); }
  radio(z, i) { const d = sub(this.p, G.beacons[i]), L = norm(d); return this.pull('radio', mul(d, (z - offset(this.cal[i]) - L) / L), C.radio); }
  camera(z, gate) { return this.pull('camera', sub(sub(gate, rmul(rotm(this.q), z)), this.p), C.camera); }
  sigma() { return null; } nees() { return null; }
}

// ---------- particle filter ----------
// 1000 guesses at position, velocity and acceleration error. Readings make good guesses multiply and bad ones die out, so nothing
// has to be bell-shaped. Attitude comes from the complementary filter: guessing at that too would take far more particles.
const M = 1000, D = 9;
class Particle {
  constructor(p, yaw, noise) {
    this.k = Math.max(noise, 0.1); this.att = new Complementary(p, yaw); this.r = new Rng(4099);
    this.x = new Float64Array(M * D); this.y = new Float64Array(M * D); this.W = new Float64Array(M).fill(1 / M); this.spread(p, [0, 0, 0], 0.02);
  }
  get q() { return this.att.q; } get w() { return this.att.w; } get sf() { return this.att.sf; } get cal() { return this.att.cal; }
  get ba() { return this.att.ba; } get bg() { return this.att.bg; } get bb() { return this.att.bb; } get gb() { return this.att.gb; }
  spread(p, v, s) {
    for (let n = 0; n < M; n++) for (let i = 0; i < 3; i++) { this.x[n * D + i] = p[i] + s * this.r.n(); this.x[n * D + 3 + i] = v[i] + s * this.r.n(); this.x[n * D + 6 + i] = 0.15 * this.k * this.r.n(); }
    this.W.fill(1 / M); this.wait = 0; this.dv = [0, 0, 0]; this.dp = [0, 0, 0]; this.mean();
  }
  mean() {
    const m = this.m = new Float64Array(D); for (let n = 0; n < M; n++) for (let i = 0; i < D; i++) m[i] += this.W[n] * this.x[n * D + i];
    this.p = [m[0], m[1], m[2]]; this.v = [m[3], m[4], m[5]];
  }
  predict(imu, dt) {
    const a = this.att; a.predict(imu, dt); const acc = rmul(rotm(a.q), a.sf); acc[2] -= G.g;
    // Every particle feels the same measured motion, so add that up here and move the particles only when a reading arrives.
    this.dp = this.dp.map((x, i) => x + this.dv[i] * dt + acc[i] * dt * dt / 2); this.dv = add(this.dv, mul(acc, dt)); this.wait += dt;
    const h = this.wait; this.p = [0, 1, 2].map(i => this.m[i] + this.m[3 + i] * h + this.dp[i] + this.m[6 + i] * h * h / 2); this.v = [0, 1, 2].map(i => this.m[3 + i] + this.dv[i] + this.m[6 + i] * h);
  }
  move() {
    const h = this.wait, x = this.x, r = this.r; if (!h) return;
    const l = Math.exp(-h / 2), sa = 0.35 * this.k ** 0.5 * Math.sqrt(1 - l * l), sv = 0.1 * Math.sqrt(h * this.k);
    for (let n = 0; n < M; n++) for (let i = 0; i < 3; i++) {
      const o = n * D + i, a = x[o + 6]; x[o] += x[o + 3] * h + this.dp[i] + a * h * h / 2; x[o + 3] += this.dv[i] + a * h + sv * r.n(); x[o + 6] = a * l + sa * r.n();
    }
    this.wait = 0; this.dv = [0, 0, 0]; this.dp = [0, 0, 0];
  }
  weigh(miss, stray) { // miss(o): squared error in sigmas of the particle at offset o; stray: chance that a reading is nonsense
    this.move(); let s = 0, s2 = 0;
    for (let n = 0; n < M; n++) s += this.W[n] *= (1 - stray) * Math.exp(-0.5 * miss(n * D)) + stray * 1e-3;
    for (let n = 0; n < M; n++) { this.W[n] /= s; s2 += this.W[n] ** 2; }
    if (1 / s2 < M / 2) this.resample(); this.mean(); return true;
  }
  resample() { // systematic resampling, then a small blur scaled to the cloud so that copies do not stay identical
    this.mean(); const { x, y, r, W, m } = this, sd = new Float64Array(D), b = 0.2, keep = Math.sqrt(1 - b * b);
    for (let n = 0; n < M; n++) for (let i = 0; i < D; i++) sd[i] += W[n] * (x[n * D + i] - m[i]) ** 2;
    let c = W[0], j = 0; const u = r.u();
    for (let n = 0; n < M; n++) { while (c < (n + u) / M && j < M - 1) c += W[++j]; for (let i = 0; i < D; i++) y[n * D + i] = m[i] + keep * (x[j * D + i] - m[i]) + b * Math.sqrt(sd[i]) * r.n(); }
    this.x = y; this.y = x; W.fill(1 / M);
  }
  onPad(pad) { this.att.onPad(pad); this.spread(pad, [0, 0, 0], 0.02); }
  gps(z, t) {
    const still = this.att.still, S = G.sensorSpec, k = this.k; this.att.gps(z, t); if (still) return true;
    const g = sub(z.p, this.att.gb), x = this.x, h = 1 / (k * Math.hypot(S.gpsH, S.gpsDrift)) ** 2, v = 1 / (k * Math.hypot(S.gpsV, S.gpsDrift)) ** 2, s = 1 / (k * S.gpsVel) ** 2;
    return this.weigh(o => h * ((x[o] - g[0]) ** 2 + (x[o + 1] - g[1]) ** 2) + v * (x[o + 2] - g[2]) ** 2 + s * ((x[o + 3] - z.v[0]) ** 2 + (x[o + 4] - z.v[1]) ** 2 + (x[o + 5] - z.v[2]) ** 2), 0.01);
  }
  baro(z, t) { const still = this.att.still; this.att.baro(z, t); if (still) return true; const x = this.x, b = z - this.att.bb, s = 1 / (G.sensorSpec.baro * this.k) ** 2; return this.weigh(o => s * (x[o + 2] - b) ** 2, 0.01); }
  mag(z, t) { return this.att.mag(z, t); }
  calibrate(z, i, pad) { this.att.calibrate(z, i, pad); }
  radio(z, i, t) {
    this.att.radio(z, i, t); const x = this.x, b = G.beacons[i], d = z - offset(this.cal[i]), s = 1 / (1.2 * (G.sensorSpec.radio * this.k) ** 2);
    return this.weigh(o => s * (Math.hypot(x[o] - b[0], x[o + 1] - b[1], x[o + 2] - b[2]) - d) ** 2, 0.05);
  }
  camera(z, gate, t) {
    this.att.camera(z, gate, t); const S = G.sensorSpec, k = this.k, x = this.x, r = rmul(rotm(this.q), z), L = norm(r), u = mul(r, 1 / L), c = sub(gate, r);
    const a = 1 / ((k * (S.camLat * L + 0.02)) ** 2 + (0.02 * L) ** 2 + 0.03 ** 2), b = 1 / ((k * (S.camRange * L + 0.03)) ** 2 + 0.03 ** 2); // attitude error blurs the direction
    return this.weigh(o => { const e0 = x[o] - c[0], e1 = x[o + 1] - c[1], e2 = x[o + 2] - c[2], s = e0 * u[0] + e1 * u[1] + e2 * u[2]; return a * (e0 * e0 + e1 * e1 + e2 * e2 - s * s) + b * s * s; }, 0.03);
  }
  cov() { return [0, 1, 2].map(i => [0, 1, 2].map(j => { let s = i === j ? 1e-6 : 0; for (let n = 0; n < M; n++) s += this.W[n] * (this.x[n * D + i] - this.m[i]) * (this.x[n * D + j] - this.m[j]); return s; })); }
  sigma() { return this.cov().map((r, i) => Math.sqrt(r[i])); }
  nees(truth) { const e = sub(truth, this.p), x = G.m.solve(this.cov(), e.map(v => [v])); return e[0] * x[0][0] + e[1] * x[1][0] + e[2] * x[2][0]; }
}

G.filters = {
  ekf: { name: 'Kalman filter', make: G.EKF },
  ukf: { name: 'Unscented Kalman filter', make: UKF },
  robust: { name: 'Robust Kalman filter', make: RobustEKF },
  comp: { name: 'Complementary filter', make: Complementary },
  particle: { name: 'Particle filter', make: Particle },
};
// Start a filter; given the one flying now, carry on from what it knows.
G.startFilter = (kind, start, yaw, noise, from) => {
  const f = new G.filters[kind].make(start, yaw, noise); if (!from) return f;
  const to = f.att || f; for (const k of KEEP) to[k] = from[k]; to.idle = 99;
  if (f.att) f.spread(from.p, from.v, 0.1 * f.k ** 0.5);
  if (f.P) { if (from.P) f.P.set(from.P); else for (let i = 0; i < 6; i++) f.P[i * (N + 1)] = 0.09 * f.k; }
  return f;
};
})();

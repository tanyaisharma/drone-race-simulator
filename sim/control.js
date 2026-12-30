// Geometric tracking controller. Runs only on estimated state.
(() => {
const G = globalThis.GNC, { add, sub, mul, dot, cross, norm, unit, clamp, rotm, rmul, rtmul } = G.m;
const HAND = G.gains = { p: [9, 9, 9], v: [5.5, 5.5, 5.5], i: [1.2, 1.2, 1.2], R: [14, 14, 4], w: [30, 30, 9], wind: 0.35, tan: 6, floor: 5, air: 0.6 };

class Controller {
  constructor() { this.K = HAND; this.I = [0, 0, 0]; this.wind = [0, 0, 0]; this.fEst = [0, 0, 0, 0]; this.yaw = null; this.cmd = [0, 0, 0, 0]; this.sat = false; this.fs = []; }
  // Late motion readings describe the drone `n` ticks ago. The commands sent since are known, so fly them through the same
  // equations of motion to work out where it is now.
  ahead(est, n, dt) {
    const V = G.vehicle, F = this.fs.slice(-n); if (!n || !F.length) return est;
    let { p, v, q, w } = est;
    for (const f of F) {
      const R = rotm(q), T = f[0] + f[1] + f[2] + f[3], D = G.drag(sub(v, this.wind)), a = [R[2] * T + D[0], R[5] * T + D[1], R[8] * T + D[2]].map(x => x / V.m); a[2] -= G.g;
      const t = [0, 0, 0]; f.forEach((x, i) => { t[0] += V.a * V.my[i] * x; t[1] -= V.a * V.mx[i] * x; t[2] += V.c * V.ms[i] * x; });
      const g = cross(w, [V.J[0] * w[0], V.J[1] * w[1], V.J[2] * w[2]]);
      p = p.map((x, i) => x + v[i] * dt + a[i] * dt * dt / 2); v = add(v, mul(a, dt)); q = G.m.qnorm(G.m.qmul(q, G.m.qexp(mul(w, dt)))); w = w.map((x, i) => x + (t[i] - g[i]) / V.J[i] * dt);
    }
    return { p, v, q, w, sf: est.sf };
  }
  // Infer the wind: whatever the accelerometer feels beyond motor thrust is drag, and drag implies airspeed.
  observeWind(est, dt, late = 0) {
    const V = G.vehicle, k = 1 - Math.exp(-dt / V.tau);
    for (let i = 0; i < 4; i++) this.fEst[i] += k * (clamp(this.cmd[i], V.fmin, V.fmax) - this.fEst[i]);
    this.fs.push(this.fEst.slice()); if (this.fs.length > 12) this.fs.shift();
    const T = this.fs[Math.max(0, this.fs.length - 1 - late)].reduce((a, b) => a + b), res = est.sf.slice(); res[2] -= T / V.m;
    const Fd = mul(rmul(rotm(est.q), res), V.m), F = norm(Fd);
    const s = (-V.c1 + Math.sqrt(V.c1 ** 2 + 4 * V.c2 * F)) / (2 * V.c2); // invert the drag curve
    const w = F > 1e-6 ? add(est.v, mul(Fd, s / F)) : est.v, b = 1 - Math.exp(-dt / this.K.wind);
    this.wind = this.wind.map((x, i) => x + b * (clamp(w[i], -25, 25) - x));
  }
  step(est, ref, yawRef, dt, flying, late = 0) {
    const V = G.vehicle, K = this.K;
    if (!flying) return this.cmd = [0, 0, 0, 0];
    this.observeWind(est, dt, late); est = this.ahead(est, late, dt);
    const ep = sub(ref.p, est.p).map(x => clamp(x, -2.5, 2.5)), ev = sub(ref.v, est.v).map(x => clamp(x, -5, 5));
    this.I = this.I.map((x, i) => clamp(x + ep[i] * dt * K.i[i], -2.5, 2.5));
    const drag = mul(G.drag(sub(est.v, this.wind)), 1 / V.m);
    const a = [0, 1, 2].map(i => ref.a[i] + K.p[i] * ep[i] + K.v[i] * ev[i] + this.I[i] - drag[i]);
    a[2] = Math.max(a[2] + G.g, K.floor); // with too little lift the target tilt swings wildly on noise
    const lim = 0.88 * 4 * V.fmax / V.m, tilt = Math.min(1, K.tan * a[2] / (Math.hypot(a[0], a[1]) || 1)); // tilt cap
    a[0] *= tilt; a[1] *= tilt;
    const hor = Math.hypot(a[0], a[1]), room = Math.sqrt(Math.max(0, lim ** 2 - a[2] ** 2)); // short of thrust: hold height first
    if (hor > room) { a[0] *= room / hor; a[1] *= room / hor; }
    const n = norm(a), zb = mul(a, 1 / n);
    // desired attitude: thrust axis zb, nose toward yawRef
    if (this.yaw === null) this.yaw = yawRef;
    const dy = Math.atan2(Math.sin(yawRef - this.yaw), Math.cos(yawRef - this.yaw)), yr = clamp(6 * dy, -3.5, 3.5);
    this.yaw += yr * dt;
    const yb = unit(cross(zb, [Math.cos(this.yaw), Math.sin(this.yaw), 0])), xb = cross(yb, zb);
    const R = rotm(est.q), c = i => [R[i], R[3 + i], R[6 + i]], B = [c(0), c(1), c(2)], D = [xb, yb, zb];
    const e = (i, j) => dot(D[i], B[j]) - dot(B[i], D[j]); // vee(Rd'R - R'Rd)
    const eR = [e(2, 1) / 2, e(0, 2) / 2, e(1, 0) / 2];
    // body-rate feedforward from the planned jerk (differential flatness)
    const h = mul(sub(ref.j, mul(zb, dot(ref.j, zb))), 1 / n);
    const wd = rtmul(R, add(add(mul(xb, -dot(h, yb)), mul(yb, dot(h, xb))), mul(zb, yr * zb[2])));
    const w = est.w, Jw = [V.J[0] * w[0], V.J[1] * w[1], V.J[2] * w[2]], gy = cross(w, Jw);
    const tau = [0, 1, 2].map(i => V.J[i] * K.w[i] * (wd[i] - K.R[i] * eR[i] - w[i]) + gy[i]);
    return this.cmd = this.mix(V.m * Math.min(lim, n * Math.max(0.3, dot(B[2], zb))), tau);
  }
  mix(T, t) { // roll and pitch authority first, then thrust, then yaw
    const V = G.vehicle, k = 1 / (4 * V.a);
    let rp = V.mx.map((x, i) => (t[0] * V.my[i] - t[1] * x) * k);
    // Turning at low thrust means speeding some motors up. Cap that extra lift, or a diving drone balloons upward.
    const need = -Math.min(...rp), spare = Math.max(0, T / 4 - V.fmin) + this.K.air;
    if (need > spare) rp = rp.map(x => x * spare / need);
    const span = Math.max(...rp) - Math.min(...rp), room = V.fmax - V.fmin;
    if (span > room) rp = rp.map(x => x * room / span);
    const base = clamp(T / 4, V.fmin - Math.min(...rp), V.fmax - Math.max(...rp)), f = rp.map(x => x + base);
    const yw = V.ms.map(s => s * t[2] / (4 * V.c)); let s = 1;
    f.forEach((x, i) => { if (yw[i] > 0) s = Math.min(s, (V.fmax - x) / yw[i]); else if (yw[i] < 0) s = Math.min(s, (V.fmin - x) / yw[i]); });
    this.sat = span > room || Math.abs(base - T / 4) > 0.05;
    return f.map((x, i) => x + Math.max(0, s) * yw[i]);
  }
}

// Linear quadratic regulator: instead of hand-set gains, state what an error costs and what effort costs, and solve for the
// feedback that makes the total smallest. With the Kalman filter supplying the state, this is LQG control.
// x' = A x + B u, cost = sum of Q x^2 + R u^2. Repeats the discrete Riccati equation until it settles.
const riccati = (A, B, Q, R, dt = 0.004) => {
  const n = B.length, F = A.map((r, i) => r.map((x, j) => (i === j ? 1 : 0) + x * dt)), g = B.map(x => x * dt); let P = Q.map((q, i) => Q.map((_, j) => i === j ? q : 0)), k = [];
  for (let it = 0; it < 20000; it++) {
    const PF = P.map(r => F[0].map((_, j) => r.reduce((s, x, m) => s + x * F[m][j], 0))), gP = g.map((_, j) => g.reduce((s, x, m) => s + x * P[m][j], 0));
    const d = R + gP.reduce((s, x, i) => s + x * g[i], 0), was = k; k = F[0].map((_, j) => g.reduce((s, x, m) => s + x * PF[m][j], 0) / d);
    P = P.map((_, i) => P.map((_, j) => { let s = i === j ? Q[i] : 0; for (let m = 0; m < n; m++) s += F[m][i] * PF[m][j]; return s - k[i] * k[j] * d; }));
    if (it > 100 && k.every((x, i) => Math.abs(x - was[i]) < 1e-9 * Math.abs(x))) break;
  }
  return k;
};
G.riccati = riccati;
// Largest acceptable size of each error, and of the effort: metre-seconds, metres, m/s, radians, rad/s; then rad/s^2 or m/s^2.
const COST = G.lqrCost = { side: [0.5, 0.15, 1, 0.5, 6], turn: 100, up: [0.8, 0.4, 1], lift: 5, yaw: [0.3, 3], twist: 20 };
let best = null;
G.lqr = () => {
  if (best) return best;
  const q = a => a.map(x => x ** -2), g = G.g;
  // Sideways, everything hangs on one chain: turn rate changes tilt, tilt changes speed, speed changes position. Solved as a whole.
  const s = riccati([[0, 1, 0, 0, 0], [0, 0, 1, 0, 0], [0, 0, 0, g, 0], [0, 0, 0, 0, 1], [0, 0, 0, 0, 0]], [0, 0, 0, 0, 1], q(COST.side), COST.turn ** -2);
  const u = riccati([[0, 1, 0], [0, 0, 1], [0, 0, 0]], [0, 0, 1], q(COST.up), COST.lift ** -2), y = riccati([[0, 1], [0, 0]], [0, 1], q(COST.yaw), COST.twist ** -2);
  // The same feedback, written as the controller above uses it: a wanted acceleration, then a turn toward it.
  const f = g / s[3], xy = (i, z) => [s[i] * f, s[i] * f, z];
  return best = { ...HAND, i: xy(0, u[0]), p: xy(1, u[1]), v: xy(2, u[2]), R: [s[3] / s[4], s[3] / s[4], y[0] / y[1]], w: [s[4], s[4], y[1]] };
};
G.Controller = Controller;
})();

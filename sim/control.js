// Geometric tracking controller. Runs only on estimated state.
(() => {
const G = globalThis.GNC, { add, sub, mul, dot, cross, norm, unit, clamp, rotm, rmul, rtmul } = G.m;
const K = G.gains = { p: 9, v: 5.5, i: 1.2, R: [14, 14, 4], w: [30, 30, 9], wind: 0.35, tan: 6, floor: 5, air: 0.6 };

class Controller {
  constructor() { this.I = [0, 0, 0]; this.wind = [0, 0, 0]; this.fEst = [0, 0, 0, 0]; this.yaw = null; this.cmd = [0, 0, 0, 0]; this.sat = false; }
  // Infer the wind: whatever the accelerometer feels beyond motor thrust is drag, and drag implies airspeed.
  observeWind(est, dt) {
    const V = G.vehicle, k = 1 - Math.exp(-dt / V.tau);
    for (let i = 0; i < 4; i++) this.fEst[i] += k * (clamp(this.cmd[i], V.fmin, V.fmax) - this.fEst[i]);
    const T = this.fEst.reduce((a, b) => a + b), res = est.sf.slice(); res[2] -= T / V.m;
    const Fd = mul(rmul(rotm(est.q), res), V.m), F = norm(Fd);
    const s = (-V.c1 + Math.sqrt(V.c1 ** 2 + 4 * V.c2 * F)) / (2 * V.c2); // invert the drag curve
    const w = F > 1e-6 ? add(est.v, mul(Fd, s / F)) : est.v, b = 1 - Math.exp(-dt / K.wind);
    this.wind = this.wind.map((x, i) => x + b * (clamp(w[i], -25, 25) - x));
  }
  step(est, ref, yawRef, dt, flying) {
    const V = G.vehicle;
    if (!flying) return this.cmd = [0, 0, 0, 0];
    this.observeWind(est, dt);
    const ep = sub(ref.p, est.p).map(x => clamp(x, -2.5, 2.5)), ev = sub(ref.v, est.v).map(x => clamp(x, -5, 5));
    this.I = this.I.map((x, i) => clamp(x + ep[i] * dt * K.i, -2.5, 2.5));
    const drag = mul(G.drag(sub(est.v, this.wind)), 1 / V.m);
    const a = [0, 1, 2].map(i => ref.a[i] + K.p * ep[i] + K.v * ev[i] + this.I[i] - drag[i]);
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
    const need = -Math.min(...rp), spare = Math.max(0, T / 4 - V.fmin) + K.air;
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
G.Controller = Controller;
})();

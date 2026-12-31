// The "real world": quadrotor rigid body, wind field and sensors. Flight software never reads truth from here.
(() => {
const G = globalThis.GNC, { add, sub, mul, cross, norm, unit, dot, qmul, qnorm, rotm, rmul, rtmul, clamp } = G.m;

const P = G.vehicle = {
  m: 0.75, J: [0.0032, 0.0034, 0.0058], a: 0.085, // mass kg, inertia kg m^2, motor offset along x and y (m)
  c: 0.016, fmax: 7.0, fmin: 0.08, tau: 0.03,     // yaw torque per thrust (m), per-motor thrust (N), motor lag (s)
  c1: 0.12, c2: 0.008, radius: 0.15,             // linear and quadratic drag, collision radius (m)
};
// Motor order: front-left, front-right, back-right, back-left.
P.mx = [1, 1, -1, -1]; P.my = [1, -1, -1, 1]; P.ms = [1, -1, 1, -1];

G.drag = va => mul(va, -(P.c1 + P.c2 * norm(va)));

class Quad {
  constructor(pos, yaw, rng) {
    this.p = pos.slice(); this.v = [0, 0, 0]; this.q = G.m.qyaw(yaw); this.w = [0, 0, 0];
    this.f = [0, 0, 0, 0];
    this.scale = P.ms.map(() => 1 + 0.03 * clamp(rng.n(), -2, 2)); // motors never match the datasheet
    this.dv = [0, 0, 0]; this.dn = 0; this.sf = [0, 0, G.g]; this.crash = null; this.pad = pos[2]; this.free = false; // free: the ground is handled by damage.js
  }
  deriv(s, wind) {
    const f = s.f, R = rotm(s.q), T = f[0] + f[1] + f[2] + f[3];
    const Fd = G.drag(sub(s.v, wind));
    const nonGrav = add(mul([R[2], R[5], R[8]], T / P.m), mul(Fd, 1 / P.m));
    let tx = 0, ty = 0, tz = 0;
    for (let i = 0; i < 4; i++) { tx += P.a * P.my[i] * f[i]; ty -= P.a * P.mx[i] * f[i]; tz += P.c * P.ms[i] * f[i]; }
    const w = s.w, gy = cross(w, [P.J[0] * w[0], P.J[1] * w[1], P.J[2] * w[2]]);
    return { p: s.v, v: [nonGrav[0], nonGrav[1], nonGrav[2] - G.g],
      q: qmul(s.q, [0, w[0] / 2, w[1] / 2, w[2] / 2]),
      w: [(tx - gy[0] - 2e-4 * w[0]) / P.J[0], (ty - gy[1] - 2e-4 * w[1]) / P.J[1], (tz - gy[2] - 4e-4 * w[2]) / P.J[2]] };
  }
  step(cmd, wind, dt) { // RK4 on the rigid body, exact first-order lag on the motors
    const k = 1 - Math.exp(-dt / P.tau);
    for (let i = 0; i < 4; i++) this.f[i] += k * (clamp(cmd[i], P.fmin, P.fmax) * this.scale[i] - this.f[i]);
    const v0 = this.v, s0 = { p: this.p, v: this.v, q: this.q, w: this.w, f: this.f };
    const go = (d, h) => ({ p: add(s0.p, mul(d.p, h)), v: add(s0.v, mul(d.v, h)), q: s0.q.map((x, i) => x + d.q[i] * h), w: add(s0.w, mul(d.w, h)), f: s0.f });
    const a = this.deriv(s0, wind), b = this.deriv(go(a, dt / 2), wind), c = this.deriv(go(b, dt / 2), wind), d = this.deriv(go(c, dt), wind);
    const mix = key => a[key].map((x, i) => (x + 2 * b[key][i] + 2 * c[key][i] + d[key][i]) / 6);
    this.p = add(this.p, mul(mix('p'), dt)); this.v = add(this.v, mul(mix('v'), dt)); this.w = add(this.w, mul(mix('w'), dt));
    this.q = qnorm(this.q.map((x, i) => x + mix('q')[i] * dt));
    if (this.p[2] > this.pad + 0.8) this.up = true;
    if (!this.free && this.p[2] <= this.pad && this.v[2] <= 0) { // resting on the pad, or hitting the ground
      if (this.up || norm(this.v) > 2) this.crash = 'hit the ground';
      this.p[2] = this.pad; this.v = [0, 0, 0]; this.w = [0, 0, 0];
    }
    // What an ideal accelerometer feels, averaged between readings so that knocks on the pad are not missed.
    const f = mul(sub(this.v, v0), 1 / dt); f[2] += G.g;
    this.dv = add(this.dv, rtmul(rotm(this.q), f)); this.dn++;
  }
  readAccel() { if (this.dn) this.sf = mul(this.dv, 1 / this.dn); this.dv = [0, 0, 0]; this.dn = 0; return this.sf; }
}

// Mean wind with a height profile, first-order Dryden-style turbulence, and random "1-cosine" gusts.
class Wind {
  constructor(cfg, rng) { this.c = cfg; this.r = rng; this.t = [0, 0, 0]; this.gust = null; this.now = [0, 0, 0]; }
  step(dt, p, v) {
    const { wind, windDir, gust } = this.c, r = this.r, s = 0.14 * wind;
    const lag = Math.exp(-dt * Math.max(3, norm(sub(v, this.now))) / 15); // 15 m length scale
    this.t = this.t.map((x, i) => x * lag + r.n() * s * (i === 2 ? 0.6 : 1) * Math.sqrt(1 - lag * lag));
    if (!this.gust && gust > 0 && r.u() < dt / 2.5) {
      const a = windDir + (r.u() - 0.5) * 2.2;
      this.gust = { t: 0, T: 0.8 + 1.4 * r.u(), d: mul(unit([Math.cos(a), Math.sin(a), (r.u() - 0.5) * 0.5]), gust * (0.5 + 0.5 * r.u())) };
    }
    let w = mul([Math.cos(windDir), Math.sin(windDir), 0], wind * Math.pow(Math.max(p[2], 0.5) / 5, 0.14));
    w = add(w, this.t);
    if (this.gust) {
      const g = this.gust; g.t += dt;
      w = add(w, mul(g.d, 0.5 * (1 - Math.cos(2 * Math.PI * Math.min(1, g.t / g.T)))));
      if (g.t >= g.T) this.gust = null;
    }
    return this.now = w;
  }
}

// Noise levels at 1x. The filter is told these same numbers, as if from a datasheet.
G.sensorSpec = {
  acc: 0.25, gyro: 0.012, accBias: 0.12, gyroBias: 0.015, accWalk: 0.01, gyroWalk: 0.0008,
  gpsH: 0.35, gpsV: 0.6, gpsVel: 0.15, gpsDrift: 0.7, gpsTau: 40, // white noise plus slowly wandering offset
  baro: 0.15, baroBias: 0.5, mag: 0.03,
  camLat: 0.012, camRange: 0.04, camFar: 28, camNear: 0.8, camHalfFov: 0.96, camTilt: 0.4, camMiss: 0.1, camOutlier: 0.015,
  radio: 0.12, radioBias: 0.1, radioMiss: 0.15, radioEcho: 0.03, // distance to a beacon (m); echoes always read long
};
// Seconds from a sensor taking a reading to the flight software getting it, at 1x delay.
// GUESSES, not measurements of any real drone. GPS follows the default in the PX4 autopilot (110 ms); the rest are round
// numbers for the kind of sensor. Replace them with bench measurements before trusting results that depend on them.
G.sensorDelay = { range: 0.02, imu: 0.004, mag: 0.01, radio: 0.015, baro: 0.02, camera: 0.04, gps: 0.11 };

// Holds readings until they are due. Truth is sampled when a reading is taken, so a late reading describes the past.
class DelayLine {
  constructor(scale) { this.scale = scale; this.q = {}; }
  // k: physics step now, dt: length of one; every: steps between flight software ticks (arrivals wait for the next tick)
  send(name, k, dt, every, z) {
    const wait = Math.ceil(G.sensorDelay[name] * this.scale / (dt * every) - 1e-9) * every;
    (this.q[name] ||= []).push({ taken: k, due: k + wait, z });
  }
  receive(name, k) { // every reading that has arrived by step k, oldest first
    const q = this.q[name] || [], out = []; while (q.length && q[0].due <= k) out.push(q.shift());
    return out;
  }
}

// Four ultra-wideband radio beacons on posts around the field, at surveyed positions.
G.beacons = [[-38, -31, 4], [38, -31, 1.5], [38, 31, 4], [-38, 31, 1.5]];
G.magField = unit([0.0, 0.5, -0.85]);

class Sensors {
  constructor(cfg, rng) {
    const S = G.sensorSpec, k = this.k = cfg.noise; this.r = rng; this.c = cfg;
    this.ba = rng.v(S.accBias * k); this.bg = rng.v(S.gyroBias * k); this.bb = rng.n() * S.baroBias * k;
    this.rr = new G.m.Rng(cfg.seed * 7 + 4); this.rb = G.beacons.map(() => this.rr.n() * S.radioBias * k); // own random stream
    this.gb = [rng.n() * S.gpsDrift * k, rng.n() * S.gpsDrift * k, rng.n() * S.gpsDrift * k];
  }
  imu(q, dt) {
    const S = G.sensorSpec, k = this.k, r = this.r, h = Math.sqrt(dt);
    this.ba = add(this.ba, r.v(S.accWalk * k * h)); this.bg = add(this.bg, r.v(S.gyroWalk * k * h));
    return { a: add(add(q.readAccel(), this.ba), r.v(S.acc * k)), w: add(add(q.w, this.bg), r.v(S.gyro * k)) };
  }
  gps(q, dt) {
    const S = G.sensorSpec, k = this.k, r = this.r, l = Math.exp(-dt / S.gpsTau);
    this.gb = this.gb.map(x => x * l + r.n() * S.gpsDrift * k * Math.sqrt(1 - l * l));
    return { p: q.p.map((x, i) => x + this.gb[i] + r.n() * k * (i === 2 ? S.gpsV : S.gpsH)), v: add(q.v, r.v(S.gpsVel * k)) };
  }
  baro(q) { return q.p[2] + this.bb + this.r.n() * G.sensorSpec.baro * this.k; }
  mag(q) { return add(rtmul(rotm(q.q), G.magField), this.r.v(G.sensorSpec.mag * this.k)); }
  radio(q, i) { // distance to beacon i, or null when the reading drops out
    const S = G.sensorSpec, k = this.k, r = this.rr;
    if (r.u() < S.radioMiss) return null;
    const echo = r.u() < S.radioEcho ? 0.5 + 3 * r.u() : 0;
    return norm(sub(q.p, G.beacons[i])) + this.rb[i] + r.n() * S.radio * k + echo;
  }
  camera(q, gate) { // gate centre in body axes, or null when it cannot be seen
    const S = G.sensorSpec, k = this.k, r = this.r, d = sub(gate.p, q.p), L = norm(d);
    if (L > S.camFar || L < S.camNear || Math.abs(dot(d, gate.n)) < 0.25 * L) return null;
    const z = rtmul(rotm(q.q), d), axis = [Math.cos(S.camTilt), 0, Math.sin(S.camTilt)];
    if (dot(z, axis) / L < Math.cos(S.camHalfFov) || r.u() < S.camMiss) return null;
    const u = mul(z, 1 / L), lat = r.v(k * (S.camLat * L + 0.02)), along = r.n() * k * (S.camRange * L + 0.03);
    let out = add(add(z, sub(lat, mul(u, dot(lat, u)))), mul(u, along));
    if (r.u() < S.camOutlier) out = add(out, r.v(2.5)); // false detection
    return out;
  }
}
Object.assign(G, { Quad, Wind, Sensors, DelayLine });
})();

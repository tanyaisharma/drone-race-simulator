// 19-state error-state EKF. The IMU drives the nominal state; every other sensor corrects it.
// Error state: 0 dp, 3 dv, 6 dtheta (body axes), 9 accel bias, 12 gyro bias, 15 baro bias, 16 GPS drift.
(() => {
const G = globalThis.GNC, { add, sub, mul, cross, norm, qmul, qnorm, qexp, qyaw, rotm, rmul, rtmul } = G.m;
const N = 19, I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const GATE = { 1: 10.8, 3: 16.3, 6: 22.5 }; // 99.9% chi-square bounds by measurement size

class EKF {
  constructor(p, yaw, noise) {
    const S = G.sensorSpec, k = this.k = Math.max(noise, 0.1);
    this.p = p.slice(); this.v = [0, 0, 0]; this.q = qyaw(yaw);
    this.ba = [0, 0, 0]; this.bg = [0, 0, 0]; this.bb = 0; this.gb = [0, 0, 0]; this.cal = G.beacons.map(() => []);
    this.w = [0, 0, 0]; this.sf = [0, 0, G.g]; this.past = []; // recent IMU readings, for looking back in time
    this.P = new Float64Array(N * N); this.T = new Float64Array(N * N);
    const sd = [.05, .05, .05, .02, .02, .02, .03, .03, .05, ...Array(3).fill(S.accBias * k), ...Array(3).fill(S.gyroBias * k), S.baroBias * k, ...Array(3).fill(S.gpsDrift * k)];
    sd.forEach((s, i) => this.P[i * N + i] = s * s);
    this.stats = {}; for (const n of ['gps', 'baro', 'mag', 'camera', 'pad', 'radio']) this.stats[n] = { used: 0, rejected: 0, nis: 0, dim: 0, last: -9, run: 0 };
  }
  predict(imu, dt) {
    const S = G.sensorSpec, k = this.k, P = this.P, T = this.T;
    this.past.push({ a: imu.a, w: imu.w, dt }); if (this.past.length > 250) this.past.shift(); // one second
    const a = sub(imu.a, this.ba), w = sub(imu.w, this.bg), R = rotm(this.q);
    const acc = rmul(R, a); acc[2] -= G.g;
    this.sf = a; this.w = w;
    this.p = this.p.map((x, i) => x + this.v[i] * dt + acc[i] * dt * dt / 2);
    this.v = add(this.v, mul(acc, dt));
    this.q = qnorm(qmul(this.q, qexp(mul(w, dt))));
    // F as sparse rows [column, value]
    const F = [], ax = [0, -a[2], a[1], a[2], 0, -a[0], -a[1], a[0], 0], wx = [0, -w[2], w[1], w[2], 0, -w[0], -w[1], w[0], 0];
    for (let i = 0; i < 3; i++) F.push([[i, 1], [3 + i, dt]]);
    for (let i = 0; i < 3; i++) {
      const row = [[3 + i, 1]];
      for (let j = 0; j < 3; j++) {
        row.push([6 + j, -dt * (R[3 * i] * ax[j] + R[3 * i + 1] * ax[3 + j] + R[3 * i + 2] * ax[6 + j])]);
        row.push([9 + j, -dt * R[3 * i + j]]);
      }
      F.push(row);
    }
    for (let i = 0; i < 3; i++) { const row = [[12 + i, -dt]]; for (let j = 0; j < 3; j++) row.push([6 + j, I3[3 * i + j] - dt * wx[3 * i + j]]); F.push(row); }
    for (let i = 9; i < 16; i++) F.push([[i, 1]]);
    const l = Math.exp(-dt / S.gpsTau); for (let i = 16; i < 19; i++) F.push([[i, l]]);
    // P <- F P F' + Q
    T.fill(0);
    for (let i = 0; i < N; i++) for (const [c, f] of F[i]) for (let j = 0; j < N; j++) T[i * N + j] += f * P[c * N + j];
    for (let i = 0; i < N; i++) for (let j = i; j < N; j++) { let s = 0; for (const [c, f] of F[j]) s += T[i * N + c] * f; P[i * N + j] = P[j * N + i] = s; }
    const q = (i, x) => { for (let j = 0; j < 3; j++) P[(i + j) * (N + 1)] += x; };
    q(3, (S.acc * k * dt) ** 2); q(6, (S.gyro * k * dt) ** 2);
    q(9, (S.accWalk * k) ** 2 * dt); q(12, (S.gyroWalk * k) ** 2 * dt);
    q(16, (S.gpsDrift * k) ** 2 * (1 - l * l));
  }
  // Where the filter now believes the drone was `age` seconds ago: predict() run backwards over the stored IMU readings.
  at(age) {
    let p = this.p, v = this.v, q = this.q, left = age;
    for (let i = this.past.length - 1; i >= 0 && left > 1e-9; left -= this.past[i--].dt) {
      const { a, w, dt } = this.past[i];
      q = qnorm(qmul(q, qexp(mul(sub(w, this.bg), -dt))));
      const acc = rmul(rotm(q), sub(a, this.ba)); acc[2] -= G.g;
      v = sub(v, mul(acc, dt)); p = p.map((x, j) => x - v[j] * dt - acc[j] * dt * dt / 2);
    }
    return { p, v, q, age: age - Math.max(0, left) };
  }
  // Rewrite rows of H about a past state in terms of the present error: dp_then = dp - age dv, dtheta_then = R dtheta.
  // Leaves out the effect of attitude and bias error on the look-back itself, which is small over a tenth of a second.
  carry(H, s) {
    if (!s.age) return H;
    const c = s.q, R = rotm(qmul([c[0], -c[1], -c[2], -c[3]], this.q));
    return H.map(row => row.flatMap(([i, x]) => i < 3 ? [[i, x], [3 + i, -s.age * x]] : i > 5 && i < 9 ? [0, 1, 2].map(j => [6 + j, x * R[3 * (i - 6) + j]]) : [[i, x]]));
  }
  // H: rows of [column, value] pairs; y: innovation; Rm: dense m x m measurement covariance
  update(name, H, y, Rm, t) {
    const P = this.P, m = y.length, st = this.stats[name];
    const PH = []; // N x m
    for (let i = 0; i < N; i++) PH.push(H.map(h => { let s = 0; for (const [c, f] of h) s += P[i * N + c] * f; return s; }));
    const S = H.map((h, a) => y.map((_, b) => { let s = Rm[a][b]; for (const [c, f] of h) s += f * PH[c][b]; return s; }));
    const Si = G.m.solve(S.map(r => r.slice()), y.map((_, i) => y.map((_, j) => +(i === j))));
    let nis = 0; for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) nis += y[a] * Si[a][b] * y[b];
    st.dim = m;
    if (nis > GATE[m]) { // reject outliers, but do not lock out a sensor that keeps insisting
      st.rejected++;
      if (++st.run < 8) return false;
      for (let i = 0; i < 9; i++) P[i * (N + 1)] *= 1.5;
      return false;
    }
    st.run = 0; st.used++; st.nis += nis; st.last = t;
    const K = PH.map(r => y.map((_, b) => { let s = 0; for (let a = 0; a < m; a++) s += r[a] * Si[a][b]; return s; }));
    const dx = K.map(r => { let s = 0; for (let a = 0; a < m; a++) s += r[a] * y[a]; return s; });
    for (let i = 0; i < N; i++) for (let j = i; j < N; j++) { let s = 0; for (let a = 0; a < m; a++) s += K[i][a] * PH[j][a]; P[i * N + j] = P[j * N + i] = P[i * N + j] - s; }
    for (let i = 0; i < N; i++) if (P[i * (N + 1)] < 1e-12) P[i * (N + 1)] = 1e-12;
    this.correct(dx); return true;
  }
  correct(dx) { // apply an estimated error to the state
    const g = i => [dx[i], dx[i + 1], dx[i + 2]];
    this.p = add(this.p, g(0)); this.v = add(this.v, g(3)); this.q = qnorm(qmul(this.q, qexp(g(6))));
    this.ba = add(this.ba, g(9)); this.bg = add(this.bg, g(12)); this.bb += dx[15]; this.gb = add(this.gb, g(16));
  }
  onPad(pad) { // sitting still on a surveyed pad: position and velocity are known, so drift can be learned
    const H = [0, 1, 2, 3, 4, 5].map(i => [[i, 1]]), y = [...sub(pad, this.p), ...mul(this.v, -1)];
    return this.update('pad', H, y, y.map((_, i) => y.map((_, j) => i === j ? (i < 3 ? 0.02 : 0.01) ** 2 : 0)), 0);
  }
  // Each sensor below takes the age of its reading in seconds, and is compared with the state at that time.
  gps(z, t, age = 0) {
    const S = G.sensorSpec, k = this.k, s = this.at(age), sd = [S.gpsH, S.gpsH, S.gpsV, S.gpsVel, S.gpsVel, S.gpsVel];
    const H = [0, 1, 2].map(i => [[i, 1], [16 + i, 1]]).concat([3, 4, 5].map(i => [[i, 1]]));
    const y = [...sub(z.p, add(s.p, this.gb)), ...sub(z.v, s.v)];
    return this.update('gps', this.carry(H, s), y, sd.map((x, i) => sd.map((_, j) => i === j ? (x * k) ** 2 : 0)), t);
  }
  baro(z, t, age = 0) {
    const s = this.at(age);
    return this.update('baro', this.carry([[[2, 1], [15, 1]]], s), [z - s.p[2] - this.bb], [[(G.sensorSpec.baro * this.k) ** 2]], t);
  }
  mag(z, t, age = 0) {
    const s = this.at(age), h = rtmul(rotm(s.q), G.magField), r = (G.sensorSpec.mag * this.k) ** 2;
    return this.update('mag', this.carry(skewRows(h, 6), s), sub(z, h), [[r, 0, 0], [0, r, 0], [0, 0, r]], t);
  }
  calibrate(z, i, pad) { this.cal[i].push(z - norm(sub(pad, G.beacons[i]))); } // on the pad the true distance is known
  radio(z, i, t, age = 0) {
    const S = G.sensorSpec, s = this.at(age), d = sub(s.p, G.beacons[i]), L = norm(d), c = this.cal[i];
    if (c.length && !c.offset) { const s = c.slice().sort((a, b) => a - b); c.offset = s[s.length >> 1]; } // median shrugs off echoes
    return this.update('radio', this.carry([[[0, d[0] / L], [1, d[1] / L], [2, d[2] / L]]], s), [z - (c.offset || 0) - L], [[(S.radio * this.k) ** 2 * 1.2]], t);
  }
  camera(z, gatePos, t, age = 0) { // z = R' (gate - p), so it corrects both position and attitude
    const S = G.sensorSpec, k = this.k, s = this.at(age), R = rotm(s.q), h = rtmul(R, sub(gatePos, s.p)), L = norm(h), u = mul(h, 1 / L);
    const H = skewRows(h, 6); H.forEach((row, i) => { for (let j = 0; j < 3; j++) row.push([j, -R[3 * j + i]]); });
    const a = (k * (S.camLat * L + 0.02)) ** 2, b = (k * (S.camRange * L + 0.03)) ** 2;
    return this.update('camera', this.carry(H, s), sub(z, h), u.map((x, i) => u.map((y, j) => (i === j ? a : 0) + (b - a) * x * y)), t);
  }
  sigma() { return [0, 1, 2].map(i => Math.sqrt(this.P[i * (N + 1)])); }
  nees(truth) { // normalised position error squared; averages 3 when the filter is honest
    const e = sub(truth, this.p), A = [0, 1, 2].map(i => [0, 1, 2].map(j => this.P[i * N + j]));
    const x = G.m.solve(A, e.map(v => [v])); return e[0] * x[0][0] + e[1] * x[1][0] + e[2] * x[2][0];
  }
}
const skewRows = (h, c) => [[[c + 1, -h[2]], [c + 2, h[1]]], [[c, h[2]], [c + 2, -h[0]]], [[c, -h[1]], [c + 1, h[0]]]];
G.EKF = EKF;
})();

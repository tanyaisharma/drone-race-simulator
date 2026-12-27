// Small vector / quaternion / matrix kit. World frame is ENU (z up); body is x fwd, y left, z up.
// Quaternions are [w,x,y,z] and rotate body vectors into the world frame.
(() => {
const G = globalThis.GNC = globalThis.GNC || {};
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => { const n = norm(a) || 1; return mul(a, 1 / n); };
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

const qmul = (a, b) => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
const qnorm = q => { const n = Math.hypot(q[0], q[1], q[2], q[3]); return q.map(x => x / n); };
const qexp = r => { // rotation vector -> quaternion
  const t = norm(r), s = t < 1e-8 ? 0.5 : Math.sin(t / 2) / t;
  return [Math.cos(t / 2), r[0] * s, r[1] * s, r[2] * s];
};
const qyaw = y => [Math.cos(y / 2), 0, 0, Math.sin(y / 2)];
const rotm = q => { // row-major 3x3, body -> world
  const [w, x, y, z] = q;
  return [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
};
const rmul = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
const rtmul = (R, v) => [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]];

// Gaussian elimination with partial pivoting. A: array of row arrays, B: rows of right-hand sides.
// `band` bounds how far from the diagonal anything can be nonzero (including pivoting fill).
function solve(A, B, band = A.length) {
  const n = A.length, m = B[0].length;
  for (let c = 0; c < n; c++) {
    const end = Math.min(n, c + band);
    let p = c;
    for (let r = c + 1; r < end; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) throw new Error('singular system');
    [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
    for (let r = c + 1; r < end; r++) {
      const f = A[r][c] / A[c][c];
      if (f === 0) continue;
      for (let k = c; k < end; k++) A[r][k] -= f * A[c][k];
      for (let k = 0; k < m; k++) B[r][k] -= f * B[c][k];
    }
  }
  for (let r = n - 1; r >= 0; r--) for (let k = 0; k < m; k++) {
    let s = B[r][k];
    for (let c = r + 1; c < Math.min(n, r + band); c++) s -= A[r][c] * B[c][k];
    B[r][k] = s / A[r][r];
  }
  return B;
}

// Seeded random stream: same seed, same race.
class Rng {
  constructor(seed) { this.s = (seed * 2654435761) >>> 0; this.spare = null; for (let i = 0; i < 4; i++) this.u(); }
  u() { let t = this.s = (this.s + 0x6D2B79F5) >>> 0; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }
  n() {
    if (this.spare !== null) { const x = this.spare; this.spare = null; return x; }
    const r = Math.sqrt(-2 * Math.log(1 - this.u())), a = 2 * Math.PI * this.u();
    this.spare = r * Math.sin(a); return r * Math.cos(a);
  }
  v(s) { return [this.n() * s, this.n() * s, this.n() * s]; }
}
G.m = { add, sub, mul, dot, cross, norm, unit, clamp, qmul, qnorm, qexp, qyaw, rotm, rmul, rtmul, solve, Rng };
G.g = 9.81;
})();

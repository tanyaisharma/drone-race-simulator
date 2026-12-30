// Distance sensors, so the drone can keep off the rock even when it is not sure where it is. 24 short beams look out in every
// direction. Each echo is a point of rock relative to the drone, remembered for a moment and carried along as the drone moves.
// Where the planned path would pass too close to those points, the whole path is shifted by the least that keeps it clear.
(() => {
const G = globalThis.GNC, { add, sub, mul, norm, clamp, rotm, rmul, Rng } = G.m;
const S = G.feeler = { beams: 24, far: 8, noise: 0.02, miss: 0.05, keep: 0.24, ahead: 1.1, clear: 0.75, wary: 0.07, most: 2.4, limit: 3, hold: 0.25 };
// noise in metres at 1x; keep: seconds an echo is remembered; ahead: seconds of path checked; clear + wary x noise = room wanted (m), up to most
const DIRS = Array.from({ length: S.beams }, (_, i) => { const z = 1 - (2 * i + 1) / S.beams, a = i * 2.39996, r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z]; });

class Feelers {
  constructor(solid, noise, seed) { this.solid = solid; this.k = noise; this.r = new Rng(seed * 7 + 6); this.pts = []; this.x = [0, 0, 0]; this.odo = [0, 0, 0]; this.was = []; }
  read(q) { // distance along each beam, or null when nothing is in range
    const R = rotm(q.q), p = q.p, f = this.solid;
    return DIRS.map(d => {
      const u = rmul(R, d); let a = 0, fa = -1;
      for (let s = 0.3; s <= S.far;) { const v = f(p[0] + u[0] * s, p[1] + u[1] * s, p[2] + u[2] * s); if (v > 0) { a += (s - a) * clamp(-fa / (v - fa), 0, 1); return this.r.u() < S.miss ? null : Math.max(0.1, a + this.r.n() * S.noise * this.k); } a = s; fa = v; s += clamp(-0.5 * v, 0.2, 0.8); }
      return null;
    });
  }
  track(est, dt, k) { this.odo = add(this.odo, mul(est.v, dt)); this.was[k / 2 % 256] = { o: this.odo, q: est.q }; } // how far it has moved, by its own speed
  hear(z, taken, t) { const w = this.was[taken / 2 % 256]; if (!w) return; const R = rotm(w.q); z.forEach((d, i) => { if (d !== null) this.pts.push({ p: add(w.o, rmul(R, mul(DIRS[i], d))), t }); }); }
  // The shift that keeps the path clear. go: where the drone is about to be, relative to where it is now.
  shift(go, trust, t, dt) {
    this.pts = this.pts.filter(a => t - a.t < S.keep); const room = Math.min(S.most, S.clear + S.wary * trust), near = [];
    for (const a of this.pts) { const r = sub(a.p, this.odo); for (const g of go) { const c = sub(r, g); if (norm(c) < room + S.limit) near.push(c); } }
    const n = S.beams * S.keep * 50 * 0.12; let x = this.x.map(v => v * 0.97); // relax back to the plan in the open
    for (let it = 0; it < 6; it++) { const g = [0, 0, 0]; for (const c of near) { const a = c[0] - x[0], b = c[1] - x[1], d = c[2] - x[2], l = Math.sqrt(a * a + b * b + d * d); if (l < room) { const w = (room - l) / Math.max(l, 0.2); g[0] -= a * w; g[1] -= b * w; g[2] -= d * w; } } const s = 0.35 / n; let m = mul(g, s); const l = norm(m); if (l > 0.12) m = mul(m, 0.12 / l); x = add(x, m); if (l < 0.005) break; }
    this.tight = near.reduce((s, c) => s + Math.max(0, 1.2 - norm(sub(c, x))), 0) / n; // how badly the path still brushes rock
    const l = norm(x); return this.x = l > S.limit ? mul(x, S.limit / l) : x;
  }
}
G.Feelers = Feelers;
})();

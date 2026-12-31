// The mountain as numbers: ground height, and a density field that is positive inside rock. No drawing here, so races can
// be flown against it anywhere. ui/world.js turns the same field into the mesh, so what you see is what the drone can hit.
(() => {
const G = globalThis.GNC, { sub, norm, clamp, Rng } = G.m, SUN = G.m.unit([-0.60, 0.77, 0.19]);
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b; };
const ss = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
// a dune: long windward slope, knife crest, short slip face; crests wander and break
const dune = (x, y, L, o) => { const u = (x * 0.86 + y * 0.5) / L + 1.5 * vn(x / L / 2.1 + o, y / L / 2.1) + 0.3 * vn(x / L * 1.3, y / L * 1.3 + o), f = u - Math.floor(u), p = f < 0.74 ? Math.pow(f / 0.74, 1.45) : 1 - (f - 0.74) / 0.26, h = 1.06 - Math.sqrt((1 - p) ** 2 + 0.0036); return h * (0.35 + 0.65 * vn(x / L / 1.4 + 9 + o, y / L / 1.4)); };
// the valley floor stays below z = 0, where the simulator's ground is; ranges rise beyond it
const ridge = (x, y) => { let q = 0, w = 0.5, f = 1 / 260, g = 1; for (let i = 0; i < 3; i++) { const n = (1.06 - Math.sqrt((2 * vn(x * f + 7, y * f + 3) - 1) ** 2 + 0.03)) ** 2 * g; q += n * w; g = Math.min(1, n * 1.7); w *= 0.5; f *= 2.07; } return q; };
const H = (x, y) => { const D = Math.hypot(x, y), t = ss(62, 260, D), m = ss(105, 470, D), open = 1 - 0.7 * ss(0.82, 0.985, (x * SUN[0] + y * SUN[1]) / (D + 1) / 0.976); return 1.5 * (dune(x, y, 26, 3) - 1) + t * (dune(x, y, 165, 0) * 13 - 2) + (m > 0 ? m * open * 330 * ridge(x, y) ** 1.25 : 0); };
G.terrain = { hash, vn, ss, H };

const rnd = new Rng(11); for (let i = 0; i < 2284; i++) rnd.u(); // start of the stream that shaped this mountain
const V = 32, vol = Float32Array.from({ length: V ** 3 }, () => rnd.u()), n3 = (x, y, z) => { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let u = x - i, v = y - j, w = z - k; u *= u * (3 - 2 * u); v *= v * (3 - 2 * v); w *= w * (3 - 2 * w); const a = i & 31, b = a + 1 & 31, c = (j & 31) * V, d = (j + 1 & 31) * V, e = (k & 31) * V * V, f = (k + 1 & 31) * V * V; return ((vol[a + c + e] * (1 - u) + vol[b + c + e] * u) * (1 - v) + (vol[a + d + e] * (1 - u) + vol[b + d + e] * u) * v) * (1 - w) + ((vol[a + c + f] * (1 - u) + vol[b + c + f] * u) * (1 - v) + (vol[a + d + f] * (1 - u) + vol[b + d + f] * u) * v) * w; };
const S0 = 0.42; // grid spacing, m
const sample = (F, x, y, z) => { x = (x - F.x) / S0; y = (y - F.y) / S0; z = (z - F.z) / S0; const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), { nx, ny, f } = F, L = nx * ny; if (i < 0 || j < 0 || k < 0 || i >= nx - 1 || j >= ny - 1 || k >= F.nz - 1) return -9; const u = x - i, v = y - j, w = z - k, q = i + j * nx + k * L, m = (a, b, t) => a + (b - a) * t; return m(m(m(f[q], f[q + 1], u), m(f[q + nx], f[q + nx + 1], u), v), m(m(f[q + L], f[q + L + 1], u), m(f[q + L + nx], f[q + L + nx + 1], u), v), w); };
// opening shapes: half-width, half-height, and whether it stands on the ground. All clear the 2 m square of the plain course.
const KIND = [[2.5, 2.3, 1], [1.7, 3.5, 0], [2.3, 1.9, 0], [2.0, 2.9, 1], [2.9, 2.0, 0]];
const kept = new Map(); // the last few mountains
G.mountain = (c, laps, pace, seed) => {
  const key = [c.id, c.id === 'random' ? seed : 0, laps, pace].join(); if (kept.has(key)) return kept.get(key);
  const line = G.plan(c, laps, pace, key); // the rock never moves: lessons change the path through it, not the mountain
  const gs = c.gates;
  const rn = new G.m.Rng(gs.length * 31 + Math.round(gs[0].p[0] * 7 + gs[1].p[1] * 13) + 400), n = gs.length, loop = [];
  for (let i = 0; i < n; i++) for (let k = 0; k < 14; k++) { const t = k / 14, P = [-1, 0, 1, 2].map(j => gs[(i + j + n) % n].p), cr = a => 0.5 * (2 * P[1][a] + (P[2][a] - P[0][a]) * t + (2 * P[0][a] - 5 * P[1][a] + 4 * P[2][a] - P[3][a]) * t * t + (3 * P[1][a] - P[0][a] - 3 * P[2][a] + P[3][a]) * t ** 3); loop.push([cr(0), cr(1)]); }
  const inside = (x, y) => { let d = 1e9, on = false; for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) { const [ax, ay] = loop[j], [bx, by] = loop[i], ex = bx - ax, ey = by - ay, t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey), 0, 1); d = Math.min(d, (x - ax - t * ex) ** 2 + (y - ay - t * ey) ** 2); if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) on = !on; } return Math.sqrt(d) * (on ? 1 : -1); };
  const xs = gs.map(g => g.p[0]), ys = gs.map(g => g.p[1]), top = Math.max(...gs.map(g => g.p[2])), x0 = Math.min(...xs) - 15, y0 = Math.min(...ys) - 15, z0 = -5, nx = Math.ceil((Math.max(...xs) + 15 - x0) / S0), ny = Math.ceil((Math.max(...ys) + 15 - y0) / S0), peak = 15 + top * 0.8, nz = Math.ceil((peak * 1.7 + 8 - z0) / S0), L = nx * ny, f = new Float32Array(L * nz), cut = new Float32Array(L * nz).fill(9);
  // clearance along the real trajectory: tight at the gaps, roomy between them
  const clear = (p, R) => { const r = R + 1.4, a = Math.max(0, Math.ceil((p[0] - r - x0) / S0)), b = Math.min(nx - 1, Math.floor((p[0] + r - x0) / S0)), c0 = Math.max(0, Math.ceil((p[1] - r - y0) / S0)), d = Math.min(ny - 1, Math.floor((p[1] + r - y0) / S0)), e = Math.max(0, Math.ceil((p[2] - r - z0) / S0)), g = Math.min(nz - 1, Math.floor((p[2] + r - z0) / S0)); for (let k = e; k <= g; k++) for (let j = c0; j <= d; j++) for (let i = a; i <= b; i++) { const q = i + j * nx + k * L, D = Math.sqrt((x0 + i * S0 - p[0]) ** 2 + (y0 + j * S0 - p[1]) ** 2 + (z0 + k * S0 - p[2]) ** 2) - R; if (D < cut[q]) cut[q] = D; } };
  let last = [1e9, 0, 0]; for (let i = 0; i <= 2400; i++) { const p = line.at(line.total * i / 2400).p; if (norm(sub(p, last)) < 0.35) continue; last = p; const d = Math.min(...gs.map(g => norm(sub(g.p, p)))); clear(p, 1.6 + 1.5 * ss(2.5, 7, d)); }
  for (const z of [0.5, 2.5, 5, 8, 12]) clear([c.start[0], c.start[1], z], 4.2);
  const fins = gs.map((g, i) => { const out = inside(g.p[0] + 3 * g.l[0], g.p[1] + 3 * g.l[1]) < inside(g.p[0] - 3 * g.l[0], g.p[1] - 3 * g.l[1]) ? 1 : -1, [rx, rz, gr] = KIND[(i * 3 + 1 + (n % 2)) % 5]; return { p: g.p, n: g.n, l: g.l, out, rx, rz, gr: gr && g.p[2] < 4.6, top: g.p[2] + rz + 2.6 + 3.2 * rn.u(), len: 5.5 + 5 * rn.u(), t: 1.35 + 0.8 * rn.u(), lean: 0.12 * (rn.u() - 0.5) }; });
  const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };
  const col2 = new Float32Array(L); let far = 1; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const d = col2[i + j * nx] = inside(x0 + i * S0, y0 + j * S0); far = Math.max(far, d); }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * S0, y = y0 + j * S0, d = col2[i + j * nx], e = d / far, hill = d < -1 ? -5 : -5 + 9 * ss(-1, 2.5, d) + peak * clamp((e - 0.1) / 0.9, 0, 1) ** 1.05 * (0.62 + 1.0 * (1 - Math.abs(2 * n3((0.82 * x + 0.57 * y) / 13 + 3, (0.82 * y - 0.57 * x) / 8 + 6, 1.5) - 1)) ** 1.6), near = fins.filter(q => Math.abs((x - q.p[0]) * q.n[0] + (y - q.p[1]) * q.n[1]) < 6 && Math.abs((x - q.p[0]) * q.l[0] + (y - q.p[1]) * q.l[1]) < 17);
    const edge = i < 2 || j < 2 || i > nx - 3 || j > ny - 3;
    for (let k = 0; k < nz; k++) {
      const q = i + j * nx + k * L, z = z0 + k * S0; if (edge || k > nz - 3) { f[q] = -3; continue; }
      let v = (hill - z) * 0.55, hole = 9; if (v < -9 && !near.length) { f[q] = -3; continue; }
      const big = n3(x / 7.5, y / 7.5, z / 10) - 0.5, mid = 1 - Math.abs(2 * n3(x / 3.6 + 9, y / 3.6, z / 5.2) - 1), sm = n3(x / 1.35, y / 1.35 + 5, z / 1.5) - 0.5, zz = z + 1.6 * big + 0.06 * x, led = n3(zz / 1.5, 4.5, 7.5) - 0.5;
      for (const b of near) { const u = (x - b.p[0]) * b.n[0] + (y - b.p[1]) * b.n[1] + b.lean * (z - b.p[2]), w = (x - b.p[0]) * b.l[0] + (y - b.p[1]) * b.l[1], o = w * b.out, T1 = o < 0 ? b.top - o * 1.15 : b.top * (1 - 0.92 * ss(b.rx + 0.8, b.len + 2, o)), th = b.t * (1.55 - 0.7 * clamp(z / b.top, 0, 1)) + 0.16 * Math.max(0, -o);
        v = smax(v, Math.min(th - Math.abs(u), (T1 - z) * 0.75, b.len + 2 - o, o + 15), 1.8);
        if (Math.abs(u) < 5) { let dz = z - b.p[2]; if (b.gr && dz < 0) dz = 0; const flare = 1 + 0.10 * Math.abs(u); hole = Math.min(hole, (Math.hypot(w / (b.rx * flare), dz / (b.rz * flare)) - 1) * Math.min(b.rx, b.rz) + 0.55 * (n3(w / 1.6 + b.p[0], z / 1.6, u / 3 + 8) - 0.35)); } }
      v += 2.3 * big + 0.95 * (mid - 0.55) + 0.5 * sm + 0.85 * led;
      f[q] = Math.max(-3, Math.min(v, hole, cut[q] + 0.3 * sm, 4));
    }
  }
  const R = { cell: S0, x: x0, y: y0, z: z0, nx, ny, nz, f }; R.at = (x, y, z) => sample(R, x, y, z);
  // solid ground of every kind, for damage.js: rock, valley floor and launch pad
  const s = c.start; R.solid = (x, y, z) => { let v = R.at(x, y, z); if (z < 0.6) v = Math.max(v, H(x, y) - z); if (z < 0.5) { const d = Math.hypot(x - s[0], y - s[1]); if (d < 1.9) v = Math.max(v, Math.min(-0.09 - z, 1.45 - d)); } return v; };
  R.solid.ground = (x, y) => Math.hypot(x - s[0], y - s[1]) < 1.6 ? -0.09 : H(x, y); // height of the sand, or of the pad
  if (kept.size > 2) kept.delete(kept.keys().next().value); kept.set(key, R); return R;
};
G.rock = race => G.mountain(race.course, race.cfg.laps, race.cfg.pace, race.cfg.seed).solid;
})();

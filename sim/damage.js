// What happens when the drone touches something solid. Races use this only when given `cfg.rock`, a function that takes the
// race and returns solid(x, y, z): roughly the depth inside solid ground or rock in metres, negative in open air.
// Contact pushes back on the rigid body, wears the part that touched, and leaves a mark. Worn rotors lift less and shake the
// motion sensor. If the drone falls, it works out whether it can still hover level. If so it rights itself and flies on.
(() => {
const G = globalThis.GNC, { add, sub, mul, cross, norm, unit, dot, clamp, qmul, qexp, qyaw, rotm, rmul, rtmul, Rng } = G.m;
const V = G.vehicle, NAMES = ['front-left', 'front-right', 'back-right', 'back-left'], add3 = (a, b, k) => a.map((x, i) => x + b[i] * k);
// Shape in metres at real size. `size` is how much larger it meets the rock, to match the drone as drawn.
const S = G.hull = { size: 2, arm: 0.092, blade: 0.0645, bladeZ: 0.0188, pod: 0.0125, podZ: 0.006, body: [0.118, 0.027, 0.0155],
  snap: 0.8, motor: 11, lens: 4, frame: 16, spare: 1.35, falls: 3 }; // blade wear that snaps it; m/s that stop a motor, crack the lens, break the frame; lift reserve needed; falls allowed

class Hull {
  constructor(race, solid) {
    this.race = race; this.solid = solid; this.r = new Rng(race.cfg.seed * 7 + 5);
    this.wear = [0, 0, 0, 0]; this.motor = [true, true, true, true]; this.lens = true; this.frame = 0; // frame: 0 sound, 1 broken
    this.base = race.quad.scale.slice(); this.marks = []; this.hits = []; this.touching = {}; this.phase = 'fly'; this.since = 0; this.falls = []; this.shake = 0; this.odd = 0; this.verdict = null;
  }
  lift(i) { return !this.motor[i] ? 0 : this.wear[i] >= S.snap ? 0.06 : 1 - 0.75 * this.wear[i]; } // share of its thrust that rotor i still makes
  parts(R) { // every part that can touch, as a centre in body axes and how far it reaches along a direction
    const out = [], [a, b, c] = S.body, z = S.size;
    out.push({ name: 'body', c: [-0.005, 0, 0.002], reach: d => { const n = Math.hypot(a * d[0], b * d[1], c * d[2]) || 1; return [a * a * d[0] / n, b * b * d[1] / n, c * c * d[2] / n]; } });
    for (let i = 0; i < 4; i++) {
      const x = V.mx[i] * S.arm, y = V.my[i] * S.arm;
      out.push({ name: 'arm', i, c: [x, y, S.podZ], reach: d => mul(d, S.pod) });
      const rad = this.wear[i] >= S.snap ? S.blade * 0.42 : S.blade * (1 - 0.12 * this.wear[i]);
      if (this.motor[i]) out.push({ name: 'rotor', i, c: [x, y, S.bladeZ], reach: d => { const n = Math.hypot(d[0], d[1]); return n < 1e-3 ? [0, 0, 0] : [rad * d[0] / n, rad * d[1] / n, 0]; } });
    }
    return out;
  }
  normal(p) { const e = 0.1, f = this.solid, g = [0, 1, 2].map(i => { const a = p.slice(), b = p.slice(); a[i] -= e; b[i] += e; return f(...a) - f(...b); }), l = norm(g); return { n: mul(g, 1 / (l || 1)), l: Math.max(0.3, l / (2 * e)) }; }
  push(q, dv) { q.v = add(q.v, dv); q.dv = add(q.dv, rtmul(rotm(q.q), mul(dv, 1 / G.DT))); } // the accelerometer feels it too
  contact(q, t) {
    if (this.solid(...q.p) < -1.3) return; // nothing within reach
    let on = false;
    for (const part of this.parts()) {
      const R = rotm(q.q), mid = add(q.p, rmul(R, mul(part.c, S.size))), f = this.solid(...mid); if (f < -0.8) continue;
      const { n, l } = this.normal(mid), far = part.reach(rtmul(R, mul(n, -1))), at = add(part.c, far), depth = f / l - dot(rmul(R, mul(far, S.size)), n);
      if (depth <= 0) continue; on = true; this.last = t;
      const id = part.name + (part.i ?? ''), nb = rtmul(R, n), vel = add(q.v, rmul(R, cross(q.w, at))), vn = dot(vel, n), slip = sub(vel, mul(n, vn)), old = this.touching[id], fresh = !old || t - old.t > 0.1;
      const c = fresh ? this.touching[id] = { t, used: 0, mark: -1 } : old; c.t = t;
      const soft = part.name === 'rotor', spin = cross(at, nb), K = 1 / V.m + spin.reduce((s, x, i) => s + x * x / V.J[i], 0);
      if (vn < 0) {
        let j = -vn * (soft ? 1.05 : 1.2) / K; if (soft) { j = Math.min(j, Math.max(0, 0.3 - c.used)); c.used += j; } // a blade gives way before it stops the drone
        const sl = norm(slip), jt = Math.min(0.35 * j, 0.3 * sl * V.m), J = sub(mul(n, j), mul(slip, sl ? jt / sl : 0)), tq = cross(at, rtmul(R, J));
        this.push(q, mul(J, 1 / V.m)); q.w = q.w.map((x, i) => clamp(x + tq[i] / V.J[i], -45, 45));
      }
      q.p = add3(q.p, n, depth * (soft ? 0.1 : 0.6)); q.w = mul(q.w, 1 - 5 * G.DT);
      this.harm(part, at, nb, Math.max(0, -vn), rtmul(R, slip), c, fresh, t, mid);
      // Flying into the sand ends the flight. A drone already knocked out of the air by rock may still land there and get up again.
      if ((this.phase === 'fly' || this.phase === 'climb') && this.solid.ground && mid[2] - this.solid.ground(mid[0], mid[1]) < 0.3) { this.grounded = true; return this.race.end('crash', `flew into the ground at ${Math.max(0.1, norm(q.v)).toFixed(1)} m/s`); }
    }
    this.rub = on ? (this.rub || 0) + G.DT : 0;
  }
  // Wear on the part that touched. `into` is the speed into the rock, `slip` the sliding speed along it in body axes.
  harm(part, at, nb, into, slip, c, fresh, t, where) {
    const i = part.i, k = this.race.next, whole = i !== undefined && this.lift(i) >= 0.1, spinning = this.phase === 'fly' || this.phase === 'climb';
    if (part.name === 'rotor') { if (spinning) this.wear[i] = Math.min(1, this.wear[i] + G.DT * 2.5 + (fresh ? 0.05 : 0) + 0.10 * Math.max(0, into - 0.5) * (into > (c.top || 0) ? 1 : 0));
      if (fresh && into > 0.4) this.scratch({ name: 'arm', i }, add(part.c, [0, 0, S.podZ - S.bladeZ]).map((x, k) => x - S.pod * nb[k]), nb, into * 0.5, slip, c, t); } // the bent blade and flying grit nick the motor housing
    else {
      if (into > 1.5 && into > (c.top || 0)) this.frame += (into / S.frame) ** 2 - ((c.top || 0) / S.frame) ** 2;
      if (part.name === 'arm' && into > S.motor) this.motor[i] = false;
      if (part.name === 'body' && at[0] > 0.085 && into > S.lens) this.lens = false;
      if (norm(slip) > 0.3 || into > 0.6) this.scratch(part, at, nb, into, slip, c, t);
    }
    c.top = Math.max(c.top || 0, into); if (i !== undefined) this.race.quad.scale[i] = this.base[i] * this.lift(i);
    if (whole && this.lift(i) < 0.1) this.odd = 0;
    // One entry in the log for each separate knock
    const h = this.hits[this.hits.length - 1], name = part.name === 'body' ? at[0] > 0.085 ? 'nose' : nb[2] > 0.6 ? 'underside' : nb[2] < -0.6 ? 'top' : at[0] < -0.085 ? 'tail' : 'side' : `${NAMES[i]} ${part.name}`;
    if (h && t - h.end < 0.35) { h.end = t; if (into > h.speed) { h.speed = into; h.part = name; } if (!h.parts.includes(name)) h.parts.push(name); }
    else { this.hits.push({ t: t - G.HOLD, end: t, speed: into, part: name, parts: [name], gate: Math.min(k, this.race.total - 1), falling: !spinning, p: where }); if (this.phase === 'fly') this.lesson(k); }
  }
  // Marks are streaks on the shell in body axes at real size: from a to b, facing n, w wide, k deep. The renderer draws them.
  scratch(part, at, nb, into, slip, c, t) {
    if (c.mark >= 0 && t - c.drawn < 0.025) return; const s = norm(slip), away = mul(nb, -1);
    let d = sub(slip, mul(nb, dot(slip, nb))); d = norm(d) > 0.05 ? unit(d) : unit(cross(nb, [0.3, 0.8, 0.5]));
    const len = clamp(0.010 + 0.004 * s, 0.010, part.name === 'arm' ? 0.022 : 0.06) * (0.7 + 0.6 * this.r.u()), o = mul(cross(nb, d), (this.r.u() - 0.5) * 0.006), m = add(at, o);
    const mark = { a: add3(m, d, -len / 2), b: add3(m, d, len / 2), n: away, w: clamp(0.0025 + 0.0007 * into, 0.0025, 0.008), k: clamp(0.35 + 0.09 * into + 0.03 * s, 0.35, 1) };
    if (this.marks.length < 24) this.marks.push(mark); else { const low = this.marks.reduce((b, x, i, A) => x.k * x.w < A[b].k * A[b].w ? i : b, 0); if (mark.k * mark.w > this.marks[low].k * this.marks[low].w) this.marks[low] = mark; }
    c.mark = 1; c.drawn = t;
  }
  lesson(k) { // where it was when it touched, against the plain racing line, for learn.js
    const r = this.race, was = r.cross[k]; if (k >= r.total || was?.hit) return;
    const L = this.line ||= Array.from({ length: 1500 }, (_, i) => r.plain.at(r.plain.total * i / 1499).p), T = r.plain.gateT, n = r.course.gates.length, lo = (k ? T[k - 1] : 0) / r.plain.total * 1499, hi = T[k] / r.plain.total * 1499 + 30, p = r.quad.p;
    let best = null, d = 1e9; for (let i = Math.floor(lo); i <= Math.min(1499, hi); i++) { const x = norm(sub(L[i], p)); if (x < d) { d = x; best = L[i]; } }
    const g = r.gate(k), x = sub(p, best), e = sub(r.est.p, p); r.cross[k] = { hit: true, miss: [dot(x, g.l), x[2]], nav: [dot(e, g.l), e[2]] };
  }
  jolt(imu) { // unbalanced blades shake the motion sensor
    this.shake = this.wear.reduce((s, w, i) => s + (this.motor[i] ? w : 0), 0); if (!this.shake || this.phase === 'fall' || this.phase === 'rest') return imu;
    return { a: add(imu.a, this.r.v(1.2 * this.shake)), w: add(imu.w, this.r.v(0.06 * this.shake)) };
  }
  // Can it take off again? To hover level every rotor must carry an equal quarter of the weight, so the weakest one decides.
  assess() {
    const need = V.m * G.g / 4, share = [0, 1, 2, 3].map(i => V.fmax * this.base[i] * this.lift(i) / need), low = share.indexOf(Math.min(...share)), name = NAMES[low];
    const no = why => ({ ok: false, why, lift: share[low], rotor: low });
    if (this.frame >= 1) return no('the frame is broken');
    if (share[low] < S.spare) return no(!this.motor[low] ? `the ${name} motor is dead` : this.wear[low] >= S.snap ? `the ${name} blades have snapped` : `the ${name} rotor is too worn to carry its share of the weight`);
    if (this.falls.length > S.falls) return no('it kept falling');
    const way = this.wayOut(); if (!way) return no('there is rock on every way back to its line');
    return { ok: true, why: `every rotor can still carry its share of the weight`, lift: share[low], rotor: low, way };
  }
  wayOut() { // a clear path from here back to the racing line, short of the next gap
    const r = this.race, p = r.quad.p, T = r.traj.gateT, k = Math.min(r.next, r.total - 1), free = (a, b) => { const L = norm(sub(b, a)), n = Math.ceil(L / 0.25); for (let i = 1; i <= n; i++) { const x = add3(a, sub(b, a), i / n), d = norm(sub(x, p)); if (this.solid(...x) > -Math.min(0.45, 0.6 * d)) return false; } return true; };
    for (let s = Math.max(0.6, Math.min(r.s, T[k] - 0.9)), s0 = s; s > Math.max(0.4, s0 - 4); s -= 0.2) for (const h of [0.8, 2, 3.5, 5.5]) { const up = [p[0], p[1], p[2] + h], to = r.traj.at(s).p; if (free(p, up) && free(up, to)) return { s, up, to }; }
    return null;
  }
  go(phase, t) { this.phase = phase; this.since = t; }
  // Called every physics step in place of the bare vehicle step's ground check
  step(q, t) {
    if (!q.free) { if (t < G.HOLD || q.p[2] < q.pad + 0.8) return; q.free = true; }
    const dt = t - this.since;
    if (this.phase === 'rest' || this.phase === 'right') {
      const to = this.pose, u = this.phase === 'right' ? clamp(dt / 1.1, 0, 1) : 0, w = this.phase === 'right' ? mul(this.turn, 1 / 1.1) : [0, 0, 0];
      this.push(q, mul(q.v, -1)); q.p = [to.p[0], to.p[1], to.p[2] + 0.22 * u * u * (3 - 2 * u)]; q.q = qmul(to.q, qexp(mul(this.turn || [0, 0, 0], u))); q.w = w;
      if (this.phase === 'rest' && dt > 1.6) this.race.finish !== null ? this.race.end(this.race.results.every(x => x.ok) ? 'scraped' : 'missed', 'fell after the last gate') : this.verdict.ok ? this.rise(q, t) : this.race.end('crash', this.story());
      else if (this.phase === 'right' && dt >= 1.1) { const K = this.race.ctl.K; this.race.ctl = new G.Controller(); this.race.ctl.K = K; this.go('climb', t); this.path = null; }
      return;
    }
    this.contact(q, t); if (this.race.done) return;
    if (this.solid.ground && q.p[2] < this.solid.ground(q.p[0], q.p[1]) - 0.1) { this.grounded = true; return this.race.end('crash', 'went into the ground'); }
    if (this.phase === 'fall') { // motors off until it lies still
      this.quiet = norm(q.v) < 0.35 && norm(q.w) < 2.5 && this.rub > 0 ? (this.quiet || 0) + G.DT : 0;
      if (this.quiet > 0.35 || dt > 9) { this.pose = { p: q.p.slice(), q: q.q.slice() }; this.turn = null; this.verdict = this.assess(); this.falls[this.falls.length - 1].verdict = this.verdict; this.go('rest', t); }
      return;
    }
    if (!this.hits.length) return;
    // Give up and cut the motors when it has tipped right over, or has been pinned against the rock
    const over = rotm(q.q)[8] < 0.1; this.odd = over ? this.odd + G.DT : Math.max(0, this.odd - G.DT);
    const gone = this.frame >= 1 || [0, 1, 2, 3].some(i => this.lift(i) < 0.1); this.dead = gone ? (this.dead || 0) + G.DT : 0; // three good rotors cannot hold it level
    if (this.dead > 0.3 || (t - this.last < 4 && (this.odd > 0.22 || this.rub > 0.8))) { this.falls.push({ t: t - G.HOLD, gate: this.race.next }); this.quiet = 0; this.odd = 0; this.go('fall', t); }
  }
  rise(q, t) { // roll upright on the spot, as racing drones do by reversing their motors
    const R = rotm(q.q), yaw = Math.atan2(R[3], R[0]), to = qyaw(yaw), a = q.q, d = qmul([a[0], -a[1], -a[2], -a[3]], to), s = d[0] < 0 ? -1 : 1, v = [d[1] * s, d[2] * s, d[3] * s], l = norm(v);
    this.turn = l < 1e-6 ? [0, 0, 0] : mul(v, 2 * Math.atan2(l, d[0] * s) / l); this.go('right', t);
  }
  // The flight software's target while it is not simply following the racing line
  guide(est, t, dt) {
    const r = this.race; if (this.phase !== 'climb') return null;
    if (!this.path) { const { up, to, s } = this.verdict.way, P = [est.p.slice(), add(est.p, sub(up, this.pose.p)), to], L = [norm(sub(P[1], P[0])), norm(sub(P[2], P[1]))]; this.path = { P, L, T: Math.max(2, 1.9 * (L[0] + L[1]) / 4) }; r.s = s; r.rate = 0; this.start = t; }
    const { P, L, T } = this.path, u = clamp((t - this.start) / T, 0, 1), x = (u ** 3 * (10 - 15 * u + 6 * u * u)) * (L[0] + L[1]), v = 30 * u * u * (1 - u) ** 2 * (L[0] + L[1]) / T, leg = x < L[0] ? 0 : 1, d = unit(sub(P[leg + 1], P[leg]));
    if (u >= 1) { this.go('fly', t); this.odd = 0; }
    return { p: add3(P[leg], d, leg ? x - L[0] : x), v: mul(d, v), a: [0, 0, 0], j: [0, 0, 0], i: 0 };
  }
  cause() { const f = this.falls[this.falls.length - 1], A = this.hits.filter(x => !x.falling && x.t <= (f ? f.t : 1e9) + 0.01), z = A[A.length - 1]; return A.filter(x => z.t - x.t < 3).sort((a, b) => b.speed - a.speed)[0] || this.hits[0]; } // the knock that brought it down
  story() { const h = this.cause(); return `hit the rock on the way to gate ${h.gate % this.race.course.gates.length + 1} at ${Math.max(0.1, h.speed).toFixed(1)} m/s`; }
  state() { // a plain summary for people
    return { lift: [0, 1, 2, 3].map(i => this.lift(i)), motor: this.motor.slice(), wear: this.wear.slice(), lens: this.lens, frame: Math.min(1, this.frame), hits: this.hits.length, scratches: this.marks.length, falls: this.falls.length, flewOn: this.falls.filter(f => f.verdict?.ok).length };
  }
}
Hull.names = NAMES; G.Hull = Hull;
})();

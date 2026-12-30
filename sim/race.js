// Wires everything together, runs the clock and referees the race.
(() => {
const G = globalThis.GNC, { sub, dot, norm, clamp, Rng } = G.m;
const DT = 0.002, HOLD = 2; // 500 Hz physics, 2 s on the pad before launch
G.DT = DT;
// surprise: how many times worse the sensors are than the filter is told. delay scales G.sensorDelay; allowDelay lets the
// filter use the time each reading was taken.
G.defaults = { course: 'paddock', laps: 2, pace: 1, wind: 5, windDir: 0.7, gust: 4, noise: 1, surprise: 1, delay: 0, allowDelay: true, seed: 7, gps: true, camera: true, baro: true, mag: true, radio: true, nav: 'ekf' };

class Race {
  constructor(cfg = {}) {
    const c = this.cfg = { ...G.defaults, ...cfg };
    this.course = G.course(c.course, c.seed);
    const key = [c.course, c.course === 'random' ? c.seed : 0, c.laps, c.pace].join();
    this.traj = c.lessons ? G.adapt(this.course, c.laps, c.pace, key, c.lessons) : G.plan(this.course, c.laps, c.pace, key);
    this.cross = []; // where the drone went through, or past, each gate
    this.quad = new G.Quad(this.course.start, this.course.yaw, new Rng(c.seed * 7 + 1));
    this.windModel = new G.Wind(c, new Rng(c.seed * 7 + 2));
    this.sensors = new G.Sensors({ ...c, noise: c.noise * c.surprise }, new Rng(c.seed * 7 + 3));
    this.hull = c.rock && G.Hull ? new G.Hull(this, c.rock(this)) : null; // only when there is something solid to hit
    if (this.hull) this.plain = G.plan(this.course, c.laps, c.pace, key);
    this.line = new G.DelayLine(c.delay); this.imuTaken = 0; this.past = []; // past: the last second of motion readings
    this.ctl = new G.Controller(); this.useFilter(c.nav);
    this.k = 0; this.t = 0; this.s = 0; this.rate = 1; this.next = 0; this.total = c.laps * this.course.gates.length;
    this.results = []; this.lapTimes = []; this.done = false; this.outcome = null; this.finish = null;
    this.lastGps = null; this.seen = []; this.log = [];
    this.sum = { n: 0, est: 0, trk: 0, nees: 0, gps: 0, ng: 0, wind: 0, vmax: 0 };
    this.ref = this.traj.at(0); this.est = this.estimate();
  }
  useFilter(nav) { // raw GPS and perfect knowledge leave the current filter running beside them
    this.ctl.K = G.filters[nav]?.gains?.() || G.gains;
    const kind = G.filters[nav] ? nav : this.kind || 'ekf'; if (kind === this.kind) return;
    this.ekf = G.startFilter(kind, this.course.start, this.course.yaw, this.cfg.noise, this.ekf); this.kind = kind; if (this.ekf.past) this.ekf.past = this.past.slice(); // a filter swapped in can look back too
  }
  estimate() {
    const e = this.ekf, q = this.quad, nav = this.cfg.nav;
    if (nav === 'truth') return { p: q.p, v: q.v, q: q.q, w: q.w, sf: q.sf };
    if (nav === 'raw') { // position and velocity never come from the filter; GPS cannot sense attitude, so that still does
      const z = this.lastGps || { p: this.course.start, v: [0, 0, 0] }; // switched to raw in flight with no fix ever: all it knows is its pad
      return { p: z.p, v: z.v, q: e.q, w: e.w, sf: e.sf };
    }
    return { p: e.p, v: e.v, q: e.q, w: e.w, sf: e.sf };
  }
  gate(i) { return this.course.gates[i % this.course.gates.length]; }
  step() {
    if (this.done) return;
    this.useFilter(this.cfg.nav);
    const c = this.cfg, q = this.quad, e = this.ekf, k = this.k++, prev = q.p;
    const flying = this.t >= HOLD;
    if (flying && !this.launched) {
      if (c.nav === 'raw' && !this.lastGps) { this.done = true; this.outcome = 'grounded'; this.why = 'no GPS fix'; return; } // nothing to steer by
      this.launched = true;
    }
    const wind = this.windModel.step(DT, q.p, q.v);
    q.step(this.ctl.cmd, wind, DT); this.t += DT; const hull = this.hull; if (hull) { hull.step(q, this.t); if (this.done) return; }
    if (k % 2 === 0) { // 250 Hz flight software
      const dt = 2 * DT, line = this.line, send = (name, z) => line.send(name, k, DT, 2, z);
      // Readings are taken now and used when they arrive, which with no delay is straight away.
      send('imu', hull ? hull.jolt(this.sensors.imu(q, dt)) : this.sensors.imu(q, dt));
      for (const m of line.receive('imu', k)) { e.predict(m.z, dt); this.past.push({ a: m.z.a, w: m.z.w, dt }); if (this.past.length > 250) this.past.shift(); this.imuTaken = m.taken; }
      const age = m => c.allowDelay ? Math.max(0, this.imuTaken - m.taken) * DT : 0; // how far a reading lags the filter
      // The Kalman filter looks back in time by itself. For the others, a late reading is brought up to date first.
      const use = (name, m, z, ...rest) => { const a = age(m), own = G.filters[this.kind].late; return own ? e[name](z, ...rest, this.t, a) : e[name](a ? G.catchUp(e, this.past, a, name, z, rest[0]) : z, ...rest, this.t); };
      if (!flying && k % 20 === 4) e.onPad(this.course.start);
      if (c.baro && k % 20 === 0) send('baro', this.sensors.baro(q));
      for (const m of line.receive('baro', k)) use('baro', m, m.z);
      if (c.mag && k % 20 === 10) send('mag', this.sensors.mag(q));
      for (const m of line.receive('mag', k)) use('mag', m, m.z);
      if ((c.radio || !flying) && k % 6 === 0) { // each of the four beacons about 21 times a second
        const i = k / 6 % 4, z = this.sensors.radio(q, i);
        if (z !== null) send('radio', { z, i, flying });
      }
      for (const m of line.receive('radio', k)) { const { z, i } = m.z; m.z.flying ? use('radio', m, z, i) : e.calibrate(z, i, this.course.start); }
      if (k % 50 === 0) {
        const z = this.sensors.gps(q, 50 * DT);
        if (c.gps) send('gps', z);
      }
      for (const m of line.receive('gps', k)) { this.lastGps = m.z; use('gps', m, m.z); const d = norm(sub(m.z.p, q.p)); this.sum.gps += d * d; this.sum.ng++; }
      if (c.camera && k % 16 === 0 && !(hull && !hull.lens)) { // about 31 Hz, looking for the next two gates
        const found = [];
        for (let i = this.next; i < Math.min(this.next + 2, this.total); i++) { const g = this.gate(i), z = this.sensors.camera(q, g); if (z) found.push({ z, g, i }); }
        send('camera', found);
      }
      for (const m of line.receive('camera', k)) {
        this.seen = [];
        for (const { z, g, i } of m.z) if (use('camera', m, z, g.p)) this.seen.push(i % this.course.gates.length);
      }
      const est = this.est = this.estimate();
      if (hull && hull.phase !== 'fly') { // fallen, or climbing back to its line: the race plan waits
        const ref = hull.guide(est, this.t, dt); if (ref) { this.ref = ref; this.ctl.step(est, ref, this.yawRef, dt, true); } else this.ctl.cmd = [0, 0, 0, 0];
      } else {
      // Reference governor: if the drone falls behind along the line, the plan waits for it.
      const r0 = this.traj.at(this.s), sp = norm(r0.v), along = sp > 1 ? dot(sub(r0.p, est.p), r0.v) / sp : 0;
      const want = clamp(1 - 0.45 * Math.max(0, along - 0.4), 0.35, 1);
      const dr = flying ? clamp(want - this.rate, -3 * dt, 3 * dt) : 0, rate = flying ? this.rate += dr : 0; // eased, so the reference never jumps
      this.s = Math.min(this.traj.total, this.s + rate * dt);
      const r = this.traj.at(this.s), look = this.traj.at(this.s + 0.7);
      this.ref = { p: r.p, v: r.v.map(x => x * rate), a: r.a.map((x, i) => x * rate * rate + r.v[i] * dr / dt), j: r.j.map(x => x * rate ** 3), i: r.i };
      const d = sub(look.p, r.p); // look into the turn so the camera finds the next gate early
      this.yawRef = Math.hypot(d[0], d[1]) > 0.8 ? Math.atan2(d[1], d[0]) : this.yawRef ?? this.course.yaw;
      this.ctl.step(est, this.ref, this.yawRef, dt, flying); }
    }
    this.referee(prev, flying);
    if (flying && k % 10 === 0) this.record(wind);
  }
  end(o, why) { this.done = true; this.outcome = o; this.why = why; }
  referee(a, flying) {
    const b = this.quad.p, S = G.gateSize, rad = G.vehicle.radius, rock = this.hull, end = (o, why) => this.end(o, why);
    if (this.quad.crash || this.quad.p.some(x => !isFinite(x))) return end('crash', this.quad.crash || 'lost control');
    const gs = this.course.gates;
    for (let i = 0; i < gs.length; i++) {
      const g = gs[i], da = dot(sub(a, g.p), g.n), db = dot(sub(b, g.p), g.n);
      if (da * db > 0 || da === db) continue;
      const f = da / (da - db), x = sub([0, 1, 2].map(j => a[j] + f * (b[j] - a[j])), g.p);
      const off = Math.max(Math.abs(dot(x, g.l)), Math.abs(x[2]));
      if (db > da && this.next < this.total && i === this.next % gs.length && off < 10 && !this.cross[this.next]?.hit) {
        const e = sub(this.est.p, b); this.cross[this.next] = { miss: [dot(x, g.l), x[2]], nav: [dot(e, g.l), e[2]] };
      }
      if (rock) { if (off < 4 && db > da && this.next < this.total && i === this.next % gs.length) this.score(true, norm(x)); continue; } // no frame: the rock itself is the gate
      if (off > S.inner - rad && off < S.outer + rad) { this.hitGate = i; return end('crash', `clipped gate ${i + 1}`); }
      if (off <= S.inner - rad && db > da && this.next < this.total && i === this.next % gs.length) this.score(true, norm(x));
    }
    // The plan is well past the gate and we never went through it: a miss.
    if (this.next < this.total && this.s > this.traj.gateT[this.next] + 0.8) this.score(false, null);
    if (this.finish !== null && this.t > this.finish + 1.2 && (!rock || rock.phase === 'fly')) return end(this.results.every(r => r.ok) ? rock?.hits.length ? 'scraped' : 'clean' : 'missed', `${this.results.filter(r => !r.ok).length} missed`);
    if (this.t > HOLD + 3 * this.traj.total + 10) end('timeout', 'ran out of time');
  }
  score(ok, off) {
    const t = this.t - HOLD; this.results.push({ gate: this.next, ok, off, t }); this.next++;
    if (this.next % this.course.gates.length === 0) this.lapTimes.push(t - this.lapTimes.reduce((x, y) => x + y, 0));
    if (this.next === this.total) { this.finish = this.t; this.time = t; }
  }
  record(wind) {
    const q = this.quad, e = this.ekf, s = this.sum, sg = e.sigma();
    const est = norm(sub(e.p, q.p)), trk = norm(sub(this.ref.p, q.p)), wx = Math.hypot(wind[0] - this.ctl.wind[0], wind[1] - this.ctl.wind[1]), sp = norm(q.v);
    s.n++; s.est += est * est; s.trk += trk * trk; s.nees = sg && s.nees !== null ? s.nees + e.nees(q.p) : null; s.wind += wx * wx; s.vmax = Math.max(s.vmax, sp);
    this.log.push({ t: this.t - HOLD, est, trk, sig: sg && Math.hypot(...sg), speed: sp, wind: Math.hypot(wind[0], wind[1]), windEst: Math.hypot(this.ctl.wind[0], this.ctl.wind[1]), gps: this.lastGps ? norm(sub(this.lastGps.p, q.p)) : null });
  }
  run() { while (!this.done) this.step(); return this.summary(); }
  summary() {
    const s = this.sum, r = x => Math.sqrt(x / Math.max(1, s.n));
    return { outcome: this.outcome, why: this.why, time: this.time ?? null, passed: this.results.filter(x => x.ok).length, total: this.total, laps: this.lapTimes,
      est: r(s.est), trk: r(s.trk), wind: r(s.wind), nees: s.nees === null ? null : s.nees / Math.max(1, s.n), gps: s.ng ? Math.sqrt(s.gps / s.ng) : null, vmax: s.vmax, maxOff: Math.max(0, ...this.results.map(x => x.off || 0)), ...(this.hull && { damage: this.hull.state() }) };
  }
}
G.Race = Race; G.HOLD = HOLD;
})();

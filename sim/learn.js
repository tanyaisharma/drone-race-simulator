// Learning from failure. After a failed race the drone works out where and why it went wrong and changes its plan
// there. It keeps two kinds of lesson:
//   aim   per gate passage: aim off by as much as it missed, the other way. Fits the race it came from (same seed), where
//         the same errors come back.
//   care  per gate: slow down around gates where it was pushed off its line. Also holds for races it has never flown.
// Only the debrief uses the true position; in flight the drone still has nothing but its sensors.
(() => {
const G = globalThis.GNC, { clamp } = G.m;
// gain: share of a miss to correct. dead: misses too small to act on (m). far: furthest an aim point can move, each way (m).
const L = G.learning = { tries: 6, gain: 0.8, dead: 0.2, carry: 0.5, far: 2, climb: 0.6, slow: 1.15, maxCare: 1.5 };

const list = x => x.length > 1 ? x.slice(0, -1).join(', ') + ' and ' + x[x.length - 1] : x[0];
const way = ([l, z]) => list([[Math.abs(l), l > 0 ? 'left' : 'right'], [Math.abs(z), z > 0 ? 'high' : 'low']].filter(x => x[0] >= 0.1).map(([d, w]) => `${d.toFixed(1)} m ${w}`)) || 'on centre';

// The gate passages that failed, each with the miss [left, up] in metres and its cause: 'lost' if the drone's own idea
// of its position accounts for most of the miss, 'pushed' if it knew it was off its line, 'ground' if it never got there.
G.debrief = race => {
  const bad = race.results.filter(r => !r.ok).map(r => r.gate); const down = race.hull?.hits.length ? race.hull.cause().gate : race.next; if (race.outcome === 'crash' && !bad.includes(down)) bad.push(down);
  return bad.filter(k => k < race.total).map(k => {
    const c = race.cross[k]; if (!c) return { k, miss: null, cause: race.outcome === 'crash' && race.hitGate === undefined ? 'ground' : 'pushed' };
    const d = Math.hypot(...c.miss) || 1, share = -(c.nav[0] * c.miss[0] + c.nav[1] * c.miss[1]) / d; // how much of the miss the estimate explains
    return { k, miss: c.miss, cause: share > d / 2 ? 'lost' : 'pushed' };
  });
};

// What the drone knows after this race: `old` updated with what it shows. `note` says it in words.
G.learn = (race, old) => {
  const n = race.course.gates.length, fails = G.debrief(race), was = old?.aim || [], aim = [], care = Array.from({ length: n }, (_, g) => old?.care?.[g] || 1);
  let last = [0, 0];
  for (let k = 0; k < race.total; k++) {
    const c = race.cross[k], a = was[k] || [0, 0];
    // Gates it has not reached yet start from a share of the last correction, because position errors drift slowly.
    aim[k] = c ? a.map((x, i) => clamp(x - (Math.abs(c.miss[i]) > L.dead ? L.gain * c.miss[i] : 0), -L.far, L.far)) : was[k] || last.map(x => x * L.carry);
    last = aim[k];
  }
  for (const f of fails) if (f.cause === 'ground') aim[f.k] = [aim[f.k][0], Math.min(L.far, aim[f.k][1] + L.climb)];
  for (const f of fails) if (f.cause !== 'lost') care[f.k % n] = Math.min(L.maxCare, care[f.k % n] * L.slow);
  const f = fails[0]; let note = '';
  if (f) {
    const at = `gate ${f.k % n + 1}`, go = [], d = aim[f.k].map((x, i) => x - (was[f.k]?.[i] || 0));
    if (Math.abs(d[0]) >= 0.1) go.push(`aim ${Math.abs(d[0]).toFixed(1)} m further ${d[0] > 0 ? 'left' : 'right'}`); if (Math.abs(d[1]) >= 0.1) go.push(`aim ${Math.abs(d[1]).toFixed(1)} m ${d[1] > 0 ? 'higher' : 'lower'}`);
    if (f.cause !== 'lost') go.push('slow down there');
    note = (f.miss ? `It ${race.cross[f.k].hit ? `hit the ${race.hull?.grounded ? 'ground' : 'rock'} on the way to ${at}, ${way(f.miss)} of its line` : `reached ${at} ${way(f.miss)}`}, because it ${f.cause === 'lost' ? 'misjudged where it was' : 'was pushed off its line'}.` : `It never reached ${at}.`) + (go.length ? ` Next time it will ${list(go)}.` : '');
  }
  const out = { aim, care, note }; out.id = JSON.stringify([aim.map(a => a.map(x => +x.toFixed(3))), care.map(x => +x.toFixed(3))]); // same id, same path
  return out;
};

// The part of the lessons that holds for a different seed on the same course. Random courses change with the seed, so nothing does.
G.carryOver = (cfg, lessons) => {
  if (!lessons || cfg.course === 'random' || lessons.care.every(x => x === 1)) return null;
  return { aim: [], care: lessons.care, note: '', id: JSON.stringify([[], lessons.care.map(x => +x.toFixed(3))]) };
};

// Flies a race, learning after each failure, until it is clean or out of tries. Returns every attempt in order, with the
// lessons it flew on, and what the drone knows at the end.
G.attempts = (...a) => { const it = G.attempt(...a); let x; do x = it.next(); while (!x.done); return x.value; };
G.attempt = function* (cfg, lessons = null, tries = L.tries) { // the same, a slice at a time, for a page that has to stay responsive
  const runs = [];
  for (let i = 0; i < tries; i++) {
    const race = new G.Race({ ...cfg, lessons }); while (!race.done) { for (let k = 0; k < 25; k++) race.step(); yield; } const r = race.summary(); runs.push({ ...r, lessons });
    if (r.outcome === 'clean' || r.outcome === 'scraped' || r.outcome === 'grounded') break; // grounded: it never flew, so there is nothing to learn
    lessons = G.learn(race, lessons); runs[i].note = lessons.note;
  }
  return { runs, lessons };
};
})();

// Flies every way of steering through the same races and ranks them.
(() => {
const G = globalThis.GNC;
G.steering = { ...Object.fromEntries(Object.entries(G.filters).map(([k, f]) => [k, f.name])), raw: 'Raw GPS, no filter', truth: 'Perfect knowledge' };
// `queue` lists the races, every filter on one seed before the next seed. Call fly() for each, and table() at any point.
G.comparison = (cfg, seeds, kinds = Object.keys(G.steering)) => {
  const queue = seeds.flatMap(seed => kinds.map(nav => ({ seed, nav }))), runs = Object.fromEntries(kinds.map(k => [k, []]));
  return {
    queue,
    ready: ({ seed, nav }) => new G.Race({ ...cfg, nav, seed }),
    fly(q, race = this.ready(q)) { const r = race.run(); runs[q.nav].push(r); return r; }, // or step a ready() race first, to share out the work
    table() {
      return kinds.map(nav => {
        const R = runs[nav], n = R.length, good = R.filter(r => r.outcome === 'clean'), times = good.map(r => r.time).sort((a, b) => a - b);
        const errs = R.map(r => nav === 'truth' ? 0 : nav === 'raw' ? r.gps : r.est).filter(x => x !== null).sort((a, b) => a - b); // error of the position it steered by
        return { nav, name: G.steering[nav], races: n, clean: good.length, err: errs.length ? errs[errs.length >> 1] : null, time: times.length ? times[times.length >> 1] : null,
          gates: n ? R.reduce((s, r) => s + r.passed, 0) / R.reduce((s, r) => s + r.total, 0) : null };
      });
    },
  };
};
})();

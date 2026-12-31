// Prints the filter comparison: node tests/compare.js [races] [setting=value ...], for example: node tests/compare.js 25 noise=5 camera=false
const fs = require('fs');
for (const f of ['math', 'vehicle', 'ekf', 'filters', 'guidance', 'control', 'damage', 'feelers', 'race', 'compare']) (0, eval)(fs.readFileSync(__dirname + '/../sim/' + f + '.js', 'utf8'));
const G = globalThis.GNC, args = process.argv.slice(2), opt = Object.fromEntries(args.filter(a => a.includes('=')).map(a => { const [k, v] = a.split('='); return [k, v === 'true' ? true : v === 'false' ? false : isNaN(v) ? v : +v]; }));
const n = +(args.find(a => !a.includes('=')) || 25), { from = 701, only, ...cfg } = opt, c = G.comparison(cfg, Array.from({ length: n }, (_, i) => from + i), only ? only.split(',') : undefined);
c.queue.forEach(q => c.fly(q));
for (const r of c.table()) console.log(`${r.name.padEnd(26)} clean ${String(r.clean).padStart(3)}/${r.races}  gates ${(100 * r.gates).toFixed(0).padStart(3)}%  error ${r.err === null ? '-' : (r.err * 100).toFixed(0) + ' cm'}  time ${r.time ? r.time.toFixed(2) + ' s' : '-'}`);

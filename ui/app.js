{
const G = GNC, $ = id => document.getElementById(id), { sub, norm } = G.m, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const cfg = { ...G.defaults }, ui = { view: 'brief', test: 'one', cam: 'chase', rate: 1, sheet: false };
const live = new Set(['wind', 'gust', 'nav', 'gps', 'camera', 'baro', 'mag', 'radio', 'feel']);
const sliders = [['pace', 'Pace', 0.5, 2.2, 0.1, x => x.toFixed(1) + '×'], ['wind', 'Wind', 0, 16, 1, x => x + ' m/s'], ['gust', 'Gusts up to', 0, 14, 1, x => x + ' m/s'], ['noise', 'Sensor noise', 0, 5, 0.5, x => x + '×'], ['surprise', 'Sensors worse than expected', 1, 5, 0.5, x => x === 1 ? 'No' : x + '×'], ['delay', 'Sensor delay', 0, 4, 0.5, x => x ? x + '×' : 'None']];
const sensors = [['gps', 'GPS'], ['camera', 'Gap camera'], ['baro', 'Barometer'], ['mag', 'Compass'], ['radio', 'Radio beacons'], ['feel', 'Distance sensors']];
const presets = G.presets; Object.assign(cfg, Object.values(presets)[0]);
let race, world, playing = false, acc = 0, fixes = [], path = [], lastFix = null, last = 0, tick = 0, busy = false;
// what the drone has learned, the settings it learned under, its failed tries at this race, and when it flies again
let lessons = null, knows = '', tried = [], next = null; const TRIES = G.learning.tries, settings = seed => JSON.stringify({ ...cfg, seed: seed ? cfg.seed : 0 });

// ---------- build ----------
const curve = (P, close) => { const n = P.length, at = i => close ? P[(i + n) % n] : P[Math.min(n - 1, Math.max(0, i))]; let d = `M${P[0]}`; for (let i = 0; i < (close ? n : n - 1); i++) { const a = at(i - 1), b = at(i), c = at(i + 1), e = at(i + 2); d += `C${b[0] + (c[0] - a[0]) / 6},${b[1] + (c[1] - a[1]) / 6} ${c[0] - (e[0] - b[0]) / 6},${c[1] - (e[1] - b[1]) / 6} ${c}`; } return d; };
const drawCourses = () => { $('courses').innerHTML = Object.entries(G.courseNames).map(([k, v]) => { const P = G.course(k, cfg.seed).gates.map(g => [g.p[0], -g.p[1]]); return `<button data-k="${k}"><svg viewBox="-32 -24 64 48" aria-hidden="true"><path d="${curve(P, true)}"/>${P.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="1.7"/>`).join('')}</svg>${v}</button>`; }).join(''); };
const called = Object.fromEntries(Object.entries(G.steering).map(([k, v]) => [k, v.split(',')[0].replace(' filter', '')]));
$('nav').innerHTML = Object.entries(G.steering).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
$('presets').innerHTML = Object.keys(presets).map(k => `<button type="button" data-p="${k}">${k}</button>`).join('');
$('sliders').innerHTML = sliders.map(([k, n, a, b, s]) => `<label for="${k}">${n}<output id="o-${k}"></output><input type="range" id="${k}" min="${a}" max="${b}" step="${s}"></label>`).join('');
$('sensors').insertAdjacentHTML('beforeend', sensors.map(([k, n]) => `<label for="${k}">${n}<input type="checkbox" id="${k}"></label>`).join(''));
const defs = [
  { t: 'Position error', u: 'm', dp: 2, min: 1, s: [['GPS', 'gps', '#a08f7c'], ['Filter', 'est', '#bfe3f2']] },
  { t: 'Filter error and its own 3-sigma bound', u: 'cm', k: 100, dp: 0, min: 20, area: ['Bound', 'sig', '#26343c', 3], s: [['Filter', 'est', '#bfe3f2']] },
  { t: 'Wind, actual and felt', u: 'm/s', dp: 1, min: 4, s: [['Actual', 'wind', '#a08f7c'], ['Drone’s estimate', 'windEst', '#bfe3f2']] }];
$('tele').innerHTML = defs.map((d, i) => `<div><h2>${d.t}</h2><p id="l${i}"></p><canvas id="c${i}" role="img" aria-label="${d.t} over race time"></canvas></div>`).join('');

// ---------- state to screen ----------
const show = () => {
  document.body.dataset.view = ui.view; $('sheet').hidden = !ui.sheet; $('cond').setAttribute('aria-expanded', ui.sheet);
  for (const b of document.querySelectorAll('[data-go]')) b.dataset.go === ui.view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  for (const b of $('cam').children) b.setAttribute('aria-pressed', b.dataset.c === ui.cam);
  for (const b of $('courses').children) b.setAttribute('aria-pressed', b.dataset.k === cfg.course);
  for (const [k, , a, b, , f] of sliders) { $(k).value = cfg[k]; $(k).style.setProperty('--p', (cfg[k] - a) / (b - a) * 100 + '%'); $('o-' + k).textContent = f(cfg[k]); }
  for (const [k] of sensors) $(k).checked = cfg[k];
  for (const k of ['nav', 'laps', 'seed']) $(k).value = cfg[k];
  for (const b of $('presets').children) { const w = { ...G.defaults, ...presets[b.dataset.p] }; b.setAttribute('aria-pressed', [...sliders, ...sensors, ['nav']].every(([k]) => w[k] === cfg[k])); }
  $('rate').textContent = { 0.25: '¼×', 0.5: '½×', 1: '1×', 2: '2×' }[ui.rate]; $('again').hidden = race.done; $('forget').disabled = !lessons; $('play').textContent = next ? 'Try now' : race.done ? 'Fly again' : playing ? 'Pause' : race.t ? 'Resume' : 'Launch';
  document.documentElement.style.setProperty('--dock', $('dock').offsetHeight + 'px');
};
const finishT = () => race.traj.t0[race.total];
// Lessons last while the settings stay the same. A new seed keeps only those that hold for any race on the course.
const restart = go => {
  if (lessons && knows !== settings(true)) lessons = JSON.stringify({ ...JSON.parse(knows), seed: 0 }) === settings(false) ? G.carryOver(cfg, lessons) : null;
  knows = settings(true); tried = []; fly(go);
};
const fly = go => {
  next = null; race = new G.Race({ ...cfg, rock: G.rock, lessons: $('learn').checked ? lessons : null }); race.calm = calm; acc = 0; fixes = []; path = []; lastFix = null; playing = go; $('debrief').hidden = true; world?.load(race); world?.scars(tried);
  const g = race.course.gates; let len = 0, a = race.traj.at(race.traj.t0[1]).p, top = 0; const end = race.traj.t0[g.length] + (cfg.laps > 1 ? race.traj.T[g.length] : 0);
  for (let i = 1; i <= 400; i++) { const x = race.traj.at(race.traj.t0[1] + (end - race.traj.t0[1]) * i / 400); len += norm(sub(x.p, a)); a = x.p; top = Math.max(top, norm(x.v)); }
  const slow = cfg.surprise > 1 && race.cfg.check ? race.slowdown(cfg.noise * cfg.surprise) : 1; // the drone finds this out on its pad
  $('name').textContent = race.course.name;
  $('facts').innerHTML = [['Gaps', g.length], ['Lap', len.toFixed(0) + ' m'], ['Highest', Math.max(...g.map(x => x.p[2])).toFixed(1) + ' m'], ['Top speed', (top / slow).toFixed(1) + ' m/s'], ['Planned time', (finishT() * slow).toFixed(1) + ' s']].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  $('line').innerHTML = '<i></i>' + Array.from({ length: race.total }, (_, i) => `<u class="${(i + 1) % g.length ? '' : 'lap'}" style="left:calc(${race.traj.t0[i + 1] / finishT() * 100}% - 1px)"></u>`).join('');
  const P = Array.from({ length: 160 }, (_, i) => race.traj.at(finishT() * i / 159).p); $('map').setAttribute('viewBox', '-33 -22 66 44');
  $('map').innerHTML = `<path vector-effect="non-scaling-stroke" d="${curve(P.map(p => [+p[0].toFixed(2), +(-p[1]).toFixed(2)]))}"/>${g.map(x => `<circle cx="${x.p[0]}" cy="${-x.p[1]}" r=".9"/>`).join('')}<circle class="me" r="1.7" vector-effect="non-scaling-stroke"/>`;
  show(); hud(); charts();
};
// Damage: a plan of the drone with each rotor, the frame and the camera, and one line on what it means
const list = x => x.length > 1 ? x.slice(0, -1).join(', ') + ' and ' + x[x.length - 1] : x[0], many = (n, w) => `${n} ${w}${n === 1 ? '' : w.endsWith('ch') ? 'es' : 's'}`;
const harmed = d => { const out = [], N = G.Hull.names, snap = N.filter((_, i) => d.motor[i] && d.lift[i] < 0.1), dead = N.filter((_, i) => !d.motor[i]), worn = N.map((n, i) => [n, d.lift[i]]).filter(([, l]) => l >= 0.1 && l < 0.995);
  if (d.frame >= 1) out.push('broken frame'); else if (d.frame > 0.15) out.push('cracked frame'); if (dead.length) out.push(`${list(dead)} motor${dead.length > 1 ? 's' : ''} dead`); if (snap.length) out.push(`${list(snap)} blades snapped`); if (worn.length) out.push(worn.length > 2 ? `${worn.length} rotors worn, the weakest at ${(100 * Math.min(...worn.map(x => x[1]))).toFixed(0)}% lift` : worn.map(([n, l]) => `${n} rotor at ${(100 * l).toFixed(0)}% lift`).join(', ')); if (!d.lens) out.push('gap camera broken'); if (d.scratches) out.push(d.scratches >= 24 ? 'scratched all over' : many(d.scratches, 'scratch')); return out; };
let hurtKey = '';
const hurt = () => {
  const h = race.hull, on = h && h.hits.length > 0; $('hurt').hidden = !on; if (!on) { hurtKey = ''; return; } const d = h.state(), key = JSON.stringify([d.lift.map(x => x.toFixed(2)), d.motor, d.lens, d.frame.toFixed(1), d.scratches, h.phase, race.done]); if (key === hurtKey) return; hurtKey = key;
  const [box, txt] = $('hurt').children, L = d.lift, low = Math.min(...L), at = (x, y) => `${(-260 * y).toFixed(1)} ${(-260 * x).toFixed(1)}`, V = G.vehicle;
  box.innerHTML = L.map((l, i) => { const [x, y] = at(V.mx[i] * 0.092, V.my[i] * 0.092).split(' '); return `<path d="M0 0L${x} ${y}"/><circle class="r ${l < 0.1 ? 'x' : l < 0.995 ? 'w' : ''}" cx="${x}" cy="${y}" r="16"/>`; }).join('') + `<path class="f ${d.frame >= 1 ? 'x' : d.frame > 0.15 ? 'w' : ''}" d="M0 -31C8 -18 8 4 4 32L-4 32C-8 4 -8 -18 0 -31Z"/><circle class="eye ${d.lens ? '' : 'x'}" cx="0" cy="-26" r="2.6"/>` + h.marks.map(m => `<path class="m" d="M${at(m.a[0], m.a[1])}L${at(m.b[0], m.b[1])}"/>`).join('');
  txt.firstChild.textContent = { fall: 'Going down', rest: h.verdict?.ok ? 'It can take off again' : 'It can’t take off again', right: 'Rolling upright', climb: 'Climbing back' }[h.phase] || (race.done ? 'Damage' : d.flewOn ? 'Flying again' : low < 0.1 ? 'Losing control' : low < 0.75 ? 'Damaged, still flying' : 'Light damage');
  const w = h.phase === 'rest' && h.verdict ? h.verdict.why : list(harmed(d)) || 'brushed the rock'; txt.lastChild.textContent = w[0].toUpperCase() + w.slice(1) + '.';
};
const hud = () => {
  hurt();
  const q = race.quad, t = Math.max(0, (race.finish ?? race.t) - G.HOLD), w = race.windModel.now || [0, 0, 0];
  $('r-nav').lastChild.textContent = called[race.cfg.nav]; $('r-try').hidden = !tried.length && !race.cfg.lessons; $('r-try').lastChild.textContent = `${race.done && !through(race) ? tried.length : tried.length + 1}${race.cfg.lessons ? ', learned' : ''}`; $('r-v').textContent = norm(q.v).toFixed(1); $('r-t').textContent = t.toFixed(1) + ' s'; $('r-g').textContent = `${race.results.filter(x => x.ok).length} of ${race.total}`; $('r-e').textContent = (100 * norm(sub(race.ekf.p, q.p))).toFixed(0) + ' cm'; $('r-w').textContent = Math.hypot(w[0], w[1]).toFixed(1) + ' m/s';
  $('line').firstChild.style.transform = `scaleX(${Math.min(1, race.s / finishT())})`; race.results.forEach(x => { if (!x.ok) $('line').children[x.gate + 1].classList.add('no'); });
  const me = $('map').lastChild; me.setAttribute('cx', q.p[0]); me.setAttribute('cy', -q.p[1]);
};
const say = x => String(x ?? '').replace(/\bgate/g, 'gap').replace(/(gap \d+) (?=\d)/g, '$1, ');
const through = r => r.outcome === 'clean' || r.outcome === 'scraped';
const debrief = () => {
  const r = race, why = say(r.why), off = r.results.filter(x => x.off != null).sort((a, b) => b.off - a.off)[0], laps = r.lapTimes.map(x => x.toFixed(2) + ' s').join(', ');
  $('d-t').textContent = through(r) ? r.time.toFixed(2) + ' s' : r.outcome === 'crash' ? 'Crashed' : r.outcome === 'missed' ? 'Missed a gap' : r.outcome === 'grounded' ? 'No GPS' : 'Timed out';
  $('d-s').textContent = through(r) ? `${r.outcome === 'clean' ? 'Clean race.' : `Through every gap, but it touched the rock ${many(r.hull.hits.filter(x => !x.falling).length, 'time')}.`} ${r.lapTimes.length > 1 ? 'Laps' : 'Lap'} ${laps}. Its widest pass was gap ${off.gate % r.course.gates.length + 1}, ${(off.off * 100).toFixed(0)} cm from centre.` : r.outcome === 'grounded' ? 'The drone stayed on its pad. Raw GPS steering needs a GPS fix, and GPS is switched off.' : `The drone ${r.outcome === 'crash' ? (/^(clipped|hit the rock|flew|went into)/.test(why) ? why : 'went down: ' + why) : r.outcome === 'missed' ? why + ' of ' + r.total + ' gaps' : why} after passing ${r.results.filter(x => x.ok).length} of ${r.total} gaps.`;
  if (r.slowed) $('d-s').textContent += ` Its sensors were ${r.trust.toFixed(0)}× noisier than normal, so it planned to stay below ${(r.traj.top()).toFixed(0)} m/s.`;
  { const h = r.hull, d = h.state(), v = h.verdict, x = list(harmed(d)), up = h.falls.find(f => f.verdict?.ok); $('d-d').textContent = !h.hits.length ? '' : (x ? `Damage: ${x}. ` : '') + (r.outcome === 'crash' && v ? `It can’t take off again: ${v.why}.` : up ? `It fell ${up.t.toFixed(0)} s in, but every rotor could still carry its share, so it took off again.` : ''); }
  const n = tried.length, on = $('learn').checked && r.outcome !== 'grounded'; $('d-l').textContent = through(r) ? (n ? `It learned from ${n} failed ${n > 1 ? 'tries' : 'try'}.` : '') : !on ? '' : say(lessons?.note) + (next ? ' Flying again shortly.' : r.cfg.nav === 'raw' ? ` Still failing after ${n} tries. Raw GPS is wrong in a different way each time, so there is no steady error to learn.` : ` Still failing after ${n} tries. Fly again to keep learning.`);
  $('debrief').hidden = false;
};

// ---------- charts ----------
let hover = null;
defs.forEach((d, i) => { const c = $('c' + i); c.onpointermove = e => { const b = c.getBoundingClientRect(); hover = (e.clientX - b.left - 32) / (b.width - 36); charts(); }; c.onpointerleave = () => { hover = null; charts(); }; });
const charts = () => {
  if (ui.view !== 'telemetry') return; const L = race.log, tEnd = Math.max(8, L.length ? L[L.length - 1].t : 0), at = hover === null ? L.length - 1 : Math.min(L.length - 1, Math.max(0, Math.round(hover * tEnd * 50))), r = L[at];
  defs.forEach((d, i) => {
    const c = $('c' + i), W = c.clientWidth, H = c.clientHeight, dpr = Math.min(2, devicePixelRatio), k = d.k || 1; if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H); x.font = '13px "Hanken Grotesk",sans-serif';
    let top = d.min; for (const q of L) { for (const s of d.s) top = Math.max(top, (q[s[1]] || 0) * k); if (d.area) top = Math.max(top, (q[d.area[1]] || 0) * d.area[3] * k); } top = [1, 2, 4, 5, 10].map(n => n * 10 ** Math.floor(Math.log10(top))).find(n => n >= top - 1e-9);
    const X = t => 32 + t / tEnd * (W - 36), Y = v => H - 22 - v / top * (H - 32); x.fillStyle = '#98a1a6'; x.strokeStyle = '#262c30'; x.textBaseline = 'middle';
    for (const f of [0, 0.5, 1]) { const y = Math.round(Y(top * f)) + 0.5; x.beginPath(); x.moveTo(32, y); x.lineTo(W, y); x.stroke(); x.fillText(String(+(top * f).toFixed(2)), 0, y); }
    x.textBaseline = 'alphabetic'; x.fillText('0 s', 32, H - 4); x.textAlign = 'right'; x.fillText(tEnd.toFixed(0) + ' s', W, H - 4); x.textAlign = 'left';
    const st = Math.max(1, Math.floor(L.length / W / 1.5));
    if (d.area && L.length > 1) { x.fillStyle = d.area[2]; x.beginPath(); x.moveTo(X(L[0].t), Y(0)); for (let j = 0; j < L.length; j += st) x.lineTo(X(L[j].t), Y(L[j][d.area[1]] * d.area[3] * k)); x.lineTo(X(L[L.length - 1].t), Y(0)); x.fill(); }
    for (const [, f, v] of d.s) { x.strokeStyle = v; x.lineWidth = 1.75; x.beginPath(); let on = false; for (let j = 0; j < L.length; j += st) { const q = L[j][f]; if (q === null) { on = false; continue; } x[on ? 'lineTo' : 'moveTo'](X(L[j].t), Y(q * k)); on = true; } x.stroke(); }
    if (r && hover !== null) { x.strokeStyle = '#eef2f3'; x.lineWidth = 1; x.beginPath(); x.moveTo(X(r.t), 8); x.lineTo(X(r.t), H - 22); x.stroke(); }
    $('l' + i).innerHTML = [...d.s, ...(d.area ? [d.area] : [])].map(s => { const v = r?.[s[1]]; return `<span><i style="--c:${s[2]}"></i>${s[0]} ${v == null ? s[1] === 'sig' && r ? 'not kept by this filter' : '–' : (v * k * (s[3] || 1)).toFixed(d.dp) + ' ' + d.u}</span>`; }).join('') + (r && hover !== null ? `<span>at ${r.t.toFixed(1)} s</span>` : '');
  });
};

// ---------- trials ----------
let job = 0, out = [], ran = { one: '', all: '' };
const tKey = () => ui.test === 'one' ? settings(false) + $('learn').checked : JSON.stringify({ ...cfg, seed: 0, nav: '' });
const halt = whole => { job++; if (busy && whole) ran[ui.test] = ''; busy = false; $('t-run').textContent = 'Run again'; }; // whole: start afresh next time
const bars = () => {
  const top = Math.max(0.01, ...out.filter(x => through(x.r)).map(x => x.r.est)); $('bars').innerHTML = out.map(({ r, c, n }) => { const won = through(r), how = `Seed ${c.seed}: ${won ? `${r.outcome === 'clean' ? 'clean' : 'finished with damage'}${n > 1 ? ` on try ${n}` : ''}, ${r.time.toFixed(2)} s` : say(r.why) + (n > 1 ? `, after ${n} tries` : '')}`; return `<button class="${!won ? 'no' : r.outcome === 'scraped' ? 'hurt' : n > 1 ? 'again' : ''}" data-s="${c.seed}" aria-label="Fly ${how}" title="${how}"><i style="height:${won ? Math.max(3, r.est / top * 92) : 100}%"></i></button>`; }).join('');
  const ok = out.filter(x => through(x.r)), bent = ok.filter(x => x.r.outcome === 'scraped').length, flew = out.reduce((a, x) => a + x.r.damage.flewOn, 0), saved = ok.filter(x => x.n > 1).length, t = ok.map(x => x.r.time).sort((a, b) => a - b); $('t-n').textContent = `${ok.length} of ${out.length} finished`;
  $('t-s').textContent = (saved ? `${ok.length - saved} on the first try, ${saved} after learning from a failed one. ` : '') + (bent ? `${bent} touched the rock on the way${flew ? `, and it fell and took off again ${flew === 1 ? 'once' : flew + ' times'}` : ''}. ` : '') + (t.length ? `Median race ${t[t.length >> 1].toFixed(2)} s. ` : '') + (out.length ? `Average filter error ${(100 * out.reduce((a, x) => a + x.r.est, 0) / out.length).toFixed(0)} cm.` : 'Flying the current conditions with 40 different seeds.');
  $('t-k').textContent = `Filter error for each seed, tallest ${(top * 100).toFixed(0)} cm. ${saved ? 'Blue bars learned from a failed try. ' : ''}${bent ? 'Tan bars finished with damage. ' : ''}${ok.length < out.length ? 'Failed races are rust. ' : ''}Pick a bar to watch that race.`;
};
const trials = () => {
  const id = ++job, c = { ...cfg }, learn = $('learn').checked; let known = null, one = null; out = []; ran.one = tKey(); busy = true; $('t-run').textContent = 'Stop'; bars();
  const go = () => { if (id !== job) return; const k = { ...c, seed: out.length + 1, rock: G.rock }; if (ui.view !== 'trials') return setTimeout(go, 300); // leave the processor to the flight
    const end = performance.now() + 24; one ||= { it: G.attempt(k, known, learn ? TRIES : 1), from: known }; let x; do x = one.it.next(); while (!x.done && performance.now() < end); // short slices, so the page stays responsive
    if (x.done) { known = learn ? G.carryOver(c, x.value.lessons) : null; out.push({ c: k, r: x.value.runs[x.value.runs.length - 1], n: x.value.runs.length, from: one.from }); one = null; bars(); if (out.length === 40) { busy = false; $('t-run').textContent = 'Run again'; return; } }
    setTimeout(go, 0); }; setTimeout(go, 60);
};
// Every filter flies the same races. One column is one race, so a column shows which filters that weather beat.
const RACES = 15; let duel = null;
const versus = () => {
  const { rows, cells, n } = duel, top = Math.max(0.01, ...Object.values(cells).flat().filter(through).map(r => r.est)), F = rows().filter(r => G.filters[r.nav] && r.races), done = n === duel.queue.length;
  const best = F.sort((a, b) => b.clean - a.clean || a.err - b.err)[0], tied = F.filter(r => r.clean === best.clean), names = tied.map(r => called[r.nav].toLowerCase());
  $('t-n').textContent = !done ? `Race ${Math.min(RACES, Math.floor(n / rows().length) + 1)} of ${RACES}` : !best.clean ? 'None got through' : tied.length > 1 ? `${tied.length} filters tied` : `${called[best.nav]} leads`;
  $('t-s').textContent = !done ? 'Every filter flies the same course, gusts and sensor faults, one try each.' : !best.clean ? 'No filter flew a clean race in these conditions.' : tied.length > 1 ? `Each had ${best.clean} of ${RACES} clean races. ${called[best.nav]} was closest to its true position, typically ${(100 * best.err).toFixed(0)} cm off.${tied.length === F.length ? ' Worse sensors or stronger wind would separate them.' : ''}` : `${best.clean} of ${RACES} clean races, typically ${(100 * best.err).toFixed(0)} cm from where it thought it was.`;
  $('t-k').textContent = `Each column is one race. Bars show position error, tallest ${(top * 100).toFixed(0)} cm, tan means it touched the rock but finished, and rust means it failed. Pick a bar to watch that race.`;
  $('duel').innerHTML = `<div class="h"><span></span><span></span><span>Clean</span><span>Error</span><span>Time</span></div>` + rows().map(r => `<div class="${G.filters[r.nav] ? '' : 'ref'}"><span>${called[r.nav]}</span><div>${cells[r.nav].map((x, i) => { const won = through(x), how = `${called[r.nav]}, seed ${i + 1}: ${won ? `${x.outcome === 'clean' ? 'clean' : 'finished with damage'}, ${x.time.toFixed(2)} s` : say(x.why)}`; return `<button class="${!won ? 'no' : x.outcome === 'scraped' ? 'hurt' : ''}" data-v="${r.nav}" data-s="${i + 1}" aria-label="Fly ${how}" title="${how}"><i style="height:${won ? Math.max(10, (r.nav === 'truth' ? 0 : x.est) / top * 100) : 100}%"></i></button>`; }).join('')}</div><span>${r.races ? `${r.clean} of ${r.races}` : '–'}</span><span>${r.err === null ? '–' : (100 * r.err).toFixed(0) + ' cm'}</span><span>${r.time === null ? '–' : r.time.toFixed(2) + ' s'}</span></div>`).join('');
};
const compare = () => {
  const id = ++job, c = { ...cfg }, m = G.comparison({ ...c, rock: G.rock }, Array.from({ length: RACES }, (_, i) => i + 1)), cells = Object.fromEntries(Object.keys(G.steering).map(k => [k, []])); let r = null;
  duel = { c, cells, rows: m.table, queue: m.queue, n: 0 }; ran.all = tKey(); busy = true; $('t-run').textContent = 'Stop'; versus();
  const go = () => {
    if (id !== job) return; if (ui.view !== 'trials') return setTimeout(go, 300); // leave the processor to the flight
    const q = m.queue[duel.n], end = performance.now() + 24; r ||= m.ready(q); while (!r.done && performance.now() < end) for (let i = 0; i < 25; i++) r.step(); // short slices, so the page stays responsive
    if (r.done) { cells[q.nav].push(m.fly(q, r)); r = null; duel.n++; versus(); if (duel.n === m.queue.length) { busy = false; $('t-run').textContent = 'Run again'; return; } }
    setTimeout(go, 0);
  }; setTimeout(go, 60);
};
const test = again => {
  const all = ui.test === 'all'; $('duel').hidden = !all; $('bars').hidden = all; for (const b of $('t-m').children) b.setAttribute('aria-pressed', b.dataset.m === ui.test);
  if (again || ran[ui.test] !== tKey()) all ? compare() : trials(); else all ? versus() : bars();
};
$('t-m').onclick = e => { const m = e.target.dataset.m; if (!m || m === ui.test) return; if (busy) halt(true); ui.test = m; test(); };
$('duel').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (busy) halt(true); Object.assign(cfg, duel.c, { nav: b.dataset.v, seed: +b.dataset.s }); lessons = null; ui.view = 'fly'; restart(true); };
$('t-run').onclick = () => busy ? halt() : test(true);
$('bars').onclick = e => { const s = e.target.closest('button')?.dataset.s; if (!s) return; Object.assign(cfg, out[s - 1].c, { rock: undefined }); delete cfg.rock; lessons = out[s - 1].from; knows = settings(true); if (busy) halt(); ui.view = 'fly'; restart(true); };

// ---------- input ----------
const go = v => { const was = ui.view; ui.view = v; if (v === 'trials') { playing = false; next = null; test(); } if (v === 'brief' && was !== 'brief') return restart(false); if ((v === 'fly' || v === 'telemetry') && (was === 'brief' || was === 'trials') && !race.done) playing = true; show(); charts(); };
document.querySelector('nav').onclick = e => { if (e.target.dataset.go) go(e.target.dataset.go); };
$('cond').onclick = () => { ui.sheet = !ui.sheet; show(); };
addEventListener('keydown', e => { if (e.key === 'Escape' && ui.sheet) { ui.sheet = false; show(); $('cond').focus(); } });
$('courses').onclick = e => { const k = e.target.closest('button')?.dataset.k; if (k) { cfg.course = k; restart(false); } };
$('launch').onclick = () => { ui.view = 'fly'; if (innerWidth < 900) ui.sheet = false; restart(true); };
$('again').onclick = () => restart(true);
$('play').onclick = () => { if (next) fly(true); else if (race.done) restart(true); else { playing = !playing; show(); } };
$('rate').onclick = () => { ui.rate = { 1: 2, 2: 0.25, 0.25: 0.5, 0.5: 1 }[ui.rate]; show(); };
$('cam').onclick = e => { if (e.target.dataset.c) { ui.cam = e.target.dataset.c; show(); } };
$('sheet').onsubmit = e => e.preventDefault();
const change = (k, v) => { cfg[k] = v; if (live.has(k)) { race.cfg[k] = v; show(); } else { if (k === 'seed') drawCourses(); restart(playing || (ui.view !== 'brief' && ui.view !== 'trials')); } if (ui.view === 'trials') test(); };
for (const [k] of sliders) $(k).addEventListener(live.has(k) ? 'input' : 'change', () => change(k, +$(k).value));
for (const [k, , , , , f] of sliders) if (!live.has(k)) $(k).addEventListener('input', () => { $('o-' + k).textContent = f(+$(k).value); });
$('learn').onchange = () => { if (!$('learn').checked && next) { next = null; debrief(); } show(); if (ui.view === 'trials') test(); };
$('dice').onclick = () => { change('seed', 1 + Math.floor(Math.random() * 9999)); show(); };
$('forget').onclick = () => { lessons = null; restart(ui.view === 'fly' || ui.view === 'telemetry'); };
for (const [k] of sensors) $(k).onchange = () => change(k, $(k).checked);
$('nav').onchange = () => change('nav', $('nav').value); $('laps').onchange = () => change('laps', +$('laps').value);
$('seed').onchange = () => change('seed', Math.min(99999, Math.max(1, Math.round(+$('seed').value) || 1)));
$('presets').onclick = e => { const p = e.target.dataset.p; if (!p) return; Object.assign(cfg, G.defaults, presets[p], { seed: cfg.seed, course: cfg.course, laps: cfg.laps }); restart(ui.view === 'fly' || ui.view === 'telemetry'); if (ui.view === 'trials') test(); };

// ---------- loop ----------
const frame = now => {
  const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now; let adv = 0;
  if (playing && !race.done) {
    acc += dt * ui.rate;
    while (acc >= G.DT && !race.done) { race.step(); acc -= G.DT; adv += G.DT; if (race.k % 10 === 0) path.push(race.quad.p.slice()); if (race.lastGps && race.lastGps !== lastFix) { lastFix = race.lastGps; if (race.t > G.HOLD) fixes.push(lastFix.p); if (fixes.length > 25) fixes.shift(); } }
    if (race.done) {
      playing = false;
      if (!through(race) && race.outcome !== 'grounded') { tried.push(path); if ($('learn').checked) { lessons = G.learn(race, race.cfg.lessons); knows = settings(true); if (tried.length < TRIES) next = now + 8000; } } // time to read what it learned
      debrief(); world?.scars(through(race) ? tried : tried.slice(0, -1)); show();
    } if (++tick % 4 === 0 || race.done) { hud(); charts(); }
  }
  if (next && now >= next) fly(true);
  if (world && !(ui.view === 'trials' && busy && tick++ % 4)) {
    const wide = innerWidth > 900, brief = ui.view === 'brief' || ui.view === 'trials', view = brief ? 'brief' : ui.cam;
    world.draw(race, adv, fixes, path, view, { r: (ui.sheet && wide ? 400 : 0) - (ui.view === 'brief' && wide ? innerWidth * 0.2 : race.done && ui.view === 'fly' && wide ? innerWidth * 0.36 : 0), b: $('dock').offsetHeight * (ui.view === 'brief' ? (wide ? 0.4 : 1.6) : 0.9) - (race.done && ui.view === 'fly' ? innerHeight * 0.22 : 0) }, dt);
    const g = race.next < race.total ? race.gate(race.next) : null, at = g && !brief && view !== 'fpv' && !race.done && norm(sub(g.p, race.quad.p)) > 4 ? world.where([g.p[0] - 1.65 * g.l[0], g.p[1] - 1.65 * g.l[1], g.p[2] + 1.2]) : null, tag = $('tag');
    if (at && at.front && at.x > 20 && !(at.x < 280 && at.y < 270) && at.x < innerWidth - 120 - (ui.sheet ? 400 : 0) && at.y > 90 && at.y < innerHeight - $('dock').offsetHeight - 50) { tag.style.opacity = 1; tag.style.transform = `translate(${at.x.toFixed(1)}px,${at.y.toFixed(1)}px)`; tag.firstChild.textContent = `Gap ${race.next % race.course.gates.length + 1}`; tag.lastChild.textContent = norm(sub(g.p, race.quad.p)).toFixed(0) + ' m'; } else tag.style.opacity = 0;
  }
  requestAnimationFrame(frame);
};
const boot = d => {
  if (d?.cfg) Object.assign(cfg, d.cfg); if (d?.ui) Object.assign(ui, d.ui); drawCourses();
  try { world = makeWorld($('gl')); } catch (e) { console.warn('No 3D view:', e.message); $('blank').hidden = false; }
  restart(ui.view === 'fly' || ui.view === 'telemetry'); if (ui.view === 'trials') test(); requestAnimationFrame(frame);
};
const dockSize = new ResizeObserver(() => { if (race) { document.documentElement.style.setProperty('--dock', $('dock').offsetHeight + 'px'); charts(); } }); dockSize.observe($('dock'));
window.claude?.hot?.snapshot(() => ({ cfg, ui }));
if (window.claude?.hot?.ready) window.claude.hot.ready(boot); else boot(window.claude?.hot?.data);
}

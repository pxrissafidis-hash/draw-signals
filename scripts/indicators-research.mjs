// Έρευνα: φέρνουν Χ οι νέοι δείκτες ΠΕΡΑ από όσα ξέρουν ήδη οι αποδόσεις;
// Κίνηση απόδοσης, ανταλλακτήριο/Pinnacle vs υπόλοιπες, διαφορά εταιρειών, κίνητρο, κούραση, ντέρμπι.
// Εκπαίδευση 21/22–23/24, έλεγχος (out-of-sample) 24/25 και μετά.
// Χειροκίνητα: Actions → «Έρευνα νέων δεικτών» → Run workflow (ή `node scripts/indicators-research.mjs`).
import { writeFile } from 'node:fs/promises';
import { LEAGUES } from './update.mjs';
import { seasonsUpTo, fetchAllRows, yearsOf } from './criteria.mjs';
import { fetchOtherComps, teamGames } from './othercomps.mjs';
import { samplesFromSeason, newRatings } from '../public/criteria.js';
import { pxOf, sharpGap, DERBIES } from '../public/indicators.js';

const fetcher = async (url) => {
  const r = await fetch(url, { headers: { 'User-Agent': 'draw-signals-research' }, signal: AbortSignal.timeout(45000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
};
const log = [];
const say = (s) => { console.log(s); log.push(s); };
const pct = (v) => (v == null || !isFinite(v) ? '—' : (v * 100).toFixed(1));

const seasons = seasonsUpTo(new Date());
const warm = seasonsUpTo(new Date(), seasons.length)[0];
const TRAIN = new Set(seasons.slice(0, 3));
const errors = [];
const t0 = Date.now();
const raw = await fetchAllRows([warm, ...seasons], fetcher, errors);
say(`football-data: ${Object.values(raw).reduce((a, x) => a + Object.keys(x).length, 0)} αρχεία σε ${Math.round((Date.now() - t0) / 1000)}s${errors.length ? `, σφάλματα: ${errors.slice(0, 5).join('; ')}` : ''}`);
const known = [...new Set(Object.values(raw).flatMap((x) => Object.values(x).flat()).flatMap((r) => [r.home, r.away]))];
const other = await fetchOtherComps({ years: yearsOf([warm, ...seasons]), known, fetcher });
say(`Ευρώπη/κύπελλα (ESPN, ${Math.round((Date.now() - t0) / 1000)}s): ${other.matches.length} αγώνες ομάδων μας, ${other.mapped} ονόματα αντιστοιχίστηκαν, σφάλματα: ${other.errors.slice(0, 5).join('; ') || 'κανένα'}`);
const byComp = {};
for (const m of other.matches) byComp[m.c] = (byComp[m.c] || 0) + 1;
say(`  ανά διοργάνωση: ${Object.entries(byComp).map(([k, v]) => `${k} ${v}`).join(', ')}`);

const all = [];
for (const L of LEAGUES) {
  const R = newRatings();
  const derbyHits = {};
  for (const s of [warm, ...seasons]) {
    const rows = raw[L.code][s];
    if (!rows) continue;
    const smp = samplesFromSeason(rows, { season: s, ratings: R, code: L.code, games: teamGames(rows, other.matches) });
    if (s === warm) continue;
    smp.forEach((x, i) => {
      const r = rows[i];
      // Αποδόσεις για το ROI: πρώτες (μέσος όρος / καλύτερη), σέντρα (μέσος όρος / καλύτερη)
      const roi = { avg: r.odds?.d ?? null, max: r.odds?.dMax ?? null, cavg: r.closeOdds?.d ?? null, cmax: r.dMaxClose ?? null };
      all.push({ ...x, lg: L.code, roi, sharpPS: sharpGap(r.psOdds, r.odds), sharpBFE: sharpGap(r.bfeOdds, r.odds) });
      if (x.derby) derbyHits[`${r.home}–${r.away}`] = 1;
    });
  }
  say(`${L.code}: ντέρμπι που βρέθηκαν ${Object.keys(derbyHits).length} ζευγάρια (από ${DERBIES[L.code]?.length ?? 0} στη λίστα)`);
}
const cov = (k) => `${k} ${all.filter((x) => x[k] != null).length}`;
say(`Αγώνες: ${all.length} · με τιμή: ${['pxc', 'move', 'sharp', 'sharpPS', 'sharpBFE', 'spread', 'stakes', 'rest', 'derby'].map(cov).join(', ')}`);

// ---------- Μετρήσεις ----------
/** Περίσσεια Χ: πόσο πιο συχνά ήρθε Χ από όσο περίμενε η αγορά (ref). */
function excess(list, ref) {
  const v = list.filter((x) => x[ref] != null);
  if (!v.length) return { n: 0 };
  const x = v.filter((s) => s.draw).length / v.length, e = v.reduce((a, s) => a + s[ref], 0) / v.length;
  return { n: v.length, x, e, ex: x - e, se: Math.sqrt(x * (1 - x) / v.length) };
}
function roi(list, key) {
  const v = list.filter((x) => x.roi[key] > 1);
  if (!v.length) return null;
  return v.reduce((a, s) => a + (s.draw ? s.roi[key] - 1 : -1), 0) / v.length;
}
/** Ευνοϊκή ομάδα vs υπόλοιποι: διαφορά στην περίσσεια Χ (πάνω από την αγορά) με διάστημα 95%. */
function compare(list, fav, ref) {
  const v = list.filter((x) => x[ref] != null && fav(x) != null);
  const A = excess(v.filter((x) => fav(x)), ref), B = excess(v.filter((x) => !fav(x)), ref);
  if (!A.n || !B.n) return null;
  return { A, B, d: A.ex - B.ex, ci: 1.96 * Math.sqrt(A.se ** 2 + B.se ** 2), roiAvg: roi(v.filter(fav), 'avg'), roiMax: roi(v.filter(fav), 'max'), roiC: roi(v.filter(fav), 'cavg'), roiCmax: roi(v.filter(fav), 'cmax') };
}
const qCache = new Map();
const q = (k, p) => {
  const id = `${k}|${p}`;
  if (!qCache.has(id)) { const xs = all.map((x) => x[k]).filter((v) => v != null).sort((a, b) => a - b); qCache.set(id, xs[Math.floor(p * (xs.length - 1))]); }
  return qCache.get(id);
};

const TESTS = [
  // [όνομα, συνάρτηση «ευνοϊκό» (null = χωρίς τιμή), αναφορά αγοράς]
  ['Κίνηση: Χ έπεσε ≥2 μον. (vs σέντρα)', (x) => (x.move == null ? null : x.move >= 0.02), 'pxc'],
  ['Κίνηση: Χ έπεσε ≥2 μον. (vs πρώτες)', (x) => (x.move == null ? null : x.move >= 0.02), 'px'],
  [`Κίνηση: top 20% (≥${pct(q('move', 0.8))} μον., vs σέντρα)`, (x) => (x.move == null ? null : x.move >= q('move', 0.8)), 'pxc'],
  ['Κίνηση: Χ ανέβηκε ≥2 μον. (vs σέντρα)', (x) => (x.move == null ? null : x.move <= -0.02), 'pxc'],
  ['Έξυπνο χρήμα ≥ +1 μον. (BFE ή PS)', (x) => (x.sharp == null ? null : x.sharp >= 0.01), 'px'],
  [`Έξυπνο χρήμα top 20% (≥${pct(q('sharp', 0.8))})`, (x) => (x.sharp == null ? null : x.sharp >= q('sharp', 0.8)), 'px'],
  ['Pinnacle ≥ +1 μον.', (x) => (x.sharpPS == null ? null : x.sharpPS >= 0.01), 'px'],
  ['Betfair Exchange ≥ +1 μον.', (x) => (x.sharpBFE == null ? null : x.sharpBFE >= 0.01), 'px'],
  ['Διαφορά εταιρειών ≥ 8%', (x) => (x.spread == null ? null : x.spread >= 0.08), 'px'],
  [`Διαφορά εταιρειών top 20% (≥${pct(q('spread', 0.8))}%)`, (x) => (x.spread == null ? null : x.spread >= q('spread', 0.8)), 'px'],
  ['Κίνητρο: ≥1 ομάδα χωρίς κίνητρο', (x) => (x.stakes == null ? null : x.stakes >= 1), 'px'],
  ['Κίνητρο: και οι 2 χωρίς κίνητρο', (x) => (x.stakes == null ? null : x.stakes === 2), 'px'],
  ['Κίνητρο: μόνο 1 χωρίς κίνητρο', (x) => (x.stakes == null ? null : x.stakes === 1), 'px'],
  ['Κούραση: ≤3 μέρες ξεκούραση', (x) => (x.rest == null ? null : x.rest <= 3), 'px'],
  ['Κούραση: ≤4 μέρες ξεκούραση', (x) => (x.rest == null ? null : x.rest <= 4), 'px'],
  ['Ντέρμπι', (x) => (x.derby == null ? null : x.derby === 1), 'px'],
];
const results = [];
for (const [name, fav, ref] of TESTS) {
  const row = { name, ref };
  for (const [part, list] of [['all', all], ['train', all.filter((x) => TRAIN.has(x.season))], ['test', all.filter((x) => !TRAIN.has(x.season))]]) {
    const c = compare(list, fav, ref);
    row[part] = c && { n: c.A.n, x: c.A.x, e: c.A.e, d: c.d, ci: c.ci, roiAvg: c.roiAvg, roiMax: c.roiMax, roiC: c.roiC, roiCmax: c.roiCmax };
  }
  results.push(row);
  const f = (c) => (c ? `n=${c.n} Χ ${pct(c.x)}% vs αγορά ${pct(c.e)}% · διαφορά από τους άλλους ${c.d >= 0 ? '+' : ''}${pct(c.d)} (±${pct(c.ci)}) · ROI μέση ${pct(c.roiAvg)}% καλύτερη ${pct(c.roiMax)}% σέντρα ${pct(c.roiC)}% σέντρα-καλύτερη ${pct(c.roiCmax)}%` : '—');
  say(`\n${name} [αναφορά ${ref}]\n  όλα:      ${f(row.all)}\n  εκπαίδ.:  ${f(row.train)}\n  έλεγχος:  ${f(row.test)}`);
}

// Λογιστική παλινδρόμηση: αγορά + δείκτης, εκπαίδευση → έλεγχος, log loss (‰, μικρότερο = καλύτερο)
const logit = (p) => Math.log(p / (1 - p));
function fit(X, y, iters = 25, l2 = 1e-3) {
  const d = X[0].length; let w = new Array(d).fill(0);
  for (let it = 0; it < iters; it++) {
    const g = new Array(d).fill(0), H = Array.from({ length: d }, () => new Array(d).fill(0));
    for (let i = 0; i < X.length; i++) {
      const z = X[i].reduce((s, v, j) => s + v * w[j], 0), p = 1 / (1 + Math.exp(-z));
      for (let j = 0; j < d; j++) { g[j] += (p - y[i]) * X[i][j]; for (let k = 0; k < d; k++) H[j][k] += p * (1 - p) * X[i][j] * X[i][k]; }
    }
    for (let j = 1; j < d; j++) { g[j] += l2 * w[j] * X.length; H[j][j] += l2 * X.length; }
    const A = H.map((r, i) => [...r, g[i]]);
    for (let c = 0; c < d; c++) {
      let p = c; for (let r = c + 1; r < d; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]];
      for (let r = 0; r < d; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= d; k++) A[r][k] -= f * A[c][k]; }
    }
    w = w.map((v, j) => v - A[j][d] / A[j][j]);
  }
  return w;
}
const lr = {};
for (const [k, ref, scale] of [['move', 'pxc', 0.01], ['move', 'px', 0.01], ['sharp', 'px', 0.01], ['spread', 'px', 0.01], ['stakes', 'px', 1], ['rest', 'px', 1], ['derby', 'px', 1]]) {
  const v = all.filter((x) => x[k] != null && x[ref] != null && x[ref] > 0);
  const tr = v.filter((x) => TRAIN.has(x.season)), te = v.filter((x) => !TRAIN.has(x.season));
  if (tr.length < 500 || te.length < 500) { say(`LR ${k}: λίγα δεδομένα (${tr.length}/${te.length})`); continue; }
  const ll = (f) => {
    const w = fit(tr.map(f), tr.map((x) => (x.draw ? 1 : 0)));
    const ps = te.map((x) => 1 / (1 + Math.exp(-f(x).reduce((s, val, j) => s + val * w[j], 0))));
    return { ll: -te.reduce((s, x, i) => s + (x.draw ? Math.log(ps[i]) : Math.log(1 - ps[i])), 0) / te.length, w };
  };
  const base = ll((x) => [1, logit(x[ref])]);
  const plus = ll((x) => [1, logit(x[ref]), Math.min(15, Math.max(-15, x[k] / scale))]);
  lr[`${k}|${ref}`] = { base: base.ll, plus: plus.ll, gain: base.ll - plus.ll, w: plus.w, ntr: tr.length, nte: te.length };
  say(`LR ${k} (αγορά ${ref}): log loss ${(base.ll * 1000).toFixed(2)} → ${(plus.ll * 1000).toFixed(2)}‰ (βελτίωση ${((base.ll - plus.ll) * 1000).toFixed(2)}) · βάρος δείκτη ${plus.w[2].toFixed(3)} · εκπ. ${tr.length} / έλεγχος ${te.length}`);
}

// Ανά πρωτάθλημα στον έλεγχο, για την κίνηση και το έξυπνο χρήμα
for (const L of LEAGUES) {
  const te = all.filter((x) => x.lg === L.code && !TRAIN.has(x.season));
  const m = compare(te, (x) => (x.move == null ? null : x.move >= 0.02), 'pxc');
  const s = compare(te, (x) => (x.sharp == null ? null : x.sharp >= 0.01), 'px');
  say(`${L.code} έλεγχος: κίνηση ≥2 ${m ? `n=${m.A.n} ${pct(m.d)} (±${pct(m.ci)}) ROI σέντρα ${pct(m.roiC)}%` : '—'} · έξυπνο χρήμα ${s ? `n=${s.A.n} ${pct(s.d)} (±${pct(s.ci)}) ROI ${pct(s.roiAvg)}%` : '—'}`);
}
await writeFile('indicators-research.json', JSON.stringify({ date: new Date().toISOString(), seasons, train: [...TRAIN], results, lr, log }, null, 1));

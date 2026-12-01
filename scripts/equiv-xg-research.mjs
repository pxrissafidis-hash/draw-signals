// Έρευνα: σχετίζονται η ισοδυναμία ομάδων (Elo) και το χαμηλό xG (από σουτ) με το Χ, ΠΕΡΑ από όσα ξέρουν ήδη οι αποδόσεις;
// Εκπαίδευση στις σεζόν 21/22–23/24, έλεγχος (out-of-sample) στις 24/25 και μετά.
// Χειροκίνητα: `node scripts/equiv-xg-research.mjs` → τυπώνει αποτελέσματα και γράφει equiv-xg.json.
import { writeFile } from 'node:fs/promises';
import { LEAGUES } from './update.mjs';
import { rowsFromCsv, seasonsUpTo } from './criteria.mjs';
import { samplesFromSeason, newRatings, analyzeCriterion, CRIT_BY_KEY } from '../public/criteria.js';

const BASE = 'https://www.football-data.co.uk';
const fetcher = async (url) => {
  const r = await fetch(url, { headers: { 'User-Agent': 'draw-signals-research' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
};
const seasons = seasonsUpTo(new Date());
const warm = seasonsUpTo(new Date(), seasons.length)[0];
const TRAIN = new Set(seasons.slice(0, 3));
const all = [], log = [];
const say = (s) => { console.log(s); log.push(s); };

for (const L of LEAGUES) {
  const R = newRatings();
  for (const s of [warm, ...seasons]) {
    let rows;
    try { rows = rowsFromCsv(await fetcher(`${BASE}/mmz4281/${s}/${L.code}.csv`)); } catch { continue; }
    if (s !== warm) say(`${L.code} ${s}: ${rows.length} αγώνες, με σουτ ${rows.filter((r) => r.hst != null).length}`);
    const smp = samplesFromSeason(rows, { season: s, ratings: R });
    if (s !== warm) for (const x of smp) all.push({ ...x, lg: L.code });
  }
}
say(`Αγώνες: ${all.length}, με Elo: ${all.filter((x) => x.elo != null).length}, με xG: ${all.filter((x) => x.xg != null).length}`);

// 1) Συσχέτιση Elo με την ισορροπία από αποδόσεις
const pear = (xs, a, b) => {
  const v = xs.filter((x) => x[a] != null && x[b] != null), n = v.length;
  const ma = v.reduce((s, x) => s + x[a], 0) / n, mb = v.reduce((s, x) => s + x[b], 0) / n;
  let c = 0, va = 0, vb = 0;
  for (const x of v) { c += (x[a] - ma) * (x[b] - mb); va += (x[a] - ma) ** 2; vb += (x[b] - mb) ** 2; }
  return c / Math.sqrt(va * vb);
};
say(`Συσχέτιση Elo με Ισορροπία 1–2 (αποδόσεις): ${pear(all, 'elo', 'close').toFixed(2)}`);
say(`Συσχέτιση xG με Under 2.5 (αποδόσεις): ${pear(all, 'xg', 'under').toFixed(2)}`);

// 2) Πεντάδες σε όλους τους αγώνες (όπως η καρτέλα Κριτήρια)
const pct = (v) => (v == null ? '—' : (v * 100).toFixed(1));
for (const k of ['close', 'elo', 'under', 'xg']) {
  const a = analyzeCriterion(all, CRIT_BY_KEY[k], 5);
  say(`${k.padEnd(6)} n=${a.n} lift ${pct(a.lift)} edge ${pct(a.edge)} | ${a.buckets.map((b) => `${pct(b.rate)}(αγορά ${pct(b.exp)})`).join(' / ')}`);
}

// 3) Μέσα σε ίδια πιθανότητα Χ αγοράς: δίνει κάτι παραπάνω το νέο κριτήριο;
function within(list, key, dir) {
  const v = list.filter((x) => x[key] != null && x.px != null).sort((a, b) => a.px - b.px);
  let diff = 0, se2 = 0, W = 0;
  const out = [];
  for (let q = 0; q < 5; q++) {
    const g = v.slice(Math.floor((q * v.length) / 5), Math.floor(((q + 1) * v.length) / 5)).sort((a, b) => dir * (b[key] - a[key]));
    const half = Math.floor(g.length / 2), good = g.slice(0, half), bad = g.slice(half);
    const r = (xs) => xs.filter((x) => x.draw).length / xs.length;
    const d = r(good) - r(bad), se = Math.sqrt(r(good) * (1 - r(good)) / good.length + r(bad) * (1 - r(bad)) / bad.length);
    diff += d * g.length; se2 += (se * g.length) ** 2; W += g.length;
    out.push(`${pct(r(good))} vs ${pct(r(bad))}`);
  }
  return { diff: diff / W, se: Math.sqrt(se2) / W, out };
}
for (const [k, dir, base] of [['close', -1, null], ['elo', -1, null], ['under', 1, null], ['xg', -1, null]]) {
  for (const [name, list] of [['εκπ.', all.filter((x) => TRAIN.has(x.season))], ['έλεγχος', all.filter((x) => !TRAIN.has(x.season))]]) {
    const w = within(list, k, dir);
    say(`Μέσα σε ίδιο P(Χ) αγοράς, ${k} ${name}: ευνοϊκό μισό − μη ευνοϊκό = ${pct(w.diff)} μον. (±${pct(1.96 * w.se)}) | ${w.out.join(' · ')}`);
  }
}

// 4) Λογιστική παλινδρόμηση: εκπαίδευση 3 σεζόν, έλεγχος στις υπόλοιπες. Log loss (μικρότερο = καλύτερο).
const logit = (p) => Math.log(p / (1 - p));
function fit(X, y, iters = 30, l2 = 1e-3) {
  const d = X[0].length; let w = new Array(d).fill(0);
  for (let it = 0; it < iters; it++) {
    const g = new Array(d).fill(0), H = Array.from({ length: d }, () => new Array(d).fill(0));
    for (let i = 0; i < X.length; i++) {
      const z = X[i].reduce((s, v, j) => s + v * w[j], 0), p = 1 / (1 + Math.exp(-z));
      for (let j = 0; j < d; j++) { g[j] += (p - y[i]) * X[i][j]; for (let k = 0; k < d; k++) H[j][k] += p * (1 - p) * X[i][j] * X[i][k]; }
    }
    for (let j = 1; j < d; j++) { g[j] += l2 * w[j] * X.length; H[j][j] += l2 * X.length; }
    // Λύση H·δ = g (Gauss)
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
function evalModels(list, label) {
  const tr = list.filter((x) => TRAIN.has(x.season)), te = list.filter((x) => !TRAIN.has(x.season));
  const feats = {
    'αγορά (μόνο P(Χ))': (x) => [1, logit(x.px)],
    'τωρινά (P(Χ)+ισορροπία+Under)': (x) => [1, logit(x.px), x.close, x.under ?? 0.5],
    '+ Elo': (x) => [1, logit(x.px), x.close, x.under ?? 0.5, x.elo / 100],
    '+ xG': (x) => [1, logit(x.px), x.close, x.under ?? 0.5, x.xg ?? 2.6],
    '+ Elo + xG': (x) => [1, logit(x.px), x.close, x.under ?? 0.5, x.elo / 100, x.xg ?? 2.6],
    'Elo + xG χωρίς αποδόσεις': (x) => [1, x.elo / 100, x.xg ?? 2.6],
  };
  say(`\n${label}: εκπαίδευση ${tr.length}, έλεγχος ${te.length}, Χ στον έλεγχο ${pct(te.filter((x) => x.draw).length / te.length)}%`);
  const res = {};
  for (const [name, f] of Object.entries(feats)) {
    const w = fit(tr.map(f), tr.map((x) => (x.draw ? 1 : 0)));
    const ps = te.map((x) => 1 / (1 + Math.exp(-f(x).reduce((s, v, j) => s + v * w[j], 0))));
    const ll = -te.reduce((s, x, i) => s + (x.draw ? Math.log(ps[i]) : Math.log(1 - ps[i])), 0) / te.length;
    // Τα 20% πιο πιθανά Χ κατά το μοντέλο: πόσο συχνά ήρθε Χ;
    const idx = ps.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]).slice(0, Math.floor(te.length / 5));
    const top = idx.filter(([, i]) => te[i].draw).length / idx.length;
    const top5 = ps.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]).slice(0, Math.floor(te.length / 20));
    const t5 = top5.filter(([, i]) => te[i].draw).length / top5.length;
    res[name] = { ll, top, t5, w };
    say(`  ${name.padEnd(32)} log loss ${(ll * 1000).toFixed(2)}‰ | Χ στο πιο πιθανό 20%: ${pct(top)}% | στο 5%: ${pct(t5)}% | βάρη ${w.map((v) => v.toFixed(2)).join(', ')}`);
  }
  return res;
}
const withElo = all.filter((x) => x.px != null && x.close != null && x.elo != null);
const r1 = evalModels(withElo, 'Όλα τα πρωταθλήματα (με Elo)');
const withXg = withElo.filter((x) => x.xg != null);
const r2 = evalModels(withXg, 'Μόνο αγώνες με xG από σουτ');
for (const L of LEAGUES) {
  const v = withXg.filter((x) => x.lg === L.code && !TRAIN.has(x.season));
  if (v.length < 300) continue;
  const w = within(v, 'xg', -1), e = within(v, 'elo', -1);
  say(`${L.code} έλεγχος n=${v.length}: μέσα σε ίδιο P(Χ), xG ${pct(w.diff)} (±${pct(1.96 * w.se)}) · Elo ${pct(e.diff)} (±${pct(1.96 * e.se)})`);
}
await writeFile('equiv-xg.json', JSON.stringify({ seasons, log, r1, r2 }, null, 1));

// Έρευνα: «μαθαίνει» στις σεζόν 2020/21–2024/25 και δοκιμάζεται σε 2025/26 + 2026/27 (ό,τι έχει παιχτεί).
// Τίποτα από τις σεζόν ελέγχου δεν χρησιμοποιείται για να στηθεί η σειρά προτεραιότητας ή το μοντέλο.
// Χειροκίνητα: `node scripts/train-test-research.mjs` (FD_DIR=φάκελος για τοπικά CSV).
import { readFile } from 'node:fs/promises';
import { LEAGUES } from './update.mjs';
import { rowsFromCsv } from './criteria.mjs';
import { DEFAULT_SETTINGS, evaluateMatch, leagueSettings, classify } from '../public/logic.js';
import { analyzeAll, samplesFromSeason, newRatings, critFromOdds, ratingCrit, teamRating } from '../public/criteria.js';
import { stakesCount } from '../public/indicators.js';
import { priority, allocate } from '../public/stake.js';
import { athensDay } from '../public/paper.js';

const WARM = '1920';
const TRAIN = ['2021', '2122', '2223', '2324', '2425'];
const TEST = ['2526', '2627'];
const ALL_S = [WARM, ...TRAIN, ...TEST];
const MAIN5 = new Set(['SP1', 'I1', 'E0', 'F1', 'G1']);

const fetchText = async (url) => {
  if (process.env.FD_DIR) return readFile(`${process.env.FD_DIR}/${url.split('/').slice(-2).join('_')}`, 'utf8');
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'draw-signals-research' }, signal: AbortSignal.timeout(45000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.text();
    } catch (e) { if (i === 2) throw e; await new Promise((res) => setTimeout(res, 2000)); }
  }
};
const pct = (v, d = 1) => (v == null || !isFinite(v) ? '—' : (v * 100).toFixed(d));
const say = (s) => console.log(s);

// ---------- Λήψη ----------
const raw = {};
const errs = [];
for (const L of LEAGUES) {
  raw[L.code] = {};
  for (const s of ALL_S) {
    try { raw[L.code][s] = rowsFromCsv(await fetchText(`https://www.football-data.co.uk/mmz4281/${s}/${L.code}.csv`)); }
    catch (e) { errs.push(`${L.code} ${s}: ${e.message || e}`); }
  }
}
say(`Λήψη: ${Object.values(raw).reduce((a, x) => a + Object.keys(x).length, 0)} αρχεία${errs.length ? ` · σφάλματα: ${errs.join('; ')}` : ''}`);

// Μέσο ποσοστό Χ ανά πρωτάθλημα ΜΟΝΟ από τις σεζόν εκπαίδευσης (για τη βαθμονόμηση «συχνό/σπάνιο Χ»)
const drawBase = {};
for (const L of LEAGUES) {
  const rows = TRAIN.flatMap((s) => raw[L.code][s] || []);
  drawBase[L.code] = rows.length ? rows.filter((r) => r.hg === r.ag).length / rows.length : L.drawBase;
}
say(`Μέσο Χ (εκπαίδευση): ${LEAGUES.map((L) => `${L.code} ${pct(drawBase[L.code])}%`).join(', ')}`);

// ---------- Δείγματα ----------
const samples = { train: [], test: [] }; // για τον πίνακα κριτηρίων (όπως το criteria.json)
const matches = []; // κάθε αγώνας με σήμα, κριτήρια όπως στο app, αποδόσεις και αποτέλεσμα
for (const L of LEAGUES) {
  const R = newRatings();
  let prevRows = null;
  for (const s of ALL_S) {
    const rows = raw[L.code][s];
    if (!rows) { prevRows = null; continue; }
    const base = drawBase[L.code];
    const smp = samplesFromSeason(rows, { season: s, ratings: R, code: L.code });
    const part = TRAIN.includes(s) ? 'train' : TEST.includes(s) ? 'test' : null;
    if (part) samples[part].push(...smp);
    // Περσινό προφίλ Χ ομάδων, όπως το data.json → league.prior
    let prior = null;
    if (prevRows) {
      const teams = {};
      for (const r of prevRows) for (const t of [r.home, r.away]) { const x = (teams[t] ||= [0, 0]); x[0]++; if (r.hg === r.ag) x[1]++; }
      prior = { base, teams };
    } else prior = { base, teams: {} };
    const settings = leagueSettings(DEFAULT_SETTINGS, base);
    if (part) {
      const seen = [];
      rows.forEach((r, i) => {
        const o = r.odds || {};
        if (o.d > 1 && o.h > 1 && o.a > 1) {
          const ev = evaluateMatch({ home: r.home, away: r.away, odds: o }, seen, settings, prior);
          const c = critFromOdds(o);
          const p = ev.crit.propensity;
          if (p?.home?.known && p?.away?.known) {
            c.team = (p.home.rate + p.away.rate) / 2;
            c.since = ((p.home.since ?? p.home.played) + (p.away.since ?? p.away.played)) / 2;
          }
          c.stakes = stakesCount(L.code, seen, r.home, r.away);
          const x = smp[i];
          matches.push({
            part, season: s, lg: L.code, home: r.home, away: r.away, kickoff: r.kickoff,
            day: r.kickoff ? athensDay(r.kickoff) : null,
            signal: ev.signal, sigNoEv: classify({ ...ev.crit, ev: { level: 'pass' } }), crit: c, px: c.px, elo: x.elo, xg: x.xg,
            draw: r.hg === r.ag,
            odds: { avg: o.d, max: o.dMax ?? null, cavg: r.closeOdds?.d ?? null, cmax: r.dMaxClose ?? null },
          });
        }
        seen.push(r);
      });
    }
    prevRows = rows;
  }
}
const isSig = (m) => m.signal === 'STRONG' || m.signal === 'FULL';
const isSigNoEv = (m) => m.sigNoEv === 'STRONG' || m.sigNoEv === 'FULL';
for (const s of [...TRAIN, ...TEST]) {
  const v = matches.filter((m) => m.season === s && m.odds.max > 1);
  const gap = v.reduce((a, m) => a + m.odds.max / m.odds.avg - 1, 0) / (v.length || 1);
  say(`Σεζόν ${s}: αγώνες ${v.length} · καλύτερη/μέση απόδοση Χ +${pct(gap)}% · STRONG/FULL ${matches.filter((m) => m.season === s && isSig(m)).length} · χωρίς το EV ${matches.filter((m) => m.season === s && isSigNoEv(m)).length}`);
}
say(`Αγώνες με αποδόσεις: εκπαίδευση ${matches.filter((m) => m.part === 'train').length}, έλεγχος ${matches.filter((m) => m.part === 'test').length} (2025/26 ${matches.filter((m) => m.season === '2526').length}, 2026/27 ${matches.filter((m) => m.season === '2627').length})`);
const last = matches.filter((m) => m.season === '2627' && m.kickoff).map((m) => m.kickoff).sort().pop();
say(`Τελευταίος αγώνας 2026/27 στα δεδομένα: ${last?.slice(0, 10)}`);

// ---------- «Μάθηση»: πίνακας κριτηρίων ΜΟΝΟ από την εκπαίδευση ----------
const tableTrain = analyzeAll(samples.train).crit;
const tableTest = analyzeAll(samples.test).crit; // μόνο για σύγκριση: ίδια κριτήρια ξεχωρίζουν και στον έλεγχο;
say('\n=== Πόσο ξεχωρίζει κάθε κριτήριο (Χ% καλύτερη ζώνη − χειρότερη), εκπαίδευση → έλεγχος ===');
for (const c of tableTrain) {
  const t = tableTest.find((x) => x.key === c.key);
  say(`  ${c.key.padEnd(7)} εκπ. ${pct(c.lift)} μον. (καλύτερη ζώνη ${pct(c.buckets[0]?.rate)}% vs αγορά ${pct(c.buckets[0]?.exp)}%) → έλεγχος ${pct(t?.lift)} μον. (${pct(t?.buckets[0]?.rate)}% vs ${pct(t?.buckets[0]?.exp)}%)`);
}
for (const m of matches) m.score = priority(m.crit, tableTrain).score;

// ---------- Μετρήσεις ----------
function stats(list) {
  const n = list.length;
  if (!n) return { n: 0 };
  const d = list.filter((m) => m.draw).length, x = d / n;
  const e = list.reduce((a, m) => a + (m.px ?? 0), 0) / n;
  const out = { n, d, x, e, ex: x - e, ci: 1.96 * Math.sqrt(x * (1 - x) / n) };
  for (const k of ['avg', 'max', 'cavg', 'cmax']) {
    const v = list.filter((m) => m.odds[k] > 1);
    if (v.length < n * 0.9) { out[k] = null; continue; }
    const pr = v.map((m) => (m.draw ? m.odds[k] - 1 : -1));
    const mu = pr.reduce((a, b) => a + b, 0) / v.length;
    const sd = Math.sqrt(pr.reduce((a, b) => a + (b - mu) ** 2, 0) / Math.max(1, v.length - 1));
    out[k] = { roi: mu, ci: 1.96 * sd / Math.sqrt(v.length), n: v.length, odds: v.reduce((a, m) => a + m.odds[k], 0) / v.length };
  }
  return out;
}
const fmtS = (s) => (!s.n ? 'κανένας' : `n=${s.n} · Χ ${pct(s.x)}% (±${pct(s.ci)}) vs αγορά ${pct(s.e)}% → ${s.ex >= 0 ? '+' : ''}${pct(s.ex)} · ROI μέση ${s.avg ? `${pct(s.avg.roi)}% ±${pct(s.avg.ci)} (απόδ. ${s.avg.odds.toFixed(2)})` : '—'} · καλύτερη ${s.max ? `${pct(s.max.roi)}% ±${pct(s.max.ci)} (απόδ. ${s.max.odds.toFixed(2)})` : '—'} · σέντρα μέση ${s.cavg ? `${pct(s.cavg.roi)}%` : '—'} · σέντρα καλύτερη ${s.cmax ? `${pct(s.cmax.roi)}%` : '—'}`);

const groups = [
  ['Όλοι οι αγώνες', () => true],
  ['STRONG/FULL', isSig],
  ['STRONG/FULL, 5 κύρια πρωταθλήματα', (m) => isSig(m) && MAIN5.has(m.lg)],
  ['Σήμα χωρίς το κριτήριο EV', isSigNoEv],
];
for (const [part, label] of [['train', 'ΕΚΠΑΙΔΕΥΣΗ 2020/21–2024/25 (μέσα στο δείγμα)'], ['test', 'ΕΛΕΓΧΟΣ 2025/26 + 2026/27']]) {
  say(`\n=== ${label} ===`);
  for (const [g, f] of groups) say(`  ${g}: ${fmtS(stats(matches.filter((m) => m.part === part && f(m))))}`);
}
for (const s of TEST) say(`  μόνο ${s} STRONG/FULL: ${fmtS(stats(matches.filter((m) => m.season === s && isSig(m))))}`);

// Σκορ κατάταξης (μάθηση στην εκπαίδευση) → ζώνες στον έλεγχο: ανεβαίνει το Χ όσο ανεβαίνει το σκορ, πέρα από την αγορά;
say('\n=== Έλεγχος: σήματα χωρίς EV ανά ζώνη σκορ (5 ίσες ομάδες, από το υψηλότερο) ===');
{
  const sig = matches.filter((m) => m.part === 'test' && isSigNoEv(m) && m.score != null).sort((a, b) => b.score - a.score);
  for (let q = 0; q < 5; q++) {
    const g = sig.slice(Math.floor((q * sig.length) / 5), Math.floor(((q + 1) * sig.length) / 5));
    say(`  ζώνη ${q + 1} (σκορ ${pct(g[g.length - 1]?.score)}–${pct(g[0]?.score)}): ${fmtS(stats(g))}`);
  }
}

// ---------- Top-3 ανά Σαββατοκύριακο ----------
const WD_BACK = { 5: 0, 6: 1, 0: 2, 1: 3 };
function weekendKey(m) {
  if (!m.day || WD_BACK[m.day.wd] == null) return null;
  const [y, mo, d] = m.day.key.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d - WD_BACK[m.day.wd])).toISOString().slice(0, 10);
}
function topN(list, n, by) {
  const wk = {};
  for (const m of list) { const k = weekendKey(m); if (k) (wk[k] ||= []).push(m); }
  return Object.entries(wk).sort(([a], [b]) => a.localeCompare(b)).map(([week, ms]) => ({ week, picks: [...ms].sort(by).slice(0, n) }));
}
const byScore = (a, b) => Math.round(((b.score ?? 0) - (a.score ?? 0)) * 1000) || (b.odds.avg || 0) - (a.odds.avg || 0);
const byPx = (a, b) => (b.px ?? 0) - (a.px ?? 0);
function portfolio(weeks, key, budget = 50) {
  let staked = 0, ret = 0, up = 0, streak = 0, worst = 0, run = 0, cum = 0, low = 0;
  const per = [];
  for (const w of weeks) {
    const ps = w.picks.filter((m) => m.odds[key] > 1);
    if (!ps.length) continue;
    const st = allocate(ps.map((m) => ({ odds: m.odds[key] })), budget, 'return');
    const r = ps.reduce((a, m, i) => a + (m.draw ? st[i] * m.odds[key] : 0), 0);
    const net = r - budget;
    staked += budget; ret += r; cum += net; low = Math.min(low, cum);
    per.push(net);
    if (net > 0) { up++; run = 0; } else { run++; worst = Math.max(worst, run); }
  }
  const mu = per.reduce((a, b) => a + b, 0) / (per.length || 1);
  const sd = Math.sqrt(per.reduce((a, b) => a + (b - mu) ** 2, 0) / Math.max(1, per.length - 1));
  return { weeks: per.length, staked, net: ret - staked, roi: staked ? (ret - staked) / staked : null, ci: per.length ? 1.96 * sd * Math.sqrt(per.length) : null, up, worst, low };
}
const fmtP = (p) => `${p.weeks} Σ/Κ · ποντάρισμα ${p.staked}€ · καθαρό ${p.net >= 0 ? '+' : ''}${p.net.toFixed(0)}€ (±${p.ci.toFixed(0)}€) · ROI ${pct(p.roi)}% · Σ/Κ με κέρδος ${p.up}/${p.weeks} · μεγαλύτερο σερί χωρίς κέρδος ${p.worst} · χειρότερο σημείο ${p.low.toFixed(0)}€`;

for (const part of ['train', 'test']) {
  say(`\n=== Top ανά Σαββατοκύριακο (${part === 'train' ? 'εκπαίδευση' : 'ΕΛΕΓΧΟΣ'}) ===`);
  const pool = matches.filter((m) => m.part === part);
  const variants = [
    ['Top-3 STRONG/FULL με τη σειρά του app (σκορ)', pool.filter(isSig), 3, byScore],
    ['Top-2 STRONG/FULL με τη σειρά του app', pool.filter(isSig), 2, byScore],
    ['Top-1 STRONG/FULL με τη σειρά του app', pool.filter(isSig), 1, byScore],
    ['Top-3 STRONG/FULL με μόνο την πιθανότητα Χ αγοράς', pool.filter(isSig), 3, byPx],
    ['Top-3 όλων των αγώνων με την πιθανότητα Χ αγοράς (χωρίς σήμα)', pool, 3, byPx],
    ['Top-3 σήματα ΧΩΡΙΣ το EV, σειρά app', pool.filter(isSigNoEv), 3, byScore],
    ['Top-2 σήματα ΧΩΡΙΣ το EV, σειρά app', pool.filter(isSigNoEv), 2, byScore],
    ['Top-3 σήματα ΧΩΡΙΣ το EV, 5 κύρια, σειρά app', pool.filter((m) => isSigNoEv(m) && MAIN5.has(m.lg)), 3, byScore],
    ['Top-3 STRONG/FULL, 5 κύρια πρωταθλήματα, σειρά app', pool.filter((m) => isSig(m) && MAIN5.has(m.lg)), 3, byScore],
  ];
  for (const [name, list, n, by] of variants) {
    const w = topN(list, n, by);
    const picks = w.flatMap((x) => x.picks);
    say(`  ${name}\n    στοιχήματα: ${fmtS(stats(picks))}\n    50€/Σ/Κ μέση απόδοση:     ${fmtP(portfolio(w, 'avg'))}\n    50€/Σ/Κ καλύτερη απόδοση: ${fmtP(portfolio(w, 'max'))}`);
    if (part === 'test' && n === 3 && by === byScore && list === pool.filter(isSig)) {} // (σύγκριση ανά σεζόν πιο κάτω)
  }
  if (part === 'test') {
    for (const s of TEST) {
      const w = topN(pool.filter((m) => isSig(m) && m.season === s), 3, byScore);
      say(`  Top-3 app μόνο ${s}: ${fmtS(stats(w.flatMap((x) => x.picks)))}\n    καλύτερη απόδοση: ${fmtP(portfolio(w, 'max'))}`);
      const w2 = topN(pool.filter((m) => isSigNoEv(m) && m.season === s), 3, byScore);
      say(`  Top-3 χωρίς EV μόνο ${s}: ${fmtS(stats(w2.flatMap((x) => x.picks)))}\n    καλύτερη απόδοση: ${fmtP(portfolio(w2, 'max'))}`);
    }
  }
}

// ---------- Μοντέλο που «μαθαίνει» (λογιστική παλινδρόμηση) ----------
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
{
  const ok = (m) => m.px > 0 && m.crit.close != null && m.crit.under != null;
  const tr = matches.filter((m) => m.part === 'train' && ok(m)), te = matches.filter((m) => m.part === 'test' && ok(m));
  const mean = (k) => { const v = tr.map(k).filter((x) => x != null && isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
  const mTeam = mean((m) => m.crit.team), mSince = mean((m) => m.crit.since), mElo = mean((m) => m.elo), mXg = mean((m) => m.xg);
  const fill = (v, mu) => (v == null || !isFinite(v) ? mu : v);
  const FEATS = {
    'μόνο αγορά': (m) => [1, logit(m.px)],
    'αγορά + όλα τα κριτήρια': (m) => [1, logit(m.px), m.crit.close * 10, (m.crit.under - 0.5) * 10, (fill(m.crit.team, mTeam) - mTeam) * 10, (fill(m.crit.since, mSince) - mSince) / 5, (fill(m.elo, mElo) - mElo) / 100, (fill(m.xg, mXg) - mXg), m.crit.stakes === 1 ? 1 : 0],
  };
  say('\n=== Μοντέλο που μαθαίνει στην εκπαίδευση (λογιστική παλινδρόμηση) → έλεγχος ===');
  const preds = {};
  for (const [name, f] of Object.entries(FEATS)) {
    const w = fit(tr.map(f), tr.map((m) => (m.draw ? 1 : 0)));
    const ps = te.map((m) => 1 / (1 + Math.exp(-f(m).reduce((s, v, j) => s + v * w[j], 0))));
    preds[name] = ps;
    const ll = -te.reduce((s, m, i) => s + (m.draw ? Math.log(ps[i]) : Math.log(1 - ps[i])), 0) / te.length;
    say(`  ${name}: log loss ελέγχου ${(ll * 1000).toFixed(2)}‰ · βάρη ${w.map((v) => v.toFixed(3)).join(', ')}`);
  }
  // Πόσο πιο πιθανό βλέπει το μοντέλο το Χ από την αγορά → top-3 ανά Σ/Κ με τη μεγαλύτερη πιθανότητα του μοντέλου
  te.forEach((m, i) => { m.pModel = preds['αγορά + όλα τα κριτήρια'][i]; });
  const w = topN(te, 3, (a, b) => b.pModel - a.pModel);
  const picks = w.flatMap((x) => x.picks);
  say(`  Top-3 ανά Σ/Κ με την πιθανότητα του μοντέλου: ${fmtS(stats(picks))} · μοντέλο περίμενε ${pct(picks.reduce((a, m) => a + m.pModel, 0) / picks.length)}%\n    καλύτερη απόδοση: ${fmtP(portfolio(w, 'max'))}`);
  const val = te.filter((m) => m.odds.max > 1 && m.pModel * m.odds.max - 1 >= 0.03);
  say(`  Όπου το μοντέλο βλέπει αξία ≥3% στην καλύτερη απόδοση: ${fmtS(stats(val))}`);
}
say('\nΤΕΛΟΣ');

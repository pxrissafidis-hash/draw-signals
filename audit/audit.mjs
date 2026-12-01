// Ανεξάρτητος έλεγχος του μοντέλου ισοπαλιών σε σεζόν που δεν χρησιμοποιήθηκαν για να χτιστεί.
// Το μοντέλο είναι «παγωμένο»: γίνεται import το public/logic.js όπως είναι, χωρίς αλλαγές.
// Χρήση: node audit/audit.mjs [φάκελος δεδομένων]  → γράφει audit/results.json και audit/report.md
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SETTINGS, evaluateMatch, leagueSettings, noVig1x2, noVigUnder } from '../public/logic.js';
import { parseCsv, ukToIso, pickOdds, LEAGUES } from '../scripts/update.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.argv[2] || path.join(HERE, 'data');
const UNSEEN = ['1516', '1617', '1718', '1819', '1920', '2021'];
const CURRENT = '2627';
const HISTORY = ['1011', '1112', '1213', '1314', '1415'];
const CODES = LEAGUES.map((l) => l.code);
const ORIGINAL = ['E0', 'SP1', 'I1', 'F1', 'G1'];
const B = 2000; // επαναλήψεις bootstrap

// ---------- βοηθητικά στατιστικά ----------
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const quant = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * s.length)))]; };
function wilson(k, n) {
  if (!n) return [null, null];
  const z = 1.96, p = k / n, d = 1 + z * z / n;
  const c = (p + z * z / (2 * n)) / d, h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [c - h, c + h];
}
function bootMean(vals) {
  if (vals.length < 2) return [null, null];
  const n = vals.length, out = [];
  for (let b = 0; b < B; b++) { let s = 0; for (let i = 0; i < n; i++) s += vals[(rnd() * n) | 0]; out.push(s / n); }
  return [quant(out, 0.025), quant(out, 0.975)];
}
const profit = (m, odds) => (m.draw ? odds - 1 : -1);

/** ROI με 1 μονάδα σε κάθε Χ, στη στήλη αποδόσεων oddsKey. */
function roiStats(list, oddsKey = 'oD') {
  const l = list.filter((m) => m[oddsKey] > 1);
  const wins = l.filter((m) => m.draw).length;
  const pr = l.map((m) => profit(m, m[oddsKey]));
  return {
    n: l.length, wins, hit: l.length ? wins / l.length : null, hitCI: wilson(wins, l.length),
    roi: l.length ? mean(pr) : null, roiCI: bootMean(pr),
    avgOdds: l.length ? mean(l.map((m) => m[oddsKey])) : null,
  };
}

/** Σύγκριση με αγώνες ίδιου πρωταθλήματος και ίδιας P(Χ) αγοράς (ανά 1 μονάδα), που ΔΕΝ επιλέχθηκαν. */
const stratum = (m) => `${m.league}|${Math.floor(m.px * 100)}`;
function matchedComparison(bets, pool, oddsKey = 'oD') {
  const b = bets.filter((m) => m[oddsKey] > 1);
  const chosen = new Set(b);
  const ctrl = new Map();
  for (const m of pool) if (!chosen.has(m) && m[oddsKey] > 1) { const k = stratum(m); if (!ctrl.has(k)) ctrl.set(k, []); ctrl.get(k).push(profit(m, m[oddsKey])); }
  const usable = b.filter((m) => ctrl.get(stratum(m))?.length);
  if (!usable.length) return { n: 0 };
  const est = (bs, cmap) => {
    const roiB = mean(bs.map((m) => profit(m, m[oddsKey])));
    const roiC = mean(bs.map((m) => cmap.get(stratum(m)).mean));
    return { roiB, roiC, diff: roiB - roiC };
  };
  const cm = new Map([...ctrl].map(([k, v]) => [k, { mean: mean(v) }]));
  const point = est(usable, cm);
  const diffs = [], ctrls = [];
  const keys = [...new Set(usable.map(stratum))];
  for (let it = 0; it < B; it++) {
    const bs = []; for (let i = 0; i < usable.length; i++) bs.push(usable[(rnd() * usable.length) | 0]);
    const cmb = new Map();
    for (const k of keys) { const v = ctrl.get(k); let s = 0; for (let i = 0; i < v.length; i++) s += v[(rnd() * v.length) | 0]; cmb.set(k, { mean: s / v.length }); }
    const r = est(bs, cmb); diffs.push(r.diff); ctrls.push(r.roiC);
  }
  const ctrlN = keys.reduce((a, k) => a + ctrl.get(k).length, 0);
  return { n: usable.length, controls: ctrlN, roiModel: point.roiB, roiMatched: point.roiC, roiMatchedCI: [quant(ctrls, 0.025), quant(ctrls, 0.975)], diff: point.diff, diffCI: [quant(diffs, 0.025), quant(diffs, 0.975)] };
}

// ---------- λογιστική παλινδρόμηση (IRLS) ----------
function logistic(X, y) {
  const p = X[0].length; let beta = new Array(p).fill(0);
  let H;
  for (let it = 0; it < 50; it++) {
    const g = new Array(p).fill(0); H = Array.from({ length: p }, () => new Array(p).fill(0));
    for (let i = 0; i < X.length; i++) {
      const eta = X[i].reduce((a, x, j) => a + x * beta[j], 0), mu = 1 / (1 + Math.exp(-eta)), w = mu * (1 - mu);
      for (let j = 0; j < p; j++) { g[j] += (y[i] - mu) * X[i][j]; for (let k = 0; k < p; k++) H[j][k] += w * X[i][j] * X[i][k]; }
    }
    const step = solve(H, g); beta = beta.map((b, j) => b + step[j]);
    if (Math.max(...step.map(Math.abs)) < 1e-9) break;
  }
  const inv = invert(H);
  let ll = 0; for (let i = 0; i < X.length; i++) { const eta = X[i].reduce((a, x, j) => a + x * beta[j], 0); const mu = 1 / (1 + Math.exp(-eta)); ll += y[i] ? Math.log(mu) : Math.log(1 - mu); }
  return { beta, se: beta.map((_, j) => Math.sqrt(inv[j][j])), ll };
}
function solve(A, b) { const M = A.map((r, i) => [...r, b[i]]); const n = b.length; for (let i = 0; i < n; i++) { let mx = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[mx][i])) mx = r; [M[i], M[mx]] = [M[mx], M[i]]; for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c]; } } return M.map((r, i) => r[n] / r[i]); }
function invert(A) { const n = A.length; return A.map((_, j) => solve(A, A.map((__, i) => (i === j ? 1 : 0)))).reduce((acc, col, j) => { col.forEach((v, i) => { acc[i][j] = v; }); return acc; }, Array.from({ length: n }, () => new Array(n).fill(0))); }
const logit = (p) => Math.log(p / (1 - p));
// p-value από χ² 1 βαθμού ελευθερίας
const chi1p = (x) => { const z = Math.sqrt(Math.max(0, x)); return 2 * (1 - normCdf(z)); };
function normCdf(z) { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const d = 0.3989423 * Math.exp(-z * z / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; }

function addedInfo(list, extraName, extraFn, pxKey = 'px') {
  const l = list.filter((m) => m[pxKey] > 0 && m[pxKey] < 1);
  const y = l.map((m) => (m.draw ? 1 : 0));
  const base = logistic(l.map((m) => [1, logit(m[pxKey])]), y);
  const full = logistic(l.map((m) => [1, logit(m[pxKey]), extraFn(m)]), y);
  const lr = 2 * (full.ll - base.ll);
  const c = full.beta[2], se = full.se[2];
  return { n: l.length, extra: extraName, pxKey, slopeMarket: full.beta[1], coef: c, coefCI: [c - 1.96 * se, c + 1.96 * se], oddsRatio: Math.exp(c), lr, p: chi1p(lr) };
}

// ---------- φόρτωση ----------
async function loadSeason(s, code) {
  try { return parseCsv(await readFile(path.join(DATA, s, `${code}.csv`), 'latin1')); } catch { return null; }
}
const fnum = (v) => { const n = parseFloat(v); return isFinite(n) && n > 1 ? n : null; };
/** Οι παλιές σεζόν έχουν στήλες Betbrain (BbAv*, BbMx*): μετονομασία στα ονόματα που διαβάζει το app. */
function normalize(r) {
  const o = { ...r };
  const map = { BbAvH: 'AvgH', BbAvD: 'AvgD', BbAvA: 'AvgA', 'BbAv>2.5': 'Avg>2.5', 'BbAv<2.5': 'Avg<2.5', BbMxD: 'MaxD' };
  for (const [a, b] of Object.entries(map)) if (!fnum(o[b]) && fnum(o[a])) o[b] = o[a];
  return o;
}
const hasScore = (r) => /^\d+$/.test(r.FTHG ?? '') && /^\d+$/.test(r.FTAG ?? '');

const drawRateOf = (rows) => { const l = rows.filter(hasScore); return l.length ? { n: l.length, rate: l.filter((r) => r.FTHG === r.FTAG).length / l.length } : null; };

async function main() {
  const logicHash = createHash('sha256').update(await readFile(path.join(HERE, '../public/logic.js'))).digest('hex').slice(0, 16);
  const all = [...HISTORY, ...UNSEEN, CURRENT];
  const raw = {}; const missing = [];
  for (const s of all) for (const c of CODES) { const rows = await loadSeason(s, c); if (rows) raw[`${s}|${c}`] = rows; else missing.push(`${s}/${c}`); }

  // walk-forward drawBase: 5 σεζόν πριν. Για 2627 = οι σημερινές τιμές (αυτές είναι 2122–2526).
  const seasonsAll = [...HISTORY, ...UNSEEN];
  const drawBaseWF = (s, c) => {
    if (s === CURRENT) return LEAGUES.find((l) => l.code === c).drawBase;
    const i = seasonsAll.indexOf(s); const prev = seasonsAll.slice(Math.max(0, i - 5), i);
    let n = 0, d = 0; for (const p of prev) { const r = drawRateOf(raw[`${p}|${c}`] || []); if (r) { n += r.n; d += r.rate * r.n; } }
    return n ? d / n : null;
  };

  const matches = []; const leagueDraw = {};
  for (const variant of ['wf', 'today']) {
    for (const s of [...UNSEEN, CURRENT]) for (const c of CODES) {
      const rows = raw[`${s}|${c}`]; if (!rows) continue;
      if (variant === 'wf') leagueDraw[`${s}|${c}`] = drawRateOf(rows);
      const base = variant === 'wf' ? drawBaseWF(s, c) : LEAGUES.find((l) => l.code === c).drawBase;
      const settings = leagueSettings(DEFAULT_SETTINGS, base);
      const list = rows.filter((r) => hasScore(r) && r.HomeTeam && r.AwayTeam && r.Date).map((r) => {
        const k = ukToIso(r.Date, r.Time); return { r: normalize(r), iso: k?.iso, day: k?.iso?.slice(0, 10) };
      }).filter((x) => x.iso).sort((a, b) => a.iso.localeCompare(b.iso));
      const results = list.map((x) => ({ kickoff: x.iso, day: x.day, home: x.r.HomeTeam, away: x.r.AwayTeam, hg: +x.r.FTHG, ag: +x.r.FTAG }));
      for (let i = 0; i < list.length; i++) {
        const { r, iso, day } = list[i];
        const odds = pickOdds(r);
        // Μόνο ό,τι ήταν γνωστό πριν τη σέντρα: αγώνες της σεζόν από ΠΡΟΗΓΟΥΜΕΝΕΣ μέρες
        const prior = results.filter((x) => x.day < day);
        const ev = evaluateMatch({ home: r.HomeTeam, away: r.AwayTeam, odds }, prior, settings);
        const m = ev.noVig; if (!m) continue;
        const u = ev.underNoVig;
        const ph = ev.crit.propensity.home, pa = ev.crit.propensity.away;
        const close = noVig1x2(fnum(r.PSCH), fnum(r.PSCD), fnum(r.PSCA)) ?? noVig1x2(fnum(r.AvgCH), fnum(r.AvgCD), fnum(r.AvgCA));
        matches.push({
          variant, season: s, league: c, date: day, home: r.HomeTeam, away: r.AwayTeam,
          draw: r.FTHG === r.FTAG, signal: ev.signal, near: ev.near,
          lv: Object.fromEntries(Object.entries(ev.crit).map(([k, v]) => [k, v.level])),
          px: m.px, p1: m.p1, p2: m.p2, under: u?.under ?? null,
          oD: odds.d, oMax: odds.dMax ?? null, oPS: fnum(r.PSD), oCloseAvg: fnum(r.AvgCD), oCloseMax: fnum(r.MaxCD), oClosePS: fnum(r.PSCD),
          pxClose: close?.px ?? null, src: odds.src1x2,
          teamRate: ph.known && pa.known ? (ph.rate + pa.rate) / 2 : null,
          ev: ev.crit.ev.value, drawBase: base,
          _crit: ev.crit,
        });
      }
    }
  }
  const W = matches.filter((m) => m.variant === 'wf');
  const U = W.filter((m) => UNSEEN.includes(m.season));
  const C = W.filter((m) => m.season === CURRENT);
  const isBet = (m) => m.signal === 'FULL' || m.signal === 'STRONG';
  const R = { generatedAt: new Date().toISOString(), logicSha256: logicHash, dataFolder: DATA, missingFiles: missing, seasonsUnseen: UNSEEN };

  // Πρωταθλήματα: ποσοστό Χ στις αθέατες σεζόν (μεροληψία επιλογής)
  R.leagueDrawRates = CODES.map((c) => {
    let n = 0, d = 0; for (const s of UNSEEN) { const x = leagueDraw[`${s}|${c}`]; if (x) { n += x.n; d += x.rate * x.n; } }
    return { code: c, n, rate: n ? d / n : null, ci: wilson(Math.round(d), n), drawBaseToday: LEAGUES.find((l) => l.code === c).drawBase };
  });
  R.coverage = { matches: U.length, withMax: U.filter((m) => m.oMax).length, withUnder: U.filter((m) => m.under != null).length, withClose: U.filter((m) => m.oCloseAvg).length, evUnknown: U.filter((m) => m.lv.ev === 'unknown').length, propUnknown: U.filter((m) => m.lv.propensity === 'unknown').length };

  const block = (list) => {
    const bets = list.filter(isBet);
    return {
      matches: list.length, bets: bets.length, full: bets.filter((m) => m.signal === 'FULL').length,
      model: { avg: roiStats(bets, 'oD'), max: roiStats(bets, 'oMax'), pinnacle: roiStats(bets, 'oPS'), closePS: roiStats(bets, 'oClosePS'), closeAvg: roiStats(bets, 'oCloseAvg'), closeMax: roiStats(bets, 'oCloseMax') },
      allDraws: { avg: roiStats(list, 'oD'), max: roiStats(list, 'oMax'), pinnacle: roiStats(list, 'oPS'), closePS: roiStats(list, 'oClosePS'), closeAvg: roiStats(list, 'oCloseAvg') },
      matched: { avg: matchedComparison(bets, list, 'oD'), max: matchedComparison(bets, list, 'oMax'), pinnacle: matchedComparison(bets, list, 'oPS'), closePS: matchedComparison(bets, list, 'oClosePS') },
      marketExpectedHit: bets.length ? mean(bets.map((m) => m.px)) : null,
    };
  };
  // a, b
  R.unseen = block(U);
  R.unseenNo2021 = block(U.filter((m) => m.season !== '2021'));
  R.fullOnly = { model: roiStats(U.filter((m) => m.signal === 'FULL'), 'oD'), modelMax: roiStats(U.filter((m) => m.signal === 'FULL'), 'oMax'), matched: matchedComparison(U.filter((m) => m.signal === 'FULL'), U, 'oD') };
  R.strongOnly = { model: roiStats(U.filter((m) => m.signal === 'STRONG'), 'oD'), modelMax: roiStats(U.filter((m) => m.signal === 'STRONG'), 'oMax'), matched: matchedComparison(U.filter((m) => m.signal === 'STRONG'), U, 'oD') };
  R.nearOnly = { model: roiStats(U.filter((m) => m.near), 'oD'), matched: matchedComparison(U.filter((m) => m.near), U, 'oD') };
  R.originalLeagues = block(U.filter((m) => ORIGINAL.includes(m.league)));
  R.newLeagues = block(U.filter((m) => !ORIGINAL.includes(m.league)));
  R.drawBaseToday = block(matches.filter((m) => m.variant === 'today' && UNSEEN.includes(m.season)));
  R.current = block(C);
  // CLV: πόσο άλλαξε η απόδοση από την Παρασκευή στο κλείσιμο (μόνο 2019/20–2020/21)
  {
    // CLV = Pinnacle Παρασκευής / Pinnacle κλεισίματος − 1 (όλες οι αθέατες σεζόν)
    const l = U.filter(isBet).filter((m) => m.oClosePS && m.oPS);
    const all = U.filter((m) => m.oClosePS && m.oPS);
    const clv = (x) => x.map((m) => m.oPS / m.oClosePS - 1);
    R.clv = { bets: l.length, betsMean: l.length ? mean(clv(l)) : null, betsCI: bootMean(clv(l)), betsBeatClose: l.length ? l.filter((m) => m.oPS > m.oClosePS).length / l.length : null, all: all.length, allMean: all.length ? mean(clv(all)) : null, allCI: bootMean(clv(all)), allBeatClose: all.length ? all.filter((m) => m.oPS > m.oClosePS).length / all.length : null };
  }

  // c) βαθμονόμηση
  const calib = (list, key) => {
    const bins = {};
    for (const m of list) { if (!(m[key] > 0)) continue; const b = Math.min(40, Math.max(14, 2 * Math.floor(m[key] * 50))); (bins[b] ||= []).push(m); }
    return Object.entries(bins).sort((a, b) => a[0] - b[0]).map(([b, l]) => { const k = l.filter((m) => m.draw).length; return { bin: `${b}–${+b + 2}%`, n: l.length, predicted: mean(l.map((m) => m[key])), observed: k / l.length, ci: wilson(k, l.length) }; });
  };
  R.calibration = { marketAll: calib(U, 'px'), marketOnBets: calib(U.filter(isBet), 'px'), teamProfileAll: calib(U.filter((m) => m.teamRate != null), 'teamRate'), closeAll: calib(U.filter((m) => m.pxClose), 'pxClose'), closeOnBets: calib(U.filter(isBet).filter((m) => m.pxClose), 'pxClose') };

  // d) προσθέτει πληροφορία πέρα από την αγορά;
  R.logistic = [
    addedInfo(U, 'σήμα FULL/STRONG (0/1)', (m) => (isBet(m) ? 1 : 0)),
    addedInfo(U.filter((m) => m.teamRate != null), 'logit(προφίλ Χ ομάδων)', (m) => logit(Math.min(0.95, Math.max(0.03, m.teamRate)))),
    addedInfo(U.filter((m) => m.pxClose), 'σήμα FULL/STRONG, έναντι Pinnacle ΚΛΕΙΣΙΜΑΤΟΣ', (m) => (isBet(m) ? 1 : 0), 'pxClose'),
  ];

  // e) ανά πρωτάθλημα / σεζόν
  const short = (list) => { const b = list.filter(isBet); const a = roiStats(b, 'oD'); const mx = roiStats(b, 'oMax'); const cps = roiStats(b, 'oClosePS'); const all = roiStats(list, 'oD'); const mt = matchedComparison(b, list, 'oD'); return { matches: list.length, bets: a.n, hit: a.hit, hitCI: a.hitCI, roi: a.roi, roiCI: a.roiCI, roiMax: mx.roi, roiMaxCI: mx.roiCI, nMax: mx.n, roiClosePS: cps.roi, roiClosePSCI: cps.roiCI, allRoi: all.roi, matchedRoi: mt.roiMatched, diff: mt.diff, diffCI: mt.diffCI }; };
  R.perLeague = Object.fromEntries(CODES.map((c) => [c, short(U.filter((m) => m.league === c))]));
  R.perSeason = Object.fromEntries(UNSEEN.map((s) => [s, short(U.filter((m) => m.season === s))]));

  // f) κάθε κριτήριο χωριστά
  const { classify } = await import('../public/logic.js');
  const CRIT = ['propensity', 'px', 'closeness', 'under', 'ev'];
  // Για ένα σύνολο στοιχημάτων (bets) μέσα στο σύμπαν U: ROI, ROI στην καλύτερη, σύγκριση με ίδιες αποδόσεις
  const setStats = (bets) => { const a = roiStats(bets, 'oD'), mx = roiStats(bets, 'oMax'), mt = matchedComparison(bets, U, 'oD'); return { bets: a.n, hit: a.hit, hitCI: a.hitCI, roi: a.roi, roiCI: a.roiCI, roiMax: mx.roi, roiMaxCI: mx.roiCI, matchedRoi: mt.roiMatched, diff: mt.diff, diffCI: mt.diffCI }; };
  R.ablation = CRIT.map((k) => {
    // «χωρίς»: το κριτήριο δεν κόβει ποτέ (θεωρείται ότι περνάει), τα υπόλοιπα ίδια
    const without = U.filter((m) => classify({ ...m._crit, [k]: { ...m._crit[k], level: 'pass' } }) !== 'NONE');
    // «μόνο»: στοίχημα σε κάθε αγώνα που περνάει πλήρως αυτό το κριτήριο
    const alone = U.filter((m) => m.lv[k] === 'pass');
    const inBets = U.filter(isBet);
    return { criterion: k, without: setStats(without), alone: setStats(alone), withinBets: { pass: roiStats(inBets.filter((m) => m.lv[k] === 'pass'), 'oD'), notPass: roiStats(inBets.filter((m) => m.lv[k] !== 'pass'), 'oD') } };
  });

  // g) διαφωνία προφίλ ομάδων με αγορά
  {
    const l = U.filter((m) => m.teamRate != null);
    const ll = (p, y) => -(y ? Math.log(p) : Math.log(1 - p));
    const grp = (x) => { const k = x.filter((m) => m.draw).length; return { n: x.length, observed: x.length ? k / x.length : null, ci: wilson(k, x.length), market: x.length ? mean(x.map((m) => m.px)) : null, team: x.length ? mean(x.map((m) => m.teamRate)) : null, llMarket: x.length ? mean(x.map((m) => ll(m.px, m.draw))) : null, llTeam: x.length ? mean(x.map((m) => ll(Math.min(0.97, Math.max(0.03, m.teamRate)), m.draw))) : null, roiX: roiStats(x, 'oD') }; };
    R.disagreement = { teamHigher: grp(l.filter((m) => m.teamRate - m.px > 0.05)), teamLower: grp(l.filter((m) => m.px - m.teamRate > 0.05)), teamMuchHigher: grp(l.filter((m) => m.teamRate - m.px > 0.10)) };
  }

  for (const m of matches) delete m._crit;
  await writeFile(path.join(HERE, 'results.json'), JSON.stringify(R, null, 1));
  await writeFile(path.join(HERE, 'bets.csv'), ['season,league,date,home,away,signal,px,oddsAvg,oddsMax,oddsPinnacle,oddsCloseAvg,draw', ...U.filter(isBet).map((m) => [m.season, m.league, m.date, JSON.stringify(m.home), JSON.stringify(m.away), m.signal, m.px.toFixed(4), m.oD, m.oMax ?? '', m.oPS ?? '', m.oCloseAvg ?? '', m.draw ? 1 : 0].join(','))].join('\n'));
  console.log(JSON.stringify({ matches: U.length, bets: R.unseen.bets, roi: R.unseen.model.avg.roi, missing }, null, 1));
}
await main();

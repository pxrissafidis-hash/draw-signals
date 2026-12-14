// Έρευνα (μόνο ανάγνωση): μοτίβα κριτηρίων μέσα στα Χ που ήρθαν, σε σύγκριση με τους μη-Χ.
// Κριτήρια: px (P(X) αγοράς no-vig), bal (|P1−P2|, μικρό = ισοδύναμες), under (P(Under 2.5) no-vig),
// teamX (μέσο ποσοστό Χ των δύο ομάδων στους τελευταίους 20 αγώνες τους, μόνο προηγούμενοι αγώνες).
import { parseCsv } from '../scripts/update.mjs';

const LEAGUES = { SP1: 'La Liga', SP2: 'La Liga 2', I1: 'Serie A', I2: 'Serie B', E0: 'Premier League', F1: 'Ligue 1', F2: 'Ligue 2', G1: 'Super League 1', SC1: 'Scotland Ch' };
const SEASONS = []; for (let y = 2012; y <= 2026; y++) SEASONS.push(String(y % 100).padStart(2, '0') + String((y + 1) % 100).padStart(2, '0'));
const num = (v) => { const n = parseFloat(v); return isFinite(n) && n > 1 ? n : null; };
const trip = (r, pre) => { const h = num(r[pre + 'H']), d = num(r[pre + 'D']), a = num(r[pre + 'A']); return h && d && a ? [h, d, a] : null; };
const ou = (r) => { for (const p of ['Avg', 'BbAv', 'B365']) { const u = num(r[p + '<2.5']), o = num(r[p + '>2.5']); if (u && o) return [u, o]; } return null; };

const all = [];
for (const [code, name] of Object.entries(LEAGUES)) {
  const hist = new Map(); // team -> array of 0/1 (X)
  for (const s of SEASONS) {
    let rows; try { const res = await fetch(`https://www.football-data.co.uk/mmz4281/${s}/${code}.csv`); if (!res.ok) continue; rows = parseCsv(await res.text()); } catch { continue; }
    for (const r of rows) {
      if (!/^\d+$/.test(r.FTHG) || !/^\d+$/.test(r.FTAG) || !r.HomeTeam) continue;
      const hg = +r.FTHG, ag = +r.FTAG, x = hg === ag ? 1 : 0;
      const hh = hist.get(r.HomeTeam) || [], ha = hist.get(r.AwayTeam) || [];
      const o = trip(r, 'Avg') || trip(r, 'BbAv') || trip(r, 'B365'); const uo = ou(r);
      if (o && uo && hh.length >= 10 && ha.length >= 10) {
        const inv = o.map((v) => 1 / v), t = inv[0] + inv[1] + inv[2];
        const [p1, px, p2] = inv.map((v) => v / t);
        const under = (1 / uo[0]) / (1 / uo[0] + 1 / uo[1]);
        const rate = (a) => { const z = a.slice(-20); return z.reduce((q, v) => q + v, 0) / z.length; };
        all.push({ lg: code, s, x, goals: hg + ag, hg, px, bal: Math.abs(p1 - p2), under, teamX: (rate(hh) + rate(ha)) / 2, d: o[1] });
      }
      hh.push(x); ha.push(x); hist.set(r.HomeTeam, hh); hist.set(r.AwayTeam, ha);
    }
  }
}
const KEYS = ['px', 'bal', 'under', 'teamX'];
const LBL = { px: 'P(X) αγοράς', bal: 'Διαφορά 1–2 (μικρό=ισοδύναμες)', under: 'P(Under 2.5)', teamX: 'Ποσοστό Χ ομάδων (20 αγ.)' };
const pct = (v, d = 1) => (v * 100).toFixed(d);
const mean = (a) => a.reduce((q, v) => q + v, 0) / a.length;
function corr(ms, a, b) { const ma = mean(ms.map((m) => m[a])), mb = mean(ms.map((m) => m[b])); let sab = 0, saa = 0, sbb = 0; for (const m of ms) { const da = m[a] - ma, db = m[b] - mb; sab += da * db; saa += da * da; sbb += db * db; } return sab / Math.sqrt(saa * sbb); }
const xs = all.filter((m) => m.x), nx = all.filter((m) => !m.x);
console.log(`\nΣΥΝΟΛΟ αγώνων ${all.length}, Χ ${xs.length} (${pct(xs.length / all.length)}%), λίγκες ${Object.keys(LEAGUES).length}, σεζόν 12/13–26/27`);

console.log('\n=== A. Συσχετίσεις (Pearson) μεταξύ κριτηρίων: όλοι / μόνο Χ / μόνο μη-Χ ===');
for (let i = 0; i < KEYS.length; i++) for (let j = i + 1; j < KEYS.length; j++) {
  const a = KEYS[i], b = KEYS[j];
  console.log(`${a}×${b}: όλοι ${corr(all, a, b).toFixed(3)} | Χ ${corr(xs, a, b).toFixed(3)} | μη-Χ ${corr(nx, a, b).toFixed(3)}`);
}
console.log('\nΜέσοι όροι κριτηρίων: Χ vs μη-Χ');
for (const k of KEYS) console.log(`${k}: Χ ${mean(xs.map((m) => m[k])).toFixed(3)} vs μη-Χ ${mean(nx.map((m) => m[k])).toFixed(3)}`);

// τριτημόρια (στο σύνολο)
const cuts = {}; for (const k of KEYS) { const v = all.map((m) => m[k]).sort((p, q) => p - q); cuts[k] = [v[Math.floor(v.length / 3)], v[Math.floor(2 * v.length / 3)]]; }
const ter = (m, k) => (m[k] < cuts[k][0] ? 0 : m[k] < cuts[k][1] ? 1 : 2);
const TN = { bal: ['ισοδύναμες', 'μέτρια', 'άνισες'], under: ['Over-ish', 'μέτριο', 'Under'], teamX: ['λίγα Χ', 'μέτρια', 'πολλά Χ'], px: ['χαμηλό', 'μέτριο', 'υψηλό'] };
function agg(ms) { const n = ms.length; if (!n) return null; let x = 0, p = 0, v = 0, r = 0; for (const m of ms) { x += m.x; p += m.px; v += m.px * (1 - m.px); r += m.x ? m.d - 1 : -1; } return { n, xr: x / n, imp: p / n, ex: (x - p) / n, se: Math.sqrt(v) / n, roi: r / n }; }
console.log('\n=== B. Πλέγματα τριτημορίων: X% / αγορά% / υπερβάλλον (±95%) / μερίδιο των Χ vs μερίδιο αγώνων ===');
for (const [a, b] of [['under', 'bal'], ['under', 'teamX'], ['bal', 'teamX'], ['under', 'px']]) {
  console.log(`\n-- ${LBL[a]} × ${LBL[b]}  (cuts ${a} ${cuts[a].map((v) => v.toFixed(3))}, ${b} ${cuts[b].map((v) => v.toFixed(3))})`);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const ms = all.filter((m) => ter(m, a) === i && ter(m, b) === j); const z = agg(ms); if (!z) continue;
    const shX = ms.filter((m) => m.x).length / xs.length, shA = ms.length / all.length;
    console.log(`${TN[a][i].padEnd(10)} ${TN[b][j].padEnd(11)} n=${String(z.n).padStart(5)} X ${pct(z.xr)}% αγορά ${pct(z.imp)}% υπερ ${pct(z.ex, 2)}±${pct(1.96 * z.se, 2)} ROI ${pct(z.roi)}% | μερίδιο Χ ${pct(shX)}% vs αγώνων ${pct(shA)}%`);
  }
}

// C. Αλληλεπίδραση πέρα από την αγορά: logistic X ~ logit(px) [+ άλλα + γινόμενα], train 12/13–20/21, test 21/22+
const lg = (p) => Math.log(p / (1 - p));
const zs = {}; for (const k of KEYS) { const v = all.map((m) => m[k]); const mu = mean(v); const sd = Math.sqrt(mean(v.map((q) => (q - mu) ** 2))); zs[k] = (m) => (m[k] - mu) / sd; }
const FEATS = {
  'μόνο αγορά': (m) => [lg(m.px)],
  'αγορά+under+bal+teamX': (m) => [lg(m.px), zs.under(m), zs.bal(m), zs.teamX(m)],
  '+ γινόμενα (under×bal, under×teamX, bal×teamX)': (m) => { const u = zs.under(m), b = zs.bal(m), t = zs.teamX(m); return [lg(m.px), u, b, t, u * b, u * t, b * t]; },
};
function fit(ms, f) { // IRLS / Newton
  const X = ms.map((m) => [1, ...f(m)]), y = ms.map((m) => m.x), k = X[0].length; let w = new Array(k).fill(0);
  for (let it = 0; it < 25; it++) {
    const g = new Array(k).fill(0), H = Array.from({ length: k }, () => new Array(k).fill(0));
    for (let i = 0; i < X.length; i++) { const z = X[i].reduce((q, v, j) => q + v * w[j], 0), p = 1 / (1 + Math.exp(-z)); for (let a = 0; a < k; a++) { g[a] += (y[i] - p) * X[i][a]; for (let b = 0; b < k; b++) H[a][b] += p * (1 - p) * X[i][a] * X[i][b]; } }
    for (let a = 0; a < k; a++) H[a][a] += 1e-6;
    // solve H d = g (Gauss)
    const M = H.map((r, i) => [...r, g[i]]);
    for (let c = 0; c < k; c++) { let p = c; for (let r = c + 1; r < k; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]]; for (let r = 0; r < k; r++) if (r !== c) { const f2 = M[r][c] / M[c][c]; for (let q = c; q <= k; q++) M[r][q] -= f2 * M[c][q]; } }
    const d = M.map((r, i) => r[k] / r[i]); w = w.map((v, i) => v + d[i]); if (Math.max(...d.map(Math.abs)) < 1e-9) break;
  }
  return w;
}
const pred = (w, f, m) => 1 / (1 + Math.exp(-[1, ...f(m)].reduce((q, v, j) => q + v * w[j], 0)));
const train = all.filter((m) => m.s < '2122'), test = all.filter((m) => m.s >= '2122');
console.log(`\n=== C. Προσθέτουν κάτι τα κριτήρια/γινόμενα πέρα από την αγορά; train ${train.length} (12/13–20/21), test ${test.length} (21/22–26/27) ===`);
const ll = (ms, p) => -mean(ms.map((m, i) => (m.x ? Math.log(p[i]) : Math.log(1 - p[i]))));
const base = ll(test, test.map((m) => m.px));
console.log(`log-loss test, σκέτη αγορά (px): ${base.toFixed(5)}`);
for (const [name, f] of Object.entries(FEATS)) {
  const w = fit(train, f); const p = test.map((m) => pred(w, f, m)); const L = ll(test, p);
  // top 10% του μοντέλου στο test: X vs αγορά
  const idx = test.map((m, i) => i).sort((a, b) => p[b] - p[a]).slice(0, Math.floor(test.length / 10)); const z = agg(idx.map((i) => test[i]));
  console.log(`${name}: συντελεστές [${w.map((v) => v.toFixed(3)).join(', ')}] log-loss ${L.toFixed(5)} (βελτίωση ${((base - L) * 1e4).toFixed(1)} ×1e-4) | top10% n=${z.n} X ${pct(z.xr)}% αγορά ${pct(z.imp)}% υπερ ${pct(z.ex, 2)}±${pct(1.96 * z.se, 2)} ROI ${pct(z.roi)}%`);
}
// bootstrap-ish: βελτίωση ανά σεζόν test για το πλήρες μοντέλο
{ const f = FEATS['+ γινόμενα (under×bal, under×teamX, bal×teamX)']; const w = fit(train, f); const f0 = FEATS['μόνο αγορά']; const w0 = fit(train, f0);
  for (const s of [...new Set(test.map((m) => m.s))].sort()) { const ms = test.filter((m) => m.s === s); const a = ll(ms, ms.map((m) => pred(w0, f0, m))), b = ll(ms, ms.map((m) => pred(w, f, m))); console.log(`  σεζόν ${s} n=${ms.length} βελτίωση vs βαθμονομημένη αγορά ${((a - b) * 1e4).toFixed(1)} ×1e-4`); } }

console.log('\n=== D. Τι Χ ήρθαν: 0-0 / 1-1 / 2-2+ ανά τριτημόριο Under ===');
for (let i = 0; i < 3; i++) { const ms = xs.filter((m) => ter(m, 'under') === i); const c = (g) => ms.filter((m) => g(m.hg)).length / ms.length; console.log(`${TN.under[i]}: n=${ms.length} 0-0 ${pct(c((h) => h === 0))}% 1-1 ${pct(c((h) => h === 1))}% 2-2+ ${pct(c((h) => h >= 2))}%`); }
console.log('\nΑνά λίγκα: συσχέτιση under×bal σε όλους / στα Χ, και Χ% στο κελί (Under & ισοδύναμες) vs αγορά');
for (const code of Object.keys(LEAGUES)) { const ms = all.filter((m) => m.lg === code); if (!ms.length) continue; const x = ms.filter((m) => m.x); const z = agg(ms.filter((m) => ter(m, 'under') === 2 && ter(m, 'bal') === 0)); console.log(`${LEAGUES[code]}: n=${ms.length} corr όλοι ${corr(ms, 'under', 'bal').toFixed(2)} Χ ${corr(x, 'under', 'bal').toFixed(2)} | Under&ισοδύναμες n=${z?.n} X ${z && pct(z.xr)}% αγορά ${z && pct(z.imp)}% υπερ ${z && pct(z.ex, 2)}±${z && pct(1.96 * z.se, 2)}`); }

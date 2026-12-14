// Έρευνα: «0-0 ή 1-1» σε αγώνες που η αγορά περιμένει Under 2.5. Δεν υπάρχουν ιστορικές αποδόσεις ακριβούς σκορ
// στο football-data, οπότε μετράμε: πραγματική συχνότητα, απόδοση νεκρού σημείου, και τι «δίνει» ένα Poisson
// από τις ίδιες τις αποδόσεις 1X2 + Under (έτσι περίπου τιμολογούν οι στοιχηματικοί πριν τη γκανιότα).
import { parseCsv } from '../scripts/update.mjs';
const LEAGUES = { SP1: 'La Liga', SP2: 'La Liga 2', I1: 'Serie A', I2: 'Serie B', E0: 'Premier League', F1: 'Ligue 1', F2: 'Ligue 2', G1: 'Super League 1', SC1: 'Scotland Ch' };
const SEASONS = []; for (let y = 2012; y <= 2026; y++) SEASONS.push(String(y % 100).padStart(2, '0') + String((y + 1) % 100).padStart(2, '0'));
const num = (v) => { const n = parseFloat(v); return isFinite(n) && n > 1 ? n : null; };
const trip = (r, pre) => { const h = num(r[pre + 'H']), d = num(r[pre + 'D']), a = num(r[pre + 'A']); return h && d && a ? [h, d, a] : null; };
const ou = (r) => { for (const p of ['Avg', 'BbAv', 'B365']) { const u = num(r[p + '<2.5']), o = num(r[p + '>2.5']); if (u && o) return [u, o]; } return null; };
const fact = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800];
const pois = (l, k) => Math.exp(-l) * l ** k / fact[k];
function lambdas(under, diff) { // under = P(T<=2), diff = P1-P2
  let lo = 0.05, hi = 8; for (let i = 0; i < 60; i++) { const T = (lo + hi) / 2; const p = pois(T, 0) + pois(T, 1) + pois(T, 2); if (p > under) lo = T; else hi = T; }
  const T = (lo + hi) / 2; let a = 0.01, b = 0.99;
  const d = (s) => { let h = 0, w = 0; for (let i = 0; i <= 11; i++) for (let j = 0; j <= 11; j++) { const p = pois(T * s, i) * pois(T * (1 - s), j); if (i > j) h += p; else if (j > i) w += p; } return h - w; };
  for (let i = 0; i < 40; i++) { const s = (a + b) / 2; if (d(s) < diff) a = s; else b = s; }
  const s = (a + b) / 2; return [T * s, T * (1 - s)];
}
const all = [];
for (const code of Object.keys(LEAGUES)) for (const s of SEASONS) {
  let rows; try { const res = await fetch(`https://www.football-data.co.uk/mmz4281/${s}/${code}.csv`); if (!res.ok) continue; rows = parseCsv(await res.text()); } catch { continue; }
  for (const r of rows) {
    if (!/^\d+$/.test(r.FTHG) || !/^\d+$/.test(r.FTAG)) continue;
    const o = trip(r, 'Avg') || trip(r, 'BbAv') || trip(r, 'B365'); const uo = ou(r); if (!o || !uo) continue;
    const inv = o.map((v) => 1 / v), t = inv[0] + inv[1] + inv[2]; const [p1, px, p2] = inv.map((v) => v / t);
    const under = (1 / uo[0]) / (1 / uo[0] + 1 / uo[1]);
    const [lh, la] = lambdas(under, p1 - p2);
    all.push({ lg: code, s, hg: +r.FTHG, ag: +r.FTAG, p1, px, p2, bal: Math.abs(p1 - p2), under, d: o[1], q00: pois(lh, 0) * pois(la, 0), q11: pois(lh, 1) * pois(la, 1), qx: (() => { let z = 0; for (let i = 0; i <= 11; i++) z += pois(lh, i) * pois(la, i); return z; })() });
  }
}
const pct = (v, d = 1) => (v * 100).toFixed(d);
const GROUPS = {
  'όλοι': () => true,
  'Under ≥ .57 (πάνω τριτημόριο)': (m) => m.under >= 0.57,
  'Under ≥ .57 & |1−2| ≤ .14 (Under+ισοδύναμες)': (m) => m.under >= 0.57 && m.bal <= 0.14,
  'Εφαρμογή «ισορροπημένα» (|1−2|≤.25, P(X)≥.25, Under≥.52)': (m) => m.bal <= 0.25 && m.px >= 0.25 && m.under >= 0.52,
  'Πολύ Under ≥ .62 & |1−2| ≤ .14': (m) => m.under >= 0.62 && m.bal <= 0.14,
};
function rep(ms) {
  const n = ms.length; const c = (f) => ms.filter(f).length / n;
  const a00 = c((m) => m.hg === 0 && m.ag === 0), a11 = c((m) => m.hg === 1 && m.ag === 1), ax = c((m) => m.hg === m.ag);
  const mean = (k) => ms.reduce((q, m) => q + m[k], 0) / n;
  const q00 = mean('q00'), q11 = mean('q11'), qx = mean('qx'), px = mean('px');
  const se = (p) => 1.96 * Math.sqrt(p * (1 - p) / n);
  return { n, a00, a11, ax, q00, q11, qx, px, s00: se(a00), s11: se(a11), s01: se(a00 + a11) };
}
for (const [name, f] of Object.entries(GROUPS)) {
  console.log(`\n== ${name}`);
  for (const [lab, ms] of [['12/13–20/21', all.filter((m) => m.s < '2122' && f(m))], ['21/22–26/27', all.filter((m) => m.s >= '2122' && f(m))], ['όλα', all.filter(f)]]) {
    const z = rep(ms); if (!z.n) continue;
    const both = z.a00 + z.a11, qb = z.q00 + z.q11;
    console.log(`${lab.padEnd(12)} n=${z.n} | 0-0 ${pct(z.a00)}% (Poisson ${pct(z.q00)}%, ±${pct(z.s00)}) νεκρό ${(1 / z.a00).toFixed(2)} | 1-1 ${pct(z.a11)}% (Poisson ${pct(z.q11)}%) νεκρό ${(1 / z.a11).toFixed(2)} | 0-0 ή 1-1 ${pct(both)}% (Poisson ${pct(qb)}%, ±${pct(z.s01)}) | Χ ${pct(z.ax)}% αγορά ${pct(z.px)}% Poisson ${pct(z.qx)}% | μερίδιο 0-0/1-1 μέσα στα Χ ${pct(both / z.ax)}%`);
  }
}
// ανά λίγκα, ομάδα Under+ισοδύναμες
console.log('\n== Ανά λίγκα (Under ≥ .57 & |1−2| ≤ .14), όλες οι σεζόν');
for (const [code, nm] of Object.entries(LEAGUES)) { const z = rep(all.filter((m) => m.lg === code && m.under >= 0.57 && m.bal <= 0.14)); if (z.n) console.log(`${nm}: n=${z.n} 0-0 ${pct(z.a00)}% 1-1 ${pct(z.a11)}% μαζί ${pct(z.a00 + z.a11)}% (Poisson ${pct(z.q00 + z.q11)}%)`); }

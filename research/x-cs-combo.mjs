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
for (const code of Object.keys(LEAGUES)) { const hist = new Map(); for (const s of SEASONS) {
  let rows; try { const res = await fetch(`https://www.football-data.co.uk/mmz4281/${s}/${code}.csv`); if (!res.ok) continue; rows = parseCsv(await res.text()); } catch { continue; }
  for (const r of rows) {
    if (!/^\d+$/.test(r.FTHG) || !/^\d+$/.test(r.FTAG) || !r.HomeTeam) continue;
    const hh = hist.get(r.HomeTeam) || [], ha = hist.get(r.AwayTeam) || []; const rec = { x: +r.FTHG === +r.FTAG ? 1 : 0, u: +r.FTHG + +r.FTAG <= 2 ? 1 : 0 }; hist.set(r.HomeTeam, [...hh, rec].slice(-20)); hist.set(r.AwayTeam, [...ha, rec].slice(-20));
    if (hh.length < 10 || ha.length < 10) continue;
    const rt = (a, k) => a.reduce((q, z) => q + z[k], 0) / a.length;
    const o = trip(r, 'Avg') || trip(r, 'BbAv') || trip(r, 'B365'); const uo = ou(r); if (!o || !uo) continue;
    const inv = o.map((v) => 1 / v), t = inv[0] + inv[1] + inv[2]; const [p1, px, p2] = inv.map((v) => v / t);
    const under = (1 / uo[0]) / (1 / uo[0] + 1 / uo[1]);
    const [lh, la] = lambdas(under, p1 - p2);
    all.push({ lg: code, s, teamX: (rt(hh, 'x') + rt(ha, 'x')) / 2, teamU: (rt(hh, 'u') + rt(ha, 'u')) / 2, hg: +r.FTHG, ag: +r.FTAG, p1, px, p2, bal: Math.abs(p1 - p2), under, d: o[1], q00: pois(lh, 0) * pois(la, 0), q11: pois(lh, 1) * pois(la, 1), qx: (() => { let z = 0; for (let i = 0; i <= 11; i++) z += pois(lh, i) * pois(la, i); return z; })() });
  }
} }
const pct = (v, d = 1) => (v * 100).toFixed(d);
const KEYS = { px: 'P(X) αγοράς', bal: 'Ισοδυναμία 1–2', under: 'P(Under) αγοράς', teamX: 'Ποσοστό Χ ομάδων', teamU: 'Ποσοστό Under ομάδων' };
const NAMES = { px: ['χαμηλό', 'μέτριο', 'υψηλό'], bal: ['ισοδύναμες', 'μέτρια', 'άνισες'], under: ['χαμηλό', 'μέτριο', 'υψηλό'], teamX: ['λίγα', 'μέτρια', 'πολλά'], teamU: ['λίγα', 'μέτρια', 'πολλά'] };
const cuts = {}; for (const k of Object.keys(KEYS)) { const v = all.map((m) => m[k]).sort((a, b) => a - b); cuts[k] = [v[Math.floor(v.length / 3)], v[Math.floor(2 * v.length / 3)]]; }
for (const m of all) { m.t = {}; for (const k of Object.keys(KEYS)) m.t[k] = m[k] < cuts[k][0] ? 0 : m[k] < cuts[k][1] ? 1 : 2; m.cs = (m.hg === m.ag && m.hg <= 1) ? 1 : 0; m.u = m.hg + m.ag <= 2 ? 1 : 0; m.exp = (m.q00 + m.q11) * m.px / m.qx; }
console.log('cuts', JSON.stringify(cuts));
const train = all.filter((m) => m.s < '2122'), test = all.filter((m) => m.s >= '2122');
const st = (ms) => { const n = ms.length; const s = (k) => ms.reduce((q, m) => q + m[k], 0) / n; return { n, cs: s('cs'), exp: s('exp'), u: s('u'), mu: s('under') }; };
const keys = Object.keys(KEYS); const combos = [];
const subsets = []; for (let a = 0; a < keys.length; a++) { subsets.push([keys[a]]); for (let b = a + 1; b < keys.length; b++) { subsets.push([keys[a], keys[b]]); for (let c = b + 1; c < keys.length; c++) subsets.push([keys[a], keys[b], keys[c]]); } }
for (const sub of subsets) { const cells = sub.reduce((acc, k) => acc.flatMap((c) => [0, 1, 2].map((v) => [...c, v])), [[]]);
  for (const cell of cells) { const f = (m) => sub.every((k, i) => m.t[k] === cell[i]); const tr = train.filter(f); if (tr.length < 400) continue; const te = test.filter(f);
    combos.push({ lab: sub.map((k, i) => `${KEYS[k]}: ${NAMES[k][cell[i]]}`).join(' + '), tr: st(tr), te: st(te) }); } }
const base = { tr: st(train), te: st(test) };
const line = (c) => `${c.lab}\n   παλιές n=${c.tr.n} 0-0/1-1 ${pct(c.tr.cs)}% | νέες n=${c.te.n} 0-0/1-1 ${pct(c.te.cs)}% (±${pct(1.96 * Math.sqrt(c.te.cs * (1 - c.te.cs) / c.te.n))}) αναμενόμενο από αγορά ${pct(c.te.exp)}% υπερ ${pct(c.te.cs - c.te.exp, 2)} | Under 2.5 ήρθε ${pct(c.te.u)}% vs αγορά ${pct(c.te.mu)}%`;
console.log(`\nΒΑΣΗ: παλιές 0-0/1-1 ${pct(base.tr.cs)}%, νέες ${pct(base.te.cs)}% (αναμ. ${pct(base.te.exp)}%), Under ήρθε ${pct(base.te.u)}% vs ${pct(base.te.mu)}%`);
console.log(`\n=== TOP 12 συνδυασμοί κατά 0-0/1-1 στις ΠΑΛΙΕΣ, έλεγχος στις ΝΕΕΣ ===`);
combos.sort((a, b) => b.tr.cs - a.tr.cs).slice(0, 12).forEach((c, i) => console.log(`${i + 1}. ${line(c)}`));
console.log(`\n=== TOP 5 μονά κριτήρια ===`); combos.filter((c) => !c.lab.includes(' + ')).sort((a, b) => b.tr.cs - a.tr.cs).slice(0, 5).forEach((c, i) => console.log(`${i + 1}. ${line(c)}`));
console.log(`\n=== TOP 8 κατά υπέρβαση αγοράς στις παλιές, έλεγχος στις νέες ===`);
combos.sort((a, b) => (b.tr.cs - b.tr.exp) - (a.tr.cs - a.tr.exp)).slice(0, 8).forEach((c, i) => console.log(`${i + 1}. (παλιές υπερ ${pct(c.tr.cs - c.tr.exp, 2)}) ${line(c)}`));
console.log(`\n=== TOP 8 κατά Under 2.5 που ήρθε (παλιές), έλεγχος στις νέες ===`);
combos.sort((a, b) => b.tr.u - a.tr.u).slice(0, 8).forEach((c, i) => console.log(`${i + 1}. (παλιές Under ${pct(c.tr.u)}%) ${line(c)}`));

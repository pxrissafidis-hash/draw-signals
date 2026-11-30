// Backtest του συστήματος του χρήστη: «η ομάδα φέρνει Χ ανά N αγώνες· όσο πλησιάζει, ποντάρω Χ με Fibonacci μέχρι να έρθει».
// Μόνο πληροφορία πριν από κάθε αγώνα. Πραγματικές αποδόσεις Χ (μέσος όρος αγοράς).
import { parseCsv, seasonCode, LEAGUES } from './update.mjs';

const start = 2000 + parseInt(seasonCode(new Date()).slice(0, 2), 10);
const seasons = []; for (let y = start - 5; y < start; y++) seasons.push(String(y % 100).padStart(2, '0') + String((y + 1) % 100).padStart(2, '0'));
const num = (v) => { const n = parseFloat(v); return n > 1 ? n : null; };
const FIB = [1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610];
const MIN = 6;

let dueN = 0, dueD = 0, notN = 0, notD = 0;
const runs = { flat: { n: 0, pr: 0 }, fib: { staked: 0, pr: 0, seqs: 0, maxStep: 0, maxStake: 0, worstDD: 0, busts: {} } };
const stepHist = {};
let bank = 0, peak = 0;
const events = [];
for (const L of LEAGUES) for (const s of seasons) {
  let rows;
  try { const r = await fetch(`https://www.football-data.co.uk/mmz4281/${s}/${L.code}.csv`); if (!r.ok) throw 0; rows = parseCsv(await r.text()); } catch { continue; }
  const key = (r) => { const [d, m, y] = r.Date.split('/'); return `${y.length === 2 ? '20' + y : y}${m.padStart(2, '0')}${d.padStart(2, '0')}${r.Time || ''}`; };
  rows = rows.filter((r) => /^\d+$/.test(r.FTHG) && /^\d+$/.test(r.FTAG) && r.Date).sort((a, b) => key(a).localeCompare(key(b)));
  const st = {};
  for (const r of rows) {
    const draw = r.FTHG === r.FTAG, ox = num(r.AvgD) ?? num(r.B365D);
    for (const t of [r.HomeTeam, r.AwayTeam]) {
      const s0 = st[t] ||= { p: 0, d: 0, since: 0, step: -1 };
      if (s0.p >= MIN && s0.d > 0 && ox) {
        const N = s0.p / s0.d;
        const due = s0.since + 1 >= Math.floor(N); // «πλησιάζει» το Χ
        if (due) { dueN++; dueD += draw; } else { notN++; notD += draw; }
        if (due || s0.step >= 0) {
          // flat 1 μονάδα
          runs.flat.n++; runs.flat.pr += draw ? ox - 1 : -1;
          // Fibonacci: συνεχίζει μέχρι να έρθει Χ
          if (s0.step < 0) { s0.step = 0; runs.fib.seqs++; }
          const stake = FIB[Math.min(s0.step, FIB.length - 1)];
          runs.fib.staked += stake; runs.fib.maxStake = Math.max(runs.fib.maxStake, stake); runs.fib.maxStep = Math.max(runs.fib.maxStep, s0.step + 1);
          const pr = draw ? stake * (ox - 1) : -stake;
          runs.fib.pr += pr; events.push({ k: key(r), pr });
          if (draw) { stepHist[s0.step + 1] = (stepHist[s0.step + 1] || 0) + 1; s0.step = -1; } else s0.step++;
        }
      }
    }
    for (const t of [r.HomeTeam, r.AwayTeam]) { const s0 = st[t]; s0.p++; if (draw) { s0.d++; s0.since = 0; } else s0.since++; }
  }
  for (const s0 of Object.values(st)) if (s0.step >= 0) { runs.fib.busts[s0.step] = (runs.fib.busts[s0.step] || 0) + 1; } // ανοιχτές στο τέλος σεζόν
}
events.sort((a, b) => a.k.localeCompare(b.k));
for (const e of events) { bank += e.pr; peak = Math.max(peak, bank); runs.fib.worstDD = Math.min(runs.fib.worstDD, bank - peak); }
console.log(`Ομάδες που «χρωστάνε» Χ: ${dueD}/${dueN} = ${(100 * dueD / dueN).toFixed(1)}% | οι υπόλοιπες: ${notD}/${notN} = ${(100 * notD / notN).toFixed(1)}%`);
console.log(`Ίδια πονταρίσματα με σταθερή 1 μονάδα: ${runs.flat.n} στοιχ., αποτέλεσμα ${runs.flat.pr.toFixed(1)} μον., ROI ${(100 * runs.flat.pr / runs.flat.n).toFixed(1)}%`);
console.log(`Fibonacci: ${runs.fib.seqs} κύκλοι, ποντάρισμα ${runs.fib.staked} μον., αποτέλεσμα ${runs.fib.pr.toFixed(1)} μον., ROI ${(100 * runs.fib.pr / runs.fib.staked).toFixed(1)}%`);
console.log(`Μεγαλύτερο σερί χωρίς Χ σε κύκλο: ${runs.fib.maxStep} αγώνες, μέγιστο ποντάρισμα ${runs.fib.maxStake} μον., χειρότερη πτώση ταμείου ${runs.fib.worstDD.toFixed(1)} μον.`);
console.log(`Σε ποιο βήμα ήρθε το Χ: ${JSON.stringify(stepHist)} | κύκλοι που έμειναν ανοιχτοί στο τέλος σεζόν (ανά βήμα): ${JSON.stringify(runs.fib.busts)}`);

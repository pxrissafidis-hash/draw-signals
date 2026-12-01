// Κατανομή πονταρίσματος σε πολλά Χ: καθαροί υπολογισμοί (χωρίς DOM), ώστε να ελέγχονται με tests.
// Κάθε επιλογή: { odds, p?, stake?, locked? }   p = πιθανότητα Χ της αγοράς (χωρίς γκανιότα).

export const STEP = 0.5;
const round2 = (x) => Math.round(x * 100) / 100;

/**
 * Στρογγύλεμα σε βήμα (0,50€) ώστε το σύνολο να μένει ακριβώς ίσο με το ποσό (largest remainder).
 * Κανένα ποντάρισμα δεν πέφτει κάτω από ένα βήμα όσο το ποσό φτάνει.
 */
export function roundToStep(raw, total, step = STEP) {
  const units = Math.round(total / step);
  const base = raw.map((x) => Math.floor(x / step + 1e-9));
  let left = units - base.reduce((a, b) => a + b, 0);
  const order = raw.map((x, i) => [x / step - base[i], i]).sort((a, b) => b[0] - a[0]);
  for (let j = 0; left > 0 && order.length; j = (j + 1) % order.length, left--) base[order[j][1]]++;
  // Όποιο βγήκε 0 παίρνει ένα βήμα από το μεγαλύτερο
  for (let i = 0; i < base.length; i++) {
    if (base[i] > 0) continue;
    const k = base.indexOf(Math.max(...base));
    if (base[k] > 1) { base[k]--; base[i]++; }
  }
  return base.map((u) => round2(u * step));
}

/**
 * «Ίδια επιστροφή»: stake_i = R / odds_i, με R = ποσό / Σ(1/odds). Όποιο Χ κι αν έρθει, επιστρέφει ~R.
 * «Ίσα»: ίδιο ποσό σε όλα.
 * Τα κλειδωμένα (χειροκίνητα) μένουν όπως είναι και τα υπόλοιπα μοιράζονται ό,τι περισσεύει.
 */
export function allocate(picks, budget, method = 'return', step = STEP) {
  const lockedSum = picks.reduce((a, p) => a + (p.locked ? p.stake || 0 : 0), 0);
  const free = picks.map((p, i) => (p.locked ? null : i)).filter((i) => i != null);
  const rest = Math.max(0, budget - lockedSum);
  const out = picks.map((p) => (p.locked ? round2(p.stake || 0) : 0));
  if (!free.length || rest <= 0) return out;
  const w = free.map((i) => (method === 'equal' ? 1 : 1 / picks[i].odds));
  const W = w.reduce((a, b) => a + b, 0);
  const rounded = roundToStep(w.map((x) => (rest * x) / W), rest, step);
  free.forEach((i, j) => (out[i] = rounded[j]));
  return out;
}

/** Επιστροφή αν έρθει το Χ σε όλα τα ματς ενός συνδυασμού. */
const returns = (picks, stakes) => picks.map((p, i) => stakes[i] * p.odds);

/**
 * Για k = 0..N Χ που έρχονται: χειρότερη / καλύτερη / μέση επιστροφή, και πιθανότητα να έρθουν ακριβώς k.
 * Η πιθανότητα είναι Poisson-binomial (κάθε ματς με τη δική του p, ανεξάρτητα).
 */
export function scenarios(picks, stakes) {
  const r = returns(picks, stakes);
  const asc = [...r].sort((a, b) => a - b), desc = [...asc].reverse();
  const total = stakes.reduce((a, b) => a + b, 0);
  const pk = poissonBinomial(picks.map((p) => p.p));
  const avg = r.reduce((a, b) => a + b, 0) / (r.length || 1);
  const rows = [];
  for (let k = 0; k <= picks.length; k++) {
    const min = asc.slice(0, k).reduce((a, b) => a + b, 0), max = desc.slice(0, k).reduce((a, b) => a + b, 0);
    rows.push({ k, min: round2(min), max: round2(max), avg: round2(avg * k), netMin: round2(min - total), netMax: round2(max - total), p: pk ? pk[k] : null });
  }
  return rows;
}

/** P(ακριβώς k επιτυχίες) για ανεξάρτητα γεγονότα με πιθανότητες ps. null αν λείπει κάποια. */
export function poissonBinomial(ps) {
  if (!ps.length || ps.some((p) => !(p >= 0 && p <= 1))) return null;
  let d = [1];
  for (const p of ps) {
    const n = new Array(d.length + 1).fill(0);
    for (let k = 0; k < d.length; k++) { n[k] += d[k] * (1 - p); n[k + 1] += d[k] * p; }
    d = n;
  }
  return d;
}

/**
 * Σύνοψη:
 *  - breakEven: τα λιγότερα Χ που φέρνουν κέρδος όποια κι αν είναι (χειρότερη περίπτωση)
 *  - breakEvenBest: τα λιγότερα Χ που φέρνουν κέρδος αν έρθουν τα «σωστά»
 *  - pProfit: ακριβής πιθανότητα κέρδους (όλοι οι συνδυασμοί, ως 16 ματς)
 *  - expected: αναμενόμενο καθαρό με τις πιθανότητες της αγοράς (συνήθως αρνητικό: η γκανιότα)
 *  - harmonicNeeded: μέση (αρμονική) απόδοση που χρειάζεται ώστε 2 Χ να αρκούν με «ίδια επιστροφή»
 */
export function summary(picks, stakes) {
  const total = round2(stakes.reduce((a, b) => a + b, 0));
  const rows = scenarios(picks, stakes);
  const be = rows.find((r) => r.k > 0 && r.netMin > 0);
  const beBest = rows.find((r) => r.k > 0 && r.netMax > 0);
  const known = picks.length > 0 && picks.every((p) => p.p >= 0 && p.p <= 1);
  let pProfit = null, expected = null;
  if (known) {
    expected = round2(picks.reduce((a, p, i) => a + p.p * stakes[i] * p.odds, 0) - total);
    if (picks.length <= 16) {
      pProfit = 0;
      const n = picks.length;
      for (let mask = 1; mask < 1 << n; mask++) {
        let ret = 0, pr = 1;
        for (let i = 0; i < n; i++) {
          if (mask & (1 << i)) { ret += stakes[i] * picks[i].odds; pr *= picks[i].p; } else pr *= 1 - picks[i].p;
        }
        if (ret > total + 1e-9) pProfit += pr;
      }
    }
  }
  return {
    total, rows,
    breakEven: be ? be.k : null,
    breakEvenBest: beBest ? beBest.k : null,
    pAtLeast: (k) => (k == null || !rows[0] || rows[0].p == null ? null : rows.slice(k).reduce((a, r) => a + r.p, 0)),
    pProfit, expected,
    harmonicNeeded: picks.length / 2,
    harmonic: picks.length ? picks.length / picks.reduce((a, p) => a + 1 / p.odds, 0) : null,
  };
}

/** Προεπιλογή: τα σήματα (FULL πρώτα, μετά STRONG) που δεν έχουν ξεκινήσει, ως max, με το πιο πιθανό Χ πρώτο. */
export function defaultPicks(matches, max = 5) {
  const order = { FULL: 0, STRONG: 1 };
  return matches
    .filter((m) => m.signal in order && m.odds > 1)
    .sort((a, b) => order[a.signal] - order[b.signal] || (b.pMkt ?? b.pX ?? 0) - (a.pMkt ?? a.pX ?? 0))
    .slice(0, max)
    .map((m) => m.key);
}

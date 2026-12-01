// Σερί χασούρας και διακύμανση: τι είναι «φυσιολογικό» σε πολλά Σαββατοκύριακα με το ίδιο σχέδιο.
// Καθαροί υπολογισμοί (χωρίς DOM), ώστε να ελέγχονται με tests. Κάθε ματς ανεξάρτητο, με την πιθανότητα της αγοράς.

const round2 = (x) => Math.round(x * 100) / 100;
export const MAX_EXACT = 16;

/**
 * Όλα τα πιθανά καθαρά αποτελέσματα ενός Σαββατοκύριακου: [{ net, p }] ταξινομημένα από το χειρότερο.
 * picks: [{ odds, p }], stakes: ποσά. null αν λείπει πιθανότητα ή είναι πάρα πολλά ματς.
 */
export function weekendDist(picks, stakes) {
  const n = picks.length;
  if (!n || n > MAX_EXACT || picks.some((x) => typeof x.p !== 'number' || !(x.p >= 0 && x.p <= 1) || !(x.odds > 1))) return null;
  const total = stakes.reduce((a, b) => a + b, 0);
  const m = new Map();
  for (let mask = 0; mask < 1 << n; mask++) {
    let ret = 0, pr = 1;
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) { ret += stakes[i] * picks[i].odds; pr *= picks[i].p; } else pr *= 1 - picks[i].p;
    }
    const net = round2(ret - total);
    m.set(net, (m.get(net) || 0) + pr);
  }
  return [...m].map(([net, p]) => ({ net, p })).sort((a, b) => a.net - b.net);
}

/** Πιθανότητα χαμένου Σαββατοκύριακου (καθαρό < 0). */
export const lossProb = (dist) => (dist ? dist.filter((x) => x.net < -0.004).reduce((a, x) => a + x.p, 0) : null);
export const meanNet = (dist) => (dist ? dist.reduce((a, x) => a + x.net * x.p, 0) : null);

/** P(καμία σειρά από L ή περισσότερα χαμένα, σε W Σαββατοκύριακα), q = πιθανότητα χαμένου. */
export function noRunProb(q, W, L) {
  if (L <= 0) return 0;
  if (L > W) return 1;
  let s = new Array(L).fill(0); s[0] = 1; // s[r] = πιθανότητα να έχουμε τώρα r χαμένα στη σειρά
  for (let w = 0; w < W; w++) {
    const n = new Array(L).fill(0);
    for (let r = 0; r < L; r++) {
      if (!s[r]) continue;
      n[0] += s[r] * (1 - q);
      if (r + 1 < L) n[r + 1] += s[r] * q; // r + 1 == L: έγινε σερί L → φεύγει από το «δεν έγινε»
    }
    s = n;
  }
  return s.reduce((a, b) => a + b, 0);
}

/**
 * Κατανομή του μεγαλύτερου σερί χαμένων σε W Σαββατοκύριακα (ακριβής).
 * Επιστρέφει { p: [P(μέγιστο = 0), P(=1), ...], atLeast(k), quantile(x) }.
 */
export function longestStreak(q, W) {
  const F = (L) => noRunProb(q, W, L); // P(μέγιστο < L)
  const p = [];
  for (let L = 0; L <= W; L++) p.push(Math.max(0, F(L + 1) - F(L)));
  const atLeast = (k) => (k <= 0 ? 1 : 1 - F(k));
  const quantile = (x) => { let c = 0; for (let L = 0; L < p.length; L++) { c += p[L]; if (c >= x - 1e-12) return L; } return W; };
  return { p, atLeast, quantile, median: quantile(0.5), q90: quantile(0.9) };
}

/** Γεννήτρια τυχαίων με σπόρο (ίδιο αποτέλεσμα κάθε φορά). */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pct = (sorted, x) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(x * sorted.length)))];

/**
 * Προσομοίωση `runs` σεζόν των W Σαββατοκύριακων: τελικό αποτέλεσμα και μεγαλύτερη «βουτιά» από το καλύτερο σημείο.
 */
export function simulate(dist, W, runs = 4000, seed = 7) {
  if (!dist?.length || !(W > 0)) return null;
  const cum = []; let c = 0;
  for (const x of dist) { c += x.p; cum.push(c); }
  const r = rng(seed);
  const finals = [], dds = [];
  for (let k = 0; k < runs; k++) {
    let bank = 0, peak = 0, dd = 0;
    for (let w = 0; w < W; w++) {
      const u = r() * c;
      let i = 0; while (i < cum.length - 1 && cum[i] < u) i++;
      bank += dist[i].net;
      if (bank > peak) peak = bank;
      if (peak - bank > dd) dd = peak - bank;
    }
    finals.push(bank); dds.push(dd);
  }
  finals.sort((a, b) => a - b); dds.sort((a, b) => a - b);
  return {
    W, runs,
    final: { p10: round2(pct(finals, 0.1)), p50: round2(pct(finals, 0.5)), p90: round2(pct(finals, 0.9)) },
    pBehind: finals.filter((x) => x < 0).length / runs,
    drawdown: { p50: round2(pct(dds, 0.5)), p90: round2(pct(dds, 0.9)) },
  };
}

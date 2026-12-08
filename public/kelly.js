// Kelly: πόσο να ποντάρεις ΜΟΝΟ αν το ημερολόγιο έχει αποδείξει πλεονέκτημα (edge).
// Καθαροί υπολογισμοί, χωρίς DOM. Μένει «κλειδωμένο» (0€) μέχρι να περάσουν όλοι οι έλεγχοι.
//
// Πλεονέκτημα ενός στοιχήματος = απόδοση που πήρες / δίκαιη απόδοση έναρξης − 1,
// όπου δίκαιη = η απόδοση έναρξης χωρίς τη γκανιότα της εταιρείας. Η απόδοση έναρξης είναι
// η καλύτερη εκτίμηση της πραγματικής πιθανότητας που υπάρχει, οπότε αυτό είναι το «πραγματικό» EV.

export const KELLY_DEFAULTS = {
  minN: 150,       // τουλάχιστον τόσα στοιχήματα με απόδοση έναρξης
  minEdge: 0.02,   // μέσο πλεονέκτημα τουλάχιστον +2%
  z: 2,            // και το κάτω όριο (μέσο − 2 τυπικά σφάλματα) πάνω από 0
  fraction: 0.25,  // ¼ Kelly
  capBet: 0.05,    // ποτέ πάνω από 5% του ταμείου σε ένα στοίχημα
  capTotal: 0.15,  // ποτέ πάνω από 15% του ταμείου σε ένα Σαββατοκύριακο
  step: 0.5,       // στρογγυλοποίηση προς τα κάτω σε 0,50€
};
// Όταν ξέρουμε μόνο μία απόδοση έναρξης (τη δική σου), υποθέτουμε γκανιότα 6%: συντηρητικό.
export const FALLBACK_OVERROUND = 1.06;

/** Δίκαιη απόδοση έναρξης για το σημείο. entry: { h, d, a }. manualClose: μία απόδοση (χωρίς τις άλλες δύο). */
export function fairClose(pick, entry, manualClose) {
  if (manualClose > 1) return manualClose * FALLBACK_OVERROUND;
  if (!entry || !['X', '1', '2'].includes(pick)) return null;
  const { h, d, a } = entry;
  const c = pick === 'X' ? d : pick === '1' ? h : a;
  if (!(c > 1)) return null;
  if (h > 1 && d > 1 && a > 1) {
    const over = 1 / h + 1 / d + 1 / a;
    return over > 1 ? c * over : c; // ήδη χωρίς γκανιότα (σπάνιο): όπως είναι
  }
  return c * FALLBACK_OVERROUND;
}

/** Πλεονέκτημα ενός στοιχήματος. null αν λείπει απόδοση έναρξης. */
export function betEdge(bet, entry) {
  const odds = Number(bet?.odds);
  if (!(odds > 1)) return null;
  const f = fairClose(bet.pick, entry, Number(bet.closeOdds));
  return f > 1 ? odds / f - 1 : null;
}

/**
 * Απόφαση: έχει αποδειχθεί πλεονέκτημα; edges: λίστα πλεονεκτημάτων (κλεισμένα στοιχήματα).
 * Επιστρέφει { n, mean, se, lower, unlocked, edge, checks }. edge = το κάτω όριο (συντηρητικό), 0 αν κλειδωμένο.
 */
export function kellyGate(edges, opts = {}) {
  const o = { ...KELLY_DEFAULTS, ...opts };
  const xs = edges.filter((x) => typeof x === 'number' && isFinite(x));
  const n = xs.length;
  const mean = n ? xs.reduce((a, b) => a + b, 0) / n : null;
  const sd = n > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : null;
  const se = sd != null ? sd / Math.sqrt(n) : null;
  const lower = se != null ? mean - o.z * se : null;
  const checks = {
    sample: n >= o.minN,
    edge: mean != null && mean >= o.minEdge,
    sure: lower != null && lower > 0,
  };
  const unlocked = checks.sample && checks.edge && checks.sure;
  return { n, mean, se, lower, unlocked, edge: unlocked ? Math.min(lower, mean) : 0, checks, minN: o.minN, minEdge: o.minEdge };
}

/** Ποσοστό ταμείου για ένα στοίχημα σε απόδοση odds με πλεονέκτημα edge: fraction × edge / (απόδοση − 1), με όριο. */
export function kellyFraction(odds, edge, opts = {}) {
  const o = { ...KELLY_DEFAULTS, ...opts };
  if (!(odds > 1) || !(edge > 0)) return 0;
  return Math.min(o.capBet, o.fraction * edge / (odds - 1));
}

const floorStep = (x, step) => Math.max(0, Math.floor(x / step + 1e-9) * step);

/**
 * Ποσά Kelly για πολλά στοιχήματα του ίδιου Σαββατοκύριακου.
 * gate: από kellyGate. bankroll: ταμείο €. oddsList: αποδόσεις. Αν το σύνολο ξεπερνά το capTotal, μειώνονται όλα αναλογικά.
 */
export function kellyStakes(oddsList, gate, bankroll, opts = {}) {
  const o = { ...KELLY_DEFAULTS, ...opts };
  if (!gate?.unlocked || !(bankroll > 0)) return oddsList.map(() => 0);
  const fr = oddsList.map((od) => kellyFraction(od, gate.edge, o));
  const tot = fr.reduce((a, b) => a + b, 0);
  const scale = tot > o.capTotal ? o.capTotal / tot : 1;
  return fr.map((f) => floorStep(bankroll * f * scale, o.step));
}

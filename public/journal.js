// Ημερολόγιο στοιχημάτων: καθαροί υπολογισμοί (χωρίς DOM), ώστε να ελέγχονται με tests.
// Κάθε εγγραφή: { id, key?, league?, leagueName?, flag?, home, away, kickoff, pick, odds, stake, status, pX?, note? }
//   status: 'won' | 'lost' | 'void' | null. null = «αυτόματα»: για Χ με γνωστό σκορ βγαίνει μόνο του, αλλιώς εκκρεμεί.

export const STATUS_LABEL = { won: 'Κέρδισε', lost: 'Χάθηκε', void: 'Άκυρο', pending: 'Εκκρεμεί' };
export const PICKS = ['X', '1', '2', 'Άλλο'];

const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : NaN; };
export const parseNum = num;

/** Νέο μοναδικό id. */
export const newId = () => `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Παλιές εγγραφές «Το έπαιξα» (χωρίς id/status) → μορφή ημερολογίου. Δεν χάνεται τίποτα. */
export function migrateBet(b) {
  if (!b || typeof b !== 'object') return null;
  const out = { ...b };
  if (!out.id) out.id = out.key || newId();
  if (!out.pick) out.pick = 'X';
  if (!('status' in out)) out.status = null;
  if (!(out.stake > 0)) out.stake = 1; // παλιό «κενό = 1 μονάδα»
  if (out.manual) { if (out.status == null) out.status = out.manual === 'won' ? 'won' : 'lost'; delete out.manual; }
  return out;
}

/** Αποτέλεσμα από σκορ, μόνο για Χ / 1 / 2. null = δεν βγαίνει αυτόματα. */
export function autoOutcome(pick, result) {
  if (!result) return null;
  let h = null;
  if (typeof result.hg === 'number' && typeof result.ag === 'number') h = Math.sign(result.hg - result.ag);
  else if (typeof result.draw === 'boolean' && pick === 'X') return result.draw ? 'won' : 'lost';
  if (h == null) return null;
  if (pick === 'X') return h === 0 ? 'won' : 'lost';
  if (pick === '1') return h > 0 ? 'won' : 'lost';
  if (pick === '2') return h < 0 ? 'won' : 'lost';
  return null;
}

/** Τελική κατάσταση: η δική σου επιλογή υπερισχύει, αλλιώς αυτόματο από σκορ, αλλιώς εκκρεμεί. */
export function outcomeOf(bet, result) {
  if (bet.status === 'won' || bet.status === 'lost' || bet.status === 'void') return { status: bet.status, src: 'manual' };
  const a = autoOutcome(bet.pick, result);
  return a ? { status: a, src: 'auto' } : { status: 'pending', src: null };
}

/** Κέρδος/ζημιά μιας εγγραφής. null όσο εκκρεμεί. */
export function betProfit(bet, status) {
  if (status === 'won') return bet.stake * (bet.odds - 1);
  if (status === 'lost') return -bet.stake;
  if (status === 'void') return 0;
  return null;
}

/**
 * Σύνολα. rows: [{ bet, status }].
 * Τα άκυρα δεν μετράνε ούτε στο ποντάρισμα ούτε στο ποσοστό επιτυχίας (το ποσό επιστρέφεται).
 */
export function journalStats(rows) {
  let staked = 0, returned = 0, won = 0, lost = 0, voided = 0, pending = 0, pendingStake = 0, oddsSum = 0, pSum = 0, pN = 0;
  for (const { bet, status } of rows) {
    if (status === 'pending') { pending++; pendingStake += bet.stake; continue; }
    if (status === 'void') { voided++; continue; }
    staked += bet.stake; oddsSum += bet.odds;
    if (bet.pX > 0) { pSum += bet.pX; pN++; }
    if (status === 'won') { won++; returned += bet.stake * bet.odds; } else lost++;
  }
  const settled = won + lost, profit = returned - staked;
  return {
    count: rows.length, settled, won, lost, voided, pending, pendingStake,
    staked, returned, profit,
    roi: staked > 0 ? profit / staked : null,
    hitRate: settled ? won / settled : null,
    avgOdds: settled ? oddsSum / settled : null,
    // Μέση πιθανότητα Χ του μοντέλου στα κλεισμένα: συγκρίνεται με το πόσα ήρθαν πραγματικά
    avgPX: pN ? pSum / pN : null, pXCount: pN,
  };
}

/**
 * Κλειδί Σαββατοκύριακου μιας ημέρας 'YYYY-MM-DD': η Δευτέρα της εβδομάδας του.
 * Η «αγωνιστική» πάει Τρίτη–Δευτέρα, ώστε τα ματς της Δευτέρας να μετράνε στο Σαββατοκύριακο που μόλις πέρασε.
 */
export function weekOf(dayKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dayKey))) return null;
  const [y, m, d] = dayKey.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const back = (wd + 6) % 7 || 7; // πόσες μέρες πίσω είναι η Δευτέρα της αγωνιστικής (Δευτέρα → 7)
  return new Date(Date.UTC(y, m - 1, d - back)).toISOString().slice(0, 10);
}
/** «Σ/Κ 05–06/12» από τη Δευτέρα της εβδομάδας. */
export function weekLabel(monday) {
  const [y, m, d] = monday.split('-').map(Number);
  const f = (n) => { const x = new Date(Date.UTC(y, m - 1, d + n)); return [String(x.getUTCDate()).padStart(2, '0'), String(x.getUTCMonth() + 1).padStart(2, '0')]; };
  const [sd, sm] = f(5), [kd, km] = f(6);
  return sm === km ? `Σ/Κ ${sd}–${kd}/${km}` : `Σ/Κ ${sd}/${sm}–${kd}/${km}`;
}

/** Ομαδοποίηση: keyFn(row) → κλειδί. Επιστρέφει [{ key, rows, stats }] με τη σειρά που δίνει το sort. */
export function groupStats(rows, keyFn) {
  const m = new Map();
  for (const r of rows) { const k = keyFn(r) ?? '—'; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  return [...m].map(([key, rs]) => ({ key, rows: rs, stats: journalStats(rs) }));
}

/** Έλεγχος φόρμας. Επιστρέφει { bet } ή { error, field }. */
export function validateBet(input) {
  const home = String(input.home ?? '').trim(), away = String(input.away ?? '').trim();
  if (!home) return { error: 'Γράψε τον αγώνα', field: 'home' };
  const odds = num(input.odds), stake = num(input.stake);
  if (!(odds > 1)) return { error: 'Η απόδοση πρέπει να είναι πάνω από 1', field: 'odds' };
  if (!(stake > 0)) return { error: 'Το ποσό πρέπει να είναι πάνω από 0', field: 'stake' };
  const status = ['won', 'lost', 'void'].includes(input.status) ? input.status : null;
  // Απόδοση έναρξης (προαιρετική, χειροκίνητη): υπερισχύει της αυτόματης
  const rawClose = String(input.closeOdds ?? '').trim();
  const closeOdds = rawClose ? num(rawClose) : null;
  if (rawClose && !(closeOdds > 1)) return { error: 'Η απόδοση έναρξης πρέπει να είναι πάνω από 1 (ή άφησέ την κενή)', field: 'closeOdds' };
  return { bet: { ...input, home, away, odds, stake, status, closeOdds, pick: PICKS.includes(input.pick) ? input.pick : 'X' } };
}

/** Εισαγωγή αντιγράφου: συγχώνευση ανά id (το αρχείο υπερισχύει για ίδιο id). */
export function mergeBets(current, incoming) {
  const map = new Map(current.map((b) => [b.id, b]));
  let added = 0, updated = 0;
  for (const raw of incoming) {
    const b = migrateBet(raw);
    if (!b || !(num(b.odds) > 1) || !b.home) continue;
    b.odds = num(b.odds); b.stake = num(b.stake) > 0 ? num(b.stake) : 1;
    if (map.has(b.id)) updated++; else added++;
    map.set(b.id, b);
  }
  return { bets: [...map.values()], added, updated };
}

// ---------- CLV: η απόδοση που πήρες σε σχέση με την απόδοση στην έναρξη ----------
// entry: { h, d, a, src, final } από το closing.json (ή αντίγραφο μέσα στο στοίχημα: bet.close).

/** Απόδοση έναρξης για το σημείο που παίχτηκε. null για «Άλλο» ή αν λείπει. */
export function closeOddsFor(pick, entry) {
  if (!entry) return null;
  const v = pick === 'X' ? entry.d : pick === '1' ? entry.h : pick === '2' ? entry.a : null;
  return v > 1 ? v : null;
}

/**
 * CLV ενός στοιχήματος. Η δική σου απόδοση έναρξης (closeOdds) υπερισχύει, μετά το closing.json, μετά το αντίγραφο στο στοίχημα.
 * Επιστρέφει { close, clv, src, final } ή null. clv = απόδοση / απόδοση έναρξης − 1.
 */
export function betClv(bet, entry) {
  const odds = num(bet?.odds);
  if (!(odds > 1)) return null;
  const manual = num(bet.closeOdds);
  if (manual > 1) return { close: manual, clv: odds / manual - 1, src: 'δική σου', final: true };
  for (const e of [entry, bet.close]) {
    if (!e) continue;
    // Αν το αντίγραφο στο στοίχημα είναι τελικό και το closing.json όχι, κράτα το τελικό
    if (e === entry && !e.final && bet.close?.final) continue;
    const c = closeOddsFor(bet.pick, e);
    if (c) return { close: c, clv: odds / c - 1, src: e.src || null, final: !!e.final };
  }
  return null;
}

/** Μέσο CLV και πόσες φορές πήρες καλύτερη απόδοση από την έναρξη. list: αριθμοί CLV. */
export function clvStats(list) {
  const xs = list.filter((x) => typeof x === 'number' && isFinite(x));
  return { n: xs.length, avg: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null, beat: xs.filter((x) => x > 0).length, worse: xs.filter((x) => x < 0).length };
}

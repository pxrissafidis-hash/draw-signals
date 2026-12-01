// Σεζόν: ποια χρονιά διαβάζουμε από το football-data.co.uk, χωρίς χειροκίνητη αλλαγή κάθε καλοκαίρι.
// Η σεζόν αλλάζει αυτόματα την 1η Ιουλίου (π.χ. 1/7/2027: "2627" -> "2728").
// Χειροκίνητη παράκαμψη: μεταβλητή περιβάλλοντος DS_SEASON (π.χ. "2728"), ή το πεδίο «season»
// στο κουμπί «Run workflow» του GitHub.

/** Κωδικός σεζόν από ημερομηνία: Νοέμβριος 2026 -> "2627", Ιούλιος 2027 -> "2728". */
export function seasonCode(d = new Date()) {
  const y = d.getUTCFullYear();
  const start = d.getUTCMonth() >= 6 ? y : y - 1;
  return String(start % 100).padStart(2, '0') + String((start + 1) % 100).padStart(2, '0');
}

/** Έγκυρος κωδικός: 4 ψηφία, δεύτερο έτος = πρώτο + 1 (π.χ. "2728", "9900"). */
export const isSeasonCode = (s) => /^\d{4}$/.test(s) && (+s.slice(0, 2) + 1) % 100 === +s.slice(2);

/** Μετακίνηση κατά k σεζόν: shiftSeason("2728", -1) -> "2627". */
export function shiftSeason(code, k) {
  const y = (((+code.slice(0, 2) + k) % 100) + 100) % 100;
  return String(y).padStart(2, '0') + String((y + 1) % 100).padStart(2, '0');
}

/** Οι n σεζόν ΠΡΙΝ από την code, από την παλαιότερη στη νεότερη. */
export const seasonsBefore = (code, n) => Array.from({ length: n }, (_, i) => shiftSeason(code, i - n));

/** "2728" -> "27/28" */
export const seasonLabel = (code) => `${code.slice(0, 2)}/${code.slice(2)}`;

/** Η σεζόν που ισχύει τώρα: η χειροκίνητη (DS_SEASON) αν δόθηκε, αλλιώς από την ημερομηνία. */
export function activeSeason(now = new Date(), env = process.env) {
  const o = String(env?.DS_SEASON ?? '').trim().replace('/', '');
  if (o) {
    if (!isSeasonCode(o)) throw new Error(`Μη έγκυρη σεζόν "${env.DS_SEASON}". Γράψε π.χ. 2728 ή 27/28.`);
    return o;
  }
  return seasonCode(now);
}

/**
 * Σύνοψη μιας σεζόν για το «προφίλ Χ» της επόμενης: αγώνες/ισοπαλίες ανά ομάδα και συνολικά.
 * results: [{home, away, hg, ag}]
 */
export function seasonSummary(results) {
  const teams = {};
  let matches = 0, draws = 0;
  for (const r of results) {
    if (typeof r.hg !== 'number' || typeof r.ag !== 'number') continue;
    const d = r.hg === r.ag ? 1 : 0;
    matches++; draws += d;
    for (const t of [r.home, r.away]) { const x = (teams[t] ??= [0, 0]); x[0]++; x[1] += d; }
  }
  return { matches, draws, teams };
}

/** Το σφάλμα είναι «το αρχείο δεν υπάρχει ακόμη» (HTTP 404) και όχι πρόβλημα δικτύου; */
export const isNotFound = (e) => /\b404\b/.test(String(e?.message ?? e));

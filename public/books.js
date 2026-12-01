// Σύγκριση στοιχηματικών για το Χ: ποια εταιρεία δίνει την περισσότερη απόδοση και πόσο πάνω από τον μέσο όρο.
// Καθαροί υπολογισμοί (χωρίς DOM), κοινοί για app, scripts και tests.

// Κωδικοί στηλών του football-data.co.uk (notes.txt) και ονόματα από άλλες πηγές.
export const BOOK_NAMES = {
  B365: 'Bet365', BFD: 'Betfred', BMGM: 'BetMGM', BV: 'BetVictor', BW: 'bwin', CL: 'Coral', LB: 'Ladbrokes',
  PS: 'Pinnacle', PP: 'Paddy Power', SKB: 'Sky Bet', WH: 'William Hill', IW: 'Interwetten', VC: 'VC Bet',
  '1XB': '1xBet', BFE: 'Betfair Exchange', BF: 'Betfair', P: 'Pinnacle', SK: 'Sky Bet', SO: 'Sporting Odds',
  SB: 'Sportingbet', SJ: 'Stan James', SY: 'Stanleybet', GB: 'Gamebookers', BS: 'Blue Square',
};
/** Ανταλλακτήρια: η απόδοση είναι πριν από την προμήθεια, οπότε δεν μπαίνουν στην «καλύτερη στοιχηματική». */
export const EXCHANGES = new Set(['Betfair Exchange', 'Betfair', 'Matchbook', 'Smarkets', 'Betdaq']);

const isOdd = (o) => typeof o === 'number' && isFinite(o) && o > 1;

/**
 * Αποδόσεις Χ ανά εταιρεία από μια γραμμή CSV του football-data. Βρίσκει κάθε τριάδα στηλών «<κωδ>H/<κωδ>D/<κωδ>A»,
 * εκτός από Max/Avg και τις αποδόσεις κλεισίματος (<κωδ>C…), ώστε να πιάνει και εταιρείες που θα προστεθούν αργότερα.
 */
export function booksFromRow(row) {
  const out = {};
  for (const col of Object.keys(row || {})) {
    const m = /^([A-Z0-9]+)D$/.exec(col);
    if (!m) continue;
    const code = m[1];
    if (code === 'Max' || code === 'Avg' || code === 'Bb' || code === 'BbMx' || code === 'BbAv') continue;
    if (!(code + 'H' in row) || !(code + 'A' in row)) continue;
    if (code.endsWith('C') && (code.slice(0, -1) + 'D') in row) continue; // κλείσιμο, π.χ. B365CD
    const v = parseFloat(row[col]);
    if (isOdd(v)) out[BOOK_NAMES[code] || code] = v;
  }
  return out;
}

/**
 * Γραμμές σύγκρισης, ταξινομημένες από τη μεγαλύτερη απόδοση.
 * odds: { d (μέση), dMax (καλύτερη αγοράς), books: {όνομα: απόδοση} }. mine: λίστα εταιρειών του χρήστη (κενή = όλες).
 * Επιστρέφει { rows:[{name, odds, vsAvg, exchange, mine, best}], avg, best, bestMine, marketMax }.
 */
export function compareBooks(odds = {}, mine = []) {
  const books = odds.books || {};
  const names = Object.keys(books).filter((n) => isOdd(books[n]));
  const bookies = names.filter((n) => !EXCHANGES.has(n));
  // Μέσος όρος: ο μέσος της αγοράς από την πηγή, αλλιώς ο μέσος των εταιρειών που έχουμε.
  const avg = isOdd(odds.d) && odds.src1x2 === 'Μέσος όρος αγοράς' ? odds.d
    : bookies.length ? bookies.reduce((s, n) => s + books[n], 0) / bookies.length : isOdd(odds.d) ? odds.d : null;
  const mineSet = new Set(mine || []);
  const pick = (list) => list.reduce((b, n) => (!b || books[n] > books[b] || (books[n] === books[b] && n < b) ? n : b), null);
  const best = pick(bookies);
  const bestMine = mineSet.size ? pick(bookies.filter((n) => mineSet.has(n))) : best;
  const rows = names.map((n) => ({
    name: n, odds: books[n], vsAvg: avg ? books[n] / avg - 1 : null,
    exchange: EXCHANGES.has(n), mine: mineSet.size ? mineSet.has(n) : true, best: n === best,
  })).sort((a, b) => b.odds - a.odds || a.name.localeCompare(b.name));
  const marketMax = isOdd(odds.dMax) ? odds.dMax : null;
  return { rows, avg, best: best ? { name: best, odds: books[best] } : null, bestMine: bestMine ? { name: bestMine, odds: books[bestMine] } : null, marketMax };
}

/** Η καλύτερη απόδοση Χ που ξέρουμε για έναν αγώνα (για ειδοποιήσεις): εταιρεία, αλλιώς max αγοράς, αλλιώς μέση. */
export function bestX(odds = {}) {
  const c = compareBooks(odds);
  const cands = [];
  if (c.best) cands.push({ odds: c.best.odds, name: c.best.name });
  if (isOdd(odds.dMax)) cands.push({ odds: odds.dMax, name: 'καλύτερη αγοράς' });
  if (!cands.length && isOdd(odds.d)) cands.push({ odds: odds.d, name: odds.src1x2 || 'μέση' });
  return cands.sort((a, b) => b.odds - a.odds)[0] || null;
}

/** Όλες οι εταιρείες που εμφανίζονται στα δεδομένα (για τη λίστα «Οι εταιρείες μου»). */
export function allBookNames(data) {
  const s = new Set();
  for (const L of data?.leagues || []) for (const f of L.fixtures || []) for (const n of Object.keys(f.odds?.books || {})) if (!EXCHANGES.has(n)) s.add(n);
  return [...s].sort((a, b) => a.localeCompare(b));
}

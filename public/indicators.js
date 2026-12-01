// Νέοι δείκτες για το Χ: κίνηση απόδοσης, διαφορά ανάμεσα σε εταιρείες, κίνητρο βαθμολογίας, κούραση,
// ντέρμπι και (χειροκίνητα) απουσίες επιθετικών. Καθαροί υπολογισμοί (χωρίς DOM), κοινοί για app, scripts και tests.
import { matchStakes, ZONES } from './motivation.js';

const isOdd = (o) => typeof o === 'number' && isFinite(o) && o > 1;
const isNum = (v) => typeof v === 'number' && isFinite(v);

/** Πιθανότητα Χ χωρίς το κέρδος της εταιρείας, από αποδόσεις {h, d, a}. */
export function pxOf(o) {
  if (!o || !isOdd(o.h) || !isOdd(o.d) || !isOdd(o.a)) return null;
  return (1 / o.d) / (1 / o.h + 1 / o.d + 1 / o.a);
}

// ---------- 1. Κίνηση απόδοσης ----------
/**
 * Πόσο άλλαξε η πιθανότητα Χ από την πρώτη απόδοση που είδαμε μέχρι τώρα (μονάδες πιθανότητας).
 * Θετικό = το Χ «έπεσε» (η απόδοση μίκρυνε, η αγορά το βλέπει πιο πιθανό).
 * Μετράμε σε πιθανότητα χωρίς κέρδος εταιρείας, ώστε να μη μας μπερδεύει αν άλλαξε μόνο η γκανιότα.
 */
export function oddsMove(open, now) {
  const a = pxOf(open), b = pxOf(now);
  return a == null || b == null ? null : b - a;
}

// ---------- 2. Διαφορά ανάμεσα σε εταιρείες ----------
/**
 * Πόσο πιο ψηλά δίνει το Χ η καλύτερη εταιρεία σε σχέση με τον μέσο όρο (0.08 = 8% πάνω).
 * best: καλύτερη απόδοση Χ, avg: μέση απόδοση Χ.
 */
export function bookSpread(best, avg) {
  return isOdd(best) && isOdd(avg) ? best / avg - 1 : null;
}

/**
 * «Έξυπνο χρήμα»: πιθανότητα Χ στο ανταλλακτήριο ή στην Pinnacle (που δέχονται μεγάλους παίκτες) μείον
 * πιθανότητα Χ στον μέσο όρο των εταιρειών. Θετικό = οι «σοβαροί» το βλέπουν πιο πιθανό από τις υπόλοιπες.
 */
export function sharpGap(sharp, avg) {
  const a = pxOf(sharp), b = pxOf(avg);
  return a == null || b == null ? null : a - b;
}

// ---------- 3. Κίνητρο βαθμολογίας ----------
/** Πόσες από τις δύο ομάδες δεν παίζουν πια για τίποτα (0, 1, 2). null αν δεν υπολογίζεται (π.χ. Super League). */
export function stakesCount(code, seenResults, home, away) {
  if (!ZONES[code]) return null;
  const st = matchStakes(code, seenResults, home, away);
  if (!st.home || !st.away) return null;
  return (st.home.nothing ? 1 : 0) + (st.away.nothing ? 1 : 0);
}

// ---------- 4. Κούραση ----------
export const REST_CAP = 14; // μετά από 2 εβδομάδες (π.χ. διακοπή για εθνικές ομάδες) δεν έχει σημασία πόσες ακριβώς
/**
 * Μέρες ξεκούρασης μιας ομάδας πριν από τον αγώνα: από τον τελευταίο αγώνα της σε ΟΠΟΙΑΔΗΠΟΤΕ διοργάνωση.
 * games: [{ d: ISO, c: διοργάνωση }] της ομάδας (πρωτάθλημα, Ευρώπη, κύπελλο). Επιστρέφει { days, comp, at } ή null.
 */
export function restOf(games, kickoff) {
  const k = Date.parse(kickoff);
  if (!isFinite(k)) return null;
  let last = null;
  for (const g of games || []) {
    const t = Date.parse(g.d);
    // Ίδια μέρα = ο ίδιος αγώνας (π.χ. ώρα σε άλλη ζώνη), οπότε μετράνε μόνο όσοι τελείωσαν τουλάχιστον 20 ώρες πριν
    if (isFinite(t) && t < k - 20 * 3600e3 && (!last || t > last.t)) last = { t, c: g.c };
  }
  if (!last) return null;
  return { days: Math.min(REST_CAP, Math.floor((k - last.t) / 864e5)), comp: last.c, at: new Date(last.t).toISOString() };
}

/** Το πιο κουρασμένο από τα δύο: οι λιγότερες μέρες ξεκούρασης. */
export function minRest(h, a) {
  return h && a ? Math.min(h.days, a.days) : null;
}

/** Επόμενος αγώνας σε άλλη διοργάνωση μέσα σε `days` μέρες μετά (π.χ. Ευρώπη την Τετάρτη = πιθανό ροτέισον). */
export function nextOther(games, kickoff, days = 4) {
  const k = Date.parse(kickoff);
  let best = null;
  for (const g of games || []) {
    const t = Date.parse(g.d);
    if (g.c !== 'league' && t > k + 20 * 3600e3 && t <= k + days * 864e5 && (!best || t < Date.parse(best.d))) best = g;
  }
  return best;
}

// ---------- 5. Ντέρμπι ----------
// Τοπικά ντέρμπι και μεγάλες κόντρες, με τα ονόματα του football-data. Η σειρά (γηπεδούχος/φιλοξενούμενη) δεν μετράει.
// Λείπει κάποιο; Πρόσθεσέ το εδώ (χειροκίνητη εναλλακτική: ο διακόπτης «Ντέρμπι» στην Ανάλυση του αγώνα).
export const DERBIES = {
  E0: [['Man United', 'Man City'], ['Man United', 'Liverpool'], ['Liverpool', 'Everton'], ['Arsenal', 'Tottenham'], ['Arsenal', 'Chelsea'],
    ['Chelsea', 'Tottenham'], ['Chelsea', 'Fulham'], ['West Ham', 'Tottenham'], ['West Ham', 'Chelsea'], ['West Ham', 'Arsenal'], ['West Ham', 'Millwall'],
    ['Crystal Palace', 'Brighton'], ['Newcastle', 'Sunderland'], ['Aston Villa', 'Birmingham'], ['Aston Villa', 'Wolves'], ['West Brom', 'Wolves'],
    ['Fulham', 'Brentford'], ['Southampton', 'Bournemouth'], ["Nott'm Forest", 'Leicester'], ["Nott'm Forest", 'Derby'], ['Sheffield United', 'Sheffield Weds'], ['Leeds', 'Man United']],
  SP1: [['Real Madrid', 'Ath Madrid'], ['Real Madrid', 'Barcelona'], ['Barcelona', 'Espanol'], ['Sevilla', 'Betis'], ['Ath Bilbao', 'Sociedad'],
    ['Valencia', 'Levante'], ['Valencia', 'Villarreal'], ['Real Madrid', 'Getafe'], ['Real Madrid', 'Vallecano'], ['Ath Madrid', 'Vallecano'], ['Ath Madrid', 'Getafe'],
    ['Getafe', 'Leganes'], ['Celta', 'La Coruna'], ['Ath Bilbao', 'Alaves'], ['Ath Bilbao', 'Osasuna'], ['Sociedad', 'Osasuna'], ['Alaves', 'Sociedad'],
    ['Ath Bilbao', 'Santander'], ['Malaga', 'Granada'], ['Sevilla', 'Cadiz'], ['Betis', 'Cadiz'], ['Las Palmas', 'Tenerife'], ['Mallorca', 'Barcelona']],
  I1: [['Inter', 'Milan'], ['Juventus', 'Torino'], ['Roma', 'Lazio'], ['Genoa', 'Sampdoria'], ['Inter', 'Juventus'], ['Milan', 'Juventus'],
    ['Napoli', 'Roma'], ['Napoli', 'Juventus'], ['Fiorentina', 'Juventus'], ['Atalanta', 'Brescia'], ['Verona', 'Chievo'], ['Fiorentina', 'Empoli'],
    ['Lecce', 'Bari'], ['Sassuolo', 'Bologna'], ['Parma', 'Bologna'], ['Cagliari', 'Napoli'], ['Como', 'Monza'], ['Inter', 'Napoli']],
  F1: [['Paris SG', 'Marseille'], ['Lyon', 'St Etienne'], ['Nice', 'Monaco'], ['Lille', 'Lens'], ['Paris SG', 'Paris FC'], ['Rennes', 'Nantes'],
    ['Rennes', 'Brest'], ['Rennes', 'Lorient'], ['Brest', 'Lorient'], ['Rennes', 'Guingamp'], ['Lyon', 'Marseille'], ['Marseille', 'Nice'],
    ['Montpellier', 'Nimes'], ['Bordeaux', 'Toulouse'], ['Metz', 'Nancy'], ['Caen', 'Le Havre'], ['Strasbourg', 'Metz'], ['Marseille', 'Monaco']],
  G1: [['Olympiakos', 'Panathinaikos'], ['Olympiakos', 'AEK'], ['AEK', 'Panathinaikos'], ['PAOK', 'Aris'], ['PAOK', 'Olympiakos'], ['PAOK', 'AEK'],
    ['PAOK', 'Panathinaikos'], ['Iraklis', 'Aris'], ['Iraklis', 'PAOK'], ['OFI Crete', 'Ergotelis'], ['Aris', 'Olympiakos'], ['Aris', 'Panathinaikos'], ['Aris', 'AEK']],
  I2: [['Genoa', 'Sampdoria'], ['Palermo', 'Catania'], ['Bari', 'Lecce'], ['Bari', 'Foggia'], ['Catanzaro', 'Cosenza'], ['Cosenza', 'Reggina'],
    ['Salernitana', 'Avellino'], ['Benevento', 'Avellino'], ['Salernitana', 'Benevento'], ['Modena', 'Reggiana'], ['Pisa', 'Spezia'], ['Pisa', 'Livorno'],
    ['Padova', 'Venezia'], ['Padova', 'Vicenza'], ['Vicenza', 'Verona'], ['Cittadella', 'Padova'], ['Cremonese', 'Brescia'], ['Ascoli', 'Ternana'],
    ['Cesena', 'Rimini'], ['Parma', 'Reggiana'], ['Brescia', 'Feralpisalo'], ['Juve Stabia', 'Avellino'], ['Juve Stabia', 'Salernitana'], ['Carrarese', 'Spezia'], ['Carrarese', 'Pisa'], ['Mantova', 'Cremonese']],
  SP2: [['Sp Gijon', 'Oviedo'], ['Las Palmas', 'Tenerife'], ['Zaragoza', 'Huesca'], ['Mirandes', 'Burgos'], ['Almeria', 'Granada'], ['Malaga', 'Granada'],
    ['Cordoba', 'Malaga'], ['Eibar', 'Alaves'], ['Eldense', 'Elche'], ['Racing Ferrol', 'La Coruna'], ['Santander', 'Sp Gijon'], ['Leganes', 'Alcorcon'],
    ['Cadiz', 'Malaga'], ['Almeria', 'Malaga'], ['Albacete', 'Cartagena'], ['Elche', 'Cartagena'], ['Valladolid', 'Burgos'], ['Girona', 'Andorra'], ['Castellon', 'Villarreal B']],
  SC1: [['Dunfermline', 'Raith Rvs'], ['Partick', 'Queens Park'], ['Inverness C', 'Ross County'], ['Dundee', 'Dundee United'], ['Morton', 'St Mirren'],
    ['Ayr', 'Kilmarnock'], ['Falkirk', 'Livingston'], ['Hamilton', 'Airdrie Utd'], ['Arbroath', 'Montrose'], ['Morton', 'Partick'], ['Ayr', 'Queens Park'], ['Raith Rvs', 'Cove Rangers']],
  F2: [['Metz', 'Nancy'], ['Ajaccio', 'Bastia'], ['Caen', 'Le Havre'], ['Annecy', 'Grenoble'], ['Paris FC', 'Red Star'], ['Montpellier', 'Nimes'],
    ['Sochaux', 'Dijon'], ['Guingamp', 'Laval'], ['St Etienne', 'Clermont'], ['Valenciennes', 'Dunkerque'], ['Amiens', 'Quevilly Rouen'], ['Bastia', 'Ajaccio GFCO'],
    ['Rodez', 'Pau FC'], ['Bordeaux', 'Pau FC'], ['Troyes', 'Reims'], ['Boulogne', 'Dunkerque'], ['Nantes', 'Laval']],
};

/** Είναι ντέρμπι; Ψάχνει πρώτα στο πρωτάθλημα του αγώνα, μετά σε όλα (για ομάδες που ανέβηκαν / έπεσαν). */
export function isDerby(code, home, away) {
  const hit = (list) => (list || []).some(([a, b]) => (a === home && b === away) || (a === away && b === home));
  return hit(DERBIES[code]) || Object.values(DERBIES).some(hit);
}

// ---------- Αποτελέσματα ελέγχου ----------
// Συμπληρώνονται από τα αποτελέσματα του scripts/indicators-research.mjs (εκπαίδευση 21/22–23/24, έλεγχος 24/25 και μετά).
// rank: true = μπαίνει στην κατάταξη σημάτων. Μπαίνει μόνο ό,τι πρόσθεσε Χ πέρα από την ίδια απόδοση στον έλεγχο.
export const RESEARCH = {
  date: null,
};

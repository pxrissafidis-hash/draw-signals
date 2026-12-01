// Ποιο κριτήριο σχετίζεται περισσότερο με το Χ: καθαροί υπολογισμοί (χωρίς DOM), κοινοί για app, script και tests.
// Μετράμε σε ΟΛΟΥΣ τους αγώνες (όχι μόνο στα κερδισμένα): αν κοιτάξεις μόνο όσα ήρθαν Χ, κάθε κριτήριο
// μοιάζει «καλό», γιατί δεν βλέπεις πόσες φορές είχε την ίδια τιμή και δεν ήρθε Χ.
//
// Δείγμα (sample): { px, close, under, team, since, elo, xg, pxc, move, sharp, spread, stakes, rest, derby, draw: true|false, season? }.
// Ό,τι λείπει = null.
import { pxOf, oddsMove, bookSpread, sharpGap, stakesCount, restOf, minRest, isDerby } from './indicators.js';

export const CRITERIA = [
  { key: 'px', label: 'Πιθανότητα Χ (αγορά)', dir: 1, fmt: 'pct', hint: 'Πόσο πιθανό βρίσκουν το Χ οι στοιχηματικές. Βγαίνει από τις αποδόσεις τους, αφού αφαιρεθεί το κέρδος τους.' },
  { key: 'under', label: 'Under 2.5', dir: 1, fmt: 'pct', hint: 'Πόσο πιθανό βρίσκουν οι στοιχηματικές να μπουν 0 έως 2 γκολ. Ψηλό = κλειστό ματς με λίγα γκολ.' },
  { key: 'close', label: 'Ισοδυναμία ομάδων (αποδόσεις 1–2)', dir: -1, fmt: 'pct', hint: 'Πόσο ισάξιες είναι οι ομάδες: η διαφορά ανάμεσα στην πιθανότητα να κερδίσει ο γηπεδούχος (1) και ο φιλοξενούμενος (2). Μικρή διαφορά = κανένα φαβορί.' },
  { key: 'elo', label: 'Ισοδυναμία ομάδων (Elo)', dir: -1, fmt: 'num', unit: 'βαθμοί', rank: false, note: 'Έλεγχος 2024–2026: σε αγώνες με ίδια πιθανότητα Χ από τις αποδόσεις, οι πιο ισοδύναμες κατά Elo ομάδες έφεραν Χ μόλις +0,5 στους 100 πιο συχνά (θόρυβος). Οι στοιχηματικές το έχουν ήδη μετρήσει, γι\'αυτό δεν μπαίνει στην κατάταξη.', hint: 'Πόσο ισάξιες είναι οι ομάδες με βάση ΜΟΝΟ τα αποτελέσματά τους (βαθμολογία Elo, μαζί με το πλεονέκτημα έδρας), χωρίς αποδόσεις. Μικρή διαφορά = ισοδύναμες ομάδες.' },
  { key: 'xg', label: 'Χαμηλό xG (από σουτ)', dir: -1, fmt: 'dec', unit: 'γκολ', rank: false, note: 'Έλεγχος 2024–2026: σε αγώνες με ίδια πιθανότητα Χ από τις αποδόσεις, το χαμηλό xG έφερε Χ μόλις +0,1 στους 100 πιο συχνά (θόρυβος). Οι στοιχηματικές το έχουν ήδη μετρήσει, γι\'αυτό δεν μπαίνει στην κατάταξη.', hint: 'Πόσα γκολ «αξίζουν» να βάλουν μαζί οι δύο ομάδες, από τα σουτ που κάνουν και δέχονται (τελευταίοι 10 αγώνες). Χαμηλό = λίγες φάσεις. Εκτίμηση από σουτ, όχι το επίσημο xG, ώστε να υπάρχει σε όλα τα πρωταθλήματα.' },
  { key: 'move', label: 'Κίνηση απόδοσης Χ', dir: 1, fmt: 'pp', unit: 'μονάδες', expKey: 'pxc', rank: false, note: 'Έλεγχος 5 σεζόν (16.514 αγώνες): όπου το Χ έπεσε ≥2 μονάδες μέσα στην εβδομάδα ήρθε Χ 28,5%, όσο ακριβώς έδιναν οι αποδόσεις της σέντρας (28,4%). Η πτώση είναι ήδη μέσα στη νέα απόδοση· όταν τη βλέπεις, η καλή τιμή έχει φύγει (ROI στη σέντρα −15,6% στις σεζόν 21–24, +1,4% μετά). Δεν μπαίνει στην κατάταξη.', hint: 'Πόσο άλλαξε η πιθανότητα Χ από τις πρώτες αποδόσεις μέχρι τη σέντρα. Θετικό = η απόδοση του Χ έπεσε μέσα στην εβδομάδα (η αγορά το βλέπει πιο πιθανό). Το «περίμεναν» εδώ είναι οι αποδόσεις της σέντρας, γιατί αυτές είναι διαθέσιμες όταν ξέρεις την κίνηση.' },
  { key: 'sharp', label: 'Ανταλλακτήριο / Pinnacle vs υπόλοιπες', dir: 1, fmt: 'pp', unit: 'μονάδες', rank: false, note: 'Έλεγχος: όπου το ανταλλακτήριο/Pinnacle έβλεπε το Χ ≥1 μονάδα πιο πιθανό από τις υπόλοιπες, ήρθε Χ +1,5 (σεζόν 21–24) και +1,7 (μετά) στους 100 πάνω από τους άλλους αγώνες. Σταθερά θετικό αλλά μέσα στο περιθώριο τύχης (±3), και στη μέση απόδοση ROI −3,6%. Ένδειξη, όχι απόδειξη: δεν μπαίνει στην κατάταξη.', hint: 'Πιθανότητα Χ στο ανταλλακτήριο Betfair (ή στην Pinnacle) μείον τον μέσο όρο των εταιρειών. Εκεί παίζουν οι μεγάλοι παίκτες, οπότε θετικό = οι «σοβαροί» βλέπουν το Χ πιο πιθανό από τις υπόλοιπες.' },
  { key: 'spread', label: 'Διαφορά εταιρειών στο Χ', dir: 1, fmt: 'pct', rank: false, note: 'Έλεγχος: όταν μία εταιρεία δίνει το Χ ≥8% πάνω από τον μέσο όρο, το Χ ήρθε ΛΙΓΟΤΕΡΟ από όσο περίμενε η αγορά (−1,4 στους 100), και ακόμα και στην καλύτερη απόδοση το ROI ήταν −11,8% στις πρόσφατες σεζόν. Η απόδοση που ξεχωρίζει δεν είναι «δώρο». Δεν μπαίνει στην κατάταξη.', hint: 'Πόσο πιο ψηλά δίνει το Χ η καλύτερη εταιρεία σε σχέση με τον μέσο όρο. Ψηλό = μία εταιρεία ξεχωρίζει.' },
  { key: 'stakes', label: 'Ομάδες χωρίς βαθμολογικό κίνητρο', dir: 1, fmt: 'count', rank: false, note: 'Έλεγχος: όταν ΜΟΝΟ η μία ομάδα δεν παίζει για τίποτα, ήρθε Χ 20% ενώ η αγορά περίμενε 24,8% (−5,4 στους 100, ίδιο και στις παλιές και στις πρόσφατες σεζόν). Είναι ο μόνος νέος δείκτης που επιβεβαιώθηκε, και δείχνει προς τα κάτω: τέτοιοι αγώνες χάνουν 5 μονάδες στο σκορ της κατάταξης. Όταν καμία από τις δύο δεν παίζει για τίποτα: 29% vs 27%, πολύ μικρό δείγμα (116 αγώνες).', hint: 'Πόσες από τις δύο ομάδες δεν παίζουν πια για τίποτα: μαθηματικά δεν φτάνουν σε Ευρώπη ή άνοδο και δεν κινδυνεύουν να πέσουν. Εμφανίζεται μόνο στις τελευταίες αγωνιστικές. Η Super League δεν μετράει (play-off / play-out).' },
  { key: 'rest', label: 'Κούραση (μέρες ξεκούρασης)', dir: -1, fmt: 'num', unit: 'μέρες', rank: false, note: 'Έλεγχος (με Ευρώπη και κύπελλα από ESPN): ομάδες με ≤3 μέρες ξεκούραση έφεραν Χ όσο περίμενε η αγορά (−1,6 στις σεζόν 21–24, +1,0 μετά). Οι στοιχηματικές το έχουν ήδη υπολογίσει. Δεν μπαίνει στην κατάταξη.', hint: 'Πόσες μέρες έχει η πιο κουρασμένη από τις δύο ομάδες από τον προηγούμενο αγώνα της σε οποιαδήποτε διοργάνωση (πρωτάθλημα, Ευρώπη, κύπελλο). Λίγες μέρες = κουρασμένη ομάδα.' },
  { key: 'derby', label: 'Ντέρμπι', dir: 1, fmt: 'yesno', rank: false, note: 'Έλεγχος (1.067 ντέρμπι): Χ 26,1% vs 26,6% που περίμενε η αγορά. Η φήμη ότι «τα ντέρμπι κλείνουν» είναι ήδη μέσα στην απόδοση. Δεν μπαίνει στην κατάταξη.', hint: 'Τοπικό ντέρμπι ή μεγάλη κόντρα (π.χ. Ολυμπιακός–Παναθηναϊκός, Ίντερ–Μίλαν). Η λίστα είναι χειροποίητη.' },
  { key: 'abs', label: 'Λείπει βασικός επιθετικός (δική σου σημείωση)', dir: 1, fmt: 'count', rank: false, hint: 'Σε πόσες από τις δύο ομάδες σημείωσες ότι λείπει βασικός επιθετικός (διακόπτης στην Ανάλυση του αγώνα). Δεν υπάρχει δωρεάν πηγή για όλους τους αγώνες, οπότε φαίνεται μόνο στα «Δικά μου».' },
  { key: 'team', label: 'Ποσοστό Χ ομάδων', dir: 1, fmt: 'pct', hint: 'Πόσο συχνά έφεραν Χ οι δύο ομάδες φέτος, μέχρι πριν από αυτόν τον αγώνα.' },
  { key: 'since', label: '«Χ που αργεί»', dir: 1, fmt: 'num', hint: 'Πόσους αγώνες έχουν οι δύο ομάδες να φέρουν Χ. Η ιδέα ότι μια ομάδα «χρωστάει» Χ.' },
];
export const CRIT_BY_KEY = Object.fromEntries(CRITERIA.map((c) => [c.key, c]));

const isOdd = (o) => typeof o === 'number' && isFinite(o) && o > 1;
const isNum = (v) => typeof v === 'number' && isFinite(v);

/** Τιμές κριτηρίων από αποδόσεις {h, d, a, over, under}. */
export function critFromOdds(o = {}) {
  const out = { px: null, close: null, under: null };
  if (isOdd(o.h) && isOdd(o.d) && isOdd(o.a)) {
    const s = 1 / o.h + 1 / o.d + 1 / o.a;
    out.px = 1 / o.d / s;
    out.close = Math.abs(1 / o.h / s - 1 / o.a / s);
  }
  if (isOdd(o.over) && isOdd(o.under)) out.under = (1 / o.under) / (1 / o.under + 1 / o.over);
  return out;
}

/** Τιμές κριτηρίων τη στιγμή που βλέπεις τον αγώνα, για να μείνουν στο στοίχημα του ημερολογίου. */
export function critSnapshot(odds, ev) {
  const c = critFromOdds(odds || {});
  const p = ev?.crit?.propensity;
  if (p?.home?.known && p?.away?.known) {
    c.team = (p.home.rate + p.away.rate) / 2;
    if (p.home.since != null || p.away.since != null) c.since = ((p.home.since ?? p.home.played) + (p.away.since ?? p.away.played)) / 2;
  }
  if (ev?.ratings) Object.assign(c, ratingCrit(ev.ratings.home, ev.ratings.away));
  // Νέοι δείκτες (κίνηση, εταιρείες, κίνητρο, κούραση, ντέρμπι), όπως τους υπολόγισε το app για τον αγώνα
  for (const k of ['move', 'sharp', 'spread', 'stakes', 'rest', 'derby', 'abs']) if (isNum(ev?.ind?.[k])) c[k] = ev.ind[k];
  return Object.values(c).some((v) => v != null) ? c : null;
}
/**
 * Χωρίζει τους αγώνες σε nb ομάδες περίπου ίσου μεγέθους με βάση την τιμή του κριτηρίου.
 * Ίδιες τιμές μένουν πάντα στην ίδια ομάδα. Επιστρέφει από την ΠΙΟ ευνοϊκή για Χ προς τη λιγότερο ευνοϊκή.
 */
export function bucketize(list, key, dir = 1, nb = 5, expKey = 'px') {
  const xs = list.filter((s) => isNum(s[key]) && typeof s.draw === 'boolean').sort((a, b) => a[key] - b[key]);
  const n = xs.length;
  if (!n) return [];
  nb = Math.max(1, Math.min(nb, n));
  const groups = [];
  let start = 0;
  for (let g = 1; g <= nb && start < n; g++) {
    let end = g === nb ? n : Math.round((g * n) / nb);
    if (end <= start) continue;
    while (end < n && xs[end][key] === xs[end - 1][key]) end++; // κράτα τις ίδιες τιμές μαζί
    groups.push(xs.slice(start, end));
    start = end;
  }
  const out = groups.map((g) => {
    const draws = g.filter((s) => s.draw).length;
    const withPx = g.filter((s) => isNum(s[expKey]));
    return {
      lo: g[0][key], hi: g[g.length - 1][key], n: g.length, draws,
      rate: draws / g.length,
      // Τι «περίμενε» η αγορά στους ίδιους αγώνες (μέση πιθανότητα Χ)
      exp: withPx.length ? withPx.reduce((a, s) => a + s[expKey], 0) / withPx.length : null,
      expN: withPx.length,
    };
  });
  return dir < 0 ? out : out.reverse();
}

/** Πόσες ομάδες έχει νόημα να φτιάξουμε για ένα δείγμα n αγώνων. */
export const bucketCount = (n) => (n >= 250 ? 5 : n >= 60 ? 3 : 2);

/**
 * Ανάλυση ενός κριτηρίου.
 * lift: Χ% στο πιο ευνοϊκό κομμάτι μείον Χ% στο λιγότερο ευνοϊκό (μονάδες ποσοστού). Μεγάλο = σχετίζεται πολύ με το Χ.
 * edge: στο πιο ευνοϊκό κομμάτι, πόσο πιο συχνά ήρθε Χ από όσο περίμενε η αγορά. ~0 = η αγορά το έχει ήδη μετρήσει.
 */
export function analyzeCriterion(samples, c, nb) {
  const valid = samples.filter((s) => isNum(s[c.key]) && typeof s.draw === 'boolean');
  const buckets = bucketize(valid, c.key, c.dir, nb ?? bucketCount(valid.length), c.expKey || 'px');
  const best = buckets[0], worst = buckets[buckets.length - 1];
  const lift = buckets.length >= 2 ? best.rate - worst.rate : null;
  // Η σύγκριση με την αγορά μόνο όταν σχεδόν όλοι οι αγώνες του κομματιού έχουν αποδόσεις
  const edge = best && best.exp != null && best.expN >= 0.95 * best.n ? best.rate - best.exp : null;
  return { key: c.key, n: valid.length, buckets, lift, edge };
}

/** Ανάλυση όλων των κριτηρίων, ταξινομημένη από το πιο ισχυρό. */
export function analyzeAll(samples, { nb, seasons = false } = {}) {
  const valid = samples.filter((s) => typeof s.draw === 'boolean');
  const draws = valid.filter((s) => s.draw).length;
  const crit = CRITERIA.map((c) => {
    const a = analyzeCriterion(valid, c, nb);
    if (seasons) {
      // Σε βάθος χρόνου: η ίδια μέτρηση ανά σεζόν (σε 3 κομμάτια, για σταθερό δείγμα)
      const ss = [...new Set(valid.map((s) => s.season).filter(Boolean))].sort();
      a.perSeason = ss.map((season) => {
        const r = analyzeCriterion(valid.filter((s) => s.season === season), c, 3);
        return { season, n: r.n, lift: r.lift, edge: r.edge };
      }).filter((x) => x.n > 0);
    }
    return a;
  }).filter((a) => a.n > 0);
  crit.sort((a, b) => (b.lift ?? -Infinity) - (a.lift ?? -Infinity));
  return { n: valid.length, draws, base: valid.length ? draws / valid.length : null, crit };
}

/**
 * Από αποτελέσματα μιας σεζόν (χρονολογικά), δείγματα με ό,τι ήταν γνωστό ΠΡΙΝ από κάθε αγώνα.
 * rows: [{ home, away, hg, ag, odds:{h,d,a,over,under} }]
 */
export function samplesFromSeason(rows, { season = null, minGames = 4, ratings = null, code = null, games = null } = {}) {
  const st = {};
  const out = [];
  const seen = [];
  const R = ratings || newRatings();
  newSeason(R);
  for (const r of rows) {
    if (!r.home || !r.away || !isNum(r.hg) || !isNum(r.ag)) continue;
    const h = (st[r.home] ||= { p: 0, d: 0, since: 0 }), a = (st[r.away] ||= { p: 0, d: 0, since: 0 });
    const known = h.p >= minGames && a.p >= minGames;
    const draw = r.hg === r.ag;
    out.push({
      ...critFromOdds(r.odds || {}),
      team: known ? (h.d / h.p + a.d / a.p) / 2 : null,
      since: known ? (h.since + a.since) / 2 : null,
      ...ratingCrit(teamRating(R, r.home), teamRating(R, r.away)),
      ...indicatorCrit(r, { code, seen, games }),
      draw, season,
    });
    seen.push(r);
    for (const t of [h, a]) { t.p++; if (draw) { t.d++; t.since = 0; } else t.since++; }
    updateRatings(R, r);
  }
  return out;
}

// ---------- Ισοδυναμία (Elo) και xG ----------
// Elo: κάθε ομάδα έχει βαθμούς (μέσος όρος 1500). Μετά από κάθε αγώνα ο νικητής παίρνει βαθμούς από τον ηττημένο,
// περισσότερους αν ήταν αουτσάιντερ ή κέρδισε με πολλά γκολ. Περνάει από σεζόν σε σεζόν (με λίγη επιστροφή στο 1500),
// ώστε να ξέρει από την 1η αγωνιστική. Δεν χρησιμοποιεί αποδόσεις.
export const ELO = { k: 20, home: 60, start: 1500, promoted: 1420, carry: 0.8, minGames: 4 };
// xG από σουτ: το πραγματικό xG (Understat, FBref) δεν επιτρέπει αυτόματη λήψη και δεν υπάρχει δωρεάν για τη Super League,
// οπότε το εκτιμούμε από τα σουτ του football-data: κάθε σουτ ~0,03 γκολ και κάθε σουτ στην εστία ~0,25 επιπλέον
// (δίνει ~1,4 γκολ ανά ομάδα, όσο ο μέσος όρος). Μέσος όρος των τελευταίων XG_WINDOW αγώνων, αφού η ομάδα παίξει XG_MIN.
export const XG_WINDOW = 10, XG_MIN = 4;
export const SHOT_XG = { shot: 0.03, sot: 0.25 };
/** xG μιας ομάδας σε έναν αγώνα από σουτ (s) και σουτ στην εστία (sot). */
export const shotsXg = (s, sot) => (isNum(s) && isNum(sot) ? SHOT_XG.shot * s + SHOT_XG.sot * sot : null);

export const newRatings = () => ({ teams: {}, seasons: 0 });

/** Αρχή νέας σεζόν: Elo λίγο πιο κοντά στο 1500, xG από την αρχή. */
export function newSeason(R) {
  for (const t of Object.values(R.teams)) {
    t.elo = ELO.start + (t.elo - ELO.start) * ELO.carry;
    t.xgF = []; t.xgA = []; t.n = 0;
  }
  R.seasons++;
  return R;
}

function teamOf(R, name) {
  // Ομάδα που δεν έχουμε ξαναδεί σε σεζόν μετά την πρώτη = ανέβηκε κατηγορία, ξεκινά πιο χαμηλά
  return (R.teams[name] ||= { elo: R.seasons > 1 ? ELO.promoted : ELO.start, games: 0, n: 0, xgF: [], xgA: [] });
}

/** Ό,τι ξέρουμε για μια ομάδα ΠΡΙΝ από τον αγώνα: { elo, games, xgF, xgA, xgN }. */
export function teamRating(R, name) {
  const t = teamOf(R, name);
  const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  return { elo: t.elo, games: t.games, xgF: avg(t.xgF), xgA: avg(t.xgA), xgN: t.xgF.length };
}

/** Από τα στοιχεία των δύο ομάδων: elo = |διαφορά Elo με την έδρα|, xg = αναμενόμενα γκολ του αγώνα. */
export function ratingCrit(h, a) {
  const out = { elo: null, xg: null };
  if (!h || !a) return out;
  if (isNum(h.elo) && isNum(a.elo) && (h.games ?? 0) >= ELO.minGames && (a.games ?? 0) >= ELO.minGames) out.elo = Math.abs(h.elo + ELO.home - a.elo);
  if ([h.xgF, h.xgA, a.xgF, a.xgA].every(isNum) && (h.xgN ?? 0) >= XG_MIN && (a.xgN ?? 0) >= XG_MIN) {
    out.xg = (h.xgF + a.xgA) / 2 + (a.xgF + h.xgA) / 2;
  }
  return out;
}

/** Ενημέρωση μετά τον αγώνα. r: { home, away, hg, ag, xgH?, xgA? } ή σουτ { hs, as, hst, ast } */
export function updateRatings(R, r) {
  if (r.xgH == null && r.hs != null) r = { ...r, xgH: shotsXg(r.hs, r.hst), xgA: shotsXg(r.as, r.ast) };
  const h = teamOf(R, r.home), a = teamOf(R, r.away);
  const exp = 1 / (1 + 10 ** ((a.elo - h.elo - ELO.home) / 400));
  const res = r.hg > r.ag ? 1 : r.hg === r.ag ? 0.5 : 0;
  const gd = Math.abs(r.hg - r.ag);
  const mult = gd <= 1 ? 1 : gd === 2 ? 1.5 : (11 + gd) / 8;
  const d = ELO.k * mult * (res - exp);
  h.elo += d; a.elo -= d; h.games++; a.games++;
  if (isNum(r.xgH) && isNum(r.xgA)) {
    const push = (xs, v) => { xs.push(v); if (xs.length > XG_WINDOW) xs.shift(); };
    push(h.xgF, r.xgH); push(h.xgA, r.xgA); push(a.xgF, r.xgA); push(a.xgA, r.xgH);
  }
  return R;
}

/** Συμπαγής μορφή για το criteria.json: { ομάδα: { elo, games, xgF, xgA, xgN } } (στρογγυλεμένα). */
export function ratingsSnapshot(R) {
  const r2 = (v) => (isNum(v) ? Math.round(v * 100) / 100 : null);
  return Object.fromEntries(Object.keys(R.teams).map((name) => {
    const t = teamRating(R, name);
    return [name, { elo: Math.round(t.elo), games: t.games, xgF: r2(t.xgF), xgA: r2(t.xgA), xgN: t.xgN }];
  }));
}

/**
 * Νέοι δείκτες για έναν ιστορικό αγώνα, με ό,τι ήταν γνωστό πριν από αυτόν.
 * r: { odds (πρώτες αποδόσεις), closeOdds, sharpOdds, home, away, kickoff }. seen: αγώνες της σεζόν πριν από αυτόν.
 * games: { ομάδα: [{ d, c }] } όλοι οι αγώνες κάθε ομάδας (πρωτάθλημα + Ευρώπη/κύπελλα).
 */
export function indicatorCrit(r, { code = null, seen = [], games = null } = {}) {
  const o = r.odds || {};
  const out = { pxc: pxOf(r.closeOdds), move: oddsMove(o, r.closeOdds), sharp: sharpGap(r.sharpOdds, o), spread: bookSpread(o.dMax, o.d), stakes: null, rest: null, derby: null };
  if (code) {
    out.stakes = stakesCount(code, seen, r.home, r.away);
    out.derby = isDerby(code, r.home, r.away) ? 1 : 0;
  }
  if (games && r.kickoff) out.rest = minRest(restOf(games[r.home], r.kickoff), restOf(games[r.away], r.kickoff));
  return out;
}

/** Ετικέτα εύρους για ένα κομμάτι. */
export function rangeLabel(b, c) {
  const pp = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(1).replace('.', ',')}`;
  const f = (v) => (c.fmt === 'pct' ? `${(v * 100).toFixed(0)}%` : c.fmt === 'pp' ? pp(v) : c.fmt === 'yesno' ? (v ? 'Ναι' : 'Όχι') : c.fmt === 'count' ? String(Math.round(v)) : c.fmt === 'dec' ? v.toFixed(1).replace('.', ',') : c.unit === 'βαθμοί' ? String(Math.round(v)) : (Math.round(v * 10) / 10).toString().replace('.', ','));
  const lo = f(b.lo), hi = f(b.hi);
  return lo === hi ? lo : c.fmt === 'pp' ? `${lo} έως ${hi}` : `${lo}–${hi}`;
}

// Ποιο κριτήριο σχετίζεται περισσότερο με το Χ: καθαροί υπολογισμοί (χωρίς DOM), κοινοί για app, script και tests.
// Μετράμε σε ΟΛΟΥΣ τους αγώνες (όχι μόνο στα κερδισμένα): αν κοιτάξεις μόνο όσα ήρθαν Χ, κάθε κριτήριο
// μοιάζει «καλό», γιατί δεν βλέπεις πόσες φορές είχε την ίδια τιμή και δεν ήρθε Χ.
//
// Δείγμα (sample): { px, close, under, team, since, draw: true|false, season? }. Ό,τι λείπει = null.

export const CRITERIA = [
  { key: 'px', label: 'Πιθανότητα Χ (αγορά)', dir: 1, fmt: 'pct', hint: 'Πόσο πιθανό βρίσκουν το Χ οι στοιχηματικές. Βγαίνει από τις αποδόσεις τους, αφού αφαιρεθεί το κέρδος τους.' },
  { key: 'under', label: 'Under 2.5', dir: 1, fmt: 'pct', hint: 'Πόσο πιθανό βρίσκουν οι στοιχηματικές να μπουν 0 έως 2 γκολ. Ψηλό = κλειστό ματς με λίγα γκολ.' },
  { key: 'close', label: 'Ισορροπία 1–2', dir: -1, fmt: 'pct', hint: 'Πόσο ισάξιες είναι οι ομάδες: η διαφορά ανάμεσα στην πιθανότητα να κερδίσει ο γηπεδούχος (1) και ο φιλοξενούμενος (2). Μικρή διαφορά = κανένα φαβορί.' },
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
  return Object.values(c).some((v) => v != null) ? c : null;
}
/**
 * Χωρίζει τους αγώνες σε nb ομάδες περίπου ίσου μεγέθους με βάση την τιμή του κριτηρίου.
 * Ίδιες τιμές μένουν πάντα στην ίδια ομάδα. Επιστρέφει από την ΠΙΟ ευνοϊκή για Χ προς τη λιγότερο ευνοϊκή.
 */
export function bucketize(list, key, dir = 1, nb = 5) {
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
    const withPx = g.filter((s) => isNum(s.px));
    return {
      lo: g[0][key], hi: g[g.length - 1][key], n: g.length, draws,
      rate: draws / g.length,
      // Τι «περίμενε» η αγορά στους ίδιους αγώνες (μέση πιθανότητα Χ)
      exp: withPx.length ? withPx.reduce((a, s) => a + s.px, 0) / withPx.length : null,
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
  const buckets = bucketize(valid, c.key, c.dir, nb ?? bucketCount(valid.length));
  const best = buckets[0], worst = buckets[buckets.length - 1];
  const lift = buckets.length >= 2 ? best.rate - worst.rate : null;
  const edge = best && best.exp != null && best.expN === best.n ? best.rate - best.exp : null;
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
export function samplesFromSeason(rows, { season = null, minGames = 4 } = {}) {
  const st = {};
  const out = [];
  for (const r of rows) {
    if (!r.home || !r.away || !isNum(r.hg) || !isNum(r.ag)) continue;
    const h = (st[r.home] ||= { p: 0, d: 0, since: 0 }), a = (st[r.away] ||= { p: 0, d: 0, since: 0 });
    const known = h.p >= minGames && a.p >= minGames;
    const draw = r.hg === r.ag;
    out.push({
      ...critFromOdds(r.odds || {}),
      team: known ? (h.d / h.p + a.d / a.p) / 2 : null,
      since: known ? (h.since + a.since) / 2 : null,
      draw, season,
    });
    for (const t of [h, a]) { t.p++; if (draw) { t.d++; t.since = 0; } else t.since++; }
  }
  return out;
}

/** Ετικέτα εύρους για ένα κομμάτι. */
export function rangeLabel(b, c) {
  const f = (v) => (c.fmt === 'pct' ? `${(v * 100).toFixed(0)}%` : (Math.round(v * 10) / 10).toString().replace('.', ','));
  const lo = f(b.lo), hi = f(b.hi);
  return lo === hi ? lo : `${lo}–${hi}`;
}

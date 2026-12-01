// Βαθμολογικό κίνητρο: βαθμολογία από τα αποτελέσματα της σεζόν και ένδειξη «δεν παίζει για τίποτα».
// Καθαροί υπολογισμοί (χωρίς DOM), κοινοί για app, scripts και tests.
//
// «Δεν παίζει για τίποτα» σημαίνει ΜΑΘΗΜΑΤΙΚΑ: η ομάδα δεν μπορεί πια να φτάσει στη ζώνη διακρίσεων
// (Ευρώπη / άνοδος / μπαράζ ανόδου) και δεν μπορεί πια να πέσει στη ζώνη υποβιβασμού (ή μπαράζ παραμονής).
// Είναι συντηρητικό: οι ισοβαθμίες μετράνε σαν να μπορεί να τις κερδίσει / χάσει η ομάδα. Άρα εμφανίζεται
// συνήθως μόνο στις τελευταίες αγωνιστικές.

// teams: ομάδες, games: αγώνες σεζόν ανά ομάδα, top: τελευταία θέση με κάτι να διεκδικήσεις,
// releg: πρώτη θέση που οδηγεί σε υποβιβασμό ή μπαράζ παραμονής.
// Super League 1 (Ελλάδα): χωρίζεται σε play-off / play-out μετά την κανονική περίοδο, οπότε δεν υπολογίζεται.
export const ZONES = {
  E0: { teams: 20, games: 38, top: 7, releg: 18 },
  SP1: { teams: 20, games: 38, top: 7, releg: 18 },
  I1: { teams: 20, games: 38, top: 7, releg: 18 },
  F1: { teams: 18, games: 34, top: 6, releg: 16 },
  I2: { teams: 20, games: 38, top: 8, releg: 16 },
  SP2: { teams: 22, games: 42, top: 6, releg: 19 },
  F2: { teams: 18, games: 34, top: 5, releg: 16 },
  SC1: { teams: 10, games: 36, top: 4, releg: 9 },
};

/** Βαθμολογία: [{team, played, pts, gf, ga, gd, pos}] ταξινομημένη (βαθμοί, διαφορά, γκολ). */
export function standings(results) {
  const t = new Map();
  const row = (name) => { if (!t.has(name)) t.set(name, { team: name, played: 0, pts: 0, gf: 0, ga: 0 }); return t.get(name); };
  for (const r of results || []) {
    if (typeof r.hg !== 'number' || typeof r.ag !== 'number' || !r.home || !r.away) continue;
    const h = row(r.home), a = row(r.away);
    h.played++; a.played++;
    h.gf += r.hg; h.ga += r.ag; a.gf += r.ag; a.ga += r.hg;
    if (r.hg > r.ag) h.pts += 3; else if (r.hg < r.ag) a.pts += 3; else { h.pts++; a.pts++; }
  }
  const list = [...t.values()].map((x) => ({ ...x, gd: x.gf - x.ga }));
  list.sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf || a.team.localeCompare(b.team));
  list.forEach((x, i) => (x.pos = i + 1));
  return list;
}

/**
 * Κατάσταση μιας ομάδας. table: από standings(). zone: ZONES[code].
 * Επιστρέφει null αν η ομάδα δεν είναι στη βαθμολογία ή δεν υπάρχει ρύθμιση ζωνών.
 */
export function teamStakes(team, table, zone) {
  const me = table.find((x) => x.team === team);
  if (!me) return null;
  const out = { team, pos: me.pos, pts: me.pts, played: me.played, remaining: null, canReachTop: null, safe: null, nothing: false };
  if (!zone) return out;
  // Ομάδες που δεν έχουν παίξει ακόμη (λείπουν από τη βαθμολογία) μετράνε με 0 βαθμούς.
  const others = table.filter((x) => x.team !== team);
  const rem = (x) => Math.max(0, zone.games - x.played);
  const missing = Math.max(0, zone.teams - table.length);
  out.remaining = rem(me);
  const myMax = me.pts + 3 * out.remaining;
  // Δεν φτάνει τη ζώνη: τουλάχιστον «top» ομάδες έχουν ήδη περισσότερους βαθμούς από το μέγιστο που μπορεί να πιάσει.
  const surelyAbove = others.filter((x) => x.pts > myMax).length;
  out.canReachTop = surelyAbove < zone.top;
  // Σωσμένη: λιγότερες από (releg − 1) ομάδες μπορούν ακόμα να τη φτάσουν ή να την περάσουν.
  const canPass = others.filter((x) => x.pts + 3 * rem(x) >= me.pts).length + (me.pts <= 3 * zone.games ? missing : 0);
  out.safe = canPass <= zone.releg - 2;
  out.nothing = !out.canReachTop && out.safe;
  return out;
}

/** Κίνητρο για έναν αγώνα: { home, away, both, one, zoneKnown }. */
export function matchStakes(code, results, home, away) {
  const zone = ZONES[code] || null;
  const table = standings(results);
  const h = teamStakes(home, table, zone), a = teamStakes(away, table, zone);
  const both = !!(h?.nothing && a?.nothing);
  return { home: h, away: a, both, one: !both && !!(h?.nothing || a?.nothing), zoneKnown: !!zone };
}

// Backtest 5 σεζόν (2021/22–2025/26, 8 πρωταθλήματα, 13.859 αγώνες, scripts/motivation-backtest.mjs, 1/12/2026).
// x: πόσο συχνά ήρθε Χ, market: πόσο το περίμενε η αγορά (no-vig) στους ίδιους αγώνες.
export const STAKES_BACKTEST = {
  one: { n: 499, x: 0.200, market: 0.248 },
  both: { n: 116, x: 0.293, market: 0.270 },
  none: { n: 13244, x: 0.276, market: 0.268 },
};

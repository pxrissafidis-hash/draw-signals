// «Χάρτινο» ημερολόγιο: κάθε Σαββατοκύριακο το GitHub Actions κλειδώνει τη σειρά της «Κατανομής»
// (προεπιλεγμένα όρια, όλα τα πρωταθλήματα) με τις αποδόσεις εκείνης της στιγμής, και μετά συμπληρώνει
// σκορ και απόδοση κλεισίματος. Έτσι μετράμε αν η μέθοδος δουλεύει, ανεξάρτητα από το τι έπαιξε ο χρήστης.
// Καθαρές συναρτήσεις (χωρίς DOM, χωρίς δίκτυο): κοινές για το script, το app και τα tests.
import { DEFAULT_SETTINGS, evaluateMatch, matchKey, leagueSettings } from './logic.js';
import { critSnapshot } from './criteria.js';
import { stakesCount } from './indicators.js';
import { rankMatches, allocate } from './stake.js';
import { weekOf } from './journal.js';

export const TZ = 'Europe/Athens';
/** Κλείδωμα: Παρασκευή 12:00 UTC (το cron των 15:00 UTC το πιάνει· με καθυστέρηση, στο επόμενο τρέξιμο). */
export const FREEZE_HOUR_UTC = 12;
/** Αγώνας χωρίς σκορ τόσες μέρες μετά τη σέντρα = αναβλήθηκε → άκυρο (επιστρέφεται το ποσό). */
export const VOID_AFTER_DAYS = 10;
export const PAPER_BUDGET = 50;
export const PAPER_METHOD = 'return';

const round2 = (x) => Math.round(x * 100) / 100;
const addDays = (key, n) => { const [y, m, d] = key.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };

/** Ημέρα (YYYY-MM-DD) και ημέρα εβδομάδας (0 = Κυριακή) σε ώρα Ελλάδας. */
export function athensDay(d) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(new Date(d));
  const g = (t) => p.find((x) => x.type === t).value;
  return { key: `${g('year')}-${g('month')}-${g('day')}`, wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(g('weekday')) };
}

/** Ίδιο παράθυρο με το «Σαββατοκύριακο» του app: Παρασκευή–Δευτέρα· Τρίτη–Πέμπτη δείχνει το επόμενο. */
export function weekendWindow(now) {
  const { key, wd } = athensDay(now);
  const back = { 5: 0, 6: 1, 0: 2, 1: 3 }[wd];
  const from = back != null ? addDays(key, -back) : addDays(key, (5 - wd + 7) % 7);
  return { from, to: addDays(from, 3), week: weekOf(from) };
}
export const freezeTime = (fri) => Date.parse(`${fri}T${String(FREEZE_HOUR_UTC).padStart(2, '0')}:00:00Z`);

/**
 * Υποψήφιοι όπως στην «Κατανομή»: FULL/STRONG με προεπιλεγμένα όρια, απόδοση Χ, μέσα στο παράθυρο,
 * που δεν έχουν ξεκινήσει. Ταξινομημένοι με την ίδια σειρά προτεραιότητας (rankMatches).
 */
export function paperCandidates(data, critTable, now, win = weekendWindow(now)) {
  const nowMs = +new Date(now);
  const list = [];
  for (const L of data?.leagues || []) {
    const played = new Set((L.results || []).map((r) => `${r.home}|${r.away}|${r.kickoff ? athensDay(r.kickoff).key : ''}`));
    for (const f of L.fixtures || []) {
      if (!f.kickoff || !(Date.parse(f.kickoff) > nowMs)) continue;
      const day = athensDay(f.kickoff).key;
      if (day < win.from || day > win.to || played.has(`${f.home}|${f.away}|${day}`)) continue;
      const odds = f.odds || {};
      if (!(odds.d > 1)) continue;
      const prior = (L.results || []).filter((r) => !r.kickoff || r.kickoff < f.kickoff);
      const ev = evaluateMatch(f, prior, leagueSettings(DEFAULT_SETTINGS, L.drawBase), L.prior);
      if (ev.signal !== 'FULL' && ev.signal !== 'STRONG') continue;
      list.push({
        key: matchKey(L.code, f.home, f.away, f.kickoff), league: L.code, leagueName: L.name, flag: L.flag,
        home: f.home, away: f.away, kickoff: f.kickoff, signal: ev.signal,
        odds: odds.d, dMax: odds.dMax ?? null, src: odds.src1x2 ?? null, pMkt: ev.noVig?.px ?? null,
        crit: critSnapshot(odds, { ...ev, ind: { stakes: stakesCount(L.code, prior, f.home, f.away) } }),
      });
    }
  }
  return rankMatches(list, critTable).map(({ prio, crit, ...m }) => ({ ...m, score: prio?.score ?? null }));
}

const sameDay = (a, b) => String(a || '').slice(0, 10) === String(b || '').slice(0, 10);

/**
 * Ενημέρωση του paper.json. Δεν αλλάζει ποτέ ό,τι κλειδώθηκε (αγώνες, σειρά, αποδόσεις):
 * μόνο συμπληρώνει σκορ και απόδοση κλεισίματος.
 * closing: { entries: { key: { h, d, a, src, final } } } από το closing.json.
 */
export function updatePaper(prev, data, critTable, closing, now) {
  const nowMs = +new Date(now);
  const out = { rules: 'Προεπιλεγμένα όρια, όλα τα πρωταθλήματα, σειρά της «Κατανομής»', weeks: [], ...(prev || {}) };
  out.weeks = (out.weeks || []).map((w) => ({ ...w, picks: w.picks.map((p) => ({ ...p })) }));
  const win = weekendWindow(now);
  let frozen = null;
  if (nowMs >= freezeTime(win.from) && !out.weeks.some((w) => w.week === win.week)) {
    const picks = paperCandidates(data, critTable, now, win);
    frozen = { week: win.week, from: win.from, to: win.to, frozenAt: new Date(nowMs).toISOString(), budget: PAPER_BUDGET, method: PAPER_METHOD, picks };
    out.weeks.push(frozen);
  }
  const resultsOf = new Map((data?.leagues || []).map((L) => [L.code, L.results || []]));
  for (const w of out.weeks) {
    for (const p of w.picks) {
      // Σκορ: football-data (auto) είναι το τελικό· το ESPN είναι προσωρινό
      if (p.result?.source !== 'auto' && !p.result?.void) {
        const r = (resultsOf.get(p.league) || []).find((x) => x.home === p.home && x.away === p.away && sameDay(x.kickoff, p.kickoff));
        if (r && typeof r.hg === 'number') p.result = { hg: r.hg, ag: r.ag, source: r.source === 'espn' ? 'espn' : 'auto' };
        else if (!p.result && nowMs > Date.parse(p.kickoff) + VOID_AFTER_DAYS * 864e5) p.result = { void: true, source: 'αναβολή' };
      }
      // Απόδοση κλεισίματος
      const c = closing?.entries?.[p.key];
      if (c?.d > 1 && !p.close?.final) p.close = { d: c.d, src: c.src || null, final: !!c.final };
    }
  }
  out.weeks.sort((a, b) => a.week.localeCompare(b.week));
  out.updatedAt = new Date(nowMs).toISOString();
  return { paper: out, frozen };
}

/** Κατάσταση ενός pick: won / lost / void / pending. */
export function pickStatus(p) {
  const r = p.result;
  if (!r) return 'pending';
  if (r.void) return 'void';
  if (typeof r.hg === 'number' && typeof r.ag === 'number') return r.hg === r.ag ? 'won' : 'lost';
  return 'pending';
}

/** CLV: πόσο καλύτερη ήταν η απόδοση που πήρες από αυτή στην έναρξη. +0.05 = 5% καλύτερη. */
export const clvOf = (odds, close) => (odds > 1 && close > 1 ? odds / close - 1 : null);

/**
 * Ένα Σαββατοκύριακο με τους n πρώτους της σειράς, budget € και τρόπο κατανομής (όπως στην «Κατανομή»).
 */
export function weekOutcome(week, n = 5, budget = PAPER_BUDGET, method = PAPER_METHOD) {
  const top = [...week.picks].sort((a, b) => a.rank - b.rank).slice(0, n);
  const stakes = allocate(top.map((p) => ({ odds: p.odds })), budget, method);
  let staked = 0, returned = 0, hits = 0, settledPicks = 0, pending = 0, expHits = 0;
  const picks = top.map((p, i) => {
    const status = pickStatus(p);
    const stake = stakes[i];
    if (status === 'pending') pending++;
    if (status === 'won' || status === 'lost') {
      settledPicks++; staked += stake; expHits += p.pMkt ?? 0;
      if (status === 'won') { hits++; returned += stake * p.odds; }
    }
    return { ...p, stake, status, clv: clvOf(p.odds, p.close?.d) };
  });
  return {
    week: week.week, picks, staked: round2(staked), returned: round2(returned), net: round2(returned - staked),
    hits, settledPicks, pending, expHits, settled: picks.length > 0 && pending === 0, empty: picks.length === 0,
  };
}

/** Σύνολα για όλα τα κλεισμένα Σαββατοκύριακα + σερί και πορεία κέρδους. */
export function paperStats(weeks, n = 5, budget = PAPER_BUDGET, method = PAPER_METHOD) {
  const all = [...(weeks || [])].sort((a, b) => a.week.localeCompare(b.week)).map((w) => weekOutcome(w, n, budget, method));
  const done = all.filter((w) => w.settled && w.staked > 0);
  let staked = 0, net = 0, hits = 0, picks = 0, expHits = 0, cum = 0, longest = 0, run = 0, won = 0;
  const series = [];
  for (const w of done) {
    staked += w.staked; net += w.net; hits += w.hits; picks += w.settledPicks; expHits += w.expHits; cum += w.net;
    series.push({ week: w.week, cum: round2(cum), net: w.net });
    if (w.net < 0) { run++; longest = Math.max(longest, run); } else { run = 0; if (w.net > 0) won++; }
  }
  // CLV μόνο όταν η απόδοση έναρξης είναι οριστική (τελική ή ο αγώνας έχει παιχτεί), όχι η απόδοση «τώρα»
  const clvs = all.flatMap((w) => w.picks.filter((p) => p.close?.final || p.status !== 'pending').map((p) => p.clv)).filter((x) => x != null);
  return {
    weeks: all, settledWeeks: done.length, wonWeeks: won, lostWeeks: done.filter((w) => w.net < 0).length,
    staked: round2(staked), net: round2(net), roi: staked > 0 ? net / staked : null,
    hits, picks, hitRate: picks ? hits / picks : null, expHits, expRate: picks ? expHits / picks : null,
    clv: clvs.length ? clvs.reduce((a, b) => a + b, 0) / clvs.length : null, clvN: clvs.length, clvBeat: clvs.filter((x) => x > 0).length,
    currentStreak: run, longestStreak: longest, series,
  };
}

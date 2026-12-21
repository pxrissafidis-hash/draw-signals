// «Χάρτινο» ημερολόγιο: κάθε Σαββατοκύριακο το GitHub Actions κλειδώνει τη σειρά της «Κατανομής»
// (προεπιλεγμένα όρια, όλα τα πρωταθλήματα) με τις αποδόσεις εκείνης της στιγμής, και μετά συμπληρώνει
// σκορ και απόδοση κλεισίματος. Έτσι μετράμε αν η μέθοδος δουλεύει, ανεξάρτητα από το τι έπαιξε ο χρήστης.
// Καθαρές συναρτήσεις (χωρίς DOM, χωρίς δίκτυο): κοινές για το script, το app και τα tests.
import { DEFAULT_SETTINGS, evaluateMatch, matchKey, leagueSettings, CRIT_LABEL } from './logic.js';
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
export function paperCandidates(data, critTable, now, win = weekendWindow(now), { near = false, all = false } = {}) {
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
      // near: «Παρ' ολίγον» = όχι σήμα, κόβεται σε ΕΝΑ μόνο κριτήριο (ίδιος ορισμός με το «ΠΑΡΑ ΛΙΓΟ» του app)
      // all: όλοι οι αγώνες (για το «Top 10 Χ»)
      if (!all && (near ? !(ev.signal === 'NONE' && ev.near) : ev.signal !== 'FULL' && ev.signal !== 'STRONG')) continue;
      list.push({
        key: matchKey(L.code, f.home, f.away, f.kickoff), league: L.code, leagueName: L.name, flag: L.flag,
        home: f.home, away: f.away, kickoff: f.kickoff, signal: ev.signal, ...(near ? { near: ev.near } : {}),
        odds: odds.d, dMax: odds.dMax ?? null, src: odds.src1x2 ?? null, pMkt: ev.noVig?.px ?? null,
        crit: critSnapshot(odds, { ...ev, ind: { stakes: stakesCount(L.code, prior, f.home, f.away) } }),
      });
    }
  }
  return rankMatches(list, critTable).map(({ prio, crit, ...m }) => ({ ...m, score: prio?.score ?? null }));
}

/** Τα TOP_N πιθανότερα Χ από ΟΛΟΥΣ τους αγώνες του Σ/Κ (σήμα ή όχι), όπως το «🏆 Top 10 Χ» του app. */
export const TOP_N = 10;
export function topCandidates(data, critTable, now, win = weekendWindow(now), n = TOP_N) {
  return paperCandidates(data, critTable, now, win, { all: true }).filter((m) => m.score != null).slice(0, n);
}

/** Αλλαγή μεγαλύτερη από αυτή (σε %) θεωρείται «αισθητή» και τονίζεται. */
export const MOVE_NOTABLE = 0.05;

/**
 * Πόσο άλλαξε η απόδοση Χ από το κλείδωμα της Παρασκευής ως τώρα, για έναν αγώνα (key).
 * Ψάχνει στις κλειδωμένες λίστες (Top 10, σήματα, «Παρά λίγο»), από την πιο πρόσφατη εβδομάδα.
 * Επιστρέφει { from, to, pct, dir: 'up'|'down'|'same', notable, frozenAt } ή null.
 */
export function oddsMove(paper, key, nowOdds, notable = MOVE_NOTABLE) {
  if (!(nowOdds > 1) || !key) return null;
  for (const w of [...(paper?.weeks || [])].reverse()) {
    const p = weekItems(w).find((x) => x.key === key && x.odds > 1);
    if (!p) continue;
    const pct = nowOdds / p.odds - 1;
    const dir = Math.abs(nowOdds - p.odds) < 0.005 ? 'same' : pct > 0 ? 'up' : 'down';
    return { from: p.odds, to: nowOdds, pct, dir, notable: dir !== 'same' && Math.abs(pct) >= notable - 1e-9, frozenAt: w.frozenAt };
  }
  return null;
}

/** Όλα τα ματς μιας εβδομάδας που παρακολουθούμε: σήματα + «Παρ' ολίγον» + Top 10. */
export const weekItems = (w) => [...(w?.picks || []), ...(w?.near || []), ...(w?.top || [])];

const sameDay = (a, b) => String(a || '').slice(0, 10) === String(b || '').slice(0, 10);

/**
 * Ενημέρωση του paper.json. Δεν αλλάζει ποτέ ό,τι κλειδώθηκε (αγώνες, σειρά, αποδόσεις):
 * μόνο συμπληρώνει σκορ και απόδοση κλεισίματος.
 * closing: { entries: { key: { h, d, a, src, final } } } από το closing.json.
 */
export function updatePaper(prev, data, critTable, closing, now) {
  const nowMs = +new Date(now);
  const out = { rules: 'Προεπιλεγμένα όρια, όλα τα πρωταθλήματα, σειρά της «Κατανομής»', weeks: [], ...(prev || {}) };
  out.weeks = (out.weeks || []).map((w) => ({ ...w, picks: w.picks.map((p) => ({ ...p })), ...(w.near ? { near: w.near.map((p) => ({ ...p })) } : {}), ...(w.top ? { top: w.top.map((p) => ({ ...p })) } : {}) }));
  const win = weekendWindow(now);
  let frozen = null;
  if (nowMs >= freezeTime(win.from) && !out.weeks.some((w) => w.week === win.week)) {
    const picks = paperCandidates(data, critTable, now, win);
    const near = paperCandidates(data, critTable, now, win, { near: true });
    const top = topCandidates(data, critTable, now, win);
    frozen = { week: win.week, from: win.from, to: win.to, frozenAt: new Date(nowMs).toISOString(), budget: PAPER_BUDGET, method: PAPER_METHOD, picks, near, top };
    out.weeks.push(frozen);
  }
  const resultsOf = new Map((data?.leagues || []).map((L) => [L.code, L.results || []]));
  for (const w of out.weeks) {
    for (const p of weekItems(w)) {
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

// ---------- Πόσα Χ ήρθαν (όλα τα σήματα που κλείδωσαν, όχι μόνο οι πρώτοι N) ----------
export const RANK_BANDS = [{ from: 1, to: 3, label: '#1–3' }, { from: 4, to: 5, label: '#4–5' }, { from: 6, to: Infinity, label: '#6 και κάτω' }];

/**
 * Πόσα από τα προτεινόμενα Χ ήρθαν, ανά Σαββατοκύριακο και συνολικά (ανά θέση κατάταξης και ανά πρωτάθλημα).
 * manual: { key: {hg, ag} | {draw} } δηλώσεις του χρήστη, μετράνε μόνο όσο δεν υπάρχει επίσημο σκορ.
 * played: Set με τα key που έπαιξε ο χρήστης (μόνο για σήμανση, δεν αλλάζει τα νούμερα).
 */
export function hitStats(weeks, { manual = {}, played = new Set(), list = 'picks' } = {}) {
  // ret/odds: 1€ σε κάθε Χ με την απόδοση του κλειδώματος (για το «1€ σε όλα»)
  const tally = () => ({ hits: 0, settled: 0, exp: 0, ret: 0, odds: 0 });
  const add = (t, won, p, o) => { t.settled++; t.exp += p ?? 0; t.odds += o > 1 ? o : 0; if (won) { t.hits++; t.ret += o > 1 ? o : 0; } };
  const fin = ({ ret, odds, ...t }) => ({ ...t, rate: t.settled ? t.hits / t.settled : null, expRate: t.settled ? t.exp / t.settled : null,
    net: round2(ret - t.settled), avgOdds: t.settled ? odds / t.settled : null, breakEven: odds > 0 ? t.settled / odds : null });
  const total = tally(), bands = RANK_BANDS.map(tally), leagues = new Map(), crits = new Map();
  let pending = 0, voids = 0;
  const out = [...(weeks || [])].sort((a, b) => b.week.localeCompare(a.week)).map((w) => {
    const wt = tally(); let wp = 0;
    const picks = [...(w[list] || [])].sort((a, b) => a.rank - b.rank).map((p) => {
      let status = pickStatus(p), local = false, result = p.result;
      if (status === 'pending' && manual[p.key]) {
        const m = manual[p.key];
        const d = typeof m.hg === 'number' ? m.hg === m.ag : typeof m.draw === 'boolean' ? m.draw : null;
        if (d != null) { status = d ? 'won' : 'lost'; local = true; result = { ...m, source: 'local' }; }
      }
      if (status === 'won' || status === 'lost') {
        const won = status === 'won';
        add(wt, won, p.pMkt, p.odds); add(total, won, p.pMkt, p.odds);
        const bi = RANK_BANDS.findIndex((b) => p.rank >= b.from && p.rank <= b.to);
        if (bi >= 0) add(bands[bi], won, p.pMkt, p.odds);
        if (!leagues.has(p.league)) leagues.set(p.league, { league: p.league, leagueName: p.leagueName, flag: p.flag, ...tally() });
        add(leagues.get(p.league), won, p.pMkt, p.odds);
        if (p.near) { if (!crits.has(p.near)) crits.set(p.near, { crit: p.near, ...tally() }); add(crits.get(p.near), won, p.pMkt, p.odds); }
      } else if (status === 'pending') { wp++; pending++; } else voids++;
      return { ...p, status, result, local, played: played.has(p.key) };
    });
    // Εβδομάδα χωρίς κανένα σήμα: κλείνει όταν έχουν σκορ και τα υπόλοιπα ματς της (Top 10, παρά λίγο),
    // αλλιώς θα έμενε για πάντα «σε εξέλιξη».
    const isOpen = (p) => pickStatus(p) === 'pending' && !(manual[p.key] && (typeof manual[p.key].hg === 'number' || typeof manual[p.key].draw === 'boolean'));
    const others = weekItems(w);
    const done = picks.length > 0 ? wp === 0 : others.length > 0 && !others.some(isOpen);
    return { week: w.week, from: w.from, to: w.to, frozenAt: w.frozenAt, picks, ...fin(wt), pending: wp, done, empty: picks.length === 0, draws: picks.filter((p) => p.status === 'won') };
  });
  return {
    weeks: out, ...fin(total), pending, voids,
    bands: RANK_BANDS.map((b, i) => ({ label: b.label, ...fin(bands[i]) })),
    leagues: [...leagues.values()].map(fin).sort((a, b) => b.settled - a.settled || (b.rate ?? 0) - (a.rate ?? 0)),
    crits: [...crits.values()].map(fin).sort((a, b) => b.settled - a.settled),
  };
}

const eur = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2).replace('.', ',')}€`;

/** Διάστημα Wilson 95% για ποσοστό hits/n. */
export function wilson(hits, n, z = 1.96) {
  if (!n) return null;
  const p = hits / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { lo: Math.max(0, c - h), hi: Math.min(1, c + h) };
}

/**
 * Ιστορικό ανά εβδομάδα (Παρ–Δευ): κάθε εβδομάδα μένει χωριστή με το δικό της ποσοστό,
 * δίπλα στο σωρευτικό μέχρι εκείνη. Παίρνει το αποτέλεσμα της hitStats.
 * Η πιο πρόσφατη πρώτη, όπως στη hitStats.
 */
export function weeklyHistory(st) {
  const asc = [...(st?.weeks || [])].sort((a, b) => a.week.localeCompare(b.week));
  let h = 0, n = 0, net = 0;
  const rows = asc.map((w) => {
    h += w.hits; n += w.settled; net += w.net;
    return { week: w.week, from: w.from, to: w.to, hits: w.hits, settled: w.settled, pending: w.pending, done: w.done, empty: w.empty,
      rate: w.rate, expRate: w.expRate, net: w.net, avgOdds: w.avgOdds, breakEven: w.breakEven,
      cumHits: h, cumSettled: n, cumRate: n ? h / n : null, cumNet: round2(net) };
  });
  const closed = rows.filter((r) => r.done && r.settled);
  const rates = closed.map((r) => r.rate);
  return {
    rows: rows.reverse(),
    closedWeeks: closed.length,
    emptyWeeks: rows.filter((r) => r.done && r.empty).length,
    aboveBreakEven: closed.filter((r) => r.net > 0).length,
    minRate: rates.length ? Math.min(...rates) : null,
    maxRate: rates.length ? Math.max(...rates) : null,
    ci: wilson(st?.hits ?? 0, st?.settled ?? 0),
  };
}

/** Σαββατοκύριακο «κλειστό» για σύνοψη: όλα έχουν σκορ/αναβολή, ή πέρασαν 2 μέρες μετά τη Δευτέρα του. */
export function weekClosed(w, now) {
  const all = weekItems(w);
  const pend = all.filter((p) => pickStatus(p) === 'pending').length;
  if (!all.length) return false;
  return pend === 0 || +new Date(now) > Date.parse(`${w.to}T23:59:59Z`) + 2 * 864e5;
}

/** Το κείμενο της σύνοψης ενός Σ/Κ (για το ntfy). */
export function weekSummaryText(w, allWeeks = null) {
  const [st] = hitStats([w]).weeks;
  const pct = st.rate == null ? '' : ` (${Math.round(st.rate * 100)}%)`;
  const exp = st.expRate == null ? '' : `, η αγορά περίμενε ${Math.round(st.expRate * 100)}%`;
  const top3 = st.picks.filter((p) => p.rank <= 3 && (p.status === 'won' || p.status === 'lost'));
  const sc = (p) => (typeof p.result?.hg === 'number' ? ` ${p.result.hg}-${p.result.ag}` : '');
  const lines = [st.picks.length ? `Ήρθαν ${st.hits}/${st.settled} Χ${pct}${exp}.` : 'Κανένα σήμα αυτή την εβδομάδα.'];
  if (st.settled) lines.push(`1€ σε όλα: ${eur(st.net)} (μέση απόδοση ${st.avgOdds.toFixed(2).replace('.', ',')}, νεκρό σημείο ${Math.round(st.breakEven * 100)}%).`);
  if (top3.length) lines.push(`Οι 3 πρώτοι: ${top3.filter((p) => p.status === 'won').length}/${top3.length}.`);
  if (st.picks.length) lines.push(st.draws.length ? `✓ Χ: ${st.draws.map((p) => `#${p.rank} ${p.home} – ${p.away}${sc(p)}`).join(' · ')}` : '✓ Χ: κανένα');
  const miss = st.picks.filter((p) => p.status === 'lost');
  if (miss.length) lines.push(`✗ Όχι: ${miss.map((p) => `#${p.rank} ${p.home} – ${p.away}${sc(p)}`).join(' · ')}`);
  if (st.pending) lines.push(`⏳ Χωρίς σκορ ακόμη: ${st.picks.filter((p) => p.status === 'pending').map((p) => `${p.home} – ${p.away}`).join(' · ')}`);
  const [nr] = w.near?.length ? hitStats([w], { list: 'near' }).weeks : [];
  if (nr?.settled) {
    const cut = (p) => ` (${CRIT_LABEL[p.near] || p.near})`;
    lines.push(`Παρ' ολίγον (όχι σήματα, κόπηκαν σε 1 κριτήριο): ${nr.hits}/${nr.settled} Χ (${Math.round(nr.rate * 100)}%).${nr.draws.length ? ` ✓ ${nr.draws.map((p) => `${p.home} – ${p.away}${sc(p)}${cut(p)}`).join(' · ')}` : ''}`);
  }
  const [tp] = w.top?.length ? hitStats([w], { list: 'top' }).weeks : [];
  if (tp?.settled) lines.push(`🏆 Top 10 της Παρασκευής: ${tp.hits}/${tp.settled} Χ (${Math.round(tp.rate * 100)}%).${tp.draws.length ? ` ✓ ${tp.draws.map((p) => `#${p.rank} ${p.home} – ${p.away}${sc(p)}`).join(' · ')}` : ''}`);
  if (allWeeks?.length > 1) {
    const upto = allWeeks.filter((x) => x.week <= w.week);
    const hist = weeklyHistory(hitStats(upto));
    const last = hist.rows[0];
    const seq = [...hist.rows].reverse().filter((r) => r.settled).map((r) => `${Math.round(r.rate * 100)}%`).join(' · ');
    if (last?.cumSettled) lines.push(`Ανά εβδομάδα: ${seq}. Σύνολο ${last.cumHits}/${last.cumSettled} (${Math.round(last.cumRate * 100)}%), 1€ σε όλα: ${eur(last.cumNet)}.`);
  }
  const title = st.picks.length ? `Draw Signals: ήρθαν ${st.hits}/${st.settled} Χ το Σ/Κ` : `Draw Signals: παρ' ολίγον ${nr?.hits ?? 0}/${nr?.settled ?? 0} Χ το Σ/Κ`;
  return { title, message: lines.join('\n') };
}

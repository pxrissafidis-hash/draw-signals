// xG (expected goals) από το Understat, για τα πρωταθλήματα που καλύπτει: Premier League, La Liga, Serie A, Ligue 1.
// Η Super League 1 και οι Β' κατηγορίες ΔΕΝ υπάρχουν σε καμία δωρεάν πηγή με xG ανά αγώνα, άρα εκεί το κριτήριο μένει κενό.
// Αν το Understat δεν απαντήσει, η ανάλυση συνεχίζει χωρίς xG (και κρατιούνται τα προηγούμενα στοιχεία ομάδων).

export const UNDERSTAT = { E0: 'EPL', SP1: 'La_liga', I1: 'Serie_A', F1: 'Ligue_1' };
const BASE = process.env.UNDERSTAT_BASE || 'https://understat.com';

/** '2425' → 2024 (το Understat ονομάζει τη σεζόν από τη χρονιά που ξεκινά). */
export const understatYear = (season) => 2000 + parseInt(season.slice(0, 2), 10);

/** Λίστα αγώνων από απάντηση Understat (JSON του API ή HTML σελίδα με datesData). */
export function parseUnderstat(text) {
  let dates = null;
  try {
    const j = JSON.parse(text);
    dates = Array.isArray(j) ? j : j.dates ?? j.datesData ?? null;
  } catch {
    const m = text.match(/datesData\s*=\s*JSON\.parse\('([^']*)'\)/);
    if (m) dates = JSON.parse(m[1].replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
  }
  if (!Array.isArray(dates)) throw new Error('άγνωστη μορφή απάντησης Understat');
  return dates
    .filter((d) => d.isResult && d.xG && d.h && d.a)
    .map((d) => ({
      date: String(d.datetime).slice(0, 10),
      home: d.h.title, away: d.a.title,
      hg: parseInt(d.goals.h, 10), ag: parseInt(d.goals.a, 10),
      xgH: parseFloat(d.xG.h), xgA: parseFloat(d.xG.a),
    }))
    .filter((d) => isFinite(d.xgH) && isFinite(d.xgA));
}

export async function fetchUnderstat(code, season, fetcher) {
  const lg = UNDERSTAT[code];
  if (!lg) return null;
  const y = understatYear(season);
  const errs = [];
  for (const [url, headers] of [
    [`${BASE}/getLeagueData/${lg}/${y}`, { 'X-Requested-With': 'XMLHttpRequest', Referer: `${BASE}/league/${lg}/${y}` }],
    [`${BASE}/league/${lg}/${y}`, {}],
  ]) {
    try {
      const list = parseUnderstat(await fetcher(url, { headers }));
      if (list.length) return list;
      errs.push('κενό');
    } catch (e) { errs.push(e.message || String(e)); }
  }
  throw new Error(`Understat ${lg} ${y}: ${errs.join(' / ')}`);
}

const dayDiff = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;

/**
 * Βάζει xG στις γραμμές του football-data (rows: { kickoff, home, away, hg, ag }).
 * Τα ονόματα ομάδων διαφέρουν («Man United» / «Manchester United»), γι' αυτό τα ταιριάζουμε με ψήφους:
 * αγώνας την ίδια μέρα (±1) με το ίδιο σκορ και μοναδικό → ψήφος για το ζευγάρι ονομάτων.
 * Επιστρέφει { matched, total, map }.
 */
export function attachXg(rows, us) {
  const byDate = new Map();
  for (const u of us) (byDate.get(u.date) || byDate.set(u.date, []).get(u.date)).push(u);
  const near = (iso) => {
    const d = iso.slice(0, 10), out = [];
    for (const k of [-1, 0, 1]) out.push(...(byDate.get(new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10)) || []));
    return out;
  };
  const votes = {};
  const vote = (fd, u) => { const v = (votes[fd] ||= {}); v[u] = (v[u] || 0) + 1; };
  for (const r of rows) {
    if (!r.kickoff) continue;
    const c = near(r.kickoff).filter((u) => u.hg === r.hg && u.ag === r.ag);
    if (c.length === 1) { vote(r.home, c[0].home); vote(r.away, c[0].away); }
  }
  const map = {};
  for (const [fd, v] of Object.entries(votes)) {
    const [best, n] = Object.entries(v).sort((a, b) => b[1] - a[1])[0];
    if (n >= 2) map[fd] = best;
  }
  let matched = 0;
  for (const r of rows) {
    const h = map[r.home], a = map[r.away];
    if (!h || !a || !r.kickoff) continue;
    const u = near(r.kickoff).filter((x) => x.home === h && x.away === a).sort((x, y) => dayDiff(x.date, r.kickoff) - dayDiff(y.date, r.kickoff))[0];
    if (u) { r.xgH = u.xgH; r.xgA = u.xgA; matched++; }
  }
  return { matched, total: rows.length, map };
}

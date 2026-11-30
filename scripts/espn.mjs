// Γρήγορη πηγή σκορ: δημόσιο scoreboard του ESPN (χωρίς κλειδί).
// Χρησιμοποιείται μόνο για τελικά σκορ αγώνων που ήδη υπάρχουν στο πρόγραμμα/ιστορικό.
// Αν δεν βρεθεί σίγουρη αντιστοίχιση ονομάτων, ΔΕΝ γράφεται τίποτα.
export const ESPN_SLUG = { SP1: 'esp.1', I1: 'ita.1', E0: 'eng.1', F1: 'fra.1', G1: 'gre.1', I2: 'ita.2', SP2: 'esp.2', SC1: 'sco.2', F2: 'fra.2' };

// Ονόματα football-data -> πώς τα γράφει συνήθως το ESPN
const ALIAS = {
  'man united': 'manchester united', 'man city': 'manchester city', "nott'm forest": 'nottingham forest', 'wolves': 'wolverhampton wanderers',
  'spurs': 'tottenham hotspur', 'ath bilbao': 'athletic club', 'ath madrid': 'atletico madrid', 'espanol': 'espanyol', 'sociedad': 'real sociedad',
  'betis': 'real betis', 'vallecano': 'rayo vallecano', 'celta': 'celta vigo', 'paris sg': 'paris saint germain', 'st etienne': 'saint etienne',
  'inter': 'internazionale', 'milan': 'ac milan', 'verona': 'hellas verona', 'olympiakos': 'olympiacos', 'levadeiakos': 'levadiakos', 'volos nfc': 'volos',
  'ofi crete': 'ofi', 'aris': 'aris thessaloniki', 'qpr': 'queens park rangers',
};
const STOP = new Set(['fc', 'cf', 'ac', 'as', 'sc', 'ssc', 'afc', 'ud', 'rc', 'cd', 'sd', 'fk', 'nfc', 'gfs', 'pae', 'the', 'club', 'de', 'calcio', 'us', 'ogc', 'stade', 'olympique']);
export function norm(name) {
  let s = String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (ALIAS[s]) s = ALIAS[s];
  return s.split(' ').filter((t) => t && !STOP.has(t)).join(' ').replace(/'/g, '');
}
function dice(x, y) {
  const g = (t) => { const a = []; for (let i = 0; i < t.length - 1; i++) a.push(t.slice(i, i + 2)); return a; };
  const A = g(x), B = g(y); if (!A.length || !B.length) return x === y ? 1 : 0;
  const m = new Map(); for (const k of A) m.set(k, (m.get(k) || 0) + 1);
  let hit = 0; for (const k of B) { const c = m.get(k); if (c) { hit++; m.set(k, c - 1); } }
  return (2 * hit) / (A.length + B.length);
}
const tokEq = (a, b) => a === b || (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a))) || dice(a, b) >= 0.8;
/** 0..1: πόσο μοιάζουν δύο ονόματα ομάδων (λέξη προς λέξη, ώστε «Manchester United» ≠ «Manchester City»). */
export function similarity(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const X = x.split(' '), Y = y.split(' ');
  const [S, L] = X.length <= Y.length ? [X, Y] : [Y, X];
  const hit = S.filter((t) => L.some((u) => tokEq(t, u))).length;
  if (hit === S.length) return S.length === L.length ? 0.95 : 0.85; // π.χ. «Osasuna» ⊂ «CA Osasuna»
  return hit / L.length;
}

/** Ζευγαρώνει τελειωμένους αγώνες ESPN με τους δικούς μας (ίδια μέρα ±1, και οι δύο ομάδες ≥ 0.6, μοναδική καλύτερη). */
export function matchEspn(events, targets) {
  const out = [];
  for (const t of targets) {
    const day = Date.parse(t.kickoff);
    let best = null, second = 0;
    for (const ev of events) {
      if (Math.abs(Date.parse(ev.date) - day) > 36 * 3600e3) continue;
      const sh = similarity(t.home, ev.home), sa = similarity(t.away, ev.away);
      const sc = Math.min(sh, sa);
      if (sc > (best?.sc ?? 0)) { second = best?.sc ?? 0; best = { ev, sc }; } else if (sc > second) second = sc;
    }
    if (best && best.sc >= 0.6 && best.sc - second >= 0.15) out.push({ target: t, ev: best.ev });
  }
  return out;
}

export function parseScoreboard(json) {
  const out = [];
  for (const e of json?.events || []) {
    const c = e.competitions?.[0];
    if (!c || !(c.status?.type?.completed ?? e.status?.type?.completed)) continue;
    const home = c.competitors?.find((x) => x.homeAway === 'home'), away = c.competitors?.find((x) => x.homeAway === 'away');
    const hg = parseInt(home?.score, 10), ag = parseInt(away?.score, 10);
    if (!home || !away || !Number.isFinite(hg) || !Number.isFinite(ag)) continue;
    out.push({ date: e.date, home: home.team?.displayName || home.team?.name, away: away.team?.displayName || away.team?.name, hg, ag });
  }
  return out;
}

const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');

/** Συμπληρώνει τα results κάθε πρωταθλήματος με τελικά σκορ ESPN για αγώνες του προγράμματος/ιστορικού. */
export async function addEspnResults(data, history, { now = new Date(), fetcher } = {}) {
  const from = new Date(now.getTime() - 4 * 864e5);
  const log = [];
  for (const L of data.leagues) {
    const slug = ESPN_SLUG[L.code]; if (!slug) continue;
    const have = new Set(L.results.map((r) => `${r.home}|${r.away}|${String(r.kickoff).slice(0, 10)}`));
    const cand = new Map();
    for (const f of L.fixtures || []) cand.set(`${f.home}|${f.away}|${String(f.kickoff).slice(0, 10)}`, f);
    for (const e of history?.entries || []) if (e.league === L.code) cand.set(`${e.home}|${e.away}|${String(e.kickoff).slice(0, 10)}`, e);
    const targets = [...cand.entries()].filter(([k, t]) => !have.has(k) && t.kickoff && Date.parse(t.kickoff) < now.getTime() && Date.parse(t.kickoff) > from.getTime()).map(([, t]) => t);
    if (!targets.length) continue;
    // Μία κλήση ανά ημέρα αγώνα (το εύρος ημερομηνιών επιστρέφει HTTP 400)
    const days = [...new Set(targets.map((t) => ymd(new Date(t.kickoff))))];
    const events = [], errs = [];
    for (const d of days) {
      try { events.push(...parseScoreboard(JSON.parse(await fetcher(`https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard?dates=${d}`)))); }
      catch (err) { errs.push(`${d}: ${err.message || err}`); }
    }
    if (errs.length) log.push(`${L.name}: ESPN σφάλμα (${errs.join('; ')})`);
    const matched = matchEspn(events, targets);
    for (const { target, ev } of matched) L.results.push({ kickoff: target.kickoff, home: target.home, away: target.away, hg: ev.hg, ag: ev.ag, source: 'espn' });
    log.push(`${L.name}: ESPN ${matched.length}/${targets.length} σκορ`);
  }
  return log;
}

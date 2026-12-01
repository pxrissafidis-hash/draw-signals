// Δημόσιο scoreboard του ESPN (χωρίς κλειδί), για δύο πράγματα:
// 1) γρήγορα τελικά σκορ αγώνων που ήδη υπάρχουν στο πρόγραμμα/ιστορικό,
// 2) πρώιμο πρόγραμμα με αποδόσεις (DraftKings), που βγαίνει ~5 μέρες πριν, ενώ το football-data.co.uk
//    ανεβάζει το fixtures.csv συνήθως Πέμπτη/Παρασκευή. Όταν το football-data έχει τον αγώνα, κερδίζει αυτό.
// Αν δεν βρεθεί σίγουρη αντιστοίχιση ονομάτων, ΔΕΝ γράφεται σκορ.
export const ESPN_SLUG = { SP1: 'esp.1', I1: 'ita.1', E0: 'eng.1', F1: 'fra.1', G1: 'gre.1', I2: 'ita.2', SP2: 'esp.2', SC1: 'sco.2', F2: 'fra.2' };

// Ονόματα football-data -> πώς τα γράφει συνήθως το ESPN
const ALIAS = {
  'man united': 'manchester united', 'man city': 'manchester city', "nott'm forest": 'nottingham forest', 'wolves': 'wolverhampton wanderers',
  'spurs': 'tottenham hotspur', 'ath bilbao': 'athletic club', 'ath madrid': 'atletico madrid', 'espanol': 'espanyol', 'sociedad': 'real sociedad',
  'betis': 'real betis', 'vallecano': 'rayo vallecano', 'celta': 'celta vigo', 'paris sg': 'paris saint germain', 'st etienne': 'saint etienne',
  'inter': 'internazionale', 'milan': 'ac milan', 'verona': 'hellas verona', 'olympiakos': 'olympiacos', 'levadeiakos': 'levadiakos', 'volos nfc': 'volos',
  'ofi crete': 'ofi', 'aris': 'aris thessaloniki', 'qpr': 'queens park rangers', 'la coruna': 'deportivo',
  'rennes': 'rennais', 'celta b': 'celta fortuna', 'sociedad b': 'real sociedad ii', 'sp gijon': 'sporting gijon', 'raith rvs': 'raith rovers',
  'inverness c': 'inverness caledonian thistle',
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

// ---------- Πρώιμες αποδόσεις ----------

/** Αμερικάνικη απόδοση (+150 / -125) -> δεκαδική (2.50 / 1.80). */
export function americanToDecimal(v) {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/^\+/, ''));
  if (!Number.isFinite(n) || n === 0 || Math.abs(n) < 100) return null;
  return Math.round((n > 0 ? 1 + n / 100 : 1 + 100 / -n) * 100) / 100;
}
const pick = (side) => americanToDecimal(side?.close?.odds) ?? americanToDecimal(side?.open?.odds);
/** Over/Under μόνο αν η γραμμή είναι 2.5 (π.χ. "o2.5"). */
function pickTotal(side) {
  for (const k of ['close', 'open']) {
    const x = side?.[k];
    if (x && /^[ou]?2\.5$/.test(String(x.line ?? '').trim())) return americanToDecimal(x.odds);
  }
  return null;
}

/** Αγώνες που δεν έχουν ξεκινήσει, με αποδόσεις 1Χ2 (και O/U 2.5 αν υπάρχουν). */
export function parseUpcoming(json) {
  const out = [];
  for (const e of json?.events || []) {
    const c = e.competitions?.[0];
    const st = c?.status?.type ?? e.status?.type;
    if (!c || st?.completed || (st?.state && st.state !== 'pre')) continue;
    const home = c.competitors?.find((x) => x.homeAway === 'home'), away = c.competitors?.find((x) => x.homeAway === 'away');
    if (!home || !away || !e.date) continue;
    const o = (c.odds || []).find((x) => x?.moneyline || x?.drawOdds) || null;
    const ml = o?.moneyline;
    let h = pick(ml?.home), d = pick(ml?.draw), a = pick(ml?.away);
    if (!(h && d && a)) {
      h = americanToDecimal(o?.homeTeamOdds?.moneyLine); d = americanToDecimal(o?.drawOdds?.moneyLine); a = americanToDecimal(o?.awayTeamOdds?.moneyLine);
    }
    const ok = !!(h && d && a);
    const over = pickTotal(o?.total?.over), under = pickTotal(o?.total?.under);
    const ouOk = !!(over && under);
    const prov = o?.provider?.displayName || o?.provider?.name || 'ESPN';
    // Απόδοση ανοίγματος της ίδιας εταιρείας (για την κίνηση απόδοσης)
    const oh = americanToDecimal(ml?.home?.open?.odds), od = americanToDecimal(ml?.draw?.open?.odds), oa = americanToDecimal(ml?.away?.open?.odds);
    const v = c.venue;
    out.push({
      id: e.id ?? null,
      date: new Date(e.date).toISOString(),
      // Γήπεδο (πόλη/χώρα) για την πρόγνωση καιρού στο κινητό
      venue: v?.address?.city ? { name: v.fullName || null, city: v.address.city, country: v.address.country || null } : null,
      home: home.team?.displayName || home.team?.name, away: away.team?.displayName || away.team?.name,
      odds: {
        h: ok ? h : null, d: ok ? d : null, a: ok ? a : null,
        over: ouOk ? over : null, under: ouOk ? under : null,
        src1x2: ok ? `${prov} μέσω ESPN` : null, srcOU: ouOk ? `${prov} μέσω ESPN` : null, dMax: null,
        books: ok ? { [prov]: d } : {},
        dkOpen: ok && oh && od && oa ? { h: oh, d: od, a: oa } : null,
      },
    });
  }
  return out;
}

/** Βρίσκει το όνομα football-data για ένα όνομα ESPN, μόνο αν η αντιστοίχιση είναι σίγουρη. */
export function mapTeam(name, known) {
  let best = null, sc = 0, second = 0;
  for (const k of known) {
    const s = similarity(k, name);
    if (s > sc) { second = sc; sc = s; best = k; } else if (s > second) second = s;
  }
  return best && sc >= 0.6 && sc - second >= 0.15 ? best : null;
}

/**
 * Προσθέτει στο πρόγραμμα κάθε πρωταθλήματος τους αγώνες των επόμενων `days` ημερών από το ESPN.
 * Αγώνας που υπάρχει ήδη από το football-data μένει όπως είναι (παίρνει αποδόσεις ESPN μόνο αν δεν είχε καθόλου).
 */
export async function addEspnFixtures(data, { now = new Date(), fetcher, days = 8 } = {}) {
  const log = [];
  for (const L of data.leagues) {
    const slug = ESPN_SLUG[L.code]; if (!slug) continue;
    const events = [], errs = [];
    for (let i = 0; i < days; i++) {
      const d = ymd(new Date(now.getTime() + i * 864e5));
      try { events.push(...parseUpcoming(JSON.parse(await fetcher(`https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard?dates=${d}`)))); }
      catch (err) { errs.push(`${d}: ${err.message || err}`); }
    }
    if (errs.length) log.push(`${L.name}: ESPN πρόγραμμα σφάλμα (${errs.join('; ')})`);
    const known = [...new Set([...(L.results || []), ...(L.fixtures || [])].flatMap((r) => [r.home, r.away]))];
    const seen = new Set();
    let added = 0, filled = 0;
    const unmapped = new Set();
    for (const ev of events) {
      if (Date.parse(ev.date) <= now.getTime()) continue;
      const k = `${ev.home}|${ev.away}|${ev.date.slice(0, 10)}`; if (seen.has(k)) continue; seen.add(k);
      const same = (L.fixtures || []).find((f) => f.kickoff && Math.abs(Date.parse(f.kickoff) - Date.parse(ev.date)) <= 36 * 3600e3
        && similarity(f.home, ev.home) >= 0.6 && similarity(f.away, ev.away) >= 0.6);
      if (same) {
        if (!(same.odds?.h && same.odds?.d && same.odds?.a) && ev.odds.d) { same.odds = { ...same.odds, ...ev.odds, books: { ...(same.odds?.books || {}), ...ev.odds.books } }; filled++; }
        else if (same.odds) same.odds.books = { ...ev.odds.books, ...(same.odds.books || {}) }; // + DraftKings στη σύγκριση
        if (ev.venue && !same.venue) same.venue = ev.venue;
        if (ev.id && !same.espnId) Object.assign(same, { espnId: ev.id, espnHome: ev.home, espnAway: ev.away });
        continue;
      }
      const home = mapTeam(ev.home, known), away = mapTeam(ev.away, known);
      if (!home) unmapped.add(ev.home);
      if (!away) unmapped.add(ev.away);
      (L.fixtures ||= []).push({ kickoff: ev.date, hasTime: true, home: home || ev.home, away: away || ev.away, odds: ev.odds, source: 'espn', venue: ev.venue, espnId: ev.id, espnHome: ev.home, espnAway: ev.away });
      added++;
    }
    if (added || filled) {
      L.fixtures.sort((x, y) => String(x.kickoff).localeCompare(String(y.kickoff)));
      L.espnFixturesAt = now.toISOString();
      if (L.fixturesStatus === 'missing') L.fixturesStatus = 'ok';
    }
    log.push(`${L.name}: ESPN πρόγραμμα +${added} αγώνες, ${filled} συμπληρώθηκαν${unmapped.size ? ` | χωρίς αντιστοίχιση ονόματος: ${[...unmapped].join(', ')}` : ''}`);
  }
  return log;
}

// ΠΡΟΑΙΡΕΤΙΚΟ: περισσότερες στοιχηματικές από το The Odds API (https://the-odds-api.com), δωρεάν πλάνο 500 κλήσεις/μήνα.
// Ενεργοποιείται μόνο αν υπάρχει το GitHub secret ODDS_API_KEY. Χωρίς αυτό δεν αλλάζει τίποτα.
// Για να μένουμε στο δωρεάν όριο: μία λήψη ανά πρωτάθλημα το πολύ κάθε 20 ώρες, μόνο περιοχή "eu" (1 κλήση = 1 μονάδα),
// μόνο για πρωταθλήματα με αγώνες τις επόμενες 6 μέρες. Ενδιάμεσα ξαναχρησιμοποιούνται οι αποθηκευμένες αποδόσεις.
import { similarity } from './espn.mjs';

// Πιθανά sport keys ανά πρωτάθλημα. Χρησιμοποιείται το πρώτο που υπάρχει στη λίστα /v4/sports.
export const ODDS_API_KEYS = {
  E0: ['soccer_epl'], SP1: ['soccer_spain_la_liga'], I1: ['soccer_italy_serie_a'], F1: ['soccer_france_ligue_one'],
  G1: ['soccer_greece_super_league'], I2: ['soccer_italy_serie_b'], SP2: ['soccer_spain_segunda_division'],
  F2: ['soccer_france_ligue_two'], SC1: ['soccer_scotland_championship', 'soccer_spl_championship'],
};
const API = 'https://api.the-odds-api.com/v4';
const REFRESH_H = 20, AHEAD_DAYS = 6, MIN_REMAINING = 15;

/** Από την απάντηση /odds: [{commence, home, away, books:{τίτλος: απόδοση Χ}}] */
export function parseOddsApi(json) {
  const out = [];
  for (const e of Array.isArray(json) ? json : []) {
    const books = {};
    for (const b of e.bookmakers || []) {
      const m = (b.markets || []).find((x) => x.key === 'h2h');
      const d = m?.outcomes?.find((o) => o.name === 'Draw')?.price;
      if (typeof d === 'number' && d > 1 && b.title) books[b.title] = d;
    }
    if (e.home_team && e.away_team && e.commence_time && Object.keys(books).length) out.push({ commence: e.commence_time, home: e.home_team, away: e.away_team, books });
  }
  return out;
}

/** Βάζει τις αποδόσεις στους αγώνες μας (ίδια μέρα ±36 ώρες, και οι δύο ομάδες ≥ 0.6, μοναδικό καλύτερο ταίρι). */
export function applyOddsApi(L, events) {
  let n = 0;
  for (const f of L.fixtures || []) {
    if (!f.kickoff) continue;
    let best = null, bestSc = 0, second = 0;
    for (const e of events) {
      if (Math.abs(Date.parse(e.commence) - Date.parse(f.kickoff)) > 36 * 3600e3) continue;
      const sc = Math.min(similarity(f.home, e.home), similarity(f.away, e.away));
      if (sc > bestSc) { second = bestSc; bestSc = sc; best = e; } else if (sc > second) second = sc;
    }
    if (!best || bestSc < 0.6 || bestSc - second < 0.15) continue;
    f.odds ||= {};
    // Οι αποδόσεις του football-data κερδίζουν όταν η ίδια εταιρεία υπάρχει και στις δύο πηγές.
    f.odds.books = { ...best.books, ...(f.odds.books || {}) };
    n++;
  }
  return n;
}

export async function addOddsApi(data, previous, { now = new Date(), key = process.env.ODDS_API_KEY, fetchJson } = {}) {
  const log = [];
  const prevCache = previous?.oddsApi?.leagues || {};
  data.oddsApi = { leagues: {} };
  if (!key) {
    // Χωρίς κλειδί: κρατάμε ό,τι υπήρχε (αν κάποτε είχε μπει κλειδί) μέχρι να περάσουν οι αγώνες.
    for (const L of data.leagues) if (prevCache[L.code]) { data.oddsApi.leagues[L.code] = prevCache[L.code]; applyOddsApi(L, prevCache[L.code].events); }
    return log;
  }
  let sports = [];
  try { sports = (await fetchJson(`${API}/sports?apiKey=${encodeURIComponent(key)}`)).json.map((s) => s.key); }
  catch (e) { log.push(`Odds API: σφάλμα λίστας (${e.message || e})`); }
  let remaining = Infinity;
  for (const L of data.leagues) {
    const cached = prevCache[L.code];
    const soon = (L.fixtures || []).some((f) => f.kickoff && Date.parse(f.kickoff) > now.getTime() && Date.parse(f.kickoff) < now.getTime() + AHEAD_DAYS * 864e5);
    const fresh = cached && now.getTime() - Date.parse(cached.at) < REFRESH_H * 3600e3;
    const sport = (ODDS_API_KEYS[L.code] || []).find((k) => sports.includes(k));
    let entry = cached;
    if (soon && !fresh && sport && remaining > MIN_REMAINING) {
      try {
        const r = await fetchJson(`${API}/sports/${sport}/odds?apiKey=${encodeURIComponent(key)}&regions=eu&markets=h2h&oddsFormat=decimal`);
        const rem = parseInt(r.headers?.get?.('x-requests-remaining') ?? '', 10);
        if (Number.isFinite(rem)) remaining = rem;
        entry = { at: now.toISOString(), events: parseOddsApi(r.json) };
      } catch (e) { log.push(`${L.name}: Odds API σφάλμα (${e.message || e})`); }
    } else if (soon && !sport && sports.length) log.push(`${L.name}: Odds API δεν καλύπτει αυτό το πρωτάθλημα`);
    if (!entry) continue;
    entry = { ...entry, events: entry.events.filter((e) => Date.parse(e.commence) > now.getTime() - 3 * 3600e3) };
    data.oddsApi.leagues[L.code] = entry;
    log.push(`${L.name}: Odds API ${applyOddsApi(L, entry.events)} αγώνες (λήψη ${entry.at.slice(0, 16)})`);
  }
  if (remaining !== Infinity) log.push(`Odds API: απομένουν ${remaining} κλήσεις αυτόν τον μήνα`);
  return log;
}

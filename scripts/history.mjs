// Ιστορικό σημάτων: καταγράφει FULL / STRONG / «Παρά λίγο» με τις αποδόσεις πριν τη σέντρα
// και συμπληρώνει αυτόματα το τελικό σκορ. Χρησιμοποιεί ΠΑΝΤΑ τα προεπιλεγμένα όρια,
// ώστε το ιστορικό να μετράει το ίδιο μοντέλο κάθε εβδομάδα.
// Χειροκίνητα: στο public/history.json βάλε "result": {"hg":1,"ag":1,"source":"χρήστης"}.
import { DEFAULT_SETTINGS, evaluateMatch, matchKey, leagueSettings } from '../public/logic.js';

const dayOf = (iso) => String(iso || '').slice(0, 10);

export function updateHistory(history, data) {
  const h = history && Array.isArray(history.entries) ? history : { entries: [] };
  const byKey = new Map(h.entries.map((e) => [e.key, e]));

  for (const L of data.leagues || []) {
    const snap = Date.parse(L.fixturesUpdatedAt || data.generatedAt);
    // 1. Καταγραφή / ενημέρωση πριν τη σέντρα
    for (const f of L.fixtures || []) {
      if (!f.kickoff || !(snap < Date.parse(f.kickoff))) continue; // μόνο στιγμιότυπα πριν τη σέντρα
      const key = matchKey(L.code, f.home, f.away, f.kickoff);
      const prior = (L.results || []).filter((r) => !r.kickoff || r.kickoff < f.kickoff);
      const ev = evaluateMatch(f, prior, leagueSettings(DEFAULT_SETTINGS, L.drawBase), L.prior);
      const kind = ev.signal !== 'NONE' ? ev.signal : ev.near ? 'NEAR' : null;
      const old = byKey.get(key);
      if (!kind) { if (old && !old.result) byKey.delete(key); continue; }
      byKey.set(key, {
        key, league: L.code, leagueName: L.name, flag: L.flag, home: f.home, away: f.away, kickoff: f.kickoff,
        kind, near: ev.near || null,
        odds: { h: f.odds.h, d: f.odds.d, a: f.odds.a, over: f.odds.over, under: f.odds.under, dMax: f.odds.dMax ?? null, src: f.odds.src1x2 },
        pX: ev.crit.px.value, ev: ev.crit.ev.value,
        recordedAt: new Date(snap).toISOString(),
        result: old?.result ?? null,
      });
    }
    // 2. Αποτελέσματα
    for (const e of byKey.values()) {
      // football-data (auto) είναι το τελικό· ESPN αντικαθιστά χειροκίνητα, το football-data αντικαθιστά όλα
      if (e.league !== L.code || e.result?.source === 'auto') continue;
      const r = (L.results || []).find((x) => x.home === e.home && x.away === e.away && dayOf(x.kickoff) === dayOf(e.kickoff));
      if (!r) continue;
      if (r.source === 'espn') { if (e.result?.source !== 'espn') e.result = { hg: r.hg, ag: r.ag, source: 'espn' }; }
      else e.result = { hg: r.hg, ag: r.ag, source: 'auto' };
    }
  }
  const entries = [...byKey.values()].sort((a, b) => String(b.kickoff).localeCompare(String(a.kickoff)));
  return { updatedAt: data.generatedAt, rules: 'προεπιλεγμένα όρια', entries };
}

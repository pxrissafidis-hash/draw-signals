import test from 'node:test';
import assert from 'node:assert/strict';
import { newRatings, newSeason, updateRatings, teamRating, ratingCrit, samplesFromSeason, ratingsSnapshot, critSnapshot, ELO, XG_MIN, rangeLabel, CRIT_BY_KEY } from '../public/criteria.js';
import { parseUnderstat, attachXg, understatYear } from '../scripts/xg.mjs';

test('Elo: ο νικητής παίρνει βαθμούς, η ισοπαλία φέρνει τις ομάδες πιο κοντά', () => {
  const R = newSeason(newRatings());
  updateRatings(R, { home: 'A', away: 'B', hg: 3, ag: 0 });
  const a = teamRating(R, 'A'), b = teamRating(R, 'B');
  assert.ok(a.elo > 1500 && b.elo < 1500); assert.equal(a.elo + b.elo, 3000);
  const gap = a.elo - b.elo;
  updateRatings(R, { home: 'A', away: 'B', hg: 1, ag: 1 });
  assert.ok(teamRating(R, 'A').elo - teamRating(R, 'B').elo < gap);
});

test('Elo: νέα σεζόν πιο κοντά στο 1500, ομάδα που ανέβηκε ξεκινά χαμηλότερα', () => {
  const R = newSeason(newRatings());
  for (let i = 0; i < 5; i++) updateRatings(R, { home: 'A', away: 'B', hg: 2, ag: 0 });
  const before = teamRating(R, 'A').elo;
  newSeason(R);
  const after = teamRating(R, 'A').elo;
  assert.ok(after < before && after > 1500);
  assert.equal(teamRating(R, 'NEW').elo, ELO.promoted);
});

test('κριτήρια ισοδυναμίας και xG: μόνο με αρκετούς αγώνες', () => {
  const h = { elo: 1550, games: 10, xgF: 1.2, xgA: 1.0, xgN: 5 }, a = { elo: 1600, games: 10, xgF: 1.0, xgA: 1.4, xgN: 5 };
  const c = ratingCrit(h, a);
  assert.equal(c.elo, Math.abs(1550 + ELO.home - 1600));
  assert.ok(Math.abs(c.xg - ((1.2 + 1.4) / 2 + (1.0 + 1.0) / 2)) < 1e-9);
  assert.deepEqual(ratingCrit({ ...h, games: 2, xgN: XG_MIN - 1 }, a), { elo: null, xg: null });
  assert.deepEqual(ratingCrit(null, a), { elo: null, xg: null });
  // στιγμιότυπο για το ημερολόγιο
  const s = critSnapshot({ h: 2.5, d: 3.2, a: 3 }, { crit: {}, ratings: { home: h, away: a } });
  assert.equal(s.elo, c.elo); assert.ok(s.px > 0);
  assert.equal(rangeLabel({ lo: 12.4, hi: 80.6 }, CRIT_BY_KEY.elo), '12–81');
  assert.equal(rangeLabel({ lo: 2.04, hi: 2.36 }, CRIT_BY_KEY.xg), '2,0–2,4');
});

test('δείγματα σεζόν: Elo/xG από ΠΡΙΝ τον αγώνα, κατάσταση περνά στην επόμενη σεζόν', () => {
  const rows = [];
  for (let i = 0; i < 6; i++) rows.push({ home: i % 2 ? 'A' : 'B', away: i % 2 ? 'B' : 'A', hg: i % 2 ? 2 : 0, ag: i % 2 ? 0 : 1, xgH: 1.5, xgA: 0.5 });
  const R = newRatings();
  const s1 = samplesFromSeason(rows, { season: '2425', ratings: R });
  assert.equal(s1[0].elo, null, 'πρώτος αγώνας: δεν ξέρουμε τις ομάδες');
  assert.ok(s1[5].elo != null); assert.ok(s1[5].xg != null);
  const s2 = samplesFromSeason(rows.slice(0, 1), { season: '2526', ratings: R });
  assert.ok(s2[0].elo != null, 'Elo από πέρσι'); assert.equal(s2[0].xg, null, 'xG ξεκινά από την αρχή');
  const snap = ratingsSnapshot(R);
  assert.equal(typeof snap.A.elo, 'number'); assert.equal(snap.A.xgN, 1, 'μόνο ο φετινός αγώνας');
});

test('Understat: ανάγνωση JSON και HTML, ταίριασμα ονομάτων με ψήφους', () => {
  const d = (dt, h, a, gh, ga, xh, xa) => ({ isResult: true, datetime: `${dt} 19:00:00`, h: { title: h }, a: { title: a }, goals: { h: String(gh), a: String(ga) }, xG: { h: String(xh), a: String(xa) } });
  const dates = [d('2025-08-16', 'Manchester United', 'Arsenal', 0, 1, 1.2, 0.9), d('2025-08-23', 'Arsenal', 'Manchester United', 2, 2, 1.8, 1.1), d('2025-08-23', 'Chelsea', 'Spurs', 1, 0, 2, 1), { isResult: false, datetime: '2025-09-01 12:00:00', h: { title: 'X' }, a: { title: 'Y' } }];
  const j = parseUnderstat(JSON.stringify({ dates }));
  assert.equal(j.length, 3); assert.equal(j[0].xgH, 1.2);
  const enc = JSON.stringify(dates).replace(/"/g, '\\x22');
  assert.equal(parseUnderstat(`<script>var datesData = JSON.parse('${enc}');</script>`).length, 3);
  assert.throws(() => parseUnderstat('<html></html>'));
  const rows = [
    { kickoff: '2025-08-16T19:00:00Z', home: 'Man United', away: 'Arsenal', hg: 0, ag: 1 },
    { kickoff: '2025-08-24T00:30:00Z', home: 'Arsenal', away: 'Man United', hg: 2, ag: 2 },
    { kickoff: '2025-08-23T15:00:00Z', home: 'Chelsea', away: 'Tottenham', hg: 1, ag: 0 },
  ];
  const r = attachXg(rows, j);
  assert.equal(r.map['Man United'], 'Manchester United');
  assert.equal(rows[0].xgH, 1.2); assert.equal(rows[1].xgA, 1.1);
  assert.equal(rows[2].xgH, undefined, 'μία μόνο ψήφος: όχι σίγουρο ταίριασμα');
  assert.equal(understatYear('2425'), 2024);
});

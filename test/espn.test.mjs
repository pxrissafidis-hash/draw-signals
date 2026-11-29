import test from 'node:test';
import assert from 'node:assert/strict';
import { similarity, matchEspn, parseScoreboard, addEspnResults } from '../scripts/espn.mjs';
import { updateHistory } from '../scripts/history.mjs';

test('αντιστοίχιση ονομάτων football-data -> ESPN', () => {
  for (const [a, b] of [['Man United', 'Manchester United'], ['Valencia', 'Valencia'], ['Osasuna', 'CA Osasuna'], ['Volos NFC', 'Volos'],
    ['Asteras Tripolis', 'Asteras Tripolis'], ['Ath Madrid', 'Atlético Madrid'], ['Paris SG', 'Paris Saint-Germain'], ['Le Mans', 'Le Mans'], ['Espanol', 'Espanyol']]) {
    assert.ok(similarity(a, b) >= 0.6, `${a} ~ ${b}: ${similarity(a, b)}`);
  }
  assert.ok(similarity('Man United', 'Manchester City') < 0.6);
  assert.ok(similarity('Real Madrid', 'Real Sociedad') < 0.6);
});

const sb = { events: [
  { date: '2026-11-29T14:00Z', competitions: [{ status: { type: { completed: true } }, competitors: [
    { homeAway: 'home', score: '1', team: { displayName: 'Valencia' } }, { homeAway: 'away', score: '1', team: { displayName: 'Osasuna' } }] }] },
  { date: '2026-11-29T20:00Z', competitions: [{ status: { type: { completed: false } }, competitors: [
    { homeAway: 'home', score: '0', team: { displayName: 'Real Madrid' } }, { homeAway: 'away', score: '0', team: { displayName: 'Girona' } }] }] },
] };

test('ESPN: μόνο τελειωμένοι, και περνάει στο ιστορικό ως espn', async () => {
  const ev = parseScoreboard(sb);
  assert.equal(ev.length, 1);
  const fx = { kickoff: '2026-11-29T14:00:00.000Z', home: 'Valencia', away: 'Osasuna', odds: { d: 3.22 } };
  const data = { generatedAt: '2026-11-29T18:00:00Z', leagues: [{ code: 'SP1', name: 'La Liga', fixtures: [{ kickoff: '2026-11-29T20:00:00.000Z', home: 'Real Madrid', away: 'Girona', odds: {} }], results: [], fixturesUpdatedAt: '2026-11-27T17:00:00Z' }] };
  const hist = { entries: [{ key: 'SP1|Valencia|Osasuna|2026-11-29', league: 'SP1', home: 'Valencia', away: 'Osasuna', kickoff: fx.kickoff, kind: 'NEAR', odds: { d: 3.22 }, result: null }] };
  await addEspnResults(data, hist, { now: new Date('2026-11-29T18:00:00Z'), fetcher: async () => JSON.stringify(sb) });
  assert.equal(data.leagues[0].results.length, 1);
  const h = updateHistory(hist, data);
  assert.deepEqual(h.entries.find((e) => e.home === 'Valencia').result, { hg: 1, ag: 1, source: 'espn' });
});

test('ESPN: αμφίβολη αντιστοίχιση δεν γράφει τίποτα', () => {
  const ev = [{ date: '2026-11-29T14:00Z', home: 'Manchester City', away: 'Brentford', hg: 2, ag: 0 }];
  assert.equal(matchEspn(ev, [{ kickoff: '2026-11-29T14:00:00Z', home: 'Man United', away: 'Fulham' }]).length, 0);
});

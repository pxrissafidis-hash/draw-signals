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

import { americanToDecimal, parseUpcoming, addEspnFixtures, mapTeam } from '../scripts/espn.mjs';

const ml = (h, d, a) => ({ home: { open: { odds: '+999' }, close: { odds: h } }, draw: { close: { odds: d } }, away: { close: { odds: a } } });
const upcoming = { events: [
  { date: '2026-12-05T15:15Z', status: { type: { state: 'pre', completed: false } }, competitions: [{
    competitors: [{ homeAway: 'home', team: { displayName: 'Rayo Vallecano' } }, { homeAway: 'away', team: { displayName: 'Levante' } }],
    odds: [{ provider: { displayName: 'DraftKings' }, moneyline: ml('-125', '+280', '+310'),
      total: { over: { close: { line: 'o2.5', odds: '-140' } }, under: { close: { line: 'u2.5', odds: '+105' } } } }] }] },
  { date: '2026-12-05T13:00Z', status: { type: { state: 'pre' } }, competitions: [{
    competitors: [{ homeAway: 'home', team: { displayName: 'Racing Santander' } }, { homeAway: 'away', team: { displayName: 'Deportivo' } }],
    odds: [{ provider: { displayName: 'DraftKings' }, moneyline: ml('+130', '+270', '+185'),
      total: { over: { close: { line: 'o3.5', odds: '+130' } }, under: { close: { line: 'u3.5', odds: '-170' } } } }] }] },
  { date: '2026-12-05T20:00Z', status: { type: { state: 'pre' } }, competitions: [{
    competitors: [{ homeAway: 'home', team: { displayName: 'Real Madrid' } }, { homeAway: 'away', team: { displayName: 'Girona' } }] }] },
  { date: '2026-11-30T20:00Z', status: { type: { state: 'post', completed: true } }, competitions: [{
    competitors: [{ homeAway: 'home', team: { displayName: 'Valencia' } }, { homeAway: 'away', team: { displayName: 'Osasuna' } }] }] },
] };

test('ESPN: αμερικάνικες αποδόσεις σε δεκαδικές', () => {
  assert.equal(americanToDecimal('+280'), 3.8);
  assert.equal(americanToDecimal('-125'), 1.8);
  assert.equal(americanToDecimal(150), 2.5);
  assert.equal(americanToDecimal('EVEN'), null);
  assert.equal(americanToDecimal(''), null);
});

test('ESPN: πρώιμοι αγώνες με αποδόσεις, O/U μόνο στο 2.5, χωρίς τελειωμένους', () => {
  const u = parseUpcoming(upcoming);
  assert.equal(u.length, 3);
  assert.deepEqual([u[0].odds.h, u[0].odds.d, u[0].odds.a, u[0].odds.over, u[0].odds.under], [1.8, 3.8, 4.1, 1.71, 2.05]);
  assert.equal(u[0].odds.src1x2, 'DraftKings μέσω ESPN');
  assert.equal(u[0].odds.dMax, null);
  assert.equal(u[1].odds.over, null); // γραμμή 3.5, όχι 2.5
  assert.equal(u[2].odds.d, null);    // χωρίς αποδόσεις: εκκρεμεί, δεν εφευρίσκεται
});

test('ESPN: ονόματα ESPN -> football-data μόνο με σίγουρη αντιστοίχιση', () => {
  const known = ['Santander', 'La Coruna', 'Vallecano', 'Levante', 'Real Madrid', 'Sociedad'];
  assert.equal(mapTeam('Racing Santander', known), 'Santander');
  assert.equal(mapTeam('Deportivo', known), 'La Coruna');
  assert.equal(mapTeam('Rayo Vallecano', known), 'Vallecano');
  assert.equal(mapTeam('Barcelona', known), null);
  for (const [espn, fd, others] of [['Stade Rennais', 'Rennes', ['Lens', 'Nice']], ['Sporting Gijón', 'Sp Gijon', ['Granada']], ['Real Sociedad II', 'Sociedad B', ['Leganes']],
    ['RC Celta Fortuna', 'Celta B', ['Mallorca']], ['Raith Rovers', 'Raith Rvs', ['Livingston']], ['Inverness Caledonian Thistle', 'Inverness C', ['Morton']]]) {
    assert.equal(mapTeam(espn, [fd, ...others]), fd, espn);
  }
});

test('ESPN: προσθέτει πρώιμους αγώνες, δεν διπλασιάζει αγώνες του football-data', async () => {
  const fdOdds = { h: 1.85, d: 3.6, a: 4.2, src1x2: 'Μέσος όρος αγοράς', dMax: 3.9 };
  const data = { leagues: [{ code: 'SP1', name: 'La Liga', fixturesStatus: 'ok',
    results: [{ home: 'Santander', away: 'La Coruna' }, { home: 'Vallecano', away: 'Levante' }, { home: 'Real Madrid', away: 'Girona' }],
    fixtures: [{ kickoff: '2026-12-05T15:15:00.000Z', hasTime: true, home: 'Vallecano', away: 'Levante', odds: fdOdds }] }] };
  let calls = 0;
  const log = await addEspnFixtures(data, { now: new Date('2026-12-01T10:00:00Z'), days: 2, fetcher: async () => (calls++ === 0 ? JSON.stringify(upcoming) : '{"events":[]}') });
  const fx = data.leagues[0].fixtures;
  assert.equal(calls, 2);
  assert.equal(fx.length, 3); // Vallecano–Levante μία φορά + Santander–La Coruna + Real Madrid–Girona
  assert.equal(fx.find((f) => f.home === 'Vallecano').odds, fdOdds); // κρατάει το football-data
  const s = fx.find((f) => f.home === 'Santander');
  assert.equal(s.away, 'La Coruna');
  assert.equal(s.odds.d, 3.7);
  assert.equal(s.source, 'espn');
  assert.ok(!fx.some((f) => f.home === 'Valencia'));
  assert.match(log[0], /\+2 αγώνες/);
});

test('ESPN: συμπληρώνει αποδόσεις μόνο όταν το football-data δεν έχει', async () => {
  const data = { leagues: [{ code: 'SP1', name: 'La Liga', results: [],
    fixtures: [{ kickoff: '2026-12-05T20:00:00.000Z', home: 'Real Madrid', away: 'Girona', odds: { h: null, d: null, a: null } },
      { kickoff: '2026-12-05T13:00:00.000Z', home: 'Santander', away: 'La Coruna', odds: { h: null, d: null, a: null } }] }] };
  await addEspnFixtures(data, { now: new Date('2026-12-01T10:00:00Z'), days: 1, fetcher: async () => JSON.stringify(upcoming) });
  const fx = data.leagues[0].fixtures;
  assert.equal(fx.length, 3); // + Vallecano–Levante
  assert.equal(fx.find((f) => f.home === 'Santander').odds.d, 3.7);
  assert.equal(fx.find((f) => f.home === 'Real Madrid').odds.d, null);
});

import { liveTargets, applyLive } from '../public/espn.js';
test('σκορ από το κινητό: μόνο όσα τελείωσαν και δεν έχουν σκορ, μία ομάδα ανά πρωτάθλημα/ημέρα', () => {
  const now = Date.parse('2026-12-05T18:30:00Z');
  const pk = (home, kickoff, result) => ({ key: `I2|${home}|X|${kickoff.slice(0, 10)}`, league: 'I2', home, away: 'X', kickoff, ...(result ? { result } : {}) });
  const paper = { weeks: [{ picks: [pk('Padova', '2026-12-05T16:15:00.000Z'), pk('Cesena', '2026-12-05T14:00:00.000Z', { hg: 0, ag: 2, source: 'espn' }), pk('Late', '2026-12-05T17:30:00.000Z'), pk('Entella', '2026-12-06T18:30:00.000Z')] }] };
  const history = { entries: [pk('Padova', '2026-12-05T16:15:00.000Z'), { ...pk('Old', '2026-11-20T14:00:00.000Z') }] };
  const g = liveTargets(paper, history, now);
  assert.equal(g.length, 1); assert.equal(g[0].day, '20261205'); assert.deepEqual(g[0].targets.map((t) => t.home), ['Padova']);
  const n = applyLive(paper, history, { [g[0].targets[0].key]: { hg: 1, ag: 1 } });
  assert.equal(n, 2);
  assert.deepEqual(paper.weeks[0].picks[0].result, { hg: 1, ag: 1, source: 'espn-live' });
  assert.equal(paper.weeks[0].picks[1].result.source, 'espn'); // δεν αλλάζει υπάρχον σκορ
});

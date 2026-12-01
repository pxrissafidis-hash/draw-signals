import test from 'node:test';
import assert from 'node:assert/strict';
import { pxOf, oddsMove, bookSpread, sharpGap, stakesCount, restOf, minRest, nextOther, isDerby, liveIndicators, AVG_SRC } from '../public/indicators.js';
import { indicatorCrit, CRIT_BY_KEY, rangeLabel, analyzeCriterion } from '../public/criteria.js';
import { mapStrict, parseAll, teamGames } from '../scripts/othercomps.mjs';
import { carryOpen } from '../scripts/update.mjs';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);

test('κίνηση απόδοσης: θετικό όταν το Χ πέφτει, σε πιθανότητα χωρίς γκανιότα', () => {
  const open = { h: 2.5, d: 3.4, a: 3 }, now = { h: 2.5, d: 3.1, a: 3.2 };
  near(oddsMove(open, now), pxOf(now) - pxOf(open));
  assert.ok(oddsMove(open, now) > 0);
  assert.ok(oddsMove(now, open) < 0);
  assert.equal(oddsMove(null, now), null);
  // Ίδια αναλογία, μόνο άλλη γκανιότα: καμία κίνηση
  near(oddsMove({ h: 2, d: 4, a: 4 }, { h: 1.9, d: 3.8, a: 3.8 }), 0);
});

test('διαφορά εταιρειών και ανταλλακτήριο vs υπόλοιπες', () => {
  near(bookSpread(3.6, 3.3), 3.6 / 3.3 - 1);
  assert.equal(bookSpread(null, 3.3), null);
  const g = sharpGap({ h: 2.6, d: 3.2, a: 3.1 }, { h: 2.5, d: 3.4, a: 2.9 });
  assert.ok(g > 0, 'το ανταλλακτήριο δίνει Χ πιο χαμηλά = πιο πιθανό');
});

test('κίνητρο: 0/1/2 ομάδες χωρίς κίνητρο, null για Super League', () => {
  assert.equal(stakesCount('G1', [], 'A', 'B'), null);
  // Τέλος σεζόν Ligue 1 (18 ομάδες, 34 αγώνες) με φτιαχτή βαθμολογία
  const res = [];
  const teams = Array.from({ length: 18 }, (_, i) => `T${i}`);
  // Κάθε ομάδα παίζει 33 αγώνες· οι πρώτες κερδίζουν πολύ
  for (let r = 0; r < 33; r++) for (let i = 0; i < 9; i++) {
    const h = teams[i], a = teams[17 - i];
    res.push({ home: h, away: a, hg: 2, ag: 0 });
  }
  const v = stakesCount('F1', res, 'T0', 'T17');
  assert.ok(v === 0 || v === 1 || v === 2);
});

test('κούραση: μέρες από τον τελευταίο αγώνα σε κάθε διοργάνωση, όριο 14', () => {
  const games = [{ d: '2026-11-20T20:00:00Z', c: 'league' }, { d: '2026-11-26T20:00:00Z', c: 'uefa.europa' }, { d: '2026-11-29T15:00:00Z', c: 'league' }];
  const r = restOf(games, '2026-11-29T15:00:00Z');
  assert.equal(r.days, 3, 'Πέμπτη βράδυ → Κυριακή απόγευμα'); assert.equal(r.comp, 'uefa.europa');
  assert.equal(restOf(games, '2027-01-29T15:00:00Z').days, 14);
  assert.equal(restOf([], '2026-11-29T15:00:00Z'), null);
  assert.equal(minRest(r, { days: 6 }), 3);
  assert.equal(minRest(r, null), null);
  const nx = nextOther([{ d: '2026-12-02T20:00:00Z', c: 'uefa.champions' }, { d: '2026-12-01T20:00:00Z', c: 'league' }], '2026-11-29T15:00:00Z');
  assert.equal(nx.c, 'uefa.champions');
});

test('ντέρμπι: όποια σειρά, και σε άλλο πρωτάθλημα (ανεβασμένη ομάδα)', () => {
  assert.equal(isDerby('G1', 'Panathinaikos', 'Olympiakos'), true);
  assert.equal(isDerby('I1', 'Milan', 'Inter'), true);
  assert.equal(isDerby('I1', 'Milan', 'Lecce'), false);
  assert.equal(isDerby('I2', 'Sampdoria', 'Genoa'), true);
});

test('ιστορικός αγώνας: όλοι οι δείκτες με ό,τι ήταν γνωστό πριν', () => {
  const r = { home: 'Inter', away: 'Milan', kickoff: '2025-10-05T18:45:00Z', odds: { h: 2.2, d: 3.4, a: 3.3, dMax: 3.6 }, closeOdds: { h: 2.2, d: 3.2, a: 3.5 }, sharpOdds: { h: 2.25, d: 3.3, a: 3.4 } };
  const games = { Inter: [{ d: '2025-10-01T19:00:00Z', c: 'uefa.champions' }], Milan: [{ d: '2025-09-28T18:00:00Z', c: 'league' }] };
  const c = indicatorCrit(r, { code: 'I1', seen: [], games });
  assert.ok(c.move > 0); near(c.pxc, pxOf(r.closeOdds));
  near(c.spread, 3.6 / 3.4 - 1);
  assert.ok(c.sharp != null);
  assert.equal(c.derby, 1); assert.equal(c.rest, 4);
  assert.equal(c.stakes, null, 'καμία βαθμολογία ακόμα');
});

test('Κριτήρια: η κίνηση συγκρίνεται με την αγορά της σέντρας, ετικέτες για νέες μορφές', () => {
  const list = [];
  for (let i = 0; i < 100; i++) list.push({ move: 0.03, px: 0.25, pxc: 0.28, draw: i < 30 });
  for (let i = 0; i < 100; i++) list.push({ move: -0.02, px: 0.27, pxc: 0.25, draw: i < 25 });
  const a = analyzeCriterion(list, CRIT_BY_KEY.move, 2);
  near(a.buckets[0].exp, 0.28); near(a.edge, 0.02);
  assert.equal(rangeLabel({ lo: 0.012, hi: 0.03 }, CRIT_BY_KEY.move), '+1,2 έως +3,0');
  assert.equal(rangeLabel({ lo: 1, hi: 1 }, CRIT_BY_KEY.derby), 'Ναι');
  assert.equal(rangeLabel({ lo: 0, hi: 2 }, CRIT_BY_KEY.stakes), '0–2');
});

test('ESPN Ευρώπη/κύπελλα: αυστηρή αντιστοίχιση ονομάτων και πρόγραμμα ομάδας', () => {
  const known = ['Man United', 'Man City', 'Paris SG', 'Paris FC', 'Lyon', 'AEK', 'Sociedad', 'Sociedad B', 'Real Madrid'];
  assert.equal(mapStrict('Manchester United', known), 'Man United');
  assert.equal(mapStrict('Paris Saint-Germain', known), 'Paris SG');
  assert.equal(mapStrict('Olympique Lyonnais', known), 'Lyon');
  assert.equal(mapStrict('AEK Athens', known), 'AEK');
  assert.equal(mapStrict('Real Sociedad', known), 'Sociedad');
  assert.equal(mapStrict('Celtic', known), null);
  assert.equal(mapStrict('Real Betis', known), null);
  const evs = parseAll({ events: [
    { date: '2026-11-26T20:00Z', competitions: [{ status: { type: { name: 'STATUS_SCHEDULED' } }, competitors: [{ homeAway: 'home', team: { displayName: 'AEK Athens' } }, { homeAway: 'away', team: { displayName: 'Celtic' } }] }] },
    { date: '2026-11-27T20:00Z', competitions: [{ status: { type: { name: 'STATUS_POSTPONED' } }, competitors: [{ homeAway: 'home', team: { displayName: 'A' } }, { homeAway: 'away', team: { displayName: 'B' } }] }] },
  ] });
  assert.equal(evs.length, 1);
  const g = teamGames([{ kickoff: '2026-11-23T18:00:00Z', home: 'AEK', away: 'PAOK' }], [{ d: '2026-11-26T20:00:00.000Z', c: 'uefa.europa.conf', home: 'AEK', away: null }]);
  assert.equal(g.AEK.length, 2); assert.equal(g.PAOK.length, 1);
});

test('πρώτες αποδόσεις: μένουν από την πρώτη φορά, ανά πηγή', () => {
  const t1 = new Date('2026-11-25T06:00:00Z'), t2 = new Date('2026-11-27T15:00:00Z');
  const mk = (src, d) => ({ leagues: [{ code: 'SP1', fixtures: [{ home: 'A', away: 'B', kickoff: '2026-11-29T15:00:00Z', odds: { h: 2.5, d, a: 3, src1x2: src } }] }] });
  const d1 = mk('DraftKings μέσω ESPN', 3.4);
  d1.leagues[0].fixtures[0].odds.dkOpen = { h: 2.4, d: 3.5, a: 3.1 };
  carryOpen(d1, null, t1);
  assert.equal(d1.leagues[0].fixtures[0].odds.openBy['DraftKings μέσω ESPN'].d, 3.5, 'άνοιγμα DraftKings');
  const d2 = mk(AVG_SRC, 3.2);
  carryOpen(d2, d1, t2);
  const o = d2.leagues[0].fixtures[0].odds;
  assert.equal(o.openBy[AVG_SRC].d, 3.2); assert.equal(o.openBy['DraftKings μέσω ESPN'].d, 3.5);
  assert.equal(o.lastBy['DraftKings μέσω ESPN'].d, 3.4);
  const d3 = mk(AVG_SRC, 3.0);
  carryOpen(d3, d2, new Date('2026-11-28T15:00:00Z'));
  assert.equal(d3.leagues[0].fixtures[0].odds.openBy[AVG_SRC].d, 3.2, 'η πρώτη δεν αλλάζει');
  const ind = liveIndicators({ code: 'SP1', f: d3.leagues[0].fixtures[0] });
  assert.ok(ind.move > 0, 'το Χ έπεσε από 3.20 σε 3.00');
  assert.equal(ind.detail.moves.length, 2);
});

test('δείκτες αγώνα στο app: χειροκίνητα ντέρμπι, κούραση και απουσίες', () => {
  const f = { home: 'Olympiakos', away: 'Panathinaikos', kickoff: '2026-11-29T17:00:00Z', odds: { h: 2, d: 3.3, a: 4, src1x2: AVG_SRC, dMax: 3.5, books: { Bet365: 3.3, bwin: 3.5, 'Betfair Exchange': 3.6 }, sharp: { h: 2.05, d: 3.4, a: 4.2, src: 'Betfair Exchange' } } };
  const prior = [{ home: 'Olympiakos', away: 'AEK', kickoff: '2026-11-23T17:00:00Z', hg: 1, ag: 0 }, { home: 'PAOK', away: 'Panathinaikos', kickoff: '2026-11-23T17:00:00Z', hg: 1, ag: 1 }];
  const a = liveIndicators({ code: 'G1', f, prior, other: [{ d: '2026-11-27T17:45:00Z', c: 'uefa.europa', home: 'Panathinaikos', away: null }] });
  assert.equal(a.derby, 1); assert.equal(a.rest, 2); assert.equal(a.detail.rest.home.rest.days, 6); assert.equal(a.abs, null); assert.equal(a.stakes, null);
  near(a.spread, 3.5 / 3.3 - 1); assert.equal(a.detail.books.bestName, 'bwin');
  const b = liveIndicators({ code: 'G1', f, manual: { derby: false, tiredH: true, attA: true } });
  assert.equal(b.derby, 0); assert.equal(b.rest, null, 'μόνο η μία ομάδα γνωστή'); assert.equal(b.abs, 1);
  assert.equal(b.detail.rest.home.rest.days, 3);
});

test('κατάταξη: μόνο η μία ομάδα χωρίς κίνητρο κατεβαίνει 5 μονάδες, οι άλλοι δείκτες δεν αλλάζουν τίποτα', async () => {
  const { priority, STAKES_PENALTY } = await import('../public/stake.js');
  const table = [{ key: 'px', lift: 0.15, buckets: [{ lo: 0.2, hi: 0.2, n: 10, rate: 0.2 }, { lo: 0.3, hi: 0.3, n: 10, rate: 0.3 }] },
    { key: 'derby', lift: 0.5, buckets: [{ lo: 0, hi: 0, n: 10, rate: 0.1 }, { lo: 1, hi: 1, n: 10, rate: 0.9 }] }];
  const a = priority({ px: 0.3, derby: 1 }, table), b = priority({ px: 0.3, derby: 0, stakes: 1 }, table);
  near(a.score, 0.3, 1e-9);
  near(b.score, 0.3 - STAKES_PENALTY, 1e-9); assert.equal(b.adj.length, 1);
  near(priority({ px: 0.3, stakes: 2 }, table).score, 0.3);
});

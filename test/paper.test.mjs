import test from 'node:test';
import assert from 'node:assert/strict';
import { weekendWindow, freezeTime, paperCandidates, updatePaper, weekOutcome, paperStats, pickStatus, clvOf, athensDay } from '../public/paper.js';
import { allocate } from '../public/stake.js';

// Ισορροπημένο ματς με Under → STRONG (χωρίς καλύτερη απόδοση το EV μένει «άγνωστο», όχι «κόβεται»)
const odds = (d, extra = {}) => ({ h: 2.8, d, a: 2.8, over: 2.2, under: 1.65, src1x2: 'Μέσος όρος αγοράς', ...extra });
const fav = { h: 1.5, d: 4.5, a: 7, over: 1.6, under: 2.4 }; // έντονο φαβορί → κανένα σήμα
const data = (fixtures, results = []) => ({ generatedAt: '2026-12-04T15:00:00Z', leagues: [{ code: 'I1', name: 'Serie A', flag: '🇮🇹', drawBase: 0.27, results, fixtures, fixturesUpdatedAt: '2026-12-04T15:00:00Z' }] });
const FIX = [
  { kickoff: '2026-12-05T17:00:00.000Z', home: 'A', away: 'B', odds: odds(3.1) },
  { kickoff: '2026-12-06T14:00:00.000Z', home: 'C', away: 'D', odds: odds(3.3) },
  { kickoff: '2026-12-06T19:45:00.000Z', home: 'E', away: 'F', odds: fav },
  { kickoff: '2026-12-12T14:00:00.000Z', home: 'G', away: 'H', odds: odds(3.2) }, // επόμενο Σ/Κ
  { kickoff: '2026-12-04T19:45:00.000Z', home: 'I', away: 'J', odds: odds(3.4) }, // Παρασκευή βράδυ
];

test('παράθυρο Σ/Κ: Τρίτη δείχνει το επόμενο, Δευτέρα το τρέχον (ώρα Ελλάδας)', () => {
  assert.deepEqual(weekendWindow(new Date('2026-12-01T10:00:00Z')), { from: '2026-12-04', to: '2026-12-07', week: '2026-11-30' });
  assert.deepEqual(weekendWindow(new Date('2026-12-07T20:00:00Z')), { from: '2026-12-04', to: '2026-12-07', week: '2026-11-30' });
  // Κυριακή 23:30 UTC είναι ήδη Δευτέρα στην Ελλάδα
  assert.equal(athensDay('2026-12-06T23:30:00Z').key, '2026-12-07');
  assert.equal(freezeTime('2026-12-04'), Date.parse('2026-12-04T12:00:00Z'));
});

test('υποψήφιοι: μόνο σήματα του Σ/Κ που δεν έχουν ξεκινήσει, με σειρά', () => {
  const c = paperCandidates(data(FIX), null, new Date('2026-12-04T15:00:00Z'));
  assert.deepEqual(c.map((m) => m.home), ['A', 'C', 'I']); // χωρίς πίνακα: σειρά = P(Χ) αγοράς (μικρότερη απόδοση Χ = πιο πιθανό)
  assert.deepEqual(c.map((m) => m.rank), [1, 2, 3]);
  assert.ok(c.every((m) => m.signal === 'STRONG' && m.key.startsWith('I1|')));
  // Μετά τη σέντρα της Παρασκευής δεν μπαίνει
  const later = paperCandidates(data(FIX), null, new Date('2026-12-04T20:00:00Z'));
  assert.ok(!later.some((m) => m.home === 'I'));
});

test('κλείδωμα: όχι πριν την Παρασκευή 12:00 UTC, μία φορά, και δεν αλλάζει μετά', () => {
  const before = updatePaper(null, data(FIX), null, null, new Date('2026-12-04T11:00:00Z'));
  assert.equal(before.frozen, null); assert.equal(before.paper.weeks.length, 0);
  const a = updatePaper(before.paper, data(FIX), null, null, new Date('2026-12-04T15:05:00Z'));
  assert.ok(a.frozen); assert.equal(a.paper.weeks.length, 1);
  const w = a.paper.weeks[0];
  assert.equal(w.week, '2026-11-30'); assert.equal(w.picks.length, 3); assert.equal(w.picks[0].odds, 3.1);
  // Οι αποδόσεις αλλάζουν αργότερα: το κλείδωμα μένει ίδιο
  const changed = FIX.map((f) => ({ ...f, odds: { ...f.odds, d: 2.9 } }));
  const b = updatePaper(a.paper, data(changed), null, null, new Date('2026-12-05T10:00:00Z'));
  assert.equal(b.frozen, null); assert.equal(b.paper.weeks.length, 1);
  assert.deepEqual(b.paper.weeks[0].picks.map((p) => p.odds), [3.1, 3.3, 3.4]);
  // Το αρχικό αντικείμενο δεν πειράζεται
  assert.equal(a.paper.weeks[0].picks[0].result, undefined);
});

test('σκορ και κλείσιμο: ESPN προσωρινό, football-data τελικό, αναβολή → άκυρο', () => {
  let p = updatePaper(null, data(FIX), null, null, new Date('2026-12-04T15:05:00Z')).paper;
  const res1 = [{ kickoff: '2026-12-04T19:45:00.000Z', home: 'I', away: 'J', hg: 1, ag: 1, source: 'espn' }];
  const closing = { entries: { 'I1|I|J|2026-12-04': { h: 2.7, d: 3.0, a: 2.9, src: 'Κλείσιμο · μέσος όρος αγοράς', final: true } } };
  p = updatePaper(p, data(FIX, res1), null, closing, new Date('2026-12-05T08:00:00Z')).paper;
  const I = () => p.weeks[0].picks.find((x) => x.home === 'I');
  assert.deepEqual(I().result, { hg: 1, ag: 1, source: 'espn' });
  assert.equal(I().close.d, 3.0);
  const res2 = [{ kickoff: '2026-12-04T19:45:00.000Z', home: 'I', away: 'J', hg: 2, ag: 1 }];
  p = updatePaper(p, data(FIX, res2), null, { entries: {} }, new Date('2026-12-06T08:00:00Z')).paper;
  assert.deepEqual(I().result, { hg: 2, ag: 1, source: 'auto' });
  assert.equal(I().close.d, 3.0, 'το τελικό κλείσιμο μένει');
  assert.equal(pickStatus(I()), 'lost');
  // A–B δεν παίχτηκε ποτέ: 10+ μέρες μετά → άκυρο
  p = updatePaper(p, data(FIX, res2), null, null, new Date('2026-12-15T20:00:00Z')).paper;
  assert.equal(pickStatus(p.weeks[0].picks.find((x) => x.home === 'A')), 'void');
  assert.equal(pickStatus(p.weeks[0].picks.find((x) => x.home === 'C')), 'pending', 'όχι πριν περάσουν 10 μέρες');
  p = updatePaper(p, data(FIX, res2), null, null, new Date('2026-12-17T08:00:00Z')).paper;
  assert.equal(pickStatus(p.weeks[0].picks.find((x) => x.home === 'C')), 'void');
});

test('αποτέλεσμα Σ/Κ: ίδια κατανομή με την «Κατανομή», άκυρα επιστρέφονται', () => {
  const week = { week: '2026-11-30', picks: [
    { rank: 2, odds: 3.2, pMkt: 0.3, result: { hg: 1, ag: 1 }, close: { d: 3.0 } },
    { rank: 1, odds: 3.0, pMkt: 0.32, result: { hg: 2, ag: 0 }, close: { d: 3.1 } },
    { rank: 3, odds: 3.5, pMkt: 0.28, result: { void: true } },
  ] };
  const o = weekOutcome(week, 3, 50, 'return');
  const st = allocate([{ odds: 3.0 }, { odds: 3.2 }, { odds: 3.5 }], 50, 'return');
  assert.deepEqual(o.picks.map((p) => p.stake), st);
  assert.equal(o.staked, Math.round((st[0] + st[1]) * 100) / 100);
  assert.equal(o.returned, Math.round(st[1] * 3.2 * 100) / 100);
  assert.equal(o.net, Math.round((st[1] * 3.2 - st[0] - st[1]) * 100) / 100);
  assert.equal(o.hits, 1); assert.equal(o.settled, true);
  assert.ok(Math.abs(o.picks[0].clv - (3.0 / 3.1 - 1)) < 1e-12);
  // n = 1: μόνο ο πρώτος της σειράς, όλο το ποσό
  const one = weekOutcome(week, 1, 50);
  assert.equal(one.picks.length, 1); assert.equal(one.picks[0].stake, 50); assert.equal(one.net, -50);
  assert.equal(clvOf(3.3, 3.0).toFixed(3), '0.100');
});

test('σύνολα: κέρδος, ROI, σερί χασούρας, πορεία, εκκρεμή εκτός', () => {
  const W = (week, res) => ({ week, picks: [{ rank: 1, odds: 3, pMkt: 0.3, result: res }] });
  const weeks = [W('2026-11-02', { hg: 0, ag: 1 }), W('2026-11-09', { hg: 1, ag: 1 }), W('2026-11-16', { hg: 2, ag: 1 }), W('2026-11-23', { hg: 0, ag: 2 }), W('2026-11-30', null)];
  const s = paperStats(weeks, 5, 10);
  assert.equal(s.settledWeeks, 4); assert.equal(s.staked, 40); assert.equal(s.net, -10); assert.equal(s.roi, -0.25);
  assert.equal(s.hits, 1); assert.equal(s.picks, 4); assert.equal(s.currentStreak, 2); assert.equal(s.longestStreak, 2);
  assert.deepEqual(s.series.map((x) => x.cum), [-10, 10, 0, -10]);
  assert.equal(s.wonWeeks, 1); assert.equal(s.lostWeeks, 3);
});

test('CLV στα σύνολα: όχι από την απόδοση «τώρα» πριν τη σέντρα', () => {
  const weeks = [{ week: '2026-11-30', picks: [
    { rank: 1, odds: 3.3, result: { hg: 1, ag: 1 }, close: { d: 3.0, final: false } },
    { rank: 2, odds: 3.0, result: null, close: { d: 2.5, final: false } },
    { rank: 3, odds: 3.2, result: null, close: { d: 3.2, final: true } },
  ] }];
  const s = paperStats(weeks, 5, 50);
  assert.equal(s.clvN, 2); assert.ok(Math.abs(s.clv - 0.05) < 1e-9);
});

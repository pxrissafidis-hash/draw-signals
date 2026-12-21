import test from 'node:test';
import assert from 'node:assert/strict';
import { weekendWindow, freezeTime, paperCandidates, topCandidates, updatePaper, weekOutcome, paperStats, pickStatus, clvOf, athensDay } from '../public/paper.js';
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

// ---------- Πόσα Χ ήρθαν ----------
import { hitStats, weekClosed, weekSummaryText, weeklyHistory, wilson } from '../public/paper.js';
import { paperNotice } from '../scripts/alerts.mjs';
const pk = (rank, home, result, extra = {}) => ({ key: `I1|${home}|Z|2026-12-05`, league: 'I1', leagueName: 'Serie A', flag: '🇮🇹', home, away: 'Z', kickoff: '2026-12-05T17:00:00.000Z', rank, odds: 3.2, pMkt: 0.3, ...(result ? { result } : {}), ...extra });
const WK = { week: '2026-11-30', from: '2026-12-04', to: '2026-12-07', picks: [
  pk(2, 'B', { hg: 0, ag: 1, source: 'espn' }), pk(1, 'A', { hg: 1, ag: 1, source: 'auto' }),
  pk(4, 'D', null), pk(7, 'G', { hg: 2, ag: 2, source: 'espn' }), pk(5, 'E', { void: true, source: 'αναβολή' }),
] };

test('πόσα Χ ήρθαν: όλα τα σήματα, ανά θέση και πρωτάθλημα, με σειρά', () => {
  const st = hitStats([WK], { played: new Set([WK.picks[0].key]) });
  assert.equal(st.hits, 2); assert.equal(st.settled, 3); assert.equal(st.pending, 1); assert.equal(st.voids, 1);
  assert.deepEqual(st.bands.map((b) => [b.hits, b.settled]), [[1, 2], [0, 0], [1, 1]]);
  assert.equal(st.leagues[0].league, 'I1'); assert.ok(Math.abs(st.expRate - 0.3) < 1e-9);
  const w = st.weeks[0];
  assert.deepEqual(w.picks.map((p) => p.rank), [1, 2, 4, 5, 7]);
  assert.deepEqual(w.draws.map((p) => p.home), ['A', 'G']);
  assert.equal(w.picks.find((p) => p.home === 'B').played, true);
  assert.equal(w.done, false);
});

test('πόσα Χ ήρθαν: δήλωση χρήστη μετράει μόνο όσο λείπει το επίσημο σκορ', () => {
  const st = hitStats([WK], { manual: { [WK.picks[2].key]: { draw: true }, [WK.picks[1].key]: { hg: 0, ag: 3 } } });
  assert.equal(st.hits, 3); assert.equal(st.settled, 4); assert.equal(st.pending, 0);
  assert.equal(st.weeks[0].picks.find((p) => p.home === 'D').local, true);
  assert.equal(st.weeks[0].picks.find((p) => p.home === 'A').status, 'won'); // επίσημο 1-1 κερδίζει
});

test('σύνοψη Σ/Κ: κλείνει όταν όλα έχουν σκορ ή την Τετάρτη', () => {
  assert.equal(weekClosed(WK, new Date('2026-12-08T08:00:00Z')), false);
  assert.equal(weekClosed(WK, new Date('2026-12-10T08:00:00Z')), true);
  const full = { ...WK, picks: WK.picks.map((p) => (p.result ? p : { ...p, result: { hg: 1, ag: 0, source: 'espn' } })) };
  assert.equal(weekClosed(full, new Date('2026-12-08T08:00:00Z')), true);
  const t = weekSummaryText(full);
  assert.equal(t.title, 'Draw Signals: ήρθαν 2/4 Χ το Σ/Κ');
  assert.match(t.message, /✓ Χ: #1 A – Z 1-1 · #7 G – Z 2-2/);
  assert.match(t.message, /Οι 3 πρώτοι: 1\/2/);
});

test('σύνοψη Σ/Κ στο ntfy: μία φορά, όχι σε ώρες ησυχίας, όχι χωρίς θέμα', async () => {
  const full = { ...WK, picks: WK.picks.map((p) => (p.result ? p : { ...p, result: { hg: 1, ag: 1, source: 'espn' } })) };
  const sent = []; const send = async (m) => { sent.push(m); };
  const now = new Date('2026-12-08T10:00:00Z');
  const none = await paperNotice({ prev: null, paper: { weeks: [full] }, now, topic: '', send });
  assert.equal(sent.length, 0); assert.deepEqual(none.paperSent, []);
  const quiet = await paperNotice({ prev: null, paper: { weeks: [full] }, now: new Date('2026-12-08T22:30:00Z'), topic: 't', send });
  assert.equal(sent.length, 0); assert.deepEqual(quiet.sentNow, []);
  const a = await paperNotice({ prev: null, paper: { weeks: [full] }, now, topic: 't', send });
  assert.equal(sent.length, 1); assert.deepEqual(a.paperSent, ['2026-11-30']); assert.equal(sent[0].topic, 't');
  await paperNotice({ prev: { paperSent: a.paperSent }, paper: { weeks: [full] }, now, topic: 't', send });
  assert.equal(sent.length, 1);
});

test('ιστορικό ανά εβδομάδα: κάθε εβδομάδα χωριστά + σωρευτικό + 1€ σε όλα', () => {
  const W2 = { week: '2026-12-07', from: '2026-12-11', to: '2026-12-14', picks: [
    pk(1, 'H', { hg: 0, ag: 0, source: 'espn' }), pk(2, 'I', { hg: 1, ag: 0, source: 'espn' }),
  ] };
  const st = hitStats([WK, W2]);
  const w1 = st.weeks.find((w) => w.week === WK.week);
  assert.equal(w1.net, 3.4); // 2 Χ στα 3 @3.2
  assert.ok(Math.abs(w1.breakEven - 1 / 3.2) < 1e-9);
  const h = weeklyHistory(st);
  assert.deepEqual(h.rows.map((r) => r.week), ['2026-12-07', '2026-11-30']); // νεότερη πρώτη
  const [r2, r1] = h.rows;
  assert.equal(r1.rate, 2 / 3); assert.equal(r2.rate, 0.5);
  assert.equal(r2.cumHits, 3); assert.equal(r2.cumSettled, 5); assert.equal(r2.cumRate, 0.6);
  assert.equal(r2.cumNet, 4.6);
  assert.equal(h.closedWeeks, 1); // η πρώτη έχει ακόμη εκκρεμότητα
  const ci = wilson(6, 15);
  assert.ok(ci.lo > 0.19 && ci.lo < 0.21 && ci.hi > 0.63 && ci.hi < 0.65);
  const t = weekSummaryText(W2, [WK, W2]);
  assert.match(t.message, /1€ σε όλα: \+1,20€/);
  assert.match(t.message, /Ανά εβδομάδα: 67% · 50%\. Σύνολο 3\/5 \(60%\)/);
});

// ---------- Παρά λίγο ----------
test('παρά λίγο: κλειδώνουν χωριστά τα ματς που κόβονται σε ένα κριτήριο, όχι τα σήματα ούτε τα πολύ μακρινά', () => {
  // Ισορροπημένο αλλά ανοιχτό ματς (Over) → κόβεται μόνο στο Under
  const over = { h: 2.8, d: 3.4, a: 2.8, over: 1.55, under: 2.5, src1x2: 'Μέσος όρος αγοράς' };
  const fx = [...FIX, { kickoff: '2026-12-05T19:00:00.000Z', home: 'K', away: 'L', odds: over }];
  const { frozen } = updatePaper(null, data(fx), null, null, new Date('2026-12-04T15:05:00Z'));
  assert.deepEqual(frozen.picks.map((m) => m.home), ['A', 'C', 'I']);
  assert.deepEqual(frozen.near.map((m) => [m.home, m.near, m.rank]), [['K', 'under', 1]]);
  assert.ok(!frozen.near.some((m) => m.home === 'E')); // έντονο φαβορί: κόβεται σε πολλά
  // Σκορ γράφονται και στα παρά λίγο, και μετράνε χωριστά
  const res = [{ kickoff: '2026-12-05T19:00:00.000Z', home: 'K', away: 'L', hg: 2, ag: 2 }];
  const p = updatePaper({ weeks: [frozen] }, data(fx, res), null, null, new Date('2026-12-06T08:00:00Z')).paper;
  assert.deepEqual(p.weeks[0].near[0].result, { hg: 2, ag: 2, source: 'auto' });
  const n = hitStats(p.weeks, { list: 'near' });
  assert.equal(n.hits, 1); assert.equal(n.settled, 1);
  assert.deepEqual(n.crits.map((c) => [c.crit, c.hits, c.settled]), [['under', 1, 1]]);
  assert.equal(hitStats(p.weeks).hits, 0); // δεν μπαίνουν στα σήματα
});

test('παρά λίγο: εβδομάδα χωρίς σήματα κλείνει και στέλνει σύνοψη με τα παρά λίγο', () => {
  const w = { week: '2026-12-07', from: '2026-12-11', to: '2026-12-14', picks: [], near: [
    { key: 'G1|X|Y|2026-12-12', league: 'G1', home: 'X', away: 'Y', kickoff: '2026-12-12T16:30:00Z', rank: 1, odds: 2.97, pMkt: 0.31, near: 'ev', result: { hg: 1, ag: 1, source: 'auto' } },
    { key: 'G1|Z|W|2026-12-13', league: 'G1', home: 'Z', away: 'W', kickoff: '2026-12-13T16:30:00Z', rank: 2, odds: 3.2, pMkt: 0.29, near: 'ev', result: { hg: 2, ag: 0, source: 'auto' } },
  ] };
  assert.equal(weekClosed(w, new Date('2026-12-14T08:00:00Z')), true);
  const t = weekSummaryText(w);
  assert.match(t.title, /παρ' ολίγον 1\/2/);
  assert.match(t.message, /Κανένα σήμα/);
  assert.match(t.message, /X – Y 1-1 \(EV\)/);
});

test('Top 10: όλοι οι αγώνες (σήμα ή όχι), κλειδώνει την Παρασκευή και μετράει χωριστά', () => {
  const t = topCandidates(data(FIX), null, new Date('2026-12-04T15:00:00Z'), undefined, 3);
  assert.equal(t.length, 3);
  assert.deepEqual(t.map((m) => m.rank), [1, 2, 3]);
  const all = topCandidates(data(FIX), null, new Date('2026-12-04T15:00:00Z'));
  assert.ok(all.some((m) => m.signal === 'NONE')); // και αγώνες χωρίς σήμα
  let p = updatePaper(null, data(FIX), null, null, new Date('2026-12-04T15:05:00Z')).paper;
  assert.equal(p.weeks[0].top.length, all.length);
  const res = [{ kickoff: '2026-12-06T19:45:00.000Z', home: 'E', away: 'F', hg: 0, ag: 0 }];
  p = updatePaper(p, data(FIX, res), null, null, new Date('2026-12-07T08:00:00Z')).paper;
  assert.deepEqual(p.weeks[0].top.find((m) => m.home === 'E').result, { hg: 0, ag: 0, source: 'auto' });
  const st = hitStats(p.weeks, { list: 'top' });
  assert.equal(st.hits, 1); assert.equal(st.settled, 1);
});

import { oddsMove } from '../public/paper.js';
test('oddsMove: Παρασκευή → τώρα', () => {
  const paper = { weeks: [
    { week: 'a', frozenAt: '2026-12-04T15:00:00Z', picks: [], top: [{ key: 'K1', odds: 3.4 }] },
    { week: 'b', frozenAt: '2026-12-11T15:00:00Z', picks: [{ key: 'K1', odds: 3.0 }], top: [{ key: 'K2', odds: 3.2 }] },
  ] };
  const a = oddsMove(paper, 'K1', 2.85);
  assert.equal(a.from, 3.0); assert.equal(a.dir, 'down'); assert.equal(a.notable, true); assert.equal(a.frozenAt, '2026-12-11T15:00:00Z');
  const b = oddsMove(paper, 'K2', 3.25);
  assert.equal(b.dir, 'up'); assert.equal(b.notable, false);
  assert.equal(oddsMove(paper, 'K2', 3.2).dir, 'same');
  assert.equal(oddsMove(paper, 'K9', 3), null);
  assert.equal(oddsMove(paper, 'K1', null), null);
  assert.equal(oddsMove(null, 'K1', 3), null);
});

test('εβδομάδα χωρίς σήματα κλείνει όταν έχουν σκορ τα Top 10 / παρά λίγο', () => {
  const mk = (key, result) => ({ key, rank: 1, home: 'A', away: 'B', league: 'G1', odds: 3, pMkt: 0.3, result });
  const open = { week: '2026-12-14', from: '2026-12-18', to: '2026-12-21', picks: [],
    near: [mk('n1', { hg: 1, ag: 1 })], top: [mk('t1', { hg: 2, ag: 0 }), mk('t2', null)] };
  assert.equal(hitStats([open]).weeks[0].done, false);
  assert.equal(hitStats([open], { manual: { t2: { draw: false } } }).weeks[0].done, true);
  const shut = { ...open, top: [mk('t1', { hg: 2, ag: 0 }), mk('t2', { void: true })] };
  const w = hitStats([shut]).weeks[0];
  assert.equal(w.done, true); assert.equal(w.empty, true);
  const h = weeklyHistory(hitStats([shut]));
  assert.equal(h.emptyWeeks, 1); assert.equal(h.closedWeeks, 0);
  assert.equal(hitStats([{ ...open, near: [], top: [] }]).weeks[0].done, false);
});

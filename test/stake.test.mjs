import test from 'node:test';
import assert from 'node:assert/strict';
import { allocate, roundToStep, scenarios, summary, poissonBinomial } from '../public/stake.js';

const sum = (a) => Math.round(a.reduce((x, y) => x + y, 0) * 100) / 100;
const P = (odds, p = 1 / odds / 1.06) => ({ odds, p });

test('ίδια επιστροφή: 50€ σε 5 Χ γύρω στο 3.2, κάθε Χ επιστρέφει ~ίδιο ποσό', () => {
  const picks = [3.0, 3.2, 3.3, 3.4, 3.1].map((o) => P(o));
  const st = allocate(picks, 50, 'return');
  assert.equal(sum(st), 50);
  for (const s of st) assert.equal(Math.round(s * 2), s * 2); // πολλαπλάσια του 0,50
  const R = 50 / picks.reduce((a, p) => a + 1 / p.odds, 0);
  picks.forEach((p, i) => assert.ok(Math.abs(st[i] * p.odds - R) < 0.5 * p.odds, `ματς ${i}`));
  // μεγαλύτερη απόδοση → μικρότερο ποντάρισμα
  assert.ok(st[3] <= st[0]);
  const s = summary(picks, st);
  assert.equal(s.breakEven, 2); // 2 Χ αρκούν
  assert.ok(s.rows[2].netMin > 0 && s.rows[1].netMax < 0);
});

test('χαμηλές αποδόσεις: 2 Χ δεν αρκούν', () => {
  const picks = [2.2, 2.3, 2.4, 2.3, 2.2].map((o) => P(o));
  const s = summary(picks, allocate(picks, 50, 'return'));
  assert.equal(s.breakEven, 3);
  assert.ok(s.harmonic < s.harmonicNeeded);
});

test('ίσα ποσά και κλειδωμένο ποντάρισμα', () => {
  const picks = [P(3), P(3.5), P(2.8), P(3.2), P(4)];
  assert.deepEqual(allocate(picks, 50, 'equal'), [10, 10, 10, 10, 10]);
  picks[0].locked = true; picks[0].stake = 20;
  const st = allocate(picks, 50, 'equal');
  assert.equal(st[0], 20); assert.equal(sum(st), 50);
  assert.deepEqual(st.slice(1).sort(), [7.5, 7.5, 7.5, 7.5]);
  // κλειδωμένα πάνω από το ποσό: τα υπόλοιπα 0, το σύνολο ξεπερνά
  picks[0].stake = 60;
  assert.deepEqual(allocate(picks, 50, 'equal'), [60, 0, 0, 0, 0]);
});

test('στρογγύλεμα: σύνολο ακριβώς ίσο, κανένα μηδενικό όσο φτάνει', () => {
  assert.deepEqual(roundToStep([0.1, 0.1, 9.8], 10), [0.5, 0.5, 9]);
  assert.equal(sum(roundToStep([3.33, 3.33, 3.34], 10)), 10);
});

test('Poisson-binomial: άθροισμα 1, ίδιες p = διωνυμική', () => {
  const d = poissonBinomial([0.3, 0.3, 0.3]);
  assert.ok(Math.abs(sum(d) - 1) < 1e-12);
  assert.ok(Math.abs(d[0] - 0.343) < 1e-12); assert.ok(Math.abs(d[3] - 0.027) < 1e-12);
  assert.equal(poissonBinomial([0.3, undefined]), null);
});

test('πιθανότητα κέρδους = P(≥ σημείο ισοφάρισης) όταν οι επιστροφές είναι ίσες', () => {
  const picks = [P(3.3, 0.3), P(3.3, 0.3), P(3.3, 0.3), P(3.3, 0.3)];
  const s = summary(picks, allocate(picks, 40, 'return'));
  assert.equal(s.breakEven, 2);
  assert.ok(Math.abs(s.pProfit - s.pAtLeast(2)) < 1e-12);
  assert.ok(Math.abs(s.expected - (0.3 * 3.3 * 40 - 40)) < 0.01);
});

test('σενάρια με ίσα ποσά: εύρος επιστροφής ανάλογα με το ποια έρχονται', () => {
  const rows = scenarios([P(2.5), P(4)], [10, 10]);
  assert.deepEqual([rows[1].min, rows[1].max], [25, 40]);
  assert.equal(rows[2].min, 65);
});

import { rateAt, priority, rankMatches, compareN } from '../public/stake.js';
const TABLE = [
  { key: 'px', lift: 0.15, buckets: [{ lo: 0.3, hi: 0.48, n: 10, rate: 0.33 }, { lo: 0.28, hi: 0.3, n: 10, rate: 0.31 }, { lo: 0.06, hi: 0.24, n: 10, rate: 0.18 }] },
  { key: 'close', lift: 0.14, buckets: [{ lo: 0, hi: 0.08, n: 10, rate: 0.32 }, { lo: 0.4, hi: 0.9, n: 10, rate: 0.18 }] },
  { key: 'since', lift: -0.01, buckets: [{ lo: 0, hi: 1, n: 10, rate: 0.9 }] },
];

test('ποσοστό Χ ζώνης: παρεμβολή ανάμεσα στα κέντρα, σταθερό στις άκρες', () => {
  const b = TABLE[0].buckets;
  assert.equal(rateAt(b, 0.5), 0.33); assert.equal(rateAt(b, 0.1), 0.18);
  assert.ok(Math.abs(rateAt(b, 0.29) - 0.31) < 1e-12);
  assert.ok(rateAt(b, 0.35) > 0.31 && rateAt(b, 0.35) < 0.33);
  assert.equal(rateAt(b, null), null);
});

test('σκορ: μέσος όρος με βάρος το lift, χωρίς τα κριτήρια με αρνητικό lift', () => {
  const p = priority({ px: 0.5, close: 0.0, since: 0.5 }, TABLE);
  assert.ok(Math.abs(p.score - (0.15 * 0.33 + 0.14 * 0.32) / 0.29) < 1e-12);
  assert.deepEqual(p.parts.map((x) => x.key), ['px', 'close']);
  assert.equal(priority({ px: 0.27 }, null).score, 0.27); // χωρίς πίνακα: αγορά
});

test('κατάταξη: πρώτα το σκορ, σε ισοπαλία η μεγαλύτερη απόδοση', () => {
  const r = rankMatches([
    { key: 'low', crit: { px: 0.2, close: 0.6 }, odds: 4 },
    { key: 'a', crit: { px: 0.4, close: 0.02 }, odds: 3.0 },
    { key: 'b', crit: { px: 0.45, close: 0.01 }, odds: 3.2 },
  ], TABLE);
  assert.deepEqual(r.map((m) => m.key), ['b', 'a', 'low']); // a,b ίδιο σκορ (άκρη ζώνης) → μεγαλύτερη απόδοση
  assert.equal(r[0].rank, 1);
});

test('σύγκριση 1..5: με 2 ή 3 ματς ένα Χ αρκεί, με 4–5 χρειάζονται 2', () => {
  const picks = [3.1, 3.1, 3.1, 3.1, 3.1].map((o) => ({ odds: o, p: 0.3 }));
  const c = compareN(picks, 50);
  assert.deepEqual(c.map((x) => x.breakEven), [1, 1, 1, 2, 2]);
  assert.ok(Math.abs(c[1].pProfit - (1 - 0.7 ** 2)) < 1e-9);
  assert.ok(c[2].net1 > 0 && c[2].net1 < 3); // 3 ματς: 1 Χ = μικρό κέρδος
});

test('χωρίς πιθανότητα (null) δεν βγαίνουν πιθανότητες, αντί να μετρηθεί ως 0%', () => {
  assert.equal(poissonBinomial([0.3, null]), null);
  const s = summary([{ odds: 3, p: 0.3 }, { odds: 3.2, p: null }], [10, 10]);
  assert.equal(s.pProfit, null); assert.equal(s.expected, null);
});

test('topX: 10 πιθανότερα Χ από όλους τους αγώνες, όχι όσοι ξεκίνησαν ή δεν έχουν απόδοση', async () => {
  const { topX } = await import('../public/stake.js');
  const now = Date.parse('2026-12-19T10:00:00Z');
  const ms = Array.from({ length: 14 }, (_, i) => ({ key: `k${i}`, kickoff: '2026-12-20T15:00:00Z', signal: i % 3 ? 'NONE' : 'FULL', crit: { px: 0.2 + i * 0.01 }, odds: 3 }));
  ms.push({ key: 'started', kickoff: '2026-12-19T09:00:00Z', crit: { px: 0.5 }, odds: 2 });
  ms.push({ key: 'noodds', kickoff: '2026-12-20T15:00:00Z', crit: null, pMkt: null });
  const top = topX(ms, null, now);
  assert.equal(top.length, 10);
  assert.deepEqual(top.map((m) => m.key).slice(0, 3), ['k13', 'k12', 'k11']);
  assert.equal(top[0].rank, 1);
  assert.ok(top.every((m) => m.key !== 'started' && m.key !== 'noodds'));
  assert.ok(top.some((m) => m.signal === 'NONE')); // και αγώνες χωρίς σήμα
  assert.equal(topX(ms, null, now, 3).length, 3);
});

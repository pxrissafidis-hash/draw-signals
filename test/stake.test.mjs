import test from 'node:test';
import assert from 'node:assert/strict';
import { allocate, roundToStep, scenarios, summary, poissonBinomial, defaultPicks } from '../public/stake.js';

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

test('προεπιλογή: FULL πρώτα, μετά STRONG με το πιο πιθανό Χ, ως 5', () => {
  const m = (key, signal, pMkt, odds = 3) => ({ key, signal, pMkt, odds });
  const keys = defaultPicks([m('a', 'STRONG', 0.28), m('b', 'NONE', 0.4), m('c', 'FULL', 0.25), m('d', 'STRONG', 0.31), m('e', 'STRONG', 0.3, null),
    m('f', 'STRONG', 0.2), m('g', 'STRONG', 0.21), m('h', 'STRONG', 0.22)]);
  assert.deepEqual(keys, ['c', 'd', 'a', 'h', 'g']);
});

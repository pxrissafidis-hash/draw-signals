import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fairClose, betEdge, kellyGate, kellyFraction, kellyStakes } from '../public/kelly.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≉ ${b}`);

test('δίκαιη απόδοση έναρξης: αφαιρεί τη γκανιότα', () => {
  const e = { h: 2.5, d: 3.2, a: 3.0 };
  const over = 1 / 2.5 + 1 / 3.2 + 1 / 3.0;
  near(fairClose('X', e), 3.2 * over);
  near(fairClose('X', { d: 3.2 }), 3.2 * 1.06); // μόνο μία τιμή → 6%
  near(fairClose('X', e, 3.4), 3.4 * 1.06);     // η δική σου υπερισχύει
  assert.equal(fairClose('Άλλο', e), null);
  assert.equal(fairClose('X', null), null);
});

test('πλεονέκτημα: πήρες καλύτερα από τη δίκαιη τιμή', () => {
  const e = { h: 2.5, d: 3.2, a: 3.0 };
  const f = fairClose('X', e);
  near(betEdge({ pick: 'X', odds: 3.5 }, e), 3.5 / f - 1);
  // ίδια απόδοση με την έναρξη = αρνητικό (πλήρωσες τη γκανιότα)
  assert.ok(betEdge({ pick: 'X', odds: 3.2 }, e) < 0);
  assert.equal(betEdge({ pick: 'X', odds: 3.2 }, null), null);
});

test('κλειδωμένο: λίγα στοιχήματα, ακόμα κι αν το edge είναι μεγάλο', () => {
  const g = kellyGate(Array(40).fill(0.05).map((x, i) => x + (i % 2 ? 0.01 : -0.01)));
  assert.equal(g.unlocked, false);
  assert.equal(g.checks.sample, false);
  assert.equal(g.edge, 0);
  assert.deepEqual(kellyStakes([3.2, 3.4], g, 1000), [0, 0]);
});

test('κλειδωμένο: αρκετά στοιχήματα αλλά αρνητικό ή μικρό edge', () => {
  const neg = kellyGate(Array.from({ length: 200 }, (_, i) => -0.03 + (i % 2 ? 0.05 : -0.05)));
  assert.equal(neg.unlocked, false); assert.equal(neg.checks.edge, false);
  const small = kellyGate(Array.from({ length: 200 }, (_, i) => 0.01 + (i % 2 ? 0.02 : -0.02)));
  assert.equal(small.unlocked, false);
});

test('κλειδωμένο: μέσο ≥ 2% αλλά με πολύ θόρυβο (κάτω όριο ≤ 0)', () => {
  const g = kellyGate(Array.from({ length: 160 }, (_, i) => 0.025 + (i % 2 ? 0.4 : -0.4)));
  assert.equal(g.checks.edge, true);
  assert.equal(g.checks.sure, false);
  assert.equal(g.unlocked, false);
});

test('ξεκλείδωτο: χρησιμοποιεί το κάτω όριο, όχι το μέσο', () => {
  const xs = Array.from({ length: 200 }, (_, i) => 0.04 + (i % 2 ? 0.05 : -0.05));
  const g = kellyGate(xs);
  assert.equal(g.unlocked, true);
  assert.ok(g.edge > 0 && g.edge < g.mean);
  near(g.edge, g.mean - 2 * g.se);
});

test('ποσοστό Kelly: ¼ × edge / (απόδοση − 1), με όριο 5%', () => {
  near(kellyFraction(3.0, 0.04), 0.25 * 0.04 / 2);
  assert.equal(kellyFraction(3.0, 0), 0);
  assert.equal(kellyFraction(3.0, -0.1), 0);
  near(kellyFraction(1.1, 0.5), 0.05);
  near(kellyFraction(3.0, 0.04, { fraction: 0.5 }), 0.5 * 0.04 / 2);
});

test('ποσά: στρογγυλά σε 0,50€ προς τα κάτω, και όριο 15% στο Σαββατοκύριακο', () => {
  const g = { unlocked: true, edge: 0.04 };
  // 1000€ × 0,25 × 0,04 / 2,2 = 4,545… → 4,50€
  assert.deepEqual(kellyStakes([3.2], g, 1000), [4.5]);
  assert.deepEqual(kellyStakes([3.2], g, 0), [0]);
  const big = { unlocked: true, edge: 0.6 };
  const s = kellyStakes([3, 3, 3, 3, 3], big, 1000);
  assert.ok(s.reduce((a, b) => a + b, 0) <= 150 + 1e-9);
  assert.ok(s.every((x) => x <= 50));
});

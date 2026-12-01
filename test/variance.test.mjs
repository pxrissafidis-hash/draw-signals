import test from 'node:test';
import assert from 'node:assert/strict';
import { weekendDist, lossProb, meanNet, noRunProb, longestStreak, simulate, rng } from '../public/variance.js';
import { summary } from '../public/stake.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

test('κατανομή Σ/Κ: πιθανότητες αθροίζουν 1, ίδιο αναμενόμενο και πιθανότητα κέρδους με την «Κατανομή»', () => {
  const picks = [{ odds: 3.0, p: 0.31 }, { odds: 3.2, p: 0.29 }, { odds: 3.4, p: 0.28 }];
  const stakes = [10, 9.5, 9];
  const d = weekendDist(picks, stakes);
  close(d.reduce((a, x) => a + x.p, 0), 1);
  const s = summary(picks, stakes);
  close(meanNet(d), s.expected, 0.01);
  close(1 - lossProb(d) - d.filter((x) => Math.abs(x.net) < 0.005).reduce((a, x) => a + x.p, 0), s.pProfit);
  assert.equal(d[0].net, -28.5); // κανένα Χ
  assert.equal(weekendDist([{ odds: 3, p: null }], [5]), null);
});

test('σερί: ακριβείς τιμές για μικρά W', () => {
  // W = 2, q = 0.5: μέγιστο 0 → 1/4, 1 → 2/4, 2 → 1/4
  const s = longestStreak(0.5, 2);
  close(s.p[0], 0.25); close(s.p[1], 0.5); close(s.p[2], 0.25);
  close(s.atLeast(2), 0.25); close(s.atLeast(0), 1);
  close(noRunProb(0.6, 3, 3), 1 - 0.216);
  close(longestStreak(0.7, 20).p.reduce((a, b) => a + b, 0), 1);
});

test('σερί: συμφωνεί με προσομοίωση (q = 0.62, 30 Σ/Κ)', () => {
  const q = 0.62, W = 30, s = longestStreak(q, W), r = rng(3);
  let hits = 0; const N = 20000;
  for (let k = 0; k < N; k++) { let run = 0, mx = 0; for (let w = 0; w < W; w++) { if (r() < q) { run++; mx = Math.max(mx, run); } else run = 0; } if (mx >= 5) hits++; }
  close(hits / N, s.atLeast(5), 0.015);
  assert.ok(s.median >= 4 && s.median <= 7, `median ${s.median}`);
});

test('προσομοίωση: ίδιο αποτέλεσμα με ίδιο σπόρο, λογικά ποσοστημόρια', () => {
  const d = [{ net: -10, p: 0.6 }, { net: 12, p: 0.4 }];
  const a = simulate(d, 20, 3000, 5), b = simulate(d, 20, 3000, 5);
  assert.deepEqual(a, b);
  assert.ok(a.final.p10 <= a.final.p50 && a.final.p50 <= a.final.p90);
  close(a.final.p50, 20 * (-10 * 0.6 + 12 * 0.4), 25); // ~ −24
  assert.ok(a.drawdown.p50 > 0 && a.drawdown.p90 >= a.drawdown.p50);
  assert.ok(a.pBehind > 0.5);
});

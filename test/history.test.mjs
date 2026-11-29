import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateMatch, historyStats } from '../public/logic.js';
import { updateHistory } from '../scripts/history.mjs';

test('«Παρά λίγο»: κόβεται μόνο στο EV', () => {
  // ισορροπημένο, Under, χαμηλή απόδοση Χ -> αρνητικό EV, χωρίς προφίλ ομάδων το EV δεν κρίνεται,
  // οπότε φτιάχνουμε προφίλ με λίγες ισοπαλίες ώστε το EV να είναι αρνητικό αλλά το προφίλ μικτό
  const res = [];
  for (let i = 0; i < 12; i++) res.push({ home: 'A', away: 'Z' + i, hg: i < 4 ? 1 : 2, ag: 1 });
  for (let i = 0; i < 12; i++) res.push({ home: 'B', away: 'Y' + i, hg: i < 3 ? 0 : 1, ag: 0 });
  const e = evaluateMatch({ home: 'A', away: 'B', odds: { h: 2.5, d: 3.0, a: 2.6, over: 2.2, under: 1.65 } }, res);
  assert.equal(e.signal, 'NONE');
  assert.equal(e.near, 'ev');
});

test('ιστορικό: καταγραφή πριν τη σέντρα, αποτέλεσμα, στατιστικά', () => {
  const fx = { kickoff: '2026-11-28T15:00:00.000Z', home: 'A', away: 'B', odds: { h: 2.75, d: 3.0, a: 2.75, over: 2.25, under: 1.65, src1x2: 'x' } };
  const data1 = { generatedAt: '2026-11-27T17:00:00Z', leagues: [{ code: 'G1', name: 'SL', fixtures: [fx], results: [], fixturesUpdatedAt: '2026-11-27T17:00:00Z' }] };
  let h = updateHistory(null, data1);
  assert.equal(h.entries.length, 1); assert.equal(h.entries[0].kind, 'STRONG'); assert.equal(h.entries[0].result, null);
  const data2 = { generatedAt: '2026-11-29T07:00:00Z', leagues: [{ code: 'G1', name: 'SL', fixtures: [{ ...fx, odds: { ...fx.odds, d: 9 } }], results: [{ kickoff: fx.kickoff, home: 'A', away: 'B', hg: 1, ag: 1 }], fixturesUpdatedAt: '2026-11-29T07:00:00Z' }] };
  h = updateHistory(h, data2);
  assert.equal(h.entries[0].odds.d, 3.0, 'οι αποδόσεις μετά τη σέντρα δεν αλλάζουν την εγγραφή');
  assert.deepEqual(h.entries[0].result, { hg: 1, ag: 1, source: 'auto' });
  const st = historyStats(h.entries, ['FULL', 'STRONG']);
  assert.equal(st.wins, 1); assert.equal(st.settled, 1); assert.ok(Math.abs(st.profit - 2) < 1e-9);
});

test('χειροκίνητο Χ χωρίς σκορ μετράει, και το επίσημο σκορ το αντικαθιστά', () => {
  const e = { key: 'G1|A|B|2026-11-28', league: 'G1', home: 'A', away: 'B', kickoff: '2026-11-28T15:00:00.000Z', kind: 'NEAR', odds: { d: 3.16 }, result: { draw: true, source: 'χρήστης' } };
  assert.equal(historyStats([e], ['NEAR']).wins, 1);
  const h = updateHistory({ entries: [e] }, { generatedAt: '2026-11-29T07:00:00Z', leagues: [{ code: 'G1', fixtures: [], results: [{ kickoff: e.kickoff, home: 'A', away: 'B', hg: 0, ag: 0 }], fixturesUpdatedAt: '2026-11-29T07:00:00Z' }] });
  assert.deepEqual(h.entries[0].result, { hg: 0, ag: 0, source: 'auto' });
});

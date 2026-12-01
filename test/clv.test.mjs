import test from 'node:test';
import assert from 'node:assert/strict';
import { closeOddsFor, betClv, clvStats, validateBet } from '../public/journal.js';
import { closingFromRow, updateClosing, KEEP_DAYS } from '../scripts/closing.mjs';

const E = { h: 2.5, d: 3.1, a: 3.0, src: 'Κλείσιμο · μέσος όρος αγοράς', final: true };

test('CLV: πήρες 3.40, έκλεισε 3.10 → +9.7%', () => {
  const r = betClv({ pick: 'X', odds: 3.4 }, E);
  assert.equal(r.close, 3.1); assert.equal(r.clv.toFixed(3), '0.097'); assert.equal(r.final, true);
  assert.equal(closeOddsFor('1', E), 2.5); assert.equal(closeOddsFor('2', E), 3.0); assert.equal(closeOddsFor('Άλλο', E), null);
  assert.equal(betClv({ pick: 'Άλλο', odds: 2 }, E), null);
  assert.equal(betClv({ pick: 'X', odds: 3 }, null), null);
});

test('CLV: η δική σου απόδοση έναρξης υπερισχύει, το τελικό αντίγραφο κερδίζει το προσωρινό', () => {
  assert.equal(betClv({ pick: 'X', odds: 3.4, closeOdds: 3.4 }, E).clv, 0);
  const temp = { h: 2.5, d: 3.6, a: 3, final: false };
  assert.equal(betClv({ pick: 'X', odds: 3.4, close: E }, temp).close, 3.1);
  assert.equal(betClv({ pick: 'X', odds: 3.4 }, temp).close, 3.6);
  assert.equal(betClv({ pick: 'X', odds: 3.4, close: E }, null).close, 3.1);
});

test('μέσο CLV', () => {
  const s = clvStats([0.1, -0.05, 0.04, null]);
  assert.equal(s.n, 3); assert.equal(s.beat, 2); assert.equal(s.worse, 1); assert.ok(Math.abs(s.avg - 0.03) < 1e-12);
  assert.equal(clvStats([]).avg, null);
});

test('φόρμα: απόδοση έναρξης προαιρετική, αλλά αν δοθεί πρέπει να είναι > 1', () => {
  assert.equal(validateBet({ home: 'A', odds: '3,2', stake: '5' }).bet.closeOdds, null);
  assert.equal(validateBet({ home: 'A', odds: '3,2', stake: '5', closeOdds: '3,05' }).bet.closeOdds, 3.05);
  assert.equal(validateBet({ home: 'A', odds: '3,2', stake: '5', closeOdds: 'abc' }).field, 'closeOdds');
});

test('κλείσιμο από football-data: μέσος όρος, αλλιώς Pinnacle', () => {
  assert.deepEqual(closingFromRow({ AvgCH: '2.5', AvgCD: '3.1', AvgCA: '3', PSCH: '2.6', PSCD: '3.2', PSCA: '3.1' }), { ...E });
  assert.equal(closingFromRow({ PSCH: '2.6', PSCD: '3.2', PSCA: '3.1' }).src, 'Κλείσιμο · Pinnacle');
  assert.equal(closingFromRow({ AvgCH: '', AvgCD: '3.1' }), null);
});

test('closing.json: στιγμιότυπο πριν τη σέντρα, τελικό από football-data, καθάρισμα παλιών', () => {
  const data = { generatedAt: '2026-12-05T10:00:00Z', leagues: [{ code: 'SP1', fixturesUpdatedAt: '2026-12-05T10:00:00Z', fixtures: [
    { kickoff: '2026-12-05T15:00:00.000Z', home: 'A', away: 'B', odds: { h: 2.5, d: 3.2, a: 3, src1x2: 'Μέσος όρος αγοράς' } },
    { kickoff: '2026-12-05T09:00:00.000Z', home: 'C', away: 'D', odds: { h: 2.5, d: 3.2, a: 3 } }, // ήδη ξεκίνησε
  ] }] };
  const prev = { entries: { 'SP1|Old|Team|2026-09-01': { d: 3 }, 'SP1|X|Y|2026-12-01': { ...E } } };
  let { closing, snaps } = updateClosing(prev, data, {}, new Date('2026-12-05T10:00:00Z'));
  assert.equal(snaps, 1);
  assert.equal(closing.entries['SP1|A|B|2026-12-05'].d, 3.2); assert.equal(closing.entries['SP1|A|B|2026-12-05'].final, false);
  assert.equal(closing.entries['SP1|C|D|2026-12-05'], undefined);
  assert.equal(closing.entries['SP1|Old|Team|2026-09-01'], undefined, `κρατάμε ${KEEP_DAYS} μέρες`);
  assert.ok(closing.entries['SP1|X|Y|2026-12-01']);
  const rows = { SP1: [{ HomeTeam: 'A', AwayTeam: 'B', kickoff: '2026-12-05T15:00:00.000Z', AvgCH: '2.4', AvgCD: '3.0', AvgCA: '3.2' }] };
  ({ closing } = updateClosing(closing, { ...data, leagues: [{ ...data.leagues[0], fixtures: [] }] }, rows, new Date('2026-12-06T10:00:00Z')));
  assert.equal(closing.entries['SP1|A|B|2026-12-05'].d, 3.0); assert.equal(closing.entries['SP1|A|B|2026-12-05'].final, true);
  // Νεότερο στιγμιότυπο δεν αντικαθιστά τελική τιμή
  ({ closing } = updateClosing(closing, { ...data, leagues: [{ ...data.leagues[0], fixturesUpdatedAt: '2026-12-05T11:00:00Z' }] }, {}, new Date('2026-12-06T10:00:00Z')));
  assert.equal(closing.entries['SP1|A|B|2026-12-05'].d, 3.0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateBet, autoOutcome, outcomeOf, journalStats, weekOf, weekLabel, groupStats, validateBet, mergeBets, betProfit } from '../public/journal.js';

const B = (o) => ({ id: Math.random().toString(36), home: 'A', away: 'B', pick: 'X', odds: 3, stake: 10, status: null, ...o });

test('ROI, επιστροφές, ποσοστό: 2 κέρδη στο 3.0, 3 χαμένα, 10€ το καθένα', () => {
  const rows = [
    { bet: B(), status: 'won' }, { bet: B(), status: 'won' },
    { bet: B(), status: 'lost' }, { bet: B(), status: 'lost' }, { bet: B(), status: 'lost' },
  ];
  const s = journalStats(rows);
  assert.equal(s.staked, 50); assert.equal(s.returned, 60); assert.equal(s.profit, 10);
  assert.equal(s.roi, 0.2); assert.equal(s.hitRate, 0.4); assert.equal(s.avgOdds, 3);
});

test('εκκρεμή και άκυρα δεν μπαίνουν στο ROI', () => {
  const s = journalStats([{ bet: B(), status: 'lost' }, { bet: B({ stake: 99 }), status: 'pending' }, { bet: B({ stake: 50 }), status: 'void' }]);
  assert.equal(s.staked, 10); assert.equal(s.roi, -1); assert.equal(s.pending, 1); assert.equal(s.pendingStake, 99); assert.equal(s.voided, 1);
  assert.equal(journalStats([]).roi, null);
});

test('μέση πιθανότητα Χ μόνο από όσα την έχουν', () => {
  const s = journalStats([{ bet: B({ pX: 0.3 }), status: 'won' }, { bet: B({ pX: 0.2 }), status: 'lost' }, { bet: B(), status: 'lost' }]);
  assert.ok(Math.abs(s.avgPX - 0.25) < 1e-12); assert.equal(s.pXCount, 2);
});

test('αυτόματο αποτέλεσμα από σκορ για Χ / 1 / 2, η δική σου επιλογή υπερισχύει', () => {
  assert.equal(autoOutcome('X', { hg: 1, ag: 1 }), 'won');
  assert.equal(autoOutcome('X', { hg: 2, ag: 1 }), 'lost');
  assert.equal(autoOutcome('1', { hg: 2, ag: 1 }), 'won');
  assert.equal(autoOutcome('2', { hg: 2, ag: 1 }), 'lost');
  assert.equal(autoOutcome('X', { draw: true }), 'won');
  assert.equal(autoOutcome('1', { draw: false }), null);
  assert.equal(autoOutcome('Άλλο', { hg: 0, ag: 0 }), null);
  assert.deepEqual(outcomeOf(B({ status: 'lost' }), { hg: 0, ag: 0 }), { status: 'lost', src: 'manual' });
  assert.deepEqual(outcomeOf(B(), { hg: 0, ag: 0 }), { status: 'won', src: 'auto' });
  assert.deepEqual(outcomeOf(B(), null), { status: 'pending', src: null });
  assert.equal(betProfit(B(), 'won'), 20); assert.equal(betProfit(B(), 'pending'), null);
});

test('παλιές εγγραφές «Το έπαιξα» μεταφέρονται χωρίς απώλειες', () => {
  const b = migrateBet({ key: 'SP1|A|B|2026-11-29', home: 'A', away: 'B', odds: 3.2, stake: null });
  assert.equal(b.id, 'SP1|A|B|2026-11-29'); assert.equal(b.pick, 'X'); assert.equal(b.stake, 1); assert.equal(b.status, null);
  assert.equal(migrateBet({ key: 'k', home: 'A', odds: 3, manual: 'won' }).status, 'won');
});

test('εβδομάδα και ετικέτα Σαββατοκύριακου', () => {
  assert.equal(weekOf('2026-11-29'), '2026-11-23'); // Κυριακή → Δευτέρα πριν
  assert.equal(weekOf('2026-11-30'), '2026-11-23'); // Δευτέρα: ανήκει στο Σ/Κ που πέρασε
  assert.equal(weekOf('2026-12-01'), '2026-11-30'); // Τρίτη: επόμενο Σ/Κ
  assert.equal(weekLabel('2026-11-23'), 'Σ/Κ 28–29/11');
  assert.equal(weekLabel('2026-10-26'), 'Σ/Κ 31/10–01/11');
  assert.equal(weekOf('κάτι'), null);
});

test('ομαδοποίηση ανά πρωτάθλημα', () => {
  const g = groupStats([{ bet: B({ league: 'SP1' }), status: 'won' }, { bet: B({ league: 'SP1' }), status: 'lost' }, { bet: B({ league: 'I1' }), status: 'lost' }], (r) => r.bet.league);
  assert.equal(g.length, 2); assert.equal(g[0].stats.profit, 10); assert.equal(g[1].stats.profit, -10);
});

test('έλεγχος φόρμας: δέχεται κόμμα, κόβει λάθος απόδοση/ποσό', () => {
  assert.equal(validateBet({ home: 'A', odds: '3,4', stake: '10' }).bet.odds, 3.4);
  assert.equal(validateBet({ home: 'A', odds: '1', stake: '10' }).field, 'odds');
  assert.equal(validateBet({ home: 'A', odds: '3', stake: '' }).field, 'stake');
  assert.equal(validateBet({ home: ' ', odds: '3', stake: '5' }).field, 'home');
});

test('επαναφορά: συγχώνευση ανά id, αγνοεί σκουπίδια', () => {
  const cur = [B({ id: 'a' }), B({ id: 'b' })];
  const r = mergeBets(cur, [B({ id: 'b', odds: 4 }), B({ id: 'c' }), { id: 'x' }, null]);
  assert.equal(r.bets.length, 3); assert.equal(r.added, 1); assert.equal(r.updated, 1);
  assert.equal(r.bets.find((b) => b.id === 'b').odds, 4);
});

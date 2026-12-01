import test from 'node:test';
import assert from 'node:assert/strict';
import { critFromOdds, bucketize, analyzeCriterion, analyzeAll, samplesFromSeason, CRIT_BY_KEY, rangeLabel, bucketCount } from '../public/criteria.js';
import { rowsFromCsv, buildCriteria, seasonsUpTo } from '../scripts/criteria.mjs';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);

test('τιμές κριτηρίων από αποδόσεις, χωρίς γκανιότα', () => {
  const c = critFromOdds({ h: 2.5, d: 3.2, a: 3, over: 2, under: 1.8 });
  const s = 1 / 2.5 + 1 / 3.2 + 1 / 3;
  near(c.px, 1 / 3.2 / s); near(c.close, Math.abs(1 / 2.5 / s - 1 / 3 / s));
  near(c.under, (1 / 1.8) / (1 / 1.8 + 1 / 2));
  assert.deepEqual(critFromOdds({ h: 2, d: null, a: 3 }), { px: null, close: null, under: null });
});

test('κομμάτια: ίσα μεγέθη, το πιο ευνοϊκό πρώτο, ίδιες τιμές μαζί', () => {
  const list = Array.from({ length: 10 }, (_, i) => ({ v: i, draw: i >= 8 }));
  const up = bucketize(list, 'v', 1, 5);
  assert.equal(up.length, 5); assert.equal(up[0].lo, 8); assert.equal(up[0].rate, 1); assert.equal(up[4].rate, 0);
  const down = bucketize(list, 'v', -1, 5);
  assert.equal(down[0].lo, 0); assert.equal(down[0].rate, 0);
  const ties = bucketize([1, 1, 1, 1, 2, 3].map((v) => ({ v, draw: false })), 'v', 1, 3);
  assert.equal(ties.reduce((a, b) => a + b.n, 0), 6);
  assert.ok(ties.every((b, i) => i === 0 || b.hi < ties[i - 1].lo), 'καμία τιμή σε δύο κομμάτια');
  assert.deepEqual(bucketize([{ v: null, draw: true }], 'v'), []);
});

test('lift = Χ% στο καλύτερο μείον στο χειρότερο· edge = πάνω από την αγορά', () => {
  // Under ψηλό → πολλά Χ, αλλά η αγορά (px) το ξέρει ήδη
  const list = [];
  for (let i = 0; i < 100; i++) list.push({ under: 0.6, px: 0.4, draw: i < 40 });
  for (let i = 0; i < 100; i++) list.push({ under: 0.4, px: 0.2, draw: i < 20 });
  const a = analyzeCriterion(list, CRIT_BY_KEY.under, 2);
  near(a.lift, 0.2); near(a.edge, 0); assert.equal(a.n, 200);
  // Ισορροπία: μικρή διαφορά = ευνοϊκό
  const b = analyzeCriterion(list.map((s) => ({ ...s, close: s.under > 0.5 ? 0.05 : 0.4 })), CRIT_BY_KEY.close, 2);
  near(b.lift, 0.2); near(b.buckets[0].hi, 0.05);
});

test('analyzeAll: ταξινόμηση από το ισχυρότερο, ανά σεζόν, βάση Χ', () => {
  const list = [];
  for (let i = 0; i < 300; i++) {
    const draw = i % 3 === 0;
    list.push({ px: draw ? 0.3 : 0.25, under: (i % 7) / 10, close: null, team: draw ? 0.4 : 0.2, since: null, draw, season: i < 150 ? '2425' : '2526' });
  }
  const r = analyzeAll(list, { seasons: true });
  near(r.base, 100 / 300);
  assert.deepEqual(r.crit.map((c) => c.key).slice(0, 2).sort(), ['px', 'team']);
  assert.equal(r.crit.find((c) => c.key === 'close'), undefined, 'κριτήρια χωρίς δεδομένα δεν εμφανίζονται');
  assert.deepEqual(r.crit[0].perSeason.map((s) => s.season), ['2425', '2526']);
  assert.equal(bucketCount(1000), 5); assert.equal(bucketCount(100), 3); assert.equal(bucketCount(10), 2);
});

test('δείγματα σεζόν: μόνο πληροφορία πριν τον αγώνα', () => {
  const o = { h: 2, d: 3, a: 4, over: 2, under: 1.8 };
  const rows = [
    { home: 'A', away: 'B', hg: 1, ag: 1, odds: o },
    { home: 'A', away: 'B', hg: 2, ag: 0, odds: o },
    { home: 'A', away: 'B', hg: 0, ag: 1, odds: o },
    { home: 'B', away: 'A', hg: 0, ag: 0, odds: o },
    { home: 'A', away: 'B', hg: 3, ag: 3, odds: o },
  ];
  const s = samplesFromSeason(rows, { season: '2526', minGames: 4 });
  assert.equal(s.length, 5);
  assert.equal(s[3].team, null, 'μόνο 3 αγώνες πριν');
  near(s[4].team, 2 / 4); assert.equal(s[4].since, 0); assert.equal(s[4].draw, true);
  assert.equal(s[0].season, '2526'); assert.ok(s[0].px > 0);
});

test('CSV football-data → δείγματα και ανάλυση ανά πρωτάθλημα, με αποτυχίες λήψης', async () => {
  const csv = 'Div,Date,Time,HomeTeam,AwayTeam,FTHG,FTAG,AvgH,AvgD,AvgA,Avg>2.5,Avg<2.5\n'
    + 'SP1,16/08/2025,18:00,A,B,1,1,2.5,3.1,3,2.1,1.75\n'
    + 'SP1,15/08/2025,18:00,C,D,2,0,1.5,4,6,1.8,2\n'
    + 'SP1,17/08/2025,18:00,E,F,,,2,3,4,2,1.8\n';
  const rows = rowsFromCsv(csv);
  assert.equal(rows.length, 2); assert.equal(rows[0].home, 'C', 'χρονολογικά');
  assert.deepEqual(seasonsUpTo(new Date('2026-12-01')), ['2122', '2223', '2324', '2425', '2526', '2627']);
  const out = await buildCriteria({ now: new Date('2026-12-01'), fetcher: async (url) => { if (url.includes('SP1')) return csv; throw new Error('HTTP 404'); } });
  assert.equal(out.leagues.ALL.n, 12); assert.ok(out.leagues.SP1); assert.equal(out.leagues.I1, undefined);
  assert.ok(out.errors.length > 0);
  await assert.rejects(buildCriteria({ fetcher: async () => { throw new Error('x'); } }));
});

test('ετικέτες εύρους', () => {
  assert.equal(rangeLabel({ lo: 0.48, hi: 0.523 }, CRIT_BY_KEY.under), '48%–52%');
  assert.equal(rangeLabel({ lo: 2, hi: 2 }, CRIT_BY_KEY.since), '2');
  assert.equal(rangeLabel({ lo: 1.5, hi: 3.25 }, CRIT_BY_KEY.since), '1,5–3,3');
});

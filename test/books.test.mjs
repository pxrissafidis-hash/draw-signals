import test from 'node:test';
import assert from 'node:assert/strict';
import { booksFromRow, compareBooks, bestX, allBookNames } from '../public/books.js';
import { parseCsv, pickOdds } from '../scripts/update.mjs';

// Πραγματική κεφαλίδα και γραμμή του fixtures.csv (1/12/2026)
const HEAD = 'Div,Date,Time,HomeTeam,AwayTeam,Referee,B365H,B365D,B365A,BFDH,BFDD,BFDA,BVH,BVD,BVA,BWH,BWD,BWA,PPH,PPD,PPA,SKBH,SKBD,SKBA,MaxH,MaxD,MaxA,AvgH,AvgD,AvgA,BFEH,BFED,BFEA,B365>2.5,B365<2.5,Max>2.5,Max<2.5,Avg>2.5,Avg<2.5,BFE>2.5,BFE<2.5,AHh,B365AHH,B365AHA,MaxAHH,MaxAHA,AvgAHH,AvgAHA,BFEAHH,BFEAHA,B365CH,B365CD,B365CA,BFDCH,BFDCD,BFDCA,MaxCH,MaxCD,MaxCA,AvgCH,AvgCD,AvgCA';
const ROW = 'E0,01/12/2026,20:00,Coventry,Ipswich,A Kitchen,2.5,3.5,2.75,2.4,3.4,2.88,2.3,3.5,2.8,2.4,3.5,2.8,2.4,3.4,2.8,2.38,3.5,2.8,2.5,3.6,3,2.39,3.47,2.82,2.54,3.6,3,1.73,2.1,1.73,2.2,1.68,2.12,1.78,2.26,0,1.8,2.05,1.8,2.05,1.75,2.02,1.84,2.16,9,9,9,9,9,9,9,9,9,9,9,9';

test('εταιρείες από το fixtures.csv: σωστά ονόματα, χωρίς Max/Avg και χωρίς αποδόσεις κλεισίματος', () => {
  const [r] = parseCsv(`${HEAD}\n${ROW}\n`);
  const b = booksFromRow(r);
  assert.deepEqual(b, { Bet365: 3.5, Betfred: 3.4, BetVictor: 3.5, bwin: 3.5, 'Paddy Power': 3.4, 'Sky Bet': 3.5, 'Betfair Exchange': 3.6 });
  assert.equal(Object.values(b).includes(9), false, 'οι αποδόσεις κλεισίματος (9) δεν μπαίνουν');
  const o = pickOdds(r);
  assert.equal(o.d, 3.47); assert.equal(o.dMax, 3.6); assert.deepEqual(o.books, b);
});

test('άγνωστη νέα εταιρεία εμφανίζεται με τον κωδικό της, κενά κελιά αγνοούνται', () => {
  const b = booksFromRow({ XYZH: '2', XYZD: '3.3', XYZA: '4', B365H: '', B365D: '', B365A: '' });
  assert.deepEqual(b, { XYZ: 3.3 });
});

test('σύγκριση: ταξινόμηση, καλύτερη στοιχηματική χωρίς ανταλλακτήριο, % πάνω από τον μέσο όρο', () => {
  const odds = { d: 3.4, src1x2: 'Μέσος όρος αγοράς', dMax: 3.7, books: { Bet365: 3.5, bwin: 3.3, 'Betfair Exchange': 3.8, Betfred: 3.5 } };
  const c = compareBooks(odds);
  assert.deepEqual(c.rows.map((r) => r.name), ['Betfair Exchange', 'Bet365', 'Betfred', 'bwin']);
  assert.equal(c.best.name, 'Bet365'); // ισοπαλία 3.5 → αλφαβητικά, και όχι το ανταλλακτήριο
  assert.equal(c.avg, 3.4);
  assert.ok(Math.abs(c.rows[1].vsAvg - (3.5 / 3.4 - 1)) < 1e-12);
  assert.equal(c.marketMax, 3.7);
  const mine = compareBooks(odds, ['bwin']);
  assert.equal(mine.bestMine.name, 'bwin');
  assert.equal(mine.rows.find((r) => r.name === 'Bet365').mine, false);
});

test('χωρίς μέσο όρο αγοράς: μέσος των εταιρειών', () => {
  const c = compareBooks({ d: 3.2, src1x2: 'DraftKings μέσω ESPN', books: { DraftKings: 3.2, Pinnacle: 3.4 } });
  assert.ok(Math.abs(c.avg - 3.3) < 1e-12);
});

test('καλύτερη Χ για ειδοποιήσεις: εταιρεία ή max αγοράς, αλλιώς μέση, αλλιώς τίποτα', () => {
  assert.deepEqual(bestX({ d: 3.4, dMax: 3.6, books: { Bet365: 3.5 } }), { odds: 3.6, name: 'καλύτερη αγοράς' });
  assert.deepEqual(bestX({ d: 3.4, dMax: 3.5, books: { Bet365: 3.55 } }), { odds: 3.55, name: 'Bet365' });
  assert.deepEqual(bestX({ d: 3.4, src1x2: 'Bet365' }), { odds: 3.4, name: 'Bet365' });
  assert.equal(bestX({}), null);
});

test('λίστα εταιρειών για τις ρυθμίσεις, χωρίς ανταλλακτήρια', () => {
  const data = { leagues: [{ fixtures: [{ odds: { books: { Bet365: 3, 'Betfair Exchange': 3.2 } } }, { odds: { books: { bwin: 3 } } }, { odds: {} }] }] };
  assert.deepEqual(allBookNames(data), ['Bet365', 'bwin']);
});

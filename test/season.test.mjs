// Αυτόματη αλλαγή σεζόν: προσομοίωση ημερομηνιών Ιουνίου / Ιουλίου / Αυγούστου.
import test from 'node:test';
import assert from 'node:assert/strict';
import { seasonCode, shiftSeason, seasonsBefore, activeSeason, isSeasonCode, seasonSummary, isNotFound } from '../scripts/season.mjs';
import { build, LEAGUES } from '../scripts/update.mjs';
import { fetchResultRows } from '../scripts/track.mjs';
import { seasonNotice } from '../scripts/alerts.mjs';
import { teamDrawProfile, evaluateMatch, formatProfile, priorRate, leagueSettings, DEFAULT_SETTINGS } from '../public/logic.js';

const NOENV = {};

test('ο κωδικός σεζόν αλλάζει την 1η Ιουλίου', () => {
  assert.equal(seasonCode(new Date('2027-06-30T23:59:00Z')), '2627');
  assert.equal(seasonCode(new Date('2027-07-01T00:00:00Z')), '2728');
  assert.equal(seasonCode(new Date('2027-08-15T12:00:00Z')), '2728');
  assert.equal(seasonCode(new Date('2028-01-10T12:00:00Z')), '2728');
  assert.equal(seasonCode(new Date('2099-09-01T00:00:00Z')), '9900');
});

test('μετακίνηση σεζόν, και γύρω από το 2100', () => {
  assert.equal(shiftSeason('2728', -1), '2627');
  assert.equal(shiftSeason('0001', -1), '9900');
  assert.equal(shiftSeason('9900', 1), '0001');
  assert.deepEqual(seasonsBefore('2728', 5), ['2223', '2324', '2425', '2526', '2627']);
  assert.ok(isSeasonCode('2728') && isSeasonCode('9900') && !isSeasonCode('2729') && !isSeasonCode('27'));
});

test('χειροκίνητη σεζόν (DS_SEASON) υπερισχύει, και δέχεται «27/28»', () => {
  const july = new Date('2027-07-05T06:00:00Z');
  assert.equal(activeSeason(july, NOENV), '2728');
  assert.equal(activeSeason(july, { DS_SEASON: '' }), '2728');
  assert.equal(activeSeason(july, { DS_SEASON: '2627' }), '2627');
  assert.equal(activeSeason(july, { DS_SEASON: ' 27/28 ' }), '2728');
  assert.throws(() => activeSeason(july, { DS_SEASON: '2729' }), /Μη έγκυρη σεζόν/);
});

test('isNotFound ξεχωρίζει το 404 από βλάβη δικτύου', () => {
  assert.ok(isNotFound(new Error('HTTP 404 για https://x/mmz4281/2728/E0.csv')));
  assert.ok(!isNotFound(new Error('HTTP 503')));
  assert.ok(!isNotFound(new Error('fetch failed')));
});

// ---------- Ψεύτικο football-data.co.uk ----------
const HEAD = 'Div,Date,Time,HomeTeam,AwayTeam,FTHG,FTAG,AvgH,AvgD,AvgA,Avg>2.5,Avg<2.5';
/** Σεζόν με 4 ομάδες: η A φέρνει πολλά Χ, η D σχεδόν κανένα. */
function seasonCsv(code, startYear, { drawsA = true } = {}) {
  const teams = ['A', 'B', 'C', 'D'];
  const lines = [HEAD];
  let day = 1;
  for (let round = 0; round < 30; round++) {
    for (let i = 0; i < teams.length; i++) for (let j = 0; j < teams.length; j++) {
      if (i === j || (i + j + round) % 3) continue;
      const h = teams[i], a = teams[j];
      const draw = drawsA && (h === 'A' || a === 'A') ? (day % 2 === 0) : (h !== 'D' && a !== 'D' && day % 5 === 0);
      const dd = String((day % 28) + 1).padStart(2, '0'), mm = String(8 + Math.floor(day / 28)).padStart(2, '0');
      lines.push(`${code},${dd}/${mm}/${startYear},15:00,${h},${a},${draw ? 1 : 2},${draw ? 1 : 0},2.5,3.2,2.9,2.0,1.8`);
      day++;
    }
  }
  return lines.join('\n');
}
const FIX = 'Div,Date,Time,HomeTeam,AwayTeam,AvgH,AvgD,AvgA,Avg>2.5,Avg<2.5,MaxD\nSP1,15/08/2027,20:00,A,P,2.7,3.2,2.7,2.3,1.6,3.5\n';

/** Fetcher που απαντά 404 για ό,τι δεν υπάρχει και μετράει τις κλήσεις. */
function fakeSite(files) {
  const calls = [];
  const fetcher = async (url) => {
    calls.push(url);
    if (url.endsWith('/fixtures.csv')) return files.fixtures ?? FIX;
    const m = /mmz4281\/(\d{4})\/(\w+)\.csv$/.exec(url);
    const body = m && files[m[1]]?.[m[2]];
    if (body == null) throw new Error(`HTTP 404 για ${url}`);
    if (body instanceof Error) throw body;
    return body;
  };
  return { fetcher, calls };
}
const allLeagues = (fn) => Object.fromEntries(LEAGUES.map((L) => [L.code, fn(L)]));
const pastSeasons = () => Object.fromEntries(['2223', '2324', '2425', '2526', '2627'].map((s) => [s, allLeagues((L) => seasonCsv(L.code, 2000 + +s.slice(0, 2)))]));

test('Ιούλιος 2027: η νέα σεζόν δεν έχει ανέβει → «waiting», περσινό προφίλ, νέα βαθμονόμηση', async () => {
  const site = fakeSite(pastSeasons());
  // Το προηγούμενο data.json είναι της σεζόν 26/27: τα αποτελέσματά του ΔΕΝ πρέπει να περάσουν στη νέα
  const previous = { season: '2627', leagues: LEAGUES.map((L) => ({ code: L.code, results: [{ kickoff: '2027-05-20T18:00:00Z', home: 'A', away: 'B', hg: 1, ag: 1 }], resultsUpdatedAt: '2027-05-21' })) };
  const d = await build({ now: new Date('2027-07-10T06:00:00Z'), previous, fetcher: site.fetcher, env: NOENV });
  assert.equal(d.season, '2728');
  assert.equal(d.seasonAuto, true);
  const sp = d.leagues.find((L) => L.code === 'SP1');
  assert.equal(sp.season, '2728');
  assert.equal(sp.resultsStatus, 'waiting');
  assert.deepEqual(sp.results, []);
  assert.deepEqual(sp.errors, [], 'το 404 της νέας σεζόν δεν είναι βλάβη');
  assert.equal(sp.prior.season, '2627');
  assert.ok(sp.prior.teams.A[0] > 0);
  assert.deepEqual(sp.calib.seasons, ['2223', '2324', '2425', '2526', '2627']);
  assert.equal(sp.calib.upTo, '2627');
  assert.ok(sp.calib.rate > 0 && sp.drawBase === sp.calib.rate, 'το drawBase ξαναϋπολογίζεται από τις 5 προηγούμενες σεζόν');
  assert.equal(sp.prior.base, sp.drawBase);
  // Ανεβασμένη ομάδα (P) απέναντι στην A: γνωστό προφίλ από πέρσι / μέσο όρο, όχι «άγνωστο»
  const ev = evaluateMatch(sp.fixtures[0], sp.results, leagueSettings(DEFAULT_SETTINGS, sp.drawBase), sp.prior);
  assert.equal(ev.crit.propensity.home.known, true);
  assert.equal(ev.crit.propensity.home.prior.src, 'last');
  assert.equal(ev.crit.propensity.away.prior.src, 'league');
  assert.match(formatProfile(ev.crit.propensity.away), /νέα στην κατηγορία/);
});

test('Αύγουστος 2027: ανέβηκε η νέα σεζόν → «ok», και η περσινή ΔΕΝ ξανακατεβαίνει', async () => {
  const files = pastSeasons();
  const site1 = fakeSite(files);
  const july = await build({ now: new Date('2027-07-10T06:00:00Z'), fetcher: site1.fetcher, env: NOENV });
  files['2728'] = allLeagues((L) => `${HEAD}\n${L.code},10/08/2027,18:00,A,B,0,0,2.5,3.2,2.9,2.0,1.8\n${L.code},10/08/2027,18:00,C,P,2,1,2.5,3.2,2.9,2.0,1.8`);
  const site2 = fakeSite(files);
  const aug = await build({ now: new Date('2027-08-12T06:00:00Z'), previous: july, fetcher: site2.fetcher, env: NOENV });
  const sp = aug.leagues.find((L) => L.code === 'SP1');
  assert.equal(sp.resultsStatus, 'ok');
  assert.equal(sp.results.length, 2);
  assert.equal(sp.prior.season, '2627');
  assert.ok(!site2.calls.some((u) => /mmz4281\/(2223|2324|2425|2526|2627)\//.test(u)), 'η βαθμονόμηση κρατιέται από το προηγούμενο data.json');
  // Με 1 φετινό αγώνα, η A ακουμπάει ακόμη στην περσινή της
  const p = teamDrawProfile('A', sp.results, leagueSettings(DEFAULT_SETTINGS, sp.drawBase), sp.prior);
  assert.equal(p.played, 1);
  assert.equal(p.prior.weight, 9);
});

test('βλάβη δικτύου στη νέα σεζόν: δεν περνάνε περσινά αποτελέσματα ως φετινά', async () => {
  const files = pastSeasons();
  files['2728'] = allLeagues(() => new Error('HTTP 503'));
  const previous = { season: '2627', leagues: LEAGUES.map((L) => ({ code: L.code, results: [{ kickoff: '2027-05-20T18:00:00Z', home: 'A', away: 'B', hg: 1, ag: 1 }] })) };
  const d = await build({ now: new Date('2027-07-10T06:00:00Z'), previous, fetcher: fakeSite(files).fetcher, env: NOENV });
  const sp = d.leagues.find((L) => L.code === 'SP1');
  assert.equal(sp.resultsStatus, 'missing');
  assert.deepEqual(sp.results, []);
  assert.ok(sp.prior, 'το περσινό προφίλ υπάρχει ως στήριγμα');
});

test('ίδια σεζόν, προσωρινή βλάβη: κρατάει τα προηγούμενα αποτελέσματα («stale»)', async () => {
  const files = pastSeasons();
  files['2627'].SP1 = seasonCsv('SP1', 2026);
  const ok = await build({ now: new Date('2026-12-01T06:00:00Z'), fetcher: fakeSite(files).fetcher, env: NOENV });
  const broken = { ...files, '2627': allLeagues(() => new Error('HTTP 503')) };
  const d = await build({ now: new Date('2026-12-02T06:00:00Z'), previous: ok, fetcher: fakeSite(broken).fetcher, env: NOENV });
  const sp = d.leagues.find((L) => L.code === 'SP1');
  assert.equal(sp.resultsStatus, 'stale');
  assert.equal(sp.results.length, ok.leagues.find((L) => L.code === 'SP1').results.length);
});

test('χειροκίνητη σεζόν: τον Ιούλιο μένει στην 26/27 αν ζητηθεί', async () => {
  const site = fakeSite(pastSeasons());
  const d = await build({ now: new Date('2027-07-10T06:00:00Z'), fetcher: site.fetcher, env: { DS_SEASON: '2627' } });
  assert.equal(d.season, '2627');
  assert.equal(d.seasonAuto, false);
  assert.equal(d.leagues[0].resultsStatus, 'ok');
  assert.ok(site.calls.some((u) => u.includes('/mmz4281/2627/SP1.csv')));
  assert.ok(!site.calls.some((u) => u.includes('/2728/')));
});

// ---------- Προφίλ Χ στην αρχή της σεζόν ----------
const prior = { base: 0.26, teams: { A: [38, 14], D: [38, 4] } };
const games = (team, list) => list.map(([hg, ag], i) => ({ kickoff: `2027-08-${String(10 + i).padStart(2, '0')}T18:00:00Z`, home: team, away: `X${i}`, hg, ag }));

test('συρρίκνωση: η περσινή μαζεύεται προς τον μέσο όρο, η ανεβασμένη παίρνει τον μέσο όρο', () => {
  const a = priorRate('A', prior), up = priorRate('P', prior);
  assert.equal(a.src, 'last');
  assert.ok(a.rate < 14 / 38 && a.rate > 0.26, 'ανάμεσα στην περσινή επίδοση και τον μέσο όρο');
  assert.deepEqual(up, { rate: 0.26, src: 'league' });
  assert.equal(priorRate('A', null), null);
});

test('πρώτη αγωνιστική: χωρίς prior «άγνωστο», με prior γνωστό', () => {
  const r = games('A', [[0, 1]]);
  assert.equal(teamDrawProfile('A', r).known, false);
  const p = teamDrawProfile('A', r, DEFAULT_SETTINGS, prior);
  assert.equal(p.known, true);
  assert.equal(p.played, 1);
  assert.equal(p.prior.weight, 9);
  assert.ok(p.rate > 0.25 && p.rate < 0.37);
  assert.match(formatProfile(p), /0 Χ σε 1 φέτος · μαζί με την περσινή \(14 Χ σε 38\)/);
  // Ομάδα που πέρσι είχε ελάχιστα Χ δεν γίνεται «συχνό Χ»
  assert.notEqual(teamDrawProfile('D', [], leagueSettings(DEFAULT_SETTINGS, 0.26), prior).level, 'pass');
});

test('η περσινή σβήνει: από τον 10ο αγώνα μετράει μόνο η φετινή (ίδιο με πριν)', () => {
  const ten = games('A', Array.from({ length: 10 }, (_, i) => (i % 4 ? [1, 0] : [1, 1])));
  const withPrior = teamDrawProfile('A', ten, DEFAULT_SETTINGS, prior);
  const without = teamDrawProfile('A', ten, DEFAULT_SETTINGS);
  assert.equal(withPrior.prior, null);
  assert.deepEqual(withPrior, { ...without, prior: null });
  const nine = teamDrawProfile('A', ten.slice(0, 9), DEFAULT_SETTINGS, prior);
  assert.equal(nine.prior.weight, 1);
});

test('το σήμα στο μέσο της σεζόν δεν αλλάζει με ή χωρίς prior', () => {
  const res = [];
  for (let i = 0; i < 12; i++) res.push(...games('A', [[1, i % 3 ? 0 : 1]]).map((r) => ({ ...r, away: 'B', kickoff: `2027-09-${String(i + 1).padStart(2, '0')}T18:00:00Z` })));
  const f = { home: 'A', away: 'B', odds: { h: 2.75, d: 3.1, a: 2.75, over: 2.25, under: 1.65, dMax: 3.4 } };
  const a = evaluateMatch(f, res), b = evaluateMatch(f, res, DEFAULT_SETTINGS, prior);
  assert.equal(a.signal, b.signal);
  assert.equal(a.crit.propensity.level, b.crit.propensity.level);
});

test('seasonSummary μετράει αγώνες/Χ ανά ομάδα', () => {
  const s = seasonSummary([{ home: 'A', away: 'B', hg: 1, ag: 1 }, { home: 'B', away: 'C', hg: 2, ag: 0 }, { home: 'A', away: 'C', hg: null, ag: null }]);
  assert.deepEqual(s, { matches: 2, draws: 1, teams: { A: [1, 1], B: [2, 1], C: [1, 0] } });
});

// ---------- Χάρτινο ημερολόγιο / ειδοποιήσεις ----------
test('track: αν δεν υπάρχει ακόμη η νέα σεζόν, διαβάζει την προηγούμενη (για να κλείσουν οι τελευταίοι αγώνες)', async () => {
  const files = pastSeasons();
  const { fetcher, calls } = fakeSite(files);
  const { rows, errors } = await fetchResultRows(fetcher, new Date('2027-07-03T06:00:00Z'), NOENV);
  assert.deepEqual(errors, []);
  assert.ok(rows.SP1.length > 0);
  assert.ok(calls.includes('https://www.football-data.co.uk/mmz4281/2728/SP1.csv'));
  assert.ok(calls.includes('https://www.football-data.co.uk/mmz4281/2627/SP1.csv'));
  // Βλάβη δικτύου (όχι 404): ΔΕΝ πέφτει στην περσινή
  const broken = fakeSite({ '2728': allLeagues(() => new Error('HTTP 503')), '2627': files['2627'] });
  const r2 = await fetchResultRows(broken.fetcher, new Date('2027-07-03T06:00:00Z'), NOENV);
  assert.equal(r2.errors.length, LEAGUES.length);
  assert.ok(!broken.calls.some((u) => u.includes('/2627/')));
});

test('ειδοποίηση νέας σεζόν: μία φορά, όχι σε ώρες ησυχίας, όχι την πρώτη φορά', async () => {
  const sent = [];
  const send = async (m) => { sent.push(m); };
  const data = { season: '2728', leagues: [{ name: 'Super League 1', resultsStatus: 'waiting' }] };
  const day = new Date('2027-07-01T09:00:00Z'), night = new Date('2027-07-01T22:00:00Z');
  assert.deepEqual(await seasonNotice({ prev: {}, data, now: day, topic: 't', send }), { season: '2728', sent: false }, 'πρώτη φορά: απλώς γράφει τη σεζόν');
  assert.deepEqual(await seasonNotice({ prev: { season: '2627' }, data, now: night, topic: 't', send }), { season: '2627', sent: false }, 'ώρες ησυχίας: περιμένει');
  const r = await seasonNotice({ prev: { season: '2627' }, data, now: day, topic: 't', send });
  assert.deepEqual(r, { season: '2728', sent: true });
  assert.equal(sent.length, 1);
  assert.match(sent[0].title, /νέα σεζόν 27\/28/);
  assert.match(sent[0].message, /Δεν χρειάζεται να κάνεις τίποτα/);
  assert.match(sent[0].message, /Super League 1/);
  assert.deepEqual(await seasonNotice({ prev: { season: '2728' }, data, now: day, topic: 't', send }), { season: '2728', sent: false });
  const fail = await seasonNotice({ prev: { season: '2627' }, data, now: day, topic: 't', send: async () => { throw new Error('x'); } });
  assert.equal(fail.season, '2627', 'αποτυχία: ξαναδοκιμάζει την επόμενη φορά');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { standings, teamStakes, matchStakes, ZONES } from '../public/motivation.js';
import { computeAlerts, markSent, run, isQuiet, buildMessage, eventLine, rankState } from '../scripts/alerts.mjs';
import { parseNews, aboutTeam, addEspnNews } from '../scripts/news.mjs';
import { parseOddsApi, applyOddsApi, addOddsApi } from '../scripts/oddsapi.mjs';
import { parseUpcoming } from '../scripts/espn.mjs';

// ---------- Βαθμολογία / κίνητρο ----------
const R = (home, away, hg, ag) => ({ home, away, hg, ag, kickoff: '2026-04-01T15:00:00Z' });

test('βαθμολογία: 3-1-0, ταξινόμηση με βαθμούς και διαφορά τερμάτων', () => {
  const t = standings([R('A', 'B', 2, 0), R('C', 'A', 1, 1), R('B', 'C', 3, 0), { home: 'A', away: 'C', hg: null, ag: null }]);
  assert.deepEqual(t.map((x) => [x.team, x.pts, x.played, x.gd, x.pos]), [['A', 4, 2, 2, 1], ['B', 3, 2, 1, 2], ['C', 1, 2, -3, 3]]);
});

test('«δεν παίζει για τίποτα»: μαθηματικά εκτός διακρίσεων και σωσμένη', () => {
  // Μικρό πρωτάθλημα 6 ομάδων, 10 αγώνες η καθεμία. Θέσεις 1-2 διακρίσεις, 6η υποβιβάζεται.
  const zone = { teams: 6, games: 10, top: 2, releg: 6 };
  const tbl = [
    { team: 'A', pts: 27, played: 9 }, { team: 'B', pts: 24, played: 9 }, { team: 'M', pts: 15, played: 9 },
    { team: 'N', pts: 14, played: 9 }, { team: 'P', pts: 10, played: 9 }, { team: 'Z', pts: 3, played: 9 },
  ].map((x, i) => ({ ...x, pos: i + 1 }));
  const m = teamStakes('M', tbl, zone);
  // M: μέγιστο 18 < 24 και 27 → εκτός διακρίσεων. Τη φτάνουν/περνούν: A, B, N (17), όχι P (13), όχι Z (6) → 3 ≤ 4 → σωσμένη.
  assert.equal(m.remaining, 1); assert.equal(m.canReachTop, false); assert.equal(m.safe, true); assert.equal(m.nothing, true);
  const p = teamStakes('P', tbl, zone);
  // P: 10 βαθμοί, τη φτάνουν όλες εκτός από Z (6) → 4 ≤ 4 → σωσμένη, αλλά Z μέγιστο 6 < 10 οπότε ναι.
  assert.equal(p.safe, true);
  const z = teamStakes('Z', tbl, zone);
  assert.equal(z.safe, false); assert.equal(z.nothing, false);
  const b = teamStakes('B', tbl, zone);
  assert.equal(b.canReachTop, true); assert.equal(b.nothing, false);
});

test('ισοβαθμία μετράει υπέρ του κινδύνου (συντηρητικό)', () => {
  const zone = { teams: 3, games: 4, top: 1, releg: 3 };
  const tbl = [{ team: 'A', pts: 9, played: 3 }, { team: 'B', pts: 3, played: 3 }, { team: 'C', pts: 0, played: 3 }].map((x, i) => ({ ...x, pos: i + 1 }));
  // C μπορεί να φτάσει τους 3 της B → η B δεν θεωρείται σωσμένη.
  assert.equal(teamStakes('B', tbl, zone).safe, false);
});

test('νωρίς στη σεζόν κανείς δεν είναι «χωρίς κίνητρο» και η Ελλάδα δεν υπολογίζεται', () => {
  const res = [R('A', 'B', 1, 0), R('C', 'D', 0, 0)];
  const s = matchStakes('E0', res, 'A', 'B');
  assert.equal(s.home.nothing, false); assert.equal(s.both, false); assert.equal(s.zoneKnown, true);
  assert.equal(s.home.pos, 1);
  const g = matchStakes('G1', res, 'A', 'B');
  assert.equal(g.zoneKnown, false); assert.equal(g.home.remaining, null); assert.equal(g.home.nothing, false);
  assert.ok(!ZONES.G1);
});

// ---------- Ειδοποιήσεις ----------
const NOW = new Date('2026-12-03T10:00:00Z'); // Πέμπτη 12:00 Ελλάδας
// Ισορροπημένο, χαμηλού σκορ, με καλή «καλύτερη απόδοση» → STRONG ή FULL
const strongOdds = (best = 3.6) => ({ h: 2.7, d: 3.25, a: 2.75, over: 2.2, under: 1.7, dMax: best, src1x2: 'Μέσος όρος αγοράς', books: { Bet365: best - 0.05 } });
const weakOdds = { h: 1.4, d: 4.8, a: 7.5, over: 1.5, under: 2.6, dMax: 5, books: {} };
const fixture = (odds, home = 'Alpha', away = 'Beta') => ({ kickoff: '2026-12-06T15:00:00Z', hasTime: true, home, away, odds });
const dataWith = (...fx) => ({ leagues: [{ code: 'I2', name: 'Serie B', flag: '🇮🇹', drawBase: 0.32, results: [], fixtures: fx }] });

test('νέο σήμα → ειδοποίηση· την επόμενη φορά τίποτα', () => {
  const d = dataWith(fixture(strongOdds()));
  const a = computeAlerts(null, d, { now: NOW });
  assert.equal(a.events.length, 1);
  assert.equal(a.events[0].type, 'new');
  assert.ok(['STRONG', 'FULL'].includes(a.events[0].signal));
  markSent(a.state, a.events);
  const b = computeAlerts({ state: a.state }, d, { now: NOW });
  assert.equal(b.events.length, 0);
});

test('άνοδος απόδοσης ≥5% → ειδοποίηση, μικρότερη όχι', () => {
  const a = computeAlerts(null, dataWith(fixture(strongOdds(3.6))), { now: NOW });
  markSent(a.state, a.events);
  const small = computeAlerts({ state: a.state }, dataWith(fixture(strongOdds(3.7))), { now: NOW });
  assert.equal(small.events.length, 0);
  const big = computeAlerts({ state: a.state }, dataWith(fixture(strongOdds(3.8))), { now: NOW });
  assert.equal(big.events.length, 1); assert.equal(big.events[0].type, 'rise'); assert.equal(big.events[0].prevOdds, 3.6); assert.equal(big.events[0].odds, 3.8);
  markSent(big.state, big.events);
  assert.equal(big.state[big.events[0].key].sentBest, 3.8);
});

test('σήμα που χάθηκε → ειδοποίηση «δεν είναι πια σήμα»', () => {
  const a = computeAlerts(null, dataWith(fixture(strongOdds())), { now: NOW });
  markSent(a.state, a.events);
  const b = computeAlerts({ state: a.state }, dataWith(fixture(weakOdds)), { now: NOW });
  assert.equal(b.events.length, 1); assert.equal(b.events[0].type, 'lost');
  markSent(b.state, b.events);
  assert.equal(computeAlerts({ state: b.state }, dataWith(fixture(weakOdds)), { now: NOW }).events.length, 0);
});

test('αγώνες που ξεκίνησαν ή χωρίς σήμα δεν δίνουν ειδοποίηση', () => {
  const started = { ...fixture(strongOdds()), kickoff: '2026-12-03T09:00:00Z' };
  assert.equal(computeAlerts(null, dataWith(started, fixture(weakOdds, 'G', 'H')), { now: NOW }).events.length, 0);
});

test('ώρες ησυχίας 23:00–08:00 Ελλάδας', () => {
  assert.equal(isQuiet(new Date('2026-12-03T22:30:00Z')), true);  // 00:30
  assert.equal(isQuiet(new Date('2026-12-03T05:59:00Z')), true);  // 07:59
  assert.equal(isQuiet(new Date('2026-12-03T06:00:00Z')), false); // 08:00
  assert.equal(isQuiet(new Date('2026-12-03T20:59:00Z')), false); // 22:59
  assert.equal(isQuiet(new Date('2026-07-03T05:30:00Z')), false); // 08:30 θερινή ώρα
});

test('run: στέλνει ένα μήνυμα, χωρίς topic μόνο καταγραφή, σε ησυχία ή σφάλμα ξαναδοκιμάζει', async () => {
  const d = dataWith(fixture(strongOdds()));
  const sent = [];
  const r1 = await run({ prev: { topicSet: true }, data: d, now: NOW, topic: 'abc', send: async (m) => sent.push(m) });
  assert.equal(r1.push, 'sent'); assert.equal(sent.length, 1); assert.equal(sent[0].topic, 'abc');
  assert.match(sent[0].title, /^Draw Signals: 1 νέο σήμα$/);
  assert.equal(r1.out.log.length, 1);
  const r2 = await run({ prev: r1.out, data: d, now: NOW, topic: 'abc', send: async (m) => sent.push(m) });
  assert.equal(r2.push, 'none'); assert.equal(sent.length, 1);

  const off = await run({ prev: null, data: d, now: NOW, topic: '', send: async () => { throw new Error('δεν έπρεπε'); } });
  assert.equal(off.push, 'off'); assert.equal(off.out.log[0].push, 'off');

  const quiet = await run({ prev: { topicSet: true }, data: d, now: new Date('2026-12-03T23:30:00Z'), topic: 'abc', send: async () => { throw new Error('δεν έπρεπε'); } });
  assert.equal(quiet.push, 'quiet'); assert.equal(quiet.out.log.length, 0);
  const after = await run({ prev: quiet.out, data: d, now: new Date('2026-12-04T07:00:00Z'), topic: 'abc', send: async (m) => sent.push(m) });
  assert.equal(after.push, 'sent'); assert.equal(after.events[0].type, 'new');

  const err = await run({ prev: null, data: d, now: NOW, topic: 'abc', send: async () => { throw new Error('HTTP 500'); } });
  assert.equal(err.push, 'error'); assert.equal(err.out.log.length, 0);
  const retry = await run({ prev: err.out, data: d, now: NOW, topic: 'abc', send: async () => {} });
  assert.equal(retry.events.length, 1);
});

test('μήνυμα: ελληνικά, πρώτα ό,τι χάθηκε, όριο γραμμών', () => {
  const base = { leagueName: 'Serie B', home: 'A', away: 'B', kickoff: '2026-12-06T15:00:00Z', odds: 3.5, book: 'Bet365', signal: 'STRONG' };
  const ev = [{ ...base, type: 'new' }, { ...base, type: 'lost', prevSignal: 'STRONG', home: 'C' }];
  const m = buildMessage(ev, 't');
  assert.equal(m.title, 'Draw Signals: 1 νέο σήμα, 1 χάθηκε');
  assert.match(m.message.split('\n')[0], /^⚠️ Δεν είναι πια σήμα/);
  assert.equal(m.priority, 4);
  assert.match(eventLine({ ...base, type: 'rise', prevOdds: 3.3 }), /Χ 3\.30 → 3\.50 \(Bet365\)/);
  const many = Array.from({ length: 20 }, (_, i) => ({ ...base, type: 'new', home: 'T' + i }));
  assert.equal(buildMessage(many, 't').message.split('\n').length, 13);
});

// ---------- Ειδήσεις ----------
const NEWS = { articles: [
  { headline: 'Chelsea boss on injuries', published: '2026-12-01T10:00:00Z', links: { web: { href: 'https://espn.com/1' } }, categories: [{ type: 'team', description: 'Chelsea' }] },
  { headline: 'Old story', published: '2026-11-01T10:00:00Z', links: { web: { href: 'https://espn.com/2' } }, categories: [{ type: 'team', description: 'Liverpool' }] },
  { headline: 'No team tag', published: '2026-12-01T10:00:00Z', links: { web: { href: 'https://espn.com/3' } }, categories: [] },
  { headline: 'Man United news', published: '2026-12-01T11:00:00Z', links: { web: { href: 'https://espn.com/4' } }, categories: [{ type: 'team', description: 'Manchester United' }] },
] };

test('ειδήσεις: μόνο με ετικέτα ομάδας, σωστή αντιστοίχιση ονομάτων', () => {
  const a = parseNews(NEWS);
  assert.equal(a.length, 3);
  assert.equal(aboutTeam(a[2], 'Man United'), true);
  assert.equal(aboutTeam(a[2], 'Man City'), false);
  assert.equal(aboutTeam(a[0], 'Chelsea'), true);
});

test('ειδήσεις: μπαίνουν στους επόμενους αγώνες, όχι παλιές', async () => {
  const data = { leagues: [{ code: 'E0', name: 'Premier League', fixtures: [
    { kickoff: '2026-12-05T15:00:00Z', home: 'Chelsea', away: 'Liverpool' },
    { kickoff: '2026-12-05T15:00:00Z', home: 'Arsenal', away: 'Man City' },
  ] }] };
  const log = await addEspnNews(data, { now: new Date('2026-12-02T00:00:00Z'), fetcher: async () => JSON.stringify(NEWS) });
  const [f1, f2] = data.leagues[0].fixtures;
  assert.equal(f1.news.length, 1); assert.equal(f1.news[0].team, 'home'); assert.equal(f1.news[0].url, 'https://espn.com/1');
  assert.equal(f2.news, undefined);
  assert.match(log[0], /2 πρόσφατες, σε 1 αγώνες/);
});

// ---------- ESPN γήπεδο ----------
test('ESPN: γήπεδο και DraftKings στη σύγκριση', () => {
  const sb = { events: [{ id: '9', date: '2026-12-05T15:00Z', competitions: [{ status: { type: { state: 'pre' } }, venue: { fullName: 'Stamford Bridge', address: { city: 'London', country: 'England' } },
    competitors: [{ homeAway: 'home', team: { displayName: 'Chelsea' } }, { homeAway: 'away', team: { displayName: 'Liverpool' } }],
    odds: [{ provider: { displayName: 'DraftKings' }, moneyline: { home: { close: { odds: '+210' } }, draw: { close: { odds: '+280' } }, away: { close: { odds: '+110' } } } }] }] }] };
  const [e] = parseUpcoming(sb);
  assert.deepEqual(e.venue, { name: 'Stamford Bridge', city: 'London', country: 'England' });
  assert.equal(e.id, '9');
  assert.deepEqual(e.odds.books, { DraftKings: 3.8 });
});

// ---------- The Odds API (προαιρετικό) ----------
const OA = [{ commence_time: '2026-12-05T15:00:00Z', home_team: 'Chelsea', away_team: 'Liverpool', bookmakers: [
  { title: 'Pinnacle', markets: [{ key: 'h2h', outcomes: [{ name: 'Chelsea', price: 3.1 }, { name: 'Draw', price: 3.75 }, { name: 'Liverpool', price: 2.2 }] }] },
  { title: 'Unibet', markets: [{ key: 'h2h', outcomes: [{ name: 'Draw', price: 3.6 }] }] },
  { title: 'Bet365', markets: [{ key: 'h2h', outcomes: [{ name: 'Draw', price: 3.4 }] }] },
] }];

test('Odds API: ανάγνωση Χ ανά εταιρεία και ένωση με football-data (κερδίζει το football-data)', () => {
  const ev = parseOddsApi(OA);
  assert.deepEqual(ev[0].books, { Pinnacle: 3.75, Unibet: 3.6, Bet365: 3.4 });
  const L = { fixtures: [{ kickoff: '2026-12-05T15:00:00Z', home: 'Chelsea', away: 'Liverpool', odds: { books: { Bet365: 3.5 } } }, { kickoff: '2026-12-05T15:00:00Z', home: 'Arsenal', away: 'Everton', odds: {} }] };
  assert.equal(applyOddsApi(L, ev), 1);
  assert.deepEqual(L.fixtures[0].odds.books, { Pinnacle: 3.75, Unibet: 3.6, Bet365: 3.5 });
  assert.equal(L.fixtures[1].odds.books, undefined);
});

test('Odds API: χωρίς κλειδί καμία κλήση· με κλειδί το πολύ μία λήψη ανά 20 ώρες', async () => {
  const mk = () => ({ leagues: [{ code: 'E0', name: 'PL', fixtures: [{ kickoff: '2026-12-05T15:00:00Z', home: 'Chelsea', away: 'Liverpool', odds: {} }] }] });
  let calls = 0;
  const fetchJson = async (u) => { calls++; return u.includes('/sports?') ? { json: [{ key: 'soccer_epl' }] } : { json: OA, headers: new Map([['x-requests-remaining', '400']]) }; };
  const now = new Date('2026-12-02T08:00:00Z');
  const d0 = mk(); await addOddsApi(d0, null, { now, key: '', fetchJson });
  assert.equal(calls, 0); assert.deepEqual(d0.oddsApi.leagues, {});
  const d1 = mk(); await addOddsApi(d1, null, { now, key: 'K', fetchJson });
  assert.equal(calls, 2); assert.equal(d1.leagues[0].fixtures[0].odds.books.Pinnacle, 3.75);
  const d2 = mk(); await addOddsApi(d2, d1, { now: new Date(now.getTime() + 5 * 3600e3), key: 'K', fetchJson });
  assert.equal(calls, 3, 'μόνο η δωρεάν λίστα, όχι νέα λήψη αποδόσεων'); assert.equal(d2.leagues[0].fixtures[0].odds.books.Pinnacle, 3.75);
  const d3 = mk(); await addOddsApi(d3, d1, { now: new Date(now.getTime() + 21 * 3600e3), key: 'K', fetchJson });
  assert.equal(calls, 5);
});

// ---------- Καιρός ----------
import { pickPlace, pickHour, weatherText, tooFar, forecastUrl } from '../public/weather.js';

test('καιρός: σωστή πόλη (ίδια χώρα, μεγαλύτερη), σωστή ώρα, κείμενο', () => {
  const geo = { results: [
    { name: 'London', latitude: 42.98, longitude: -81.23, country_code: 'CA', population: 350000 },
    { name: 'London', latitude: 51.5, longitude: -0.12, country_code: 'GB', population: 8900000 },
  ] };
  assert.deepEqual(pickPlace(geo, 'England'), { lat: 51.5, lon: -0.12, name: 'London' });
  assert.equal(pickPlace({ results: [] }, 'Greece'), null);
  assert.equal(pickPlace(geo, 'Greece'), null);
  assert.match(forecastUrl({ lat: 51.5, lon: -0.12 }, '2026-12-05T17:30:00Z'), /start_date=2026-12-05&end_date=2026-12-05/);
  const fc = { hourly: { time: ['2026-12-05T17:00', '2026-12-05T18:00'], temperature_2m: [8.4, 7.9], precipitation: [0, 3.2], precipitation_probability: [20, 90], wind_speed_10m: [12, 40] } };
  // 17:30 στρογγυλεύεται στις 18:00
  assert.deepEqual(pickHour(fc, '2026-12-05T17:30:00Z'), { temp: 7.9, rain: 3.2, rainProb: 90, wind: 40 });
  assert.deepEqual(pickHour(fc, '2026-12-05T17:00:00Z'), { temp: 8.4, rain: 0, rainProb: 20, wind: 12 });
  assert.equal(pickHour(fc, '2026-12-06T17:00:00Z'), null);
  assert.deepEqual(weatherText({ temp: 7.9, rain: 3.2, rainProb: 90, wind: 40 }), { text: '8°C · βροχή 3.2 mm/ώρα · άνεμος 40 km/h', rough: true });
  assert.deepEqual(weatherText({ temp: 15, rain: 0, rainProb: 50, wind: 10 }), { text: '15°C · χωρίς βροχή · πιθανότητα βροχής 50% · άνεμος 10 km/h', rough: false });
  assert.equal(weatherText(null).rough, false);
  assert.equal(tooFar('2026-12-30T00:00:00Z', Date.parse('2026-12-01T00:00:00Z')), true);
  assert.equal(tooFar('2026-12-10T00:00:00Z', Date.parse('2026-12-01T00:00:00Z')), false);
});

test('ειδήσεις: γενικές λίστες με πολλές ομάδες αγνοούνται', () => {
  const many = { articles: [{ headline: 'Transfer window preview', published: '2026-12-01T10:00:00Z', links: { web: { href: 'https://espn.com/9' } }, categories: ['Arsenal', 'Chelsea', 'Everton', 'Fulham'].map((d) => ({ type: 'team', description: d })) }] };
  assert.equal(parseNews(many).length, 0);
});

test('πρώτη φορά με θέμα ntfy: μήνυμα ενεργοποίησης με τα τωρινά σήματα, μετά κανονικά', async () => {
  const d = dataWith(fixture(strongOdds()));
  const off = await run({ prev: null, data: d, now: NOW, topic: '', send: async () => { throw new Error('όχι'); } });
  assert.equal(off.out.topicSet, false);
  const sent = [];
  const w = await run({ prev: off.out, data: d, now: NOW, topic: 'abc', send: async (m) => sent.push(m) });
  assert.equal(w.push, 'welcome'); assert.equal(sent.length, 1);
  assert.match(sent[0].title, /ενεργοποιήθηκαν/); assert.match(sent[0].message, /Σήματα τώρα \(1\), από το πιο ισχυρό:\n#1 (STRONG|FULL): Alpha – Beta \(Serie B/);
  const again = await run({ prev: w.out, data: d, now: NOW, topic: 'abc', send: async (m) => sent.push(m) });
  assert.equal(again.push, 'none'); assert.equal(sent.length, 1);
  const quiet = await run({ prev: off.out, data: d, now: new Date('2026-12-03T23:30:00Z'), topic: 'abc', send: async () => { throw new Error('όχι'); } });
  assert.equal(quiet.out.topicSet, false);
  const fail = await run({ prev: off.out, data: d, now: NOW, topic: 'abc', send: async () => { throw new Error('HTTP 500'); } });
  assert.equal(fail.push, 'error'); assert.equal(fail.out.topicSet, false);
});

test('κατάταξη σημάτων: από το πιο πιθανό Χ, ό,τι χάθηκε πάντα πρώτο, top 3 στο τέλος', () => {
  const st = {
    'I2|A|B|2026-12-06': { signal: 'STRONG', score: 0.29, best: 3.4, kickoff: '2026-12-06T12:00:00Z' },
    'I2|C|D|2026-12-06': { signal: 'FULL', score: 0.33, best: 3.1, kickoff: '2026-12-06T18:00:00Z' },
    'I2|E|F|2026-12-06': { signal: 'NONE', score: null, best: 3.0, kickoff: '2026-12-06T15:00:00Z' },
    'I2|G|H|2026-12-07': { signal: 'STRONG', score: 0.29, best: 3.6, kickoff: '2026-12-07T15:00:00Z' },
  };
  const r = rankState(st);
  assert.deepEqual(r.map((x) => `${x.rank}${x.home}`), ['1C', '2G', '3A']); // ίδιο σκορ → μεγαλύτερη απόδοση πρώτα
  const base = { leagueName: 'Serie B', kickoff: '2026-12-06T15:00:00Z', odds: 3.5, signal: 'STRONG' };
  const ev = [{ ...base, type: 'new', home: 'A', away: 'B', rank: 3, score: 0.29 }, { ...base, type: 'new', home: 'C', away: 'D', rank: 1, score: 0.33 }, { ...base, type: 'lost', prevSignal: 'STRONG', home: 'X', away: 'Y' }];
  const lines = buildMessage(ev, 't', r).message.split('\n');
  assert.match(lines[0], /^⚠️/);
  assert.match(lines[1], /#1 C – D .*πιθανό Χ ~33,0%/);
  assert.match(lines[2], /#3 A – B/);
  assert.equal(lines[3], '🏆 Κατάταξη τώρα: #1 C – D · #2 G – H · #3 A – B');
});

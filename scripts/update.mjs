// Κατεβάζει τα CSV του football-data.co.uk και γράφει το public/data.json.
// Τρέχει αυτόματα στο GitHub Actions (κάθε μέρα) ή χειροκίνητα: `node scripts/update.mjs`.
// Πρώιμο πρόγραμμα/αποδόσεις από ESPN όσο το football-data δεν έχει ανεβάσει ακόμη τους αγώνες.
// Δεν εφευρίσκει τίποτα: αν μια λήψη αποτύχει, κρατάει τα προηγούμενα δεδομένα και τα σημειώνει ως παλιά.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { updateHistory } from './history.mjs';
import { addEspnResults, addEspnFixtures } from './espn.mjs';
import { booksFromRow } from '../public/books.js';
import { addEspnNews } from './news.mjs';
import { addOddsApi } from './oddsapi.mjs';
import { seasonCode, activeSeason, shiftSeason, seasonsBefore, seasonSummary, isNotFound } from './season.mjs';

export { seasonCode };

// drawBase: ποσοστό ισοπαλιών 5 σεζόν (2021/22–2025/26), από scripts/draw-rates.mjs (30/11/2026).
// Είναι μόνο η εφεδρική τιμή: κάθε νέα σεζόν το build() το ξαναϋπολογίζει από τις 5 προηγούμενες (calib).
// Τα πρωταθλήματα που προστέθηκαν επιλέχθηκαν επειδή έχουν πάνω από ~27.5% Χ.
export const LEAGUES = [
  { code: 'SP1', name: 'La Liga', flag: '🇪🇸', drawBase: 0.262 },
  { code: 'I1', name: 'Serie A', flag: '🇮🇹', drawBase: 0.272 },
  { code: 'E0', name: 'Premier League', flag: '🏴', drawBase: 0.239 },
  { code: 'F1', name: 'Ligue 1', flag: '🇫🇷', drawBase: 0.246 },
  { code: 'G1', name: 'Super League 1', flag: '🇬🇷', drawBase: 0.263 },
  { code: 'I2', name: 'Serie B', flag: '🇮🇹', drawBase: 0.320 },
  { code: 'SP2', name: 'La Liga 2', flag: '🇪🇸', drawBase: 0.292 },
  { code: 'SC1', name: 'Σκωτία Championship', flag: '🏴', drawBase: 0.291 },
  { code: 'F2', name: 'Ligue 2', flag: '🇫🇷', drawBase: 0.276 },
];

const BASE = process.env.FD_BASE || 'https://www.football-data.co.uk';

export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); if (row.some((x) => x.trim() !== '')) rows.push(row); }
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim().replace(/^﻿/, ''));
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

const num = (v) => { const n = parseFloat(v); return isFinite(n) && n > 1 ? n : null; };
const int = (v) => (v === '' || v == null || !/^\d+$/.test(v) ? null : parseInt(v, 10));

/** Ώρα του football-data.co.uk = ώρα Ηνωμένου Βασιλείου. Μετατροπή σε ISO UTC. */
export function ukToIso(dateStr, timeStr) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(dateStr || '');
  if (!m) return null;
  let [, dd, mm, yy] = m;
  let year = parseInt(yy, 10); if (year < 100) year += 2000;
  const t = /^(\d{1,2}):(\d{2})$/.exec(timeStr || '');
  const hh = t ? +t[1] : 12, mi = t ? +t[2] : 0;
  const guess = Date.UTC(year, +mm - 1, +dd, hh, mi);
  const off = londonOffsetMin(new Date(guess));
  return { iso: new Date(guess - off * 60000).toISOString(), hasTime: !!t };
}

function londonOffsetMin(d) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d);
  const g = (t) => +parts.find((p) => p.type === t).value;
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'));
  return Math.round((asUtc - d.getTime()) / 60000);
}

/** Διαλέγει αποδόσεις: μέσος όρος αγοράς, αλλιώς Bet365, αλλιώς Pinnacle. */
export function pickOdds(r) {
  const sets = [
    ['Μέσος όρος αγοράς', 'AvgH', 'AvgD', 'AvgA', 'Avg>2.5', 'Avg<2.5'],
    ['Bet365', 'B365H', 'B365D', 'B365A', 'B365>2.5', 'B365<2.5'],
    ['Pinnacle', 'PSH', 'PSD', 'PSA', 'P>2.5', 'P<2.5'],
  ];
  let x = null, ou = null;
  for (const [src, h, d, a] of sets) {
    if (num(r[h]) && num(r[d]) && num(r[a])) { x = { h: num(r[h]), d: num(r[d]), a: num(r[a]), src }; break; }
  }
  for (const [src, , , , o, u] of sets) {
    if (num(r[o]) && num(r[u])) { ou = { over: num(r[o]), under: num(r[u]), src }; break; }
  }
  return {
    h: x?.h ?? null, d: x?.d ?? null, a: x?.a ?? null,
    over: ou?.over ?? null, under: ou?.under ?? null,
    src1x2: x?.src ?? null, srcOU: ou?.src ?? null,
    // Καλύτερη απόδοση Χ ανάμεσα στις εταιρείες
    dMax: num(r.MaxD) ?? num(r.BbMxD) ?? null,
    // Απόδοση Χ ανά εταιρεία, για τη σύγκριση στοιχηματικών
    books: booksFromRow(r),
    // «Σοβαρή» αγορά για τον δείκτη «ανταλλακτήριο vs υπόλοιπες»: Betfair Exchange, αλλιώς Pinnacle
    sharp: sharpTriple(r),
  };
}

function sharpTriple(r) {
  for (const [p, src] of [['BFE', 'Betfair Exchange'], ['PS', 'Pinnacle']]) {
    const h = num(r[p + 'H']), d = num(r[p + 'D']), a = num(r[p + 'A']);
    if (h && d && a) return { h, d, a, src };
  }
  return null;
}

/**
 * Κίνηση απόδοσης: κρατάει για κάθε αγώνα τις ΠΡΩΤΕΣ αποδόσεις που είδαμε, ανά πηγή (odds.openBy[πηγή]),
 * ώστε να φαίνεται αν το Χ «έπεσε» μέσα στην εβδομάδα. Ανά πηγή, γιατί ο μέσος όρος αγοράς και η DraftKings
 * δεν συγκρίνονται μεταξύ τους. Για την DraftKings (ESPN) υπάρχει και η δική της απόδοση ανοίγματος (odds.dkOpen).
 */
export function carryOpen(data, previous, now = new Date()) {
  let kept = 0, fresh = 0;
  for (const L of data?.leagues || []) {
    const prevL = previous?.leagues?.find((x) => x.code === L.code);
    const prevBy = new Map((prevL?.fixtures || []).map((f) => [`${f.home}|${f.away}|${String(f.kickoff).slice(0, 10)}`, f]));
    for (const f of L.fixtures || []) {
      const o = f.odds;
      if (!o) continue;
      const p = prevBy.get(`${f.home}|${f.away}|${String(f.kickoff).slice(0, 10)}`);
      const openBy = { ...(p?.odds?.openBy || {}) };
      const add = (src, x, at) => { if (src && x?.h > 1 && x?.d > 1 && x?.a > 1 && !openBy[src]) { openBy[src] = { h: x.h, d: x.d, a: x.a, at }; fresh++; } };
      if (o.dkOpen) add(o.src1x2, o.dkOpen, null); // άνοιγμα DraftKings (χωρίς ώρα)
      add(o.src1x2, o, now.toISOString());
      // Και οι άλλες πηγές που είχε ο αγώνας παλιότερα μένουν (π.χ. DraftKings πριν έρθει ο μέσος όρος του football-data)
      if (p?.odds?.src1x2 && p.odds.src1x2 !== o.src1x2) add(p.odds.src1x2, p.odds, p.odds.openBy?.[p.odds.src1x2]?.at ?? null);
      if (Object.keys(openBy).length) { o.openBy = openBy; kept++; }
      // Η τελευταία τιμή της παλιάς πηγής, για να φαίνεται η κίνηση και εκεί
      if (p?.odds?.src1x2 && p.odds.src1x2 !== o.src1x2 && p.odds.h > 1) o.lastBy = { ...(p.odds.lastBy || {}), [p.odds.src1x2]: { h: p.odds.h, d: p.odds.d, a: p.odds.a } };
      else if (p?.odds?.lastBy) o.lastBy = p.odds.lastBy;
    }
  }
  return `Κίνηση απόδοσης: ${kept} αγώνες με αποδόσεις ανοίγματος (${fresh} νέες)`;
}

export function toResults(rows) {
  return rows
    .filter((r) => r.HomeTeam && r.AwayTeam && int(r.FTHG) != null && int(r.FTAG) != null)
    .map((r) => {
      const k = ukToIso(r.Date, r.Time);
      return { kickoff: k?.iso ?? null, home: r.HomeTeam, away: r.AwayTeam, hg: int(r.FTHG), ag: int(r.FTAG) };
    });
}

export function toFixtures(rows, code) {
  return rows
    .filter((r) => (r.Div || '').trim() === code && r.HomeTeam && r.AwayTeam)
    .map((r) => {
      const k = ukToIso(r.Date, r.Time);
      return { kickoff: k?.iso ?? null, hasTime: k?.hasTime ?? false, home: r.HomeTeam, away: r.AwayTeam, odds: pickOdds(r) };
    });
}

async function fetchText(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'draw-signals-updater' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} για ${url}`);
  return res.text();
}

/** JSON με headers. Το σφάλμα ΔΕΝ περιέχει το URL, ώστε να μη φαίνεται ποτέ κλειδί API στα δημόσια logs. */
async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'draw-signals-updater' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { json: await res.json(), headers: res.headers };
}

const CALIB_SEASONS = 5;      // πόσες σεζόν μετράνε για το μέσο Χ του πρωταθλήματος
const CALIB_MIN_MATCHES = 300; // κάτω από αυτό κρατάμε το σταθερό drawBase

/**
 * Μία φορά ανά σεζόν και πρωτάθλημα: (α) μέσο Χ των 5 προηγούμενων σεζόν (βαθμονόμηση ορίων),
 * (β) προφίλ Χ κάθε ομάδας την περσινή σεζόν, για τις πρώτες αγωνιστικές.
 * Αν το προηγούμενο data.json τα έχει ήδη για την ίδια σεζόν, δεν ξανακατεβάζει τίποτα.
 */
export async function seasonContext(L, season, prevL, fetcher) {
  const last = shiftSeason(season, -1);
  if (prevL?.calib?.upTo === last && prevL?.prior?.season === last) return { calib: prevL.calib, prior: prevL.prior, fetched: false };
  const seasons = seasonsBefore(season, CALIB_SEASONS);
  let matches = 0, draws = 0, prior = null;
  const got = [];
  for (const s of seasons) {
    try {
      const sum = seasonSummary(toResults(parseCsv(await fetcher(`${BASE}/mmz4281/${s}/${L.code}.csv`))));
      if (!sum.matches) continue;
      matches += sum.matches; draws += sum.draws; got.push(s);
      if (s === last) prior = { season: last, matches: sum.matches, teams: sum.teams };
    } catch {}
  }
  const rate = matches >= CALIB_MIN_MATCHES ? +(draws / matches).toFixed(3) : null;
  // Αποθηκεύεται (και δεν ξαναζητιέται) μόνο αν κατέβηκε η περσινή σεζόν
  const calib = { upTo: prior ? last : null, seasons: got, matches, rate };
  if (!prior && prevL?.prior) prior = prevL.prior; // καλύτερα η παλιά σύνοψη από καμία
  return { calib, prior, fetched: true };
}

export async function build({ now = new Date(), previous = null, fetcher = fetchText, env = process.env } = {}) {
  const season = activeSeason(now, env);
  let fixtureRows = null, fixturesError = null;
  try {
    const txt = await fetcher(`${BASE}/fixtures.csv`);
    fixtureRows = parseCsv(txt);
    const divs = {};
    for (const r of fixtureRows) divs[r.Div] = (divs[r.Div] || 0) + 1;
    if (process.env.DS_DEBUG !== '0') console.log(`fixtures.csv: ${txt.length} bytes, ${fixtureRows.length} γραμμές, στήλες: ${Object.keys(fixtureRows[0] || {}).slice(0, 8).join(',')}, ανά Div: ${JSON.stringify(divs)}, MaxD: ${fixtureRows.filter((r) => num(r.MaxD) || num(r.BbMxD)).length}/${fixtureRows.length}`);
  }
  catch (e) { fixturesError = String(e.message || e); }

  const leagues = [];
  for (const L of LEAGUES) {
    const prev = previous?.leagues?.find((x) => x.code === L.code);
    // Τα προηγούμενα αποτελέσματα ξαναχρησιμοποιούνται μόνο αν είναι της ίδιας σεζόν
    const prevSame = prev && (prev.season ?? previous?.season) === season ? prev : null;
    const out = { ...L, season, results: [], fixtures: [], resultsStatus: 'ok', fixturesStatus: 'ok', errors: [] };
    const ctx = await seasonContext(L, season, prev, fetcher);
    out.calib = ctx.calib;
    if (ctx.calib.rate) out.drawBase = ctx.calib.rate;
    out.prior = ctx.prior ? { ...ctx.prior, base: out.drawBase } : null;
    try {
      out.results = toResults(parseCsv(await fetcher(`${BASE}/mmz4281/${season}/${L.code}.csv`)));
      out.resultsUpdatedAt = now.toISOString();
    } catch (e) {
      if (prevSame?.results?.length) {
        out.errors.push(`Αποτελέσματα: ${e.message || e}`);
        out.resultsStatus = 'stale';
        out.results = prevSame.results;
        out.resultsUpdatedAt = prevSame.resultsUpdatedAt ?? null;
      } else if (isNotFound(e)) {
        // Νέα σεζόν που δεν έχει ανέβει ακόμη: δεν είναι βλάβη, το προφίλ Χ στηρίζεται στην περσινή
        out.resultsStatus = 'waiting';
        out.results = (prevSame?.results ?? []).filter((r) => r.source === 'espn');
      } else {
        out.errors.push(`Αποτελέσματα: ${e.message || e}`);
        out.resultsStatus = 'missing';
      }
    }
    if (fixtureRows) {
      out.fixtures = toFixtures(fixtureRows, L.code);
      out.fixturesUpdatedAt = now.toISOString();
    } else {
      out.errors.push(`Πρόγραμμα/αποδόσεις: ${fixturesError}`);
      out.fixturesStatus = prev?.fixtures?.length ? 'stale' : 'missing';
      out.fixtures = prev?.fixtures ?? [];
      out.fixturesUpdatedAt = prev?.fixturesUpdatedAt ?? null;
    }
    leagues.push(out);
  }
  return { generatedAt: now.toISOString(), season, seasonAuto: !String(env?.DS_SEASON ?? '').trim(), source: 'football-data.co.uk', leagues };
}

// Εκτέλεση από γραμμή εντολών
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/data.json');
  let previous = null;
  try { previous = JSON.parse(await readFile(file, 'utf8')); } catch {}
  const data = await build({ previous });
  const hfile = path.resolve(path.dirname(file), 'history.json');
  let hist = null;
  try { hist = JSON.parse(await readFile(hfile, 'utf8')); } catch {}
  for (const line of await addEspnResults(data, hist, { fetcher: fetchText })) console.log(line);
  for (const line of await addEspnFixtures(data, { fetcher: fetchText })) console.log(line);
  for (const line of await addOddsApi(data, previous, { fetchJson })) console.log(line);
  for (const line of await addEspnNews(data, { fetcher: fetchText })) console.log(line);
  console.log(carryOpen(data, previous));
  await writeFile(file, JSON.stringify(data));
  const newHist = updateHistory(hist, data);
  await writeFile(hfile, JSON.stringify(newHist, null, 1));
  console.log(`Ιστορικό: ${newHist.entries.length} εγγραφές, ${newHist.entries.filter((e) => e.result).length} με αποτέλεσμα`);
  for (const l of data.leagues) {
    console.log(`${l.name}: ${l.results.length} αποτελέσματα (${l.resultsStatus}), ${l.fixtures.length} επόμενοι αγώνες (${l.fixturesStatus})${l.errors.length ? ' | ' + l.errors.join('; ') : ''}`);
  }
  const allMissing = data.leagues.every((l) => l.resultsStatus !== 'ok' && l.fixturesStatus !== 'ok');
  if (allMissing) { console.error('Καμία λήψη δεν πέτυχε.'); process.exit(1); }
}

// Ανάλυση «ποιο κριτήριο σχετίζεται πιο πολύ με το Χ» σε όλους τους αγώνες των τελευταίων 5 σεζόν + της τρέχουσας.
// Γράφει το public/criteria.json. Τρέχει μέσα στην καθημερινή ενημέρωση (το πολύ μία φορά τις 20 ώρες),
// ώστε κάθε νέο αποτέλεσμα να μπαίνει αυτόματα. Χειροκίνητα: `node scripts/criteria.mjs` (FORCE=1 για να αγνοήσει το 20ωρο).
// Αν η λήψη αποτύχει, κρατάει το προηγούμενο αρχείο.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseCsv, LEAGUES, pickOdds, ukToIso } from './update.mjs';
import { activeSeason } from './season.mjs';
import { analyzeAll, samplesFromSeason, newRatings, ratingsSnapshot } from '../public/criteria.js';
import { fetchOtherComps, teamGames } from './othercomps.mjs';

const BASE = process.env.FD_BASE || 'https://www.football-data.co.uk';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'criteria.json');
const OTHER_OUT = path.join(path.dirname(OUT), 'othercomps.json');
const FRESH_HOURS = 20;
export const CRIT_VERSION = 2; // 2 = με τους νέους δείκτες (κίνηση, εταιρείες, κίνητρο, κούραση, ντέρμπι)

const num = (v) => { const n = parseFloat(v); return isFinite(n) && n > 1 ? n : null; };
/** Τριάδα 1Χ2 από στήλες με πρόθεμα (π.χ. 'AvgC' → AvgCH/AvgCD/AvgCA). */
export function triple(r, p) {
  const h = num(r[p + 'H']), d = num(r[p + 'D']), a = num(r[p + 'A']);
  return h && d && a ? { h, d, a } : null;
}
/** Αποδόσεις κλεισίματος (σέντρα): μέσος όρος, αλλιώς Pinnacle, αλλιώς Bet365. */
export const closeOf = (r) => triple(r, 'AvgC') || triple(r, 'PSC') || triple(r, 'B365C');
/** «Σοβαρή» αγορά: ανταλλακτήριο Betfair, αλλιώς Pinnacle (το football-data σταμάτησε την Pinnacle το 2025). */
export const sharpOf = (r) => triple(r, 'BFE') || triple(r, 'PS');

export function seasonsUpTo(now = new Date(), back = 5, env = process.env) {
  const cur = activeSeason(now, env), y = 2000 + parseInt(cur.slice(0, 2), 10);
  const out = [];
  for (let s = y - back; s <= y; s++) out.push(String(s % 100).padStart(2, '0') + String((s + 1) % 100).padStart(2, '0'));
  return out;
}

/** CSV μιας σεζόν → γραμμές με σκορ και αποδόσεις, χρονολογικά. */
export function rowsFromCsv(text) {
  const int = (v) => (/^\d+$/.test(v || '') ? parseInt(v, 10) : null);
  return parseCsv(text)
    .filter((r) => r.HomeTeam && r.AwayTeam && int(r.FTHG) != null && int(r.FTAG) != null)
    .map((r) => ({ kickoff: ukToIso(r.Date, r.Time)?.iso ?? '', home: r.HomeTeam, away: r.AwayTeam, hg: int(r.FTHG), ag: int(r.FTAG), hs: int(r.HS), as: int(r.AS), hst: int(r.HST), ast: int(r.AST), odds: pickOdds(r), closeOdds: closeOf(r), dMaxClose: num(r.MaxCD), sharpOdds: sharpOf(r), psOdds: triple(r, 'PS'), bfeOdds: triple(r, 'BFE') }))
    .sort((a, b) => a.kickoff.localeCompare(b.kickoff));
}

/** Κατεβάζει όλες τις σεζόν όλων των πρωταθλημάτων: { [code]: { [season]: rows } }. */
export async function fetchAllRows(seasons, fetcher, errors = []) {
  const out = {};
  for (const L of LEAGUES) {
    out[L.code] = {};
    for (const s of seasons) {
      try { out[L.code][s] = rowsFromCsv(await fetcher(`${BASE}/mmz4281/${s}/${L.code}.csv`)); }
      catch (e) { errors.push(`${L.code} ${s}: ${e.message || e}`); }
    }
  }
  return out;
}

/** Ημερολογιακά έτη που καλύπτουν τις σεζόν (π.χ. 2122…2627 → 2021…2027). */
export const yearsOf = (seasons) => {
  const a = 2000 + parseInt(seasons[0].slice(0, 2), 10), b = 2000 + parseInt(seasons[seasons.length - 1].slice(2), 10);
  const out = []; for (let y = a; y <= b; y++) out.push(y); return out;
};

export async function buildCriteria({ now = new Date(), fetcher, otherFetcher = fetcher } = {}) {
  const seasons = seasonsUpTo(now);
  // Μία σεζόν πριν, μόνο για να «ζεσταθεί» το Elo (τα δείγματά της δεν μετράνε)
  const warm = seasonsUpTo(now, seasons.length)[0];
  const byLeague = {}, errors = [], ratings = {};
  const warmErr = [];
  const raw = await fetchAllRows([warm, ...seasons], fetcher, warmErr);
  errors.push(...warmErr.filter((e) => !e.includes(` ${warm}:`)));
  // Ευρώπη και κύπελλα (ESPN), για την κούραση. Αν αποτύχει, η κούραση μετράει μόνο αγώνες πρωταθλήματος.
  const known = [...new Set(Object.values(raw).flatMap((x) => Object.values(x).flat()).flatMap((r) => [r.home, r.away]))];
  let other = { matches: [], errors: [] };
  try { other = await fetchOtherComps({ years: yearsOf([warm, ...seasons]), known, fetcher: otherFetcher }); }
  catch (e) { other.errors.push(String(e.message || e)); }
  if (other.errors.length) errors.push(`ESPN Ευρώπη/κύπελλα: ${other.errors.slice(0, 3).join('; ')}${other.errors.length > 3 ? ` (+${other.errors.length - 3})` : ''}`);
  for (const L of LEAGUES) {
    byLeague[L.code] = [];
    const R = newRatings();
    for (const s of [warm, ...seasons]) {
      const rows = raw[L.code][s];
      if (!rows) continue;
      const games = teamGames(rows, other.matches);
      const smp = samplesFromSeason(rows, { season: s, ratings: R, code: L.code, games });
      if (s !== warm) byLeague[L.code].push(...smp);
    }
    if (R.seasons) ratings[L.code] = ratingsSnapshot(R);
  }
  const all = Object.values(byLeague).flat();
  if (!all.length) throw new Error('Καμία σεζόν δεν κατέβηκε: ' + errors.slice(0, 3).join('; '));
  const leagues = { ALL: { name: 'Όλα', flag: '', ...analyzeAll(all, { seasons: true }) } };
  for (const L of LEAGUES) if (byLeague[L.code].length) leagues[L.code] = { name: L.name, flag: L.flag, ...analyzeAll(byLeague[L.code], { seasons: true }) };
  // Για το app: αγώνες σε Ευρώπη/κύπελλα από 3 εβδομάδες πριν και μετά (για «έπαιξε Πέμπτη» και «παίζει Τετάρτη»)
  const from = new Date(+now - 21 * 864e5).toISOString(), to = new Date(+now + 60 * 864e5).toISOString();
  const recent = other.matches.filter((m) => m.d >= from && m.d <= to);
  return { generatedAt: now.toISOString(), version: CRIT_VERSION, seasons, source: 'football-data.co.uk', errors, leagues, ratings, other: { updatedAt: now.toISOString(), matches: recent, total: other.matches.length } };
}

async function main() {
  let prev = null;
  try { prev = JSON.parse(await readFile(OUT, 'utf8')); } catch {}
  // Παλιά μορφή (χωρίς τους νέους δείκτες): ξαναϋπολογίζεται αμέσως
  if (!process.env.FORCE && prev?.version === CRIT_VERSION && prev?.generatedAt && Date.now() - Date.parse(prev.generatedAt) < FRESH_HOURS * 3600e3) {
    console.log(`criteria.json είναι φρέσκο (${prev.generatedAt}), παραλείπεται.`);
    return;
  }
  const fetcher = async (url) => {
    const r = await fetch(url, { headers: { 'User-Agent': 'draw-signals-updater' }, signal: AbortSignal.timeout(45000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.text();
  };
  let out;
  try { out = await buildCriteria({ fetcher }); }
  catch (e) { console.log(`Η ανάλυση κριτηρίων απέτυχε, κρατιέται η προηγούμενη: ${e.message || e}`); return; }
  const { other, ...crit } = out;
  await writeFile(OUT, JSON.stringify(crit));
  await writeFile(OTHER_OUT, JSON.stringify(other));
  console.log(`Ευρώπη/κύπελλα: ${other.total} αγώνες ομάδων μας σε 5+ σεζόν, ${other.matches.length} κοντά σε σήμερα → othercomps.json`);
  const A = out.leagues.ALL;
  console.log(`Κριτήρια: ${A.n} αγώνες, Χ ${(A.base * 100).toFixed(1)}%, σεζόν ${out.seasons.join(',')}${out.errors.length ? `, αποτυχίες: ${out.errors.join('; ')}` : ''}`);
  for (const c of A.crit) console.log(`  ${c.key.padEnd(6)} n=${c.n} διαφορά καλύτερο−χειρότερο ${(c.lift * 100).toFixed(1)} μον. | πάνω από αγορά στο καλύτερο ${c.edge == null ? '-' : (c.edge * 100).toFixed(1)} | ${c.buckets.map((b) => `${(b.rate * 100).toFixed(1)}%`).join(' / ')}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();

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

const BASE = process.env.FD_BASE || 'https://www.football-data.co.uk';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'criteria.json');
const FRESH_HOURS = 20;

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
    .map((r) => ({ kickoff: ukToIso(r.Date, r.Time)?.iso ?? '', home: r.HomeTeam, away: r.AwayTeam, hg: int(r.FTHG), ag: int(r.FTAG), hs: int(r.HS), as: int(r.AS), hst: int(r.HST), ast: int(r.AST), odds: pickOdds(r) }))
    .sort((a, b) => a.kickoff.localeCompare(b.kickoff));
}

export async function buildCriteria({ now = new Date(), fetcher } = {}) {
  const seasons = seasonsUpTo(now);
  // Μία σεζόν πριν, μόνο για να «ζεσταθεί» το Elo (τα δείγματά της δεν μετράνε)
  const warm = seasonsUpTo(now, seasons.length)[0];
  const byLeague = {}, errors = [], ratings = {};
  for (const L of LEAGUES) {
    byLeague[L.code] = [];
    const R = newRatings();
    for (const s of [warm, ...seasons]) {
      let rows;
      try { rows = rowsFromCsv(await fetcher(`${BASE}/mmz4281/${s}/${L.code}.csv`)); }
      catch (e) { if (s !== warm) errors.push(`${L.code} ${s}: ${e.message || e}`); continue; }
      const smp = samplesFromSeason(rows, { season: s, ratings: R });
      if (s !== warm) byLeague[L.code].push(...smp);
    }
    if (R.seasons) ratings[L.code] = ratingsSnapshot(R);
  }
  const all = Object.values(byLeague).flat();
  if (!all.length) throw new Error('Καμία σεζόν δεν κατέβηκε: ' + errors.slice(0, 3).join('; '));
  const leagues = { ALL: { name: 'Όλα', flag: '', ...analyzeAll(all, { seasons: true }) } };
  for (const L of LEAGUES) if (byLeague[L.code].length) leagues[L.code] = { name: L.name, flag: L.flag, ...analyzeAll(byLeague[L.code], { seasons: true }) };
  return { generatedAt: now.toISOString(), seasons, source: 'football-data.co.uk', errors, leagues, ratings };
}

async function main() {
  let prev = null;
  try { prev = JSON.parse(await readFile(OUT, 'utf8')); } catch {}
  // Χωρίς «ratings» = παλιά μορφή (πριν το Elo/xG): ξαναϋπολογίζεται αμέσως
  if (!process.env.FORCE && prev?.ratings && prev?.generatedAt && Date.now() - Date.parse(prev.generatedAt) < FRESH_HOURS * 3600e3) {
    console.log(`criteria.json είναι φρέσκο (${prev.generatedAt}), παραλείπεται.`);
    return;
  }
  const fetcher = async (url) => {
    const r = await fetch(url, { headers: { 'User-Agent': 'draw-signals-updater' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.text();
  };
  let out;
  try { out = await buildCriteria({ fetcher }); }
  catch (e) { console.log(`Η ανάλυση κριτηρίων απέτυχε, κρατιέται η προηγούμενη: ${e.message || e}`); return; }
  await writeFile(OUT, JSON.stringify(out));
  const A = out.leagues.ALL;
  console.log(`Κριτήρια: ${A.n} αγώνες, Χ ${(A.base * 100).toFixed(1)}%, σεζόν ${out.seasons.join(',')}${out.errors.length ? `, αποτυχίες: ${out.errors.join('; ')}` : ''}`);
  for (const c of A.crit) console.log(`  ${c.key.padEnd(6)} n=${c.n} διαφορά καλύτερο−χειρότερο ${(c.lift * 100).toFixed(1)} μον. | πάνω από αγορά στο καλύτερο ${c.edge == null ? '-' : (c.edge * 100).toFixed(1)} | ${c.buckets.map((b) => `${(b.rate * 100).toFixed(1)}%`).join(' / ')}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();

// Τρέχει μετά το update.mjs στο GitHub Actions: `node scripts/track.mjs`
// 1. public/closing.json: αποδόσεις κλεισίματος (για το CLV).
// 2. public/paper.json: το «χάρτινο» ημερολόγιο (κλείδωμα της σειράς κάθε Παρασκευή, μετά σκορ + κλείσιμο).
// Αν κάτι αποτύχει, τα προηγούμενα αρχεία μένουν όπως ήταν.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { LEAGUES, parseCsv, ukToIso } from './update.mjs';
import { activeSeason, shiftSeason, isNotFound } from './season.mjs';
import { updateClosing } from './closing.mjs';
import { updatePaper } from '../public/paper.js';

const BASE = process.env.FD_BASE || 'https://www.football-data.co.uk';
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const readJson = async (f) => { try { return JSON.parse(await readFile(path.join(dir, f), 'utf8')); } catch { return null; } };

/**
 * Γραμμές αποτελεσμάτων της σεζόν, με kickoff σε ISO.
 * Αν το αρχείο της νέας σεζόν δεν έχει ανέβει ακόμη (αρχές καλοκαιριού), διαβάζει την προηγούμενη,
 * ώστε να κλείσουν σωστά οι τελευταίοι αγώνες της.
 */
export async function fetchResultRows(fetcher, now = new Date(), env = process.env) {
  const out = {}, errors = [];
  const season = activeSeason(now, env);
  for (const L of LEAGUES) {
    let lastErr = null;
    for (const s of [season, shiftSeason(season, -1)]) {
      try {
        const rows = parseCsv(await fetcher(`${BASE}/mmz4281/${s}/${L.code}.csv`));
        out[L.code] = rows.map((r) => ({ ...r, kickoff: ukToIso(r.Date, r.Time)?.iso ?? null }));
        lastErr = null;
        break;
      } catch (e) { lastErr = e; if (!isNotFound(e)) break; }
    }
    if (lastErr) errors.push(`${L.code}: ${lastErr.message || lastErr}`);
  }
  return { rows: out, errors };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const now = process.env.DS_NOW ? new Date(process.env.DS_NOW) : new Date();
  const data = await readJson('data.json');
  if (!data) { console.error('Δεν βρέθηκε data.json'); process.exit(1); }
  const fetcher = async (url) => {
    const res = await fetch(url, { headers: { 'User-Agent': 'draw-signals-updater' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  };
  const { rows, errors } = await fetchResultRows(fetcher, now);
  if (errors.length) console.log(`Αποτελέσματα που δεν κατέβηκαν: ${errors.join('; ')}`);
  for (const [code, rs] of Object.entries(rows)) {
    const withClose = rs.filter((r) => r.AvgCD || r.PSCD || r.B365CD).length;
    console.log(`${code}: ${rs.length} αγώνες, ${withClose} με απόδοση κλεισίματος`);
  }
  const { closing, snaps, finals } = updateClosing(await readJson('closing.json'), data, rows, now);
  await writeFile(path.join(dir, 'closing.json'), JSON.stringify(closing));
  console.log(`closing.json: ${Object.keys(closing.entries).length} αγώνες (${snaps} στιγμιότυπα, ${finals} νέες τελικές)`);

  const criteria = await readJson('criteria.json');
  const { paper, frozen } = updatePaper(await readJson('paper.json'), data, criteria?.leagues?.ALL?.crit, closing, now);
  await writeFile(path.join(dir, 'paper.json'), JSON.stringify(paper, null, 1));
  if (frozen) console.log(`Χάρτινο ημερολόγιο: κλείδωσε το Σ/Κ ${frozen.from}–${frozen.to} με ${frozen.picks.length} σήματα: ${frozen.picks.slice(0, 5).map((p) => `${p.home}-${p.away} @${p.odds}`).join(', ')} · παρ' ολίγον: ${frozen.near.length}`);
  console.log(`Χάρτινο ημερολόγιο: ${paper.weeks.length} Σαββατοκύριακα`);
}

// Έρευνα: ποσοστό ισοπαλιών ανά πρωτάθλημα του football-data.co.uk στις τελευταίες σεζόν.
// Τρέχει στο GitHub Actions (workflow «Έρευνα ισοπαλιών») και γράφει το public/draw-rates.json.
import { writeFile } from 'node:fs/promises';
import { parseCsv } from './update.mjs';
import { activeSeason } from './season.mjs';

const CODES = { E0: 'Premier League', E1: 'Championship', E2: 'League One', E3: 'League Two', EC: 'National League', SC0: 'Σκωτία Premiership', SC1: 'Σκωτία Championship',
  D1: 'Bundesliga', D2: '2. Bundesliga', I1: 'Serie A', I2: 'Serie B', SP1: 'La Liga', SP2: 'La Liga 2', F1: 'Ligue 1', F2: 'Ligue 2',
  N1: 'Eredivisie', B1: 'Βέλγιο Pro League', P1: 'Πορτογαλία Liga', T1: 'Τουρκία Super Lig', G1: 'Super League 1' };
const now = new Date();
const cur = activeSeason(now);
const start = 2000 + parseInt(cur.slice(0, 2), 10);
const seasons = [];
for (let y = start - 5; y < start; y++) seasons.push(String(y % 100).padStart(2, '0') + String((y + 1) % 100).padStart(2, '0'));
const out = [];
for (const [code, name] of Object.entries(CODES)) {
  let m = 0, d = 0, u = 0, gU = 0; const per = {};
  for (const s of seasons) {
    try {
      const res = await fetch(`https://www.football-data.co.uk/mmz4281/${s}/${code}.csv`);
      if (!res.ok) throw new Error(res.status);
      const rows = parseCsv(await res.text()).filter((r) => /^\d+$/.test(r.FTHG) && /^\d+$/.test(r.FTAG));
      const dd = rows.filter((r) => r.FTHG === r.FTAG).length;
      const uu = rows.filter((r) => +r.FTHG + +r.FTAG < 3).length;
      per[s] = rows.length ? +(dd / rows.length).toFixed(3) : null;
      m += rows.length; d += dd; u += uu;
    } catch (e) { per[s] = null; }
  }
  out.push({ code, name, matches: m, drawRate: m ? +(d / m).toFixed(4) : null, under25: m ? +(u / m).toFixed(4) : null, perSeason: per });
}
out.sort((a, b) => (b.drawRate ?? 0) - (a.drawRate ?? 0));
for (const r of out) console.log(`${r.code.padEnd(4)} ${r.name.padEnd(22)} Χ ${(r.drawRate * 100).toFixed(1)}%  U2.5 ${(r.under25 * 100).toFixed(1)}%  n=${r.matches}  ${JSON.stringify(r.perSeason)}`);
await writeFile(new URL('../public/draw-rates.json', import.meta.url), JSON.stringify({ generatedAt: now.toISOString(), seasons, leagues: out }, null, 1));

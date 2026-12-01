// Backtest: φέρνουν πιο συχνά Χ οι αγώνες όπου μία ή και οι δύο ομάδες «δεν παίζουν για τίποτα»;
// 5 σεζόν, πληροφορία μόνο πριν από κάθε αγώνα. Συγκρίνει με την πιθανότητα της αγοράς (no-vig) στους ίδιους αγώνες.
import { parseCsv, seasonCode, ukToIso } from './update.mjs';
import { ZONES, matchStakes } from '../public/motivation.js';

const start = 2000 + parseInt(seasonCode(new Date()).slice(0, 2), 10);
const seasons = []; for (let y = start - 5; y < start; y++) seasons.push(String(y % 100).padStart(2, '0') + String((y + 1) % 100).padStart(2, '0'));
const num = (v) => { const n = parseFloat(v); return n > 1 ? n : null; };
const B = () => ({ n: 0, x: 0, px: 0, profit: 0 });
const tot = { both: B(), one: B(), none: B(), lateNone: B() };
const per = {};
for (const code of Object.keys(ZONES)) {
  per[code] = { both: B(), one: B(), none: B() };
  for (const s of seasons) {
    let rows;
    try { const r = await fetch(`https://www.football-data.co.uk/mmz4281/${s}/${code}.csv`); if (!r.ok) throw 0; rows = parseCsv(await r.text()); } catch { console.log('λείπει', code, s); continue; }
    const res = rows.filter((r) => /^\d+$/.test(r.FTHG) && /^\d+$/.test(r.FTAG)).map((r) => ({ kickoff: ukToIso(r.Date, r.Time)?.iso, home: r.HomeTeam, away: r.AwayTeam, hg: +r.FTHG, ag: +r.FTAG, r }))
      .sort((a, b) => String(a.kickoff).localeCompare(String(b.kickoff)));
    const seen = [];
    for (const m of res) {
      const st = matchStakes(code, seen, m.home, m.away);
      const o1 = num(m.r.AvgH) ?? num(m.r.B365H), ox = num(m.r.AvgD) ?? num(m.r.B365D), o2 = num(m.r.AvgA) ?? num(m.r.B365A);
      if (o1 && ox && o2 && st.home && st.away) {
        const late = Math.min(st.home.remaining, st.away.remaining) <= 6;
        const k = st.both ? 'both' : st.one ? 'one' : 'none';
        const add = (b) => { b.n++; const d = m.hg === m.ag; if (d) b.x++; b.px += (1 / ox) / (1 / o1 + 1 / ox + 1 / o2); b.profit += d ? ox - 1 : -1; };
        add(tot[k]); add(per[code][k]); if (k === 'none' && late) add(tot.lateNone);
      }
      seen.push(m);
    }
  }
}
const fmt = (b) => b.n ? `${b.n} αγώνες, Χ ${(100 * b.x / b.n).toFixed(1)}%, αγορά περίμενε ${(100 * b.px / b.n).toFixed(1)}%, ROI στη μέση απόδοση ${(100 * b.profit / b.n).toFixed(1)}%` : '—';
console.log('ΣΥΝΟΛΟ');
for (const k of Object.keys(tot)) console.log(`  ${k}: ${fmt(tot[k])}`);
for (const [c, v] of Object.entries(per)) console.log(`${c}: both ${fmt(v.both)} | one ${fmt(v.one)}`);

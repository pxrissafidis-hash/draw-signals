// Έρευνα (μόνο ανάγνωση): πραγματικό Χ vs τιμή αγοράς (no-vig) ανά λίγκα και σεζόν.
import { writeFile } from 'node:fs/promises';
import { parseCsv } from '../scripts/update.mjs';

const LEAGUES = { SP1: 'La Liga', SP2: 'La Liga 2', I1: 'Serie A', I2: 'Serie B', E0: 'Premier League', F1: 'Ligue 1', F2: 'Ligue 2', G1: 'Super League 1', SC1: 'Σκωτία Championship' };
const SEASONS = []; for (let y = 2012; y <= 2026; y++) SEASONS.push(String(y % 100).padStart(2, '0') + String((y + 1) % 100).padStart(2, '0'));
const num = (v) => { const n = parseFloat(v); return isFinite(n) && n > 1 ? n : null; };
const pick = (r, cols) => { for (const c of cols) { const v = cols && num(r[c]); if (v) return v; } return null; };
const trip = (r, pre) => { const h = num(r[pre + 'H']), d = num(r[pre + 'D']), a = num(r[pre + 'A']); return h && d && a ? [h, d, a] : null; };

function rowInfo(r) {
  if (!/^\d+$/.test(r.FTHG) || !/^\d+$/.test(r.FTAG)) return null;
  const o = trip(r, 'Avg') || trip(r, 'BbAv') || trip(r, 'B365'); if (!o) return null;
  const inv = o.map((x) => 1 / x), s = inv[0] + inv[1] + inv[2];
  const [p1, px, p2] = inv.map((x) => x / s);
  const dMax = pick(r, ['MaxD', 'BbMxD']) ;
  const uo = (num(r['Avg<2.5']) && num(r['Avg>2.5'])) ? [num(r['Avg<2.5']), num(r['Avg>2.5'])] : (num(r['BbAv<2.5']) && num(r['BbAv>2.5'])) ? [num(r['BbAv<2.5']), num(r['BbAv>2.5'])] : null;
  const under = uo ? (1 / uo[0]) / (1 / uo[0] + 1 / uo[1]) : null;
  const pc = trip(r, 'PSC'); let pxc = null; if (pc) { const i = pc.map((x) => 1 / x), t = i[0] + i[1] + i[2]; pxc = i[1] / t; }
  return { x: r.FTHG === r.FTAG ? 1 : 0, p1, px, p2, d: o[1], dMax: dMax && dMax >= o[1] ? dMax : o[1], under, pxc };
}
const balanced = (m) => Math.abs(m.p1 - m.p2) <= 0.25 && m.px >= 0.25 && m.under != null && m.under >= 0.52;

function agg(ms) {
  const n = ms.length; if (!n) return null;
  let x = 0, p = 0, v = 0, rA = 0, rM = 0;
  for (const m of ms) { x += m.x; p += m.px; v += m.px * (1 - m.px); rA += m.x ? m.d - 1 : -1; rM += m.x ? m.dMax - 1 : -1; }
  return { n, xr: x / n, imp: p / n, diff: (x - p) / n, se: Math.sqrt(v) / n, roiAvg: rA / n, roiMax: rM / n };
}
const pct = (v, d = 1) => (v * 100).toFixed(d);
const out = {}; const lines = [];
for (const [code, name] of Object.entries(LEAGUES)) {
  const per = {}; const all = []; 
  for (const s of SEASONS) {
    try {
      const res = await fetch(`https://www.football-data.co.uk/mmz4281/${s}/${code}.csv`); if (!res.ok) continue;
      const ms = parseCsv(await res.text()).map(rowInfo).filter(Boolean); if (!ms.length) continue;
      per[s] = ms; all.push(...ms.map((m) => ({ ...m, s })));
    } catch {}
  }
  if (!all.length) { console.log('NO DATA', code); continue; }
  const rec = { name, seasons: {} };
  for (const [s, ms] of Object.entries(per)) rec.seasons[s] = { all: agg(ms), bal: agg(ms.filter(balanced)) };
  rec.all = agg(all); rec.bal = agg(all.filter(balanced));
  const early = all.filter((m) => m.s < '1920'), late = all.filter((m) => m.s >= '1920');
  rec.balEarly = agg(early.filter(balanced)); rec.balLate = agg(late.filter(balanced));
  rec.allEarly = agg(early); rec.allLate = agg(late);
  const withC = all.filter((m) => m.pxc != null && balanced(m));
  rec.balClose = withC.length ? { n: withC.length, xr: withC.reduce((a, m) => a + m.x, 0) / withC.length, impClose: withC.reduce((a, m) => a + m.pxc, 0) / withC.length } : null;
  // ετερογένεια ανά σεζόν (balanced)
  const bs = Object.values(rec.seasons).map((z) => z.bal).filter((z) => z && z.n >= 20);
  const Q = !rec.bal ? 0 : bs.reduce((a, z) => a + ((z.diff - rec.bal.diff) / z.se) ** 2, 0);
  rec.balPosSeasons = bs.filter((z) => z.diff > 0).length; rec.balSeasonsN = bs.length; rec.Q = Q;
  out[code] = rec;
  const A = rec.all, B = rec.bal;
  lines.push(`\n## ${name} (${code})  seasons ${Object.keys(per).join(',')}`);
  lines.push(`ALL  n=${A.n} X ${pct(A.xr)}% vs imp ${pct(A.imp)}% diff ${pct(A.diff, 2)}pp ±${pct(1.96 * A.se, 2)}  ROIavg ${pct(A.roiAvg)}% ROImax ${pct(A.roiMax)}%`);
  lines.push(`BAL  n=${B.n} X ${pct(B.xr)}% vs imp ${pct(B.imp)}% diff ${pct(B.diff, 2)}pp ±${pct(1.96 * B.se, 2)}  ROIavg ${pct(B.roiAvg)}% ROImax ${pct(B.roiMax)}%  posSeasons ${rec.balPosSeasons}/${rec.balSeasonsN} Q=${Q.toFixed(1)} (df ${bs.length - 1})`);
  for (const [lab, z] of [['ALL 12-19', rec.allEarly], ['ALL 19-27', rec.allLate], ['BAL 12-19', rec.balEarly], ['BAL 19-27', rec.balLate]]) if (z) lines.push(`${lab} n=${z.n} X ${pct(z.xr)} imp ${pct(z.imp)} diff ${pct(z.diff, 2)} ±${pct(1.96 * z.se, 2)} ROIavg ${pct(z.roiAvg)} ROImax ${pct(z.roiMax)}`);
  if (rec.balClose) lines.push(`BAL w/ Pinnacle close n=${rec.balClose.n} X ${pct(rec.balClose.xr)} vs close imp ${pct(rec.balClose.impClose)}`);
  for (const [s, z] of Object.entries(rec.seasons)) lines.push(`  ${s} all n=${z.all.n} X ${pct(z.all.xr)} imp ${pct(z.all.imp)} d ${pct(z.all.diff, 1)} | bal ${z.bal ? `n=${z.bal.n} X ${pct(z.bal.xr)} imp ${pct(z.bal.imp)} d ${pct(z.bal.diff, 1)} ROI ${pct(z.bal.roiAvg)}` : '-'}`);
}
console.log(lines.join('\n'));
await writeFile('league-x.json', JSON.stringify(out, null, 1));

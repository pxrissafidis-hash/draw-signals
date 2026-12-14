// Έρευνα (μόνο ανάγνωση): «φθηνό Χ» σε ΟΛΕΣ τις λίγκες του football-data.co.uk.
// Πραγματικό Χ vs τιμή αγοράς (no-vig) σε «ισόπαλα» ματς, 2012/13+, με διόρθωση για πολλές δοκιμές.
import { writeFile } from 'node:fs/promises';
import { parseCsv } from '../scripts/update.mjs';

const MAIN = { E0: 'Premier League', E1: 'Championship', E2: 'League One', E3: 'League Two', EC: 'National League',
  SC0: 'Scotland Prem', SC1: 'Scotland Champ', SC2: 'Scotland L1', SC3: 'Scotland L2', D1: 'Bundesliga', D2: '2. Bundesliga',
  I1: 'Serie A', I2: 'Serie B', SP1: 'La Liga', SP2: 'La Liga 2', F1: 'Ligue 1', F2: 'Ligue 2', N1: 'Eredivisie',
  B1: 'Jupiler (BEL)', P1: 'Primeira (POR)', T1: 'Süper Lig (TUR)', G1: 'Super League 1 (GRE)' };
const EXTRA = { ARG: 'Argentina', AUT: 'Austria', BRA: 'Brazil', CHN: 'China', DNK: 'Denmark', FIN: 'Finland', IRL: 'Ireland',
  JPN: 'Japan', MEX: 'Mexico', NOR: 'Norway', POL: 'Poland', ROU: 'Romania', RUS: 'Russia', SWE: 'Sweden', SWZ: 'Switzerland', USA: 'USA' };
const SEASONS = []; for (let y = 2012; y <= 2026; y++) SEASONS.push(String(y % 100).padStart(2, '0') + String((y + 1) % 100).padStart(2, '0'));
const num = (v) => { const n = parseFloat(v); return isFinite(n) && n > 1 ? n : null; };
const trip = (r, pre) => { const h = num(r[pre + 'H']), d = num(r[pre + 'D']), a = num(r[pre + 'A']); return h && d && a ? [h, d, a] : null; };
const nov = (o) => { const i = o.map((x) => 1 / x), s = i[0] + i[1] + i[2]; return i.map((x) => x / s); };
function year(d) { const m = /(\d+)\/(\d+)\/(\d+)/.exec(d || ''); if (!m) return null; let y = +m[3]; if (y < 100) y += 2000; return y + (+m[2] - 1) / 12; }

function mk(hg, ag, o, dMax, under, pc, season, t) {
  if (!/^\d+$/.test(hg) || !/^\d+$/.test(ag) || !o) return null;
  const [p1, px, p2] = nov(o);
  return { x: hg === ag ? 1 : 0, p1, px, p2, d: o[1], dMax: dMax && dMax >= o[1] ? dMax : o[1], under, pxc: pc ? nov(pc)[1] : null, s: season, late: t != null && t >= 2019.5 };
}
function mainRow(r, s) {
  const o = trip(r, 'Avg') || trip(r, 'BbAv') || trip(r, 'B365');
  const dMax = num(r.MaxD) || num(r.BbMxD);
  const u = num(r['Avg<2.5']) || num(r['BbAv<2.5']), ov = num(r['Avg>2.5']) || num(r['BbAv>2.5']);
  const under = u && ov ? (1 / u) / (1 / u + 1 / ov) : null;
  return mk(r.FTHG, r.FTAG, o, dMax, under, trip(r, 'PSC'), s, s >= '1920' ? 2020 : 2018);
}
function extraRow(r) {
  if (!r.Season || (year(r.Date) ?? 0) < 2012.5) return null;
  const o = trip(r, 'AvgC') || trip(r, 'PSC') || trip(r, 'B365C');
  return mk(r.HG, r.AG, o, num(r.MaxCD), null, trip(r, 'PSC'), r.Season, year(r.Date));
}
const balU = (m) => Math.abs(m.p1 - m.p2) <= 0.25 && m.px >= 0.25 && m.under != null && m.under >= 0.52;
const bal = (m) => Math.abs(m.p1 - m.p2) <= 0.25 && m.px >= 0.25;

function agg(ms) {
  const n = ms.length; if (!n) return null;
  let x = 0, p = 0, v = 0, rA = 0, rM = 0, pc = 0, nc = 0, xc = 0;
  for (const m of ms) { x += m.x; p += m.px; v += m.px * (1 - m.px); rA += m.x ? m.d - 1 : -1; rM += m.x ? m.dMax - 1 : -1; if (m.pxc) { pc += m.pxc; nc++; xc += m.x; } }
  const se = Math.sqrt(v) / n, diff = (x - p) / n;
  return { n, xr: x / n, imp: p / n, diff, se, z: diff / se, roiAvg: rA / n, roiMax: rM / n, closeN: nc, closeDiff: nc ? (xc - pc) / nc : null };
}
function study(all, f) {
  const sel = all.filter(f); const tot = agg(sel); if (!tot) return null;
  const bySeason = {}; for (const m of sel) (bySeason[m.s] ||= []).push(m);
  const ss = Object.entries(bySeason).map(([s, ms]) => ({ s, ...agg(ms) })).filter((z) => z.n >= 15);
  return { ...tot, early: agg(sel.filter((m) => !m.late)), late: agg(sel.filter((m) => m.late)), pos: ss.filter((z) => z.diff > 0).length, seasonsN: ss.length,
    seasons: ss.map((z) => `${z.s}:${z.n}/${(z.diff * 100).toFixed(1)}`).join(' ') };
}

const res = [];
async function get(url) { try { const r = await fetch(url); return r.ok ? await r.text() : null; } catch { return null; } }
for (const [code, name] of Object.entries(MAIN)) {
  const all = [];
  await Promise.all(SEASONS.map(async (s) => { const t = await get(`https://www.football-data.co.uk/mmz4281/${s}/${code}.csv`); if (t) all.push(...parseCsv(t).map((r) => mainRow(r, s)).filter(Boolean)); }));
  res.push({ code, name, type: 'main', n: all.length, all: agg(all), bal: study(all, bal), balU: study(all, balU) });
}
for (const [code, name] of Object.entries(EXTRA)) {
  const t = await get(`https://www.football-data.co.uk/new/${code}.csv`);
  const all = t ? parseCsv(t).map(extraRow).filter(Boolean) : [];
  res.push({ code, name, type: 'extra', n: all.length, all: agg(all), bal: study(all, bal), balU: null });
}
const K = res.filter((r) => r.bal).length;
const pct = (v, d = 1) => v == null ? '-' : (v * 100).toFixed(d);
const zCrit = 2.97; // ≈ μονόπλευρο 5% με Bonferroni για ~40 λίγκες
const L = [`Λίγκες με δεδομένα: ${K}. Όριο z (Bonferroni) ≈ ${zCrit}`];
L.push('code | name | N | ALL diff | BAL n X imp diff ±95 z | early | late | pos/seasons | ROIavg ROImax | PinnClose diff | BAL+U n diff z ROIavg | VERDICT');
for (const r of res.sort((a, b) => (b.bal?.z ?? -99) - (a.bal?.z ?? -99))) {
  const b = r.bal, u = r.balU; if (!b) { L.push(`${r.code} NO DATA`); continue; }
  const consistent = b.early?.diff > 0 && b.late?.diff > 0 && b.pos / b.seasonsN >= 0.6;
  const v = b.z >= zCrit && consistent ? 'PASS' : b.z >= 1.96 && consistent ? 'maybe' : '-';
  L.push(`${r.code} | ${r.name} | ${r.n} | ${pct(r.all.diff, 2)} | ${b.n} ${pct(b.xr)} ${pct(b.imp)} ${pct(b.diff, 2)} ±${pct(1.96 * b.se, 2)} z${b.z.toFixed(2)} | ${pct(b.early?.diff, 1)} (n${b.early?.n ?? 0}) | ${pct(b.late?.diff, 1)} (n${b.late?.n ?? 0}) | ${b.pos}/${b.seasonsN} | ${pct(b.roiAvg)} ${pct(b.roiMax)} | ${pct(b.closeDiff, 2)} (n${b.closeN}) | ${u ? `${u.n} ${pct(u.diff, 2)} z${u.z.toFixed(2)} ${pct(u.roiAvg)}` : '-'} | ${v}`);
}
// out-of-sample: διάλεξε με 2012-19, δες 2019-27
L.push('\nOOS: λίγκες με early diff ≥ +1.5pp (BAL) → late');
const picks = res.filter((r) => r.bal?.early && r.bal.early.n >= 100 && r.bal.early.diff >= 0.015);
let ln = 0, lx = 0, lp = 0, lr = 0;
for (const r of picks) { const z = r.bal.late; if (!z) continue; L.push(`${r.code} early ${pct(r.bal.early.diff, 2)} → late ${pct(z.diff, 2)} ±${pct(1.96 * z.se, 2)} n${z.n} ROIavg ${pct(z.roiAvg)}`); ln += z.n; lx += z.xr * z.n; lp += z.imp * z.n; lr += z.roiAvg * z.n; }
if (ln) L.push(`POOLED late n${ln} diff ${pct((lx - lp) / ln, 2)} ROIavg ${pct(lr / ln)}`);
L.push('\nSEASONS (BAL, season:n/diff)'); for (const r of res) if (r.bal) L.push(`${r.code}: ${r.bal.seasons}`);
console.log(L.join('\n'));
await writeFile('league-x-all.json', JSON.stringify(res, null, 1));

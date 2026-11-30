// Backtest του P_est(X) = w·αγορά + (1−w)·προφίλ Χ ομάδων, σε 5 σεζόν.
// Μόνο πληροφορία πριν από κάθε αγώνα (ποσοστό Χ των ομάδων ΜΕΧΡΙ εκείνο το ματς). Βαθμολογία: Brier & log loss στο «ήρθε Χ».
// Δοκιμάζει και «συρρίκνωση» του ποσοστού ομάδας προς τον μέσο όρο της λίγκας: (Χ + k·base) / (αγώνες + k).
import { writeFile } from 'node:fs/promises';
import { parseCsv, seasonCode, LEAGUES } from './update.mjs';

const start = 2000 + parseInt(seasonCode(new Date()).slice(0, 2), 10);
const seasons = []; for (let y = start - 5; y < start; y++) seasons.push(String(y % 100).padStart(2, '0') + String((y + 1) % 100).padStart(2, '0'));
const num = (v) => { const n = parseFloat(v); return n > 1 ? n : null; };
const W = []; for (let w = 1; w >= -1e-9; w -= 0.05) W.push(+w.toFixed(2));
const K = [0, 5, 10, 20];
const MIN = 4;

const samples = {}; // code -> [{season, px, th, ta, nh, na, dh, da, draw, base}]
for (const L of LEAGUES) {
  samples[L.code] = [];
  for (const s of seasons) {
    let rows;
    try { const r = await fetch(`https://www.football-data.co.uk/mmz4281/${s}/${L.code}.csv`); if (!r.ok) throw 0; rows = parseCsv(await r.text()); } catch { continue; }
    const st = {};
    const key = (r) => { const [d, m, y] = r.Date.split('/'); return `${y.length === 2 ? '20' + y : y}${m.padStart(2, '0')}${d.padStart(2, '0')}${r.Time || ''}`; };
    rows = rows.filter((r) => /^\d+$/.test(r.FTHG) && /^\d+$/.test(r.FTAG) && r.Date).sort((a, b) => key(a).localeCompare(key(b)));
    for (const r of rows) {
      const h = st[r.HomeTeam] ||= { p: 0, d: 0 }, a = st[r.AwayTeam] ||= { p: 0, d: 0 };
      const o1 = num(r.AvgH) ?? num(r.B365H), ox = num(r.AvgD) ?? num(r.B365D), o2 = num(r.AvgA) ?? num(r.B365A);
      const draw = r.FTHG === r.FTAG;
      if (o1 && ox && o2 && h.p >= MIN && a.p >= MIN) {
        const S = 1 / o1 + 1 / ox + 1 / o2;
        const oxMax = num(r.MaxD) ?? num(r.BbMxD) ?? null;
        const ou = num(r['Avg<2.5']), oo = num(r['Avg>2.5']);
        const under = ou && oo ? (1 / ou) / (1 / ou + 1 / oo) : null;
        samples[L.code].push({ season: s, px: 1 / ox / S, ox, oxMax, p1: 1 / o1 / S, p2: 1 / o2 / S, under, nh: h.p, dh: h.d, na: a.p, da: a.d, draw, base: L.drawBase });
      }
      h.p++; a.p++; if (draw) { h.d++; a.d++; }
    }
  }
}

function score(list, w, k) {
  let brier = 0, ll = 0, n = 0, bets = 0, profit = 0;
  for (const x of list) {
    const rh = (x.dh + k * x.base) / (x.nh + k), ra = (x.da + k * x.base) / (x.na + k);
    const p = Math.min(0.999, Math.max(0.001, w * x.px + (1 - w) * (rh + ra) / 2));
    const y = x.draw ? 1 : 0;
    brier += (p - y) ** 2; ll += -(y * Math.log(p) + (1 - y) * Math.log(1 - p)); n++;
    if (p * x.ox - 1 >= 0.03) { bets++; profit += x.draw ? x.ox - 1 : -1; }
  }
  return { n, brier: brier / n, logloss: ll / n, bets, roi: bets ? profit / bets : null };
}
const fmt = (r) => `Brier ${r.brier.toFixed(5)} logloss ${r.logloss.toFixed(5)} | EV≥3%: ${r.bets} στοιχ., ROI ${r.roi == null ? '-' : (r.roi * 100).toFixed(1) + '%'}`;

const all = Object.values(samples).flat();
const out = { generatedAt: new Date().toISOString(), seasons, global: [], perLeague: {} };
console.log(`Δείγμα: ${all.length} αγώνες`);
for (const k of K) for (const w of W) { const r = score(all, w, k); out.global.push({ w, k, ...r }); }
const best = (arr, f = 'logloss') => arr.reduce((a, b) => (b[f] < a[f] ? b : a));
const g = best(out.global);
console.log(`ΣΥΝΟΛΙΚΑ καλύτερο: w=${g.w} k=${g.k} ${fmt(g)}`);
for (const k of K) console.log(`  k=${k}: καλύτερο w=${best(out.global.filter((x) => x.k === k)).w}  | w=0.6: ${fmt(out.global.find((x) => x.k === k && x.w === 0.6))} | w=1: ${fmt(out.global.find((x) => x.k === k && x.w === 1))} | best: ${fmt(best(out.global.filter((x) => x.k === k)))}`);
for (const [code, list] of Object.entries(samples)) {
  const res = []; for (const k of K) for (const w of W) res.push({ w, k, ...score(list, w, k) });
  const b = best(res);
  // σταθερότητα: καλύτερο w ανά σεζόν με το k του καλύτερου
  const perSeason = seasons.map((s) => { const l = list.filter((x) => x.season === s); if (!l.length) return null; return best(W.map((w) => ({ w, ...score(l, w, b.k) }))).w; });
  out.perLeague[code] = { n: list.length, best: b, at06: res.find((x) => x.k === 0 && x.w === 0.6), at1: res.find((x) => x.k === 0 && x.w === 1), bestPerSeason: perSeason };
  console.log(`${code.padEnd(4)} n=${String(list.length).padEnd(5)} best w=${b.w} k=${b.k} ${fmt(b)} | 60/40 k0: ${fmt(out.perLeague[code].at06)} | ανά σεζόν w: ${perSeason.join(',')}`);
}
// Β. «Καλύτερη απόδοση»: πιθανότητα αγοράς (μέσος όρος, χωρίς γκανιότα) × μέγιστη απόδοση Χ
console.log('--- EV με την καλύτερη απόδοση της αγοράς (MaxD) ---');
const roi = (l) => { const n = l.length; const pr = l.reduce((a, x) => a + (x.draw ? x.oxMax - 1 : -1), 0); return `${n} στοιχ., Χ ${n ? (100 * l.filter((x) => x.draw).length / n).toFixed(1) : '-'}%, ROI ${n ? (100 * pr / n).toFixed(1) + '%' : '-'}`; };
const withMax = all.filter((x) => x.oxMax);
for (const t of [0, 0.01, 0.02, 0.03, 0.05]) {
  const l = withMax.filter((x) => x.px * x.oxMax - 1 >= t);
  const struct = l.filter((x) => Math.abs(x.p1 - x.p2) <= 0.25 && x.under != null && x.under >= 0.5);
  console.log(`EVmax ≥ ${t}: όλα ${roi(l)} | +ισορροπία&Under: ${roi(struct)}`);
}
for (const s of seasons) { const l = withMax.filter((x) => x.season === s && x.px * x.oxMax - 1 >= 0.02); console.log(`  σεζόν ${s} EVmax≥2%: ${roi(l)}`); }
console.log(`Όλα τα Χ στη μέγιστη απόδοση: ${roi(withMax)}`);
const st = (x) => Math.abs(x.p1 - x.p2) <= 0.25 && x.under != null && x.under >= 0.5;
const roiAvg = (l) => { const n = l.length; const pr = l.reduce((a, x) => a + (x.draw ? x.ox - 1 : -1), 0); return `${n} στοιχ., Χ ${n ? (100 * l.filter((x) => x.draw).length / n).toFixed(1) : '-'}%, ROI(μέση απόδοση) ${n ? (100 * pr / n).toFixed(1) + '%' : '-'}`; };
console.log(`Μόνο ισορροπία&Under (χωρίς EV): ${roiAvg(all.filter(st))} | στη MaxD: ${roi(withMax.filter(st))}`);
for (const s of seasons) { const l = withMax.filter((x) => x.season === s && st(x) && x.px * x.oxMax - 1 >= 0); console.log(`  σεζόν ${s} δομή+EVmax≥0: ${roi(l)} | ίδια στη μέση απόδοση: ${roiAvg(l)}`); }
for (const L of LEAGUES) { const l = withMax.filter((x) => x.base === L.drawBase && st(x) && x.px * x.oxMax - 1 >= 0 && samples[L.code].includes(x)); console.log(`  ${L.code} δομή+EVmax≥0: ${roi(l)}`); }
await writeFile(new URL('../backtest.json', import.meta.url), JSON.stringify(out, null, 1));

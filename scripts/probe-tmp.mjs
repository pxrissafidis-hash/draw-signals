import { parseCsv } from './update.mjs';
const get = async (u) => { const r = await fetch(u, { headers: { 'User-Agent': 'draw-signals-research' } }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); };
for (const s of ['2122', '2223', '2324', '2425', '2526', '2627']) for (const c of ['E0', 'SP1', 'G1', 'SC1']) {
  try { const rows = parseCsv(await get(`https://www.football-data.co.uk/mmz4281/${s}/${c}.csv`)); const cols = Object.keys(rows[0] || {});
    const cnt = (k) => rows.filter((r) => parseFloat(r[k]) > 1).length;
    console.log(s, c, rows.length, 'cols:', cols.filter((k) => /D$/.test(k)).join(','), '| PSD', cnt('PSD'), 'AvgCD', cnt('AvgCD'), 'BFED', cnt('BFED'), 'MaxD', cnt('MaxD'), 'PSCD', cnt('PSCD'), 'BFECD', cnt('BFECD'));
  } catch (e) { console.log(s, c, e.message); }
}
try { const f = parseCsv(await get('https://www.football-data.co.uk/fixtures.csv')); console.log('fixtures cols', Object.keys(f[0] || {}).join(',')); } catch (e) { console.log('fixtures', e.message); }
const slugs = ['uefa.champions', 'uefa.europa', 'uefa.europa.conf', 'uefa.champions_qual', 'uefa.europa_qual', 'uefa.europa.conf_qual', 'eng.fa', 'eng.league_cup', 'esp.copa_del_rey', 'ita.coppa_italia', 'fra.coupe_de_france', 'gre.cup', 'sco.tennents', 'sco.cis', 'sco.challenge', 'gre.1'];
for (const sl of slugs) {
  for (const q of ['dates=2024', 'dates=2024&limit=1000', 'dates=20241001-20241031', 'season=2024']) {
    try { const j = JSON.parse(await get(`https://site.api.espn.com/apis/site/v2/sports/soccer/${sl}/scoreboard?${q}`));
      const cal = j.leagues?.[0]?.calendar; console.log(sl, q, 'events', j.events?.length, 'calendar', Array.isArray(cal) ? cal.length + ' ' + JSON.stringify(cal.slice(0, 2)).slice(0, 160) : typeof cal, j.leagues?.[0]?.name);
    } catch (e) { console.log(sl, q, e.message); }
  }
}
try { const j = JSON.parse(await get('https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/teams/359/schedule?season=2024')); console.log('team sched events', j.events?.length, [...new Set((j.events||[]).map(e=>e.league?.slug||e.competitions?.[0]?.type?.abbreviation))].join(',')); } catch (e) { console.log('team', e.message); }
try { const j = JSON.parse(await get('https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/359/schedule?season=2024')); console.log('all team sched', j.events?.length, JSON.stringify((j.events||[]).slice(0,3).map(e=>[e.date,e.name, e.league?.slug, e.seasonType?.name]))); } catch (e) { console.log('all team', e.message); }
try { const j = JSON.parse(await get('https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/teams/359/schedule?season=2024&fixture=false')); console.log('sched2', j.events?.length, JSON.stringify((j.events||[]).slice(0,40).map(e=>e.competitions?.[0]?.type?.abbreviation||e.league?.abbreviation))); } catch (e) { console.log('s2', e.message); }

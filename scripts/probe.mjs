const get = async (u, opt) => { try { const r = await fetch(u, opt); const t = await r.text(); return { s: r.status, t }; } catch (e) { return { s: 'ERR ' + e.message, t: '' }; } };
const f = await get('https://www.football-data.co.uk/fixtures.csv');
console.log('FIXTURES', f.s, f.t.split('\n')[0]);
console.log('ROW1', f.t.split('\n')[1]);
const m = await get('https://www.football-data.co.uk/mmz4281/2526/E0.csv');
console.log('E0HEAD', m.s, m.t.split('\n')[0]);
const sb = await get('https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard?dates=20261205');
let ev; try { const j = JSON.parse(sb.t); ev = j.events?.[0]; console.log('SB', sb.s, j.events?.length, JSON.stringify(ev?.competitions?.[0]?.venue), JSON.stringify(ev?.competitions?.[0]?.odds)?.slice(0, 1500)); } catch (e) { console.log('SB parse', sb.s, sb.t.slice(0, 200)); }
if (ev) {
  const su = await get(`https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/summary?event=${ev.id}`);
  try { const j = JSON.parse(su.t); console.log('SUMMARY keys', Object.keys(j)); console.log('INJ', JSON.stringify(j.injuries)?.slice(0, 1500)); console.log('NEWS', JSON.stringify(j.news)?.slice(0, 600)); console.log('GAMEINFO', JSON.stringify(j.gameInfo)?.slice(0, 800)); console.log('ODDS', JSON.stringify(j.odds)?.slice(0, 800)); console.log('PICKCENTER', JSON.stringify(j.pickcenter)?.slice(0, 1500)); } catch { console.log('SUM', su.s, su.t.slice(0, 200)); }
  const co = await get(`https://sports.core.api.espn.com/v2/sports/soccer/leagues/eng.1/events/${ev.id}/competitions/${ev.id}/odds`);
  try { const j = JSON.parse(co.t); console.log('CORE ODDS', co.s, j.count, (j.items || []).map((x) => `${x.provider?.name}:${x.drawOdds?.moneyLine ?? x.current?.draw?.american ?? '?'}`).join(' | ')); console.log(JSON.stringify(j.items?.[0])?.slice(0, 1500)); } catch { console.log('CORE', co.s, co.t.slice(0, 200)); }
}
for (const slug of ['gre.1', 'sco.2', 'ita.2']) { const r = await get(`https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard?dates=20261205-20261208`); try { const j = JSON.parse(r.t); const e = j.events?.[0]; console.log(slug, r.s, j.events?.length, JSON.stringify(e?.competitions?.[0]?.venue)); } catch { console.log(slug, r.s); } }
const om = await get('https://api.open-meteo.com/v1/forecast?latitude=51.55&longitude=-0.108&hourly=precipitation,wind_speed_10m,temperature_2m&forecast_days=7&timezone=UTC');
console.log('METEO', om.s, om.t.slice(0, 300));
const geo = await get('https://geocoding-api.open-meteo.com/v1/search?name=Piraeus&count=1');
console.log('GEO', geo.s, geo.t.slice(0, 300));
const nt = await get('https://ntfy.sh/v1/health'); console.log('NTFY', nt.s, nt.t.slice(0, 100));
const news = await get('https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/news?limit=3'); console.log('NEWS', news.s, news.t.slice(0, 400));
const inj = await get('https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/injuries'); console.log('INJURIES', inj.s, inj.t.slice(0, 400));

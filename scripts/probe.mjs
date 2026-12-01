const get = async (u) => { try { const r = await fetch(u); const t = await r.text(); return { s: r.status, t }; } catch (e) { return { s: 'ERR ' + e.message, t: '' }; } };
const J = (t) => { try { return JSON.parse(t); } catch { return null; } };
for (const slug of ['eng.1', 'esp.1', 'gre.1', 'ita.2', 'sco.2', 'fra.2']) {
  let ev = null;
  for (const d of ['20261205', '20261206', '20261207']) { const j = J((await get(`https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard?dates=${d}`)).t); ev = j?.events?.[0]; if (ev) break; }
  if (!ev) { console.log(slug, 'no event'); continue; }
  const co = J((await get(`https://sports.core.api.espn.com/v2/sports/soccer/leagues/${slug}/events/${ev.id}/competitions/${ev.id}/odds`)).t);
  console.log(slug, ev.name, 'venue', JSON.stringify(ev.competitions[0].venue?.address), 'providers:', (co?.items || []).map((x) => `${x.provider?.name}[draw cur=${x.drawOdds?.current?.moneyLine?.decimal ?? x.current?.draw?.decimal ?? '-'} ml=${x.drawOdds?.moneyLine ?? '-'}]`).join(' | '));
  const b = (co?.items || []).find((x) => /365/.test(x.provider?.name)); if (b) console.log('B365 ITEM', JSON.stringify({ drawOdds: b.drawOdds, home: b.homeTeamOdds?.current, total: b.overUnder, cur: b.current }).slice(0, 1200));
  const inj = J((await get(`https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/injuries`)).t); console.log(' injuries teams', inj?.injuries?.length, JSON.stringify(inj?.injuries?.[0])?.slice(0, 300));
  const news = J((await get(`https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/news?limit=20`)).t); console.log(' news', news?.articles?.length, (news?.articles || []).slice(0, 3).map((a) => `${a.published} ${a.headline} [${(a.categories || []).filter(c=>c.type==='team').map(c=>c.description).join(',')}]`).join(' || '));
  const su = J((await get(`https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/summary?event=${ev.id}`)).t); console.log(' rosters', JSON.stringify(su?.rosters)?.slice(0, 200), 'standings', JSON.stringify(su?.standings)?.slice(0, 200));
}
for (let i = 0; i < 3; i++) { const om = await get('https://api.open-meteo.com/v1/forecast?latitude=51.55&longitude=-0.108&hourly=precipitation,wind_speed_10m,temperature_2m&forecast_days=7&timezone=UTC'); console.log('METEO', om.s, om.t.slice(0, 300)); if (om.s === 200) break; await new Promise((r) => setTimeout(r, 3000)); }
const st = J((await get('https://site.api.espn.com/apis/v2/sports/soccer/gre.1/standings')).t); console.log('STAND', JSON.stringify(st)?.slice(0, 600));

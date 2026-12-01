// Αγώνες σε ΑΛΛΕΣ διοργανώσεις (Ευρώπη, κύπελλα) από το δημόσιο scoreboard του ESPN, για τον δείκτη «κούραση».
// Μία κλήση ανά διοργάνωση και ημερολογιακό έτος (`?dates=2025&limit=1000`), οπότε ~15 κλήσεις τον χρόνο.
// Κρατάμε μόνο ομάδες των πρωταθλημάτων μας, με σίγουρη αντιστοίχιση ονόματος (αλλιώς ο αγώνας αγνοείται).
// Το Κύπελλο Ελλάδας δεν υπάρχει στο ESPN: για τις ελληνικές ομάδες μετράνε μόνο Ευρώπη και πρωτάθλημα.
import { similarity } from './espn.mjs';

export const COMPS = [
  { slug: 'uefa.champions', name: 'Champions League', euro: true },
  { slug: 'uefa.europa', name: 'Europa League', euro: true },
  { slug: 'uefa.europa.conf', name: 'Conference League', euro: true },
  { slug: 'uefa.champions_qual', name: 'Champions League (προκριματικά)', euro: true },
  { slug: 'uefa.europa_qual', name: 'Europa League (προκριματικά)', euro: true },
  { slug: 'uefa.europa.conf_qual', name: 'Conference League (προκριματικά)', euro: true },
  { slug: 'eng.fa', name: 'Κύπελλο Αγγλίας' },
  { slug: 'eng.league_cup', name: 'Λιγκ Καπ Αγγλίας' },
  { slug: 'esp.copa_del_rey', name: 'Κύπελλο Ισπανίας' },
  { slug: 'ita.coppa_italia', name: 'Κύπελλο Ιταλίας' },
  { slug: 'fra.coupe_de_france', name: 'Κύπελλο Γαλλίας' },
  { slug: 'sco.tennents', name: 'Κύπελλο Σκωτίας' },
  { slug: 'sco.cis', name: 'Λιγκ Καπ Σκωτίας' },
  { slug: 'sco.challenge', name: 'Challenge Cup Σκωτίας' },
];
export const COMP_NAME = Object.fromEntries(COMPS.map((c) => [c.slug, c.name]));

/** Όνομα football-data για όνομα ESPN, μόνο αν είναι σχεδόν σίγουρο (ομάδες από όλη την Ευρώπη, άρα πιο αυστηρό από το espn.mjs). */
export function mapStrict(name, known) {
  let best = null, sc = 0, second = 0;
  for (const k of known) {
    const s = similarity(k, name);
    if (s > sc) { second = sc; sc = s; best = k; } else if (s > second) second = s;
  }
  return best && sc >= 0.85 && sc - second >= 0.149 ? best : null;
}

/** Όλοι οι αγώνες (και οι προγραμματισμένοι) από μια απάντηση scoreboard: [{ d, home, away }]. */
export function parseAll(json) {
  const out = [];
  for (const e of json?.events || []) {
    const c = e.competitions?.[0];
    const home = c?.competitors?.find((x) => x.homeAway === 'home'), away = c?.competitors?.find((x) => x.homeAway === 'away');
    const st = c?.status?.type ?? e.status?.type;
    if (!home || !away || !e.date || st?.name === 'STATUS_POSTPONED' || st?.name === 'STATUS_CANCELED') continue;
    out.push({ d: new Date(e.date).toISOString(), home: home.team?.displayName || home.team?.name, away: away.team?.displayName || away.team?.name });
  }
  return out;
}

/**
 * years: ημερολογιακά έτη. known: ονόματα football-data όλων των ομάδων μας.
 * Επιστρέφει { matches: [{ d, c, home, away }] } όπου home/away είναι ονόματα football-data ή null (ομάδα εκτός πρωταθλημάτων μας).
 */
export async function fetchOtherComps({ years, known, fetcher, comps = COMPS }) {
  const matches = [], errors = [], cache = new Map();
  const map = (n) => { if (!cache.has(n)) cache.set(n, mapStrict(n, known)); return cache.get(n); };
  for (const c of comps) {
    for (const y of years) {
      let evs;
      try { evs = parseAll(JSON.parse(await fetcher(`https://site.api.espn.com/apis/site/v2/sports/soccer/${c.slug}/scoreboard?dates=${y}&limit=1000`))); }
      catch (e) { errors.push(`${c.slug} ${y}: ${e.message || e}`); continue; }
      for (const ev of evs) {
        const home = map(ev.home), away = map(ev.away);
        if (home || away) matches.push({ d: ev.d, c: c.slug, home, away });
      }
    }
  }
  const seen = new Set();
  const uniq = matches.filter((m) => { const k = `${m.d}|${m.home}|${m.away}`; if (seen.has(k)) return false; seen.add(k); return true; });
  uniq.sort((a, b) => a.d.localeCompare(b.d));
  return { matches: uniq, errors, mapped: [...cache.entries()].filter(([, v]) => v).length };
}

/** Πρόγραμμα ανά ομάδα: { ομάδα: [{ d, c }] } από αγώνες πρωταθλήματος ({kickoff, home, away}) και άλλων διοργανώσεων. */
export function teamGames(leagueRows, other) {
  const out = {};
  const add = (t, d, c) => { if (t && d) (out[t] ||= []).push({ d, c }); };
  for (const r of leagueRows || []) { add(r.home, r.kickoff, 'league'); add(r.away, r.kickoff, 'league'); }
  for (const m of other || []) { add(m.home, m.d, m.c); add(m.away, m.d, m.c); }
  return out;
}

// Πρόσφατοι τίτλοι ειδήσεων ανά ομάδα, από το δημόσιο news feed του ESPN (χωρίς κλειδί, στα αγγλικά).
// Καλύπτει καλά Premier League, La Liga, Serie A, Ligue 1. Στα μικρότερα πρωταθλήματα οι ειδήσεις είναι σπάνιες.
// Τραυματισμοί: το ESPN δεν δίνει δεδομένα για ποδόσφαιρο (το /injuries επιστρέφει κενή λίστα), οπότε δεν τα δείχνουμε.
import { ESPN_SLUG, similarity } from './espn.mjs';

const MAX_AGE_DAYS = 5;
const PER_MATCH = 4;
const MAX_TEAMS = 3; // άρθρα με πολλές ομάδες είναι γενικές λίστες/ανασκοπήσεις, όχι ειδήσεις για τον αγώνα

/** Άρθρα με ετικέτες ομάδων: [{title, url, at, teams:[...]}] */
export function parseNews(json) {
  const out = [];
  for (const a of json?.articles || []) {
    const teams = (a.categories || []).filter((c) => c.type === 'team' && c.description).map((c) => c.description);
    const url = a.links?.web?.href || a.links?.mobile?.href || null;
    if (!a.headline || !url || !a.published || !teams.length || teams.length > MAX_TEAMS) continue;
    out.push({ title: a.headline, url, at: new Date(a.published).toISOString(), teams });
  }
  return out;
}

/** Το άρθρο αφορά την ομάδα; Ίδιο όνομα με το ESPN, ή πολύ μεγάλη ομοιότητα με το όνομα του football-data. */
export function aboutTeam(article, fdName, espnName) {
  return article.teams.some((t) => (espnName && t === espnName) || similarity(fdName, t) >= 0.85);
}

/** Προσθέτει σε κάθε επόμενο αγώνα f.news = [{title, url, at, team}] (το πολύ 4, πιο πρόσφατα πρώτα). */
export async function addEspnNews(data, { now = new Date(), fetcher } = {}) {
  const log = [];
  const minAt = now.getTime() - MAX_AGE_DAYS * 864e5;
  for (const L of data.leagues) {
    const slug = ESPN_SLUG[L.code]; if (!slug) continue;
    const upcoming = (L.fixtures || []).filter((f) => f.kickoff && Date.parse(f.kickoff) > now.getTime());
    if (!upcoming.length) continue;
    let articles;
    try { articles = parseNews(JSON.parse(await fetcher(`https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/news?limit=50`))); }
    catch (e) { log.push(`${L.name}: ESPN ειδήσεις σφάλμα (${e.message || e})`); continue; }
    const fresh = articles.filter((a) => Date.parse(a.at) >= minAt);
    let n = 0;
    for (const f of upcoming) {
      const hits = [];
      for (const a of fresh) {
        const h = aboutTeam(a, f.home, f.espnHome), w = aboutTeam(a, f.away, f.espnAway);
        if (h || w) hits.push({ title: a.title, url: a.url, at: a.at, team: h && w ? 'both' : h ? 'home' : 'away' });
      }
      hits.sort((a, b) => b.at.localeCompare(a.at));
      if (hits.length) { f.news = hits.slice(0, PER_MATCH); n++; }
    }
    log.push(`${L.name}: ESPN ειδήσεις ${fresh.length} πρόσφατες, σε ${n} αγώνες`);
  }
  return log;
}

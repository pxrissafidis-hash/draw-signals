// Ειδοποιήσεις στο κινητό μέσω ntfy (https://ntfy.sh, δωρεάν, χωρίς λογαριασμό).
// Τρέχει μετά από κάθε ενημέρωση δεδομένων στο GitHub Actions και στέλνει ΕΝΑ μήνυμα με ό,τι άλλαξε:
//   • νέο STRONG ή FULL σήμα,
//   • άνοδος της καλύτερης απόδοσης Χ σε αγώνα με σήμα (τουλάχιστον 5% από την τελευταία ειδοποίηση),
//   • σήμα που χάθηκε (για να μην ποντάρεις σε κάτι που δεν ισχύει πια).
// Χρησιμοποιεί τα προεπιλεγμένα όρια (όπως το ιστορικό του μοντέλου), όχι τις ρυθμίσεις του κινητού.
// Το θέμα (topic) του ntfy είναι στο GitHub secret NTFY_TOPIC και δεν τυπώνεται ποτέ. Χωρίς αυτό, οι αλλαγές
// καταγράφονται μόνο στο public/alerts.json και φαίνονται στο app («Τελευταίες αλλαγές»).
// Ώρες ησυχίας 23:00–08:00 Ελλάδας: τίποτα δεν στέλνεται, οι αλλαγές φεύγουν στην πρώτη ενημέρωση μετά τις 08:00.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { DEFAULT_SETTINGS, evaluateMatch, matchKey, leagueSettings } from '../public/logic.js';
import { bestX } from '../public/books.js';
import { priority } from '../public/stake.js';
import { stakesCount } from '../public/indicators.js';
import { critSnapshot } from '../public/criteria.js';
import { weekClosed, weekSummaryText } from '../public/paper.js';

export const MIN_RISE = 0.05;
const AHEAD_DAYS = 8;
const LOG_MAX = 60;
const APP_URL = 'https://pxrissafidis-hash.github.io/draw-signals/';
const isSig = (s) => s === 'FULL' || s === 'STRONG';
const TOP_N = 3;

export function athensHour(d) {
  return +new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Athens', hour: '2-digit', hour12: false }).format(d) % 24;
}
export const isQuiet = (d) => { const h = athensHour(d); return h >= 23 || h < 8; };

/** Συγκρίνει την τωρινή εικόνα με την προηγούμενη. Δεν αλλάζει το prev. */
export function computeAlerts(prev, data, { now = new Date(), minRise = MIN_RISE, table = null } = {}) {
  const old = prev?.state || {};
  const state = {}, events = [];
  for (const L of data.leagues || []) {
    for (const f of L.fixtures || []) {
      const t = Date.parse(f.kickoff);
      if (!(t > now.getTime()) || t > now.getTime() + AHEAD_DAYS * 864e5) continue;
      const key = matchKey(L.code, f.home, f.away, f.kickoff);
      const prior = (L.results || []).filter((r) => !r.kickoff || r.kickoff < f.kickoff);
      const ev = evaluateMatch(f, prior, leagueSettings(DEFAULT_SETTINGS, L.drawBase), L.prior);
      const bx = bestX(f.odds);
      const o = old[key] || {};
      const score = isSig(ev.signal) ? priority(critSnapshot(f.odds, { ...ev, ind: { stakes: stakesCount(L.code, prior, f.home, f.away) } }) || { px: ev.noVig?.px }, table).score : null;
      const s = { signal: ev.signal, best: bx?.odds ?? null, book: bx?.name ?? null, kickoff: f.kickoff, score, sentSignal: o.sentSignal ?? null, sentBest: o.sentBest ?? null };
      state[key] = s;
      const base = { key, league: L.code, leagueName: L.name, flag: L.flag, home: f.home, away: f.away, kickoff: f.kickoff, signal: ev.signal, odds: s.best, book: s.book, score };
      if (isSig(ev.signal) && !isSig(s.sentSignal)) events.push({ ...base, type: 'new' });
      else if (ev.signal === 'FULL' && s.sentSignal === 'STRONG') events.push({ ...base, type: 'upgrade' });
      else if (isSig(ev.signal) && s.best && s.sentBest && s.best >= s.sentBest * (1 + minRise) - 1e-9) events.push({ ...base, type: 'rise', prevOdds: s.sentBest });
      else if (!isSig(ev.signal) && isSig(s.sentSignal)) events.push({ ...base, type: 'lost', prevSignal: s.sentSignal });
    }
  }
  const ranking = rankState(state);
  for (const e of events) if (e.type !== 'lost') e.rank = ranking.find((r) => r.key === e.key)?.rank ?? null;
  return { events, state, ranking };
}

/**
 * Κατάταξη των σημάτων που ισχύουν τώρα, από το πιο ισχυρό (πιο πιθανό Χ) στο λιγότερο.
 * Ίδιο σκορ με την «Κατανομή» του app· σε ισοπαλία η μεγαλύτερη απόδοση, μετά η ώρα.
 */
export function rankState(state) {
  return Object.entries(state).filter(([, s]) => isSig(s.signal))
    .map(([key, s]) => { const [code, home, away] = key.split('|'); return { key, code, home, away, ...s }; })
    .sort((a, b) => Math.round(((b.score ?? 0) - (a.score ?? 0)) * 1000) || (b.best || 0) - (a.best || 0) || String(a.kickoff).localeCompare(String(b.kickoff)))
    .map((r, i) => ({ ...r, rank: i + 1 }));
}
const pctX = (p) => (p == null ? '' : ` · πιθανό Χ ~${(p * 100).toFixed(1).replace('.', ',')}%`);

/** Σημειώνει ως «ειδοποιήθηκε» ό,τι στάλθηκε, ώστε να μην ξαναφύγει. */
export function markSent(state, events) {
  for (const e of events) {
    const s = state[e.key]; if (!s) continue;
    if (e.type === 'lost') { s.sentSignal = null; s.sentBest = null; }
    else { s.sentSignal = e.signal; s.sentBest = e.odds ?? s.sentBest; }
  }
  return state;
}

const LABEL = { new: '🆕', upgrade: '⬆️', rise: '📈', lost: '⚠️' };
const fmtOdds = (x) => (x == null ? '—' : Number(x).toFixed(2));
function when(iso) {
  return new Intl.DateTimeFormat('el-GR', { timeZone: 'Europe/Athens', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}
export function eventLine(e) {
  const m = `${e.rank ? `#${e.rank} ` : ''}${e.home} – ${e.away} (${e.leagueName}, ${when(e.kickoff)})${e.type !== 'lost' ? pctX(e.score) : ''}`;
  const odds = e.odds ? ` · Χ ${fmtOdds(e.odds)}${e.book ? ` (${e.book})` : ''}` : '';
  if (e.type === 'new') return `${LABEL.new} ${e.signal}: ${m}${odds}`;
  if (e.type === 'upgrade') return `${LABEL.upgrade} Έγινε FULL: ${m}${odds}`;
  if (e.type === 'rise') return `${LABEL.rise} Χ ${fmtOdds(e.prevOdds)} → ${fmtOdds(e.odds)}${e.book ? ` (${e.book})` : ''}: ${m}`;
  return `${LABEL.lost} Δεν είναι πια σήμα (ήταν ${e.prevSignal}): ${m}`;
}

/** Το μήνυμα του ntfy (JSON publish, ώστε να περνάνε σωστά τα ελληνικά). */
export function buildMessage(events, topic, ranking = []) {
  const n = (t) => events.filter((e) => e.type === t).length;
  const parts = [];
  if (n('new')) parts.push(`${n('new')} νέο${n('new') > 1 ? 'α' : ''} σήμα${n('new') > 1 ? 'τα' : ''}`);
  if (n('upgrade')) parts.push(`${n('upgrade')} έγινε FULL`);
  if (n('rise')) parts.push(`${n('rise')} άνοδος απόδοσης`);
  if (n('lost')) parts.push(`${n('lost')} χάθηκε`);
  const order = { lost: 0, upgrade: 1, new: 2, rise: 3 };
  // Πρώτα ό,τι χάθηκε (για να μην ποντάρεις σε κάτι που δεν ισχύει), μετά από το πιο ισχυρό σήμα στο λιγότερο.
  const lostFirst = (a, b) => (b.type === 'lost') - (a.type === 'lost');
  const lines = [...events].sort((a, b) => lostFirst(a, b) || (a.rank ?? 999) - (b.rank ?? 999) || order[a.type] - order[b.type] || a.kickoff.localeCompare(b.kickoff)).map(eventLine);
  const shown = lines.slice(0, 12);
  if (lines.length > shown.length) shown.push(`…και ${lines.length - shown.length} ακόμα στο app`);
  if (ranking.length) shown.push(`🏆 Κατάταξη τώρα: ${ranking.slice(0, TOP_N).map((r) => `#${r.rank} ${r.home} – ${r.away}`).join(' · ')}${ranking.length > TOP_N ? ` (+${ranking.length - TOP_N})` : ''}`);
  return {
    topic, title: `Draw Signals: ${parts.join(', ')}`, message: shown.join('\n'),
    tags: ['soccer'], priority: n('lost') ? 4 : 3, click: APP_URL,
  };
}

export async function run({ prev, data, now = new Date(), topic = '', send, table = null }) {
  const { events, state, ranking } = computeAlerts(prev, data, { now, table });
  const log = Array.isArray(prev?.log) ? prev.log : [];
  let push = 'none';
  const welcome = !!topic && !prev?.topicSet;
  if ((events.length || welcome) && isQuiet(now)) {
    // Ώρες ησυχίας: δεν σημειώνουμε τίποτα ως σταλμένο, φεύγουν στην επόμενη ενημέρωση.
    return { out: { updatedAt: now.toISOString(), push: 'quiet', topicSet: !!prev?.topicSet, state: carryOld(prev, state), log }, events, push: 'quiet' };
  }
  if (welcome) {
    // Πρώτη φορά με θέμα ntfy: ένα μήνυμα επιβεβαίωσης με τα σήματα που ισχύουν τώρα.
    try { await send(welcomeMessage(state, data, topic)); } catch (e) { console.log(`ntfy σφάλμα: ${e.message || e}`); return { out: { updatedAt: now.toISOString(), push: 'error', topicSet: false, state: carryOld(prev, state), log }, events, push: 'error' }; }
    markSent(state, events);
    for (const s of Object.values(state)) if (isSig(s.signal)) { s.sentSignal = s.signal; s.sentBest = s.best; }
    log.unshift(...events.map((e) => ({ ...e, at: now.toISOString(), push: 'sent' })));
    return { out: { updatedAt: now.toISOString(), push: 'welcome', topicSet: true, state, log: log.slice(0, LOG_MAX) }, events, push: 'welcome' };
  }
  if (events.length) {
    if (topic) {
      try { await send(buildMessage(events, topic, ranking)); push = 'sent'; } catch (e) { push = 'error'; console.log(`ntfy σφάλμα: ${e.message || e}`); }
    } else push = 'off';
    // Αν η αποστολή απέτυχε, ξαναδοκιμάζει την επόμενη φορά.
    if (push !== 'error') {
      markSent(state, events);
      log.unshift(...events.map((e) => ({ ...e, at: now.toISOString(), push })));
    }
  }
  return { out: { updatedAt: now.toISOString(), push, topicSet: !!topic, state: push === 'error' ? carryOld(prev, state) : state, log: log.slice(0, LOG_MAX) }, events, push };
}
/** Μήνυμα ενεργοποίησης: επιβεβαιώνει ότι το GitHub φτάνει στο κινητό και δείχνει τα σήματα που ισχύουν. */
export function welcomeMessage(state, data, topic) {
  const name = {}; for (const L of data.leagues || []) name[L.code] = L.name;
  const sig = rankState(state);
  const lines = sig.slice(0, 12).map((r) => `#${r.rank} ${r.signal}: ${r.home} – ${r.away} (${name[r.code] || r.code}, ${when(r.kickoff)})${pctX(r.score)}${r.best ? ` · απόδοση ${fmtOdds(r.best)}` : ''}`);
  if (sig.length > lines.length) lines.push(`…και ${sig.length - lines.length} ακόμα στο app`);
  return { topic, title: 'Draw Signals: οι ειδοποιήσεις ενεργοποιήθηκαν ✅', message: `Από εδώ και πέρα θα έρχεται μήνυμα για κάθε νέο σήμα, άνοδο απόδοσης ή σήμα που χάθηκε.\n${sig.length ? `Σήματα τώρα (${sig.length}), από το πιο ισχυρό:\n${lines.join('\n')}` : 'Αυτή τη στιγμή δεν υπάρχει σήμα.'}`, tags: ['soccer'], priority: 3, click: APP_URL };
}
/** Κρατάει τα «σταλμένα» της προηγούμενης φοράς (για ώρες ησυχίας / αποτυχία αποστολής). */
function carryOld(prev, state) {
  for (const [k, s] of Object.entries(state)) { const o = prev?.state?.[k]; s.sentSignal = o?.sentSignal ?? null; s.sentBest = o?.sentBest ?? null; }
  return state;
}

/**
 * Αλλαγή σεζόν (π.χ. 26/27 → 27/28): ΕΝΑ μήνυμα ότι η εφαρμογή πέρασε μόνη της στη νέα σεζόν.
 * Επιστρέφει τη σεζόν που πρέπει να μείνει γραμμένη στο alerts.json (η παλιά, αν το μήνυμα δεν έφυγε ακόμη).
 */
export async function seasonNotice({ prev, data, now = new Date(), topic = '', send }) {
  const cur = data?.season || null, old = prev?.season || null;
  if (!cur || !old || cur === old) return { season: cur, sent: false };
  if (!topic) return { season: cur, sent: false }; // χωρίς ntfy: φαίνεται μόνο στο app
  if (isQuiet(now)) return { season: old, sent: false };
  const lbl = (c) => `${c.slice(0, 2)}/${c.slice(2)}`;
  const waiting = (data.leagues || []).filter((L) => L.resultsStatus === 'waiting').map((L) => L.name);
  try {
    await send({
      topic, title: `Draw Signals: νέα σεζόν ${lbl(cur)} ⚽`, tags: ['soccer'], priority: 3, click: APP_URL,
      message: `Η εφαρμογή πέρασε μόνη της από τη ${lbl(old)} στη ${lbl(cur)}. Δεν χρειάζεται να κάνεις τίποτα.\n`
        + 'Στις πρώτες 10 αγωνιστικές το προφίλ Χ κάθε ομάδας συμπληρώνεται από την περσινή της σεζόν (οι ομάδες που ανέβηκαν παίρνουν τον μέσο όρο του πρωταθλήματος).'
        + (waiting.length ? `\nΑκόμη χωρίς φετινά αποτελέσματα: ${waiting.join(', ')}.` : ''),
    });
    return { season: cur, sent: true };
  } catch (e) { console.log(`ntfy σφάλμα (νέα σεζόν): ${e.message || e}`); return { season: old, sent: false }; }
}

/**
 * Σύνοψη Σαββατοκύριακου: ΕΝΑ μήνυμα όταν όλα τα σήματα που κλείδωσαν την Παρασκευή έχουν σκορ
 * (ή το αργότερο την Τετάρτη): πόσα Χ ήρθαν και ποια. Επιστρέφει τη λίστα των Σ/Κ που έχουν σταλεί.
 */
export async function paperNotice({ prev, paper, now = new Date(), topic = '', send }) {
  const sent = Array.isArray(prev?.paperSent) ? [...prev.paperSent] : [];
  if (!topic || isQuiet(now)) return { paperSent: sent, sentNow: [] };
  const recent = +new Date(now) - 14 * 864e5;
  const sentNow = [];
  for (const w of paper?.weeks || []) {
    if (sent.includes(w.week) || Date.parse(`${w.to}T00:00:00Z`) < recent || !weekClosed(w, now)) continue;
    try {
      await send({ topic, ...weekSummaryText(w, paper.weeks), tags: ['soccer', 'bar_chart'], priority: 3, click: APP_URL });
      sent.push(w.week); sentNow.push(w.week);
    } catch (e) { console.log(`ntfy σφάλμα (σύνοψη Σ/Κ): ${e.message || e}`); }
  }
  return { paperSent: sent.slice(-30), sentNow };
}

async function ntfySend(msg) {
  const res = await fetch('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(msg) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

// Εκτέλεση από γραμμή εντολών (GitHub Actions)
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
  const data = JSON.parse(await readFile(path.join(dir, 'data.json'), 'utf8'));
  let prev = null;
  try { prev = JSON.parse(await readFile(path.join(dir, 'alerts.json'), 'utf8')); } catch {}
  let table = null;
  try { table = JSON.parse(await readFile(path.join(dir, 'criteria.json'), 'utf8'))?.leagues?.ALL?.crit ?? null; } catch {}
  const topic = (process.env.NTFY_TOPIC || '').trim();
  const { out, events, push } = await run({ prev, data, topic, send: ntfySend, table });
  const sn = await seasonNotice({ prev, data, topic, send: ntfySend });
  out.season = sn.season;
  let paper = null;
  try { paper = JSON.parse(await readFile(path.join(dir, 'paper.json'), 'utf8')); } catch {}
  const pn = await paperNotice({ prev, paper, topic, send: ntfySend });
  out.paperSent = pn.paperSent;
  if (pn.sentNow.length) console.log(`Σύνοψη Σ/Κ στάλθηκε: ${pn.sentNow.join(', ')}`);
  if (sn.sent) console.log(`Ειδοποίηση νέας σεζόν ${data.season}: στάλθηκε`);
  await writeFile(path.join(dir, 'alerts.json'), JSON.stringify(out, null, 1));
  console.log(`Ειδοποιήσεις: ${events.length} αλλαγές · αποστολή: ${{ none: 'τίποτα για αποστολή', sent: 'στάλθηκε', welcome: 'στάλθηκε μήνυμα ενεργοποίησης', off: 'δεν έχει ρυθμιστεί NTFY_TOPIC', quiet: 'ώρες ησυχίας, αργότερα', error: 'σφάλμα, ξανά την επόμενη φορά' }[push]}`);
  for (const e of events) console.log('  ' + eventLine(e));
}

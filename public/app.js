import { migrateBet, outcomeOf, betProfit, journalStats, groupStats, weekOf, weekLabel, validateBet, mergeBets, newId, parseNum, PICKS, STATUS_LABEL, betClv, clvStats } from './journal.js';
import { paperStats, weekendWindow, freezeTime, hitStats, weeklyHistory, oddsMove, MOVE_NOTABLE } from './paper.js';
import { kellyGate, kellyStakes, betEdge, KELLY_DEFAULTS } from './kelly.js';
import { weekendDist, lossProb, longestStreak, simulate } from './variance.js';
import { allocate, summary as stakeSummary, rankMatches, compareN, rateAt, topX } from './stake.js';
import { CRIT_BY_KEY, critFromOdds, critSnapshot, analyzeAll, rangeLabel, ratingCrit } from './criteria.js';
import { XG_LINKS } from './xg-leagues.js';
import { liveTargets, applyLive, espnScoreboardUrl, parseScoreboard, matchEspn } from './espn.js';
import { compareBooks, allBookNames } from './books.js';
import { matchStakes, STAKES_BACKTEST } from './motivation.js';
import { liveIndicators, AVG_SRC } from './indicators.js';
import { geocodeUrl, pickPlace, forecastUrl, pickHour, weatherText, tooFar } from './weather.js';
import { DEFAULT_SETTINGS, evaluateMatch, formatProfile, fmtPct, fmtNum, fmtSigned, SIGNAL_LABEL, CRIT_LABEL, historyStats, entryProfit, matchKey, resultIsDraw, leagueSettings, valueForOdds, MODEL_KEYS, critChecklist, signalReason } from './logic.js';

// Σύνδεσμος για χειροκίνητη λήψη νέων δεδομένων στο GitHub (μόνο για τον ιδιοκτήτη). Συμπληρώνεται στο deploy.
const UPDATE_URL = 'https://github.com/pxrissafidis-hash/draw-signals/actions/workflows/update.yml';
const HISTORY_EDIT_URL = 'https://github.com/pxrissafidis-hash/draw-signals/edit/main/public/history.json';
const MIN_SAMPLE = 50;
const TZ = 'Europe/Athens';
const AUTO_REFRESH_MIN = 30;
const STALE_DAYS = 8;
const SIGNAL_ORDER = { FULL: 0, STRONG: 1, NONE: 2 };

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

// Ελληνικές εταιρείες: καμία δωρεάν πηγή δεν δίνει Novibet / Pame Stoixima, και τη Betsson μόνο το προαιρετικό Odds API.
// Τις αποδόσεις τους τις γράφει ο χρήστης ανά αγώνα.
const GREEK_BOOKS = ['Betsson', 'Novibet', 'Pame Stoixima'];
const state = {
  data: null,
  history: null,
  bets: store.get('ds.bets', []),
  manual: store.get('ds.manual', {}),
  // Χειροκίνητες σημειώσεις ανά αγώνα για τους νέους δείκτες: { key: { derby, tiredH, tiredA, attH, attA } }
  manualInd: store.get('ds.ind', {}),
  hidden: store.get('ds.hiddenLeagues', []),
  myOdds: store.get('ds.myOdds', {}),
  view: store.get('ds.view', 'matches'),
  lastFetch: 0,
  offline: false,
  settings: { ...DEFAULT_SETTINGS, ...store.get('ds.settings', {}) },
  league: store.get('ds.league', 'ALL'),
  range: store.get('ds.range', 'weekend'),
  onlySignals: store.get('ds.onlySignals', false),
  sigSort: store.get('ds.sigSort', 'x'), // σειρά σημάτων στη Σύνοψη: x = πιο πιθανό Χ, tier = FULL πρώτα, time = ώρα
  theme: store.get('ds.theme', 'auto'),
  criteria: null,
  critSrc: store.get('ds.critSrc', 'all'),
  stake: { budget: 50, method: 'return', picks: null, locks: {}, ...store.get('ds.stake', {}) },
  // Kelly: ταμείο (€) και μέρος του Kelly. Μένει 0€ μέχρι το ημερολόγιο να αποδείξει πλεονέκτημα.
  kelly: { bankroll: null, fraction: KELLY_DEFAULTS.fraction, ...store.get('ds.kelly', {}) },
  critLeague: store.get('ds.critLeague', 'ALL'),
  paper: null,
  closing: null,
  paperN: store.get('ds.paperN', 5),
  myBooks: store.get('ds.myBooks', null) ?? GREEK_BOOKS,
  bookOdds: store.get('ds.bookOdds', {}),
  alerts: null,
  ntfyTopic: store.get('ds.ntfyTopic', ''),
};

// Μεταφορά παλιών «Ήρθε Χ / Δεν ήρθε» στις δηλώσεις σκορ, και των παλιών «Το έπαιξα» στο ημερολόγιο
for (const b of state.bets) {
  if (b.manual && !state.manual[b.key]) state.manual[b.key] = { draw: b.manual === 'won' };
  delete b.manual;
}
state.bets = state.bets.map(migrateBet).filter(Boolean);
store.set('ds.manual', state.manual); store.set('ds.bets', state.bets);

// ---------- Ημερομηνίες (ώρα Ελλάδας) ----------
function athensParts(d) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(d);
  const g = (t) => p.find((x) => x.type === t).value;
  return { key: `${g('year')}-${g('month')}-${g('day')}`, wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(g('weekday')) };
}
const addDays = (key, n) => { const [y, m, d] = key.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const dayKey = (iso) => (iso ? athensParts(new Date(iso)).key : null);

function currentWindow(now = new Date()) {
  const { key, wd } = athensParts(now);
  if (state.range === 'week') return { from: key, to: addDays(key, 7), label: `Επόμενες 7 ημέρες (${fmtDay(key)} – ${fmtDay(addDays(key, 7))})` };
  // Παρασκευή έως Δευτέρα. Τρίτη–Πέμπτη δείχνει το επόμενο Σαββατοκύριακο.
  const back = { 5: 0, 6: 1, 0: 2, 1: 3 }[wd];
  const fri = back != null ? addDays(key, -back) : addDays(key, (5 - wd + 7) % 7);
  return { from: fri, to: addDays(fri, 3), label: `Σαββατοκύριακο ${fmtDay(fri)} – ${fmtDay(addDays(fri, 3))}` };
}
function fmtDay(key) { const [y, m, d] = key.split('-'); return `${d}/${m}`; }
function fmtKick(iso, hasTime = true) {
  if (!iso) return 'ώρα εκκρεμεί';
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat('el-GR', { timeZone: TZ, weekday: 'short', day: '2-digit', month: '2-digit' }).format(d);
  if (!hasTime) return `${day} · ώρα εκκρεμεί`;
  const t = new Intl.DateTimeFormat('el-GR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return `${day} · ${t}`;
}
function fmtStamp(iso) {
  if (!iso) return 'άγνωστο';
  return new Intl.DateTimeFormat('el-GR', { timeZone: TZ, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}

// ---------- Δεδομένα ----------
async function loadData({ manual = false } = {}) {
  const btn = $('#btn-refresh');
  btn.disabled = true; btn.textContent = '↻ Φόρτωση…';
  try {
    const res = await fetch(`data.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.data = await res.json();
    state.offline = false;
    try { const hr = await fetch(`history.json?t=${Date.now()}`, { cache: 'no-store' }); if (hr.ok) state.history = await hr.json(); } catch {}
    try { const cr = await fetch(`criteria.json?t=${Date.now()}`, { cache: 'no-store' }); if (cr.ok) state.criteria = await cr.json(); } catch {}
    try { const pr = await fetch(`paper.json?t=${Date.now()}`, { cache: 'no-store' }); if (pr.ok) state.paper = await pr.json(); } catch {}
    try { const cl = await fetch(`closing.json?t=${Date.now()}`, { cache: 'no-store' }); if (cl.ok) state.closing = await cl.json(); } catch {}
    try { const ar = await fetch(`alerts.json?t=${Date.now()}`, { cache: 'no-store' }); if (ar.ok) state.alerts = await ar.json(); } catch {}
    try { const oc = await fetch(`othercomps.json?t=${Date.now()}`, { cache: 'no-store' }); if (oc.ok) state.other = await oc.json(); } catch {}
    state.lastFetch = Date.now();
  } catch (e) {
    state.offline = true;
    if (!state.data) {
      try { const c = await caches.match('data.json'); if (c) state.data = await c.json(); } catch {}
      try { const c = await caches.match('history.json'); if (c) state.history = await c.json(); } catch {}
      try { const c = await caches.match('criteria.json'); if (c) state.criteria = await c.json(); } catch {}
      try { const c = await caches.match('paper.json'); if (c) state.paper = await c.json(); } catch {}
      try { const c = await caches.match('closing.json'); if (c) state.closing = await c.json(); } catch {}
      try { const c = await caches.match('alerts.json'); if (c) state.alerts = await c.json(); } catch {}
      try { const c = await caches.match('othercomps.json'); if (c) state.other = await c.json(); } catch {}
    }
  } finally {
    btn.disabled = false; btn.textContent = manual ? '✓ Ενημερώθηκε' : '↻ Ανανέωση';
    if (manual) setTimeout(() => (btn.textContent = '↻ Ανανέωση'), 1800);
  }
  syncClosing();
  render();
  liveScores();
}

/**
 * Σκορ κατευθείαν από το ESPN, από το κινητό: το GitHub συχνά καθυστερεί ή παραλείπει τα προγραμματισμένα
 * τρεξίματα, οπότε ένας αγώνας που τελείωσε μπορεί να μείνει ώρες χωρίς σκορ. Μόνο στη μνήμη (προσωρινό):
 * το επίσημο σκορ από το GitHub το αντικαθιστά. Αν το ESPN δεν απαντά, δεν αλλάζει τίποτα.
 */
async function liveScores() {
  // Σήματα (paper), ιστορικό μοντέλου και ό,τι έχεις στο Ημερολόγιο
  const bets = state.bets.filter((b) => b.key && b.league && !officialResult(b)).map((b) => ({ key: b.key, league: b.league, home: b.home, away: b.away, kickoff: b.kickoff }));
  const groups = liveTargets(state.paper, { entries: [...(state.history?.entries || []), ...bets] }, Date.now());
  if (!groups.length || !navigator.onLine) return;
  const scores = {}, found = [];
  await Promise.all(groups.map(async (g) => {
    try {
      const r = await fetch(espnScoreboardUrl(g.league, g.day), { cache: 'no-store' });
      if (!r.ok) return;
      for (const { target, ev } of matchEspn(parseScoreboard(await r.json()), g.targets)) { scores[target.key] = { hg: ev.hg, ag: ev.ag }; found.push({ target, ev }); }
    } catch {}
  }));
  if (!found.length) return;
  applyLive(state.paper, state.history, scores);
  // και στα αποτελέσματα του πρωταθλήματος: Ημερολόγιο, «Αποτελέσματα», προφίλ ομάδων
  for (const { target: t, ev } of found) {
    const L = state.data?.leagues?.find((l) => l.code === t.league);
    if (L && !L.results.some((x) => x.home === t.home && x.away === t.away && String(x.kickoff).slice(0, 10) === String(t.kickoff).slice(0, 10))) {
      L.results.push({ kickoff: t.kickoff, home: t.home, away: t.away, hg: ev.hg, ag: ev.ag, source: 'espn-live' });
    }
  }
  render();
}

// ---------- Render ----------
function render() {
  const win = currentWindow();
  $('#window-label').textContent = win.label;
  renderChips();
  document.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.range === state.range));
  $('#only-signals').checked = state.onlySignals;
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.view === state.view));
  $('#view-matches').hidden = state.view !== 'matches';
  $('#view-history').hidden = state.view !== 'history';
  $('#view-journal').hidden = state.view !== 'journal';
  $('#view-criteria').hidden = state.view !== 'criteria';
  $('#view-stake').hidden = state.view !== 'stake';
  renderHistory();
  renderJournal();
  renderCriteria();

  const d = state.data;
  renderStatus(d);
  if (!d || !d.leagues?.length) {
    $('#summary').innerHTML = '<div class="empty">Δεν υπάρχουν ακόμα δεδομένα. Πάτησε «Ανανέωση» όταν έχεις σύνδεση.</div>';
    $('#leagues').innerHTML = ''; $('#finished').innerHTML = ''; $('#top10').innerHTML = '';
    state.pickable = []; renderStake();
    return;
  }
  const now = Date.now();
  const all = [], finished = [];
  state.pickable = [];
  for (const L of d.leagues) {
    if (state.hidden.includes(L.code)) continue;
    const shown = state.league === 'ALL' || state.league === L.code;
    const played = new Set(L.results.map((r) => `${r.home}|${r.away}|${dayKey(r.kickoff)}`));
    for (const r of L.results) {
      const k = dayKey(r.kickoff);
      if (shown && k && k >= win.from && k <= win.to) finished.push({ ...r, league: L });
    }
    for (const f of L.fixtures) {
      const k = dayKey(f.kickoff);
      if (!k || k < win.from || k > win.to) continue;
      if (played.has(`${f.home}|${f.away}|${k}`)) continue; // ήδη ολοκληρωμένος
      const prior = L.results.filter((r) => !f.kickoff || !r.kickoff || r.kickoff < f.kickoff);
      const ev = evaluateMatch(f, prior, leagueSettings(state.settings, L.drawBase), L.prior);
      const mkey = matchKey(L.code, f.home, f.away, f.kickoff);
      const ind = liveIndicators({ code: L.code, f, prior, other: state.other?.matches || [], manual: state.manualInd[mkey] || {} });
      state.pickable.push({ key: mkey, league: L.code, leagueName: L.name, flag: L.flag, home: f.home, away: f.away, kickoff: f.kickoff, hasTime: f.hasTime !== false, pX: ev.crit.ev.pEst, odds: f.odds?.d, crit: critSnapshot(f.odds, { ...ev, ratings: matchRatings(L.code, f.home, f.away), ind }), signal: ev.signal, near: ev.near || null, pMkt: ev.noVig?.px ?? null });
      if (!shown) continue;
      const relaxed = relaxedBy(ev, f, prior, L);
      const stakes = matchStakes(L.code, prior, f.home, f.away);
      all.push({ key: mkey, f, ev, relaxed, stakes, ind, league: L, started: f.kickoff && new Date(f.kickoff).getTime() < now, id: `m-${L.code}-${slug(f.home)}-${slug(f.away)}` });
    }
  }
  // Και πρόσφατοι αγώνες του ιστορικού, για όσους καταγράφουν μετά τη σέντρα
  const since = addDays(athensParts(new Date()).key, -10);
  for (const e of state.history?.entries ?? []) {
    if (state.hidden.includes(e.league) || (dayKey(e.kickoff) || '') < since || state.pickable.some((p) => p.key === e.key)) continue;
    state.pickable.push({ key: e.key, league: e.league, leagueName: e.leagueName, flag: e.flag, home: e.home, away: e.away, kickoff: e.kickoff, hasTime: true, pX: e.pX, odds: e.odds?.d, crit: critSnapshot(e.odds) });
  }
  const ranks = signalRanking();
  for (const x of all) { const r = ranks.get(x.key); if (r) { x.rank = r.rank; x.prio = r.prio; } }
  renderTop10();
  renderSummary(all);
  renderUpcomingNote(d, all, now);
  renderLeagues(all);
  renderFinished(finished);
  renderStake();
}
/** Όταν δεν υπάρχει κανένας επόμενος αγώνας, το λέει καθαρά αντί να μοιάζει ότι κάτι χάλασε. */
function renderUpcomingNote(d, all, now) {
  if (all.some((x) => !x.started)) return;
  const future = d.leagues.filter((L) => !state.hidden.includes(L.code))
    .flatMap((L) => L.fixtures).filter((f) => f.kickoff && new Date(f.kickoff).getTime() > now)
    .sort((a, b) => a.kickoff.localeCompare(b.kickoff));
  const msg = future.length
    ? `Κανένας επόμενος αγώνας σε αυτή την περίοδο. Ο επόμενος είναι ${esc(future[0].home)} – ${esc(future[0].away)}, ${fmtKick(future[0].kickoff, future[0].hasTime)}. Δες «7 ημέρες».`
    : 'Δεν υπάρχουν ακόμη επόμενοι αγώνες. Οι αποδόσεις βγαίνουν συνήθως 4–5 μέρες πριν από τον αγώνα, και η εφαρμογή ελέγχει κάθε μέρα.';
  $('#summary').insertAdjacentHTML('afterbegin', `<div class="upcoming-note">${msg}</div>`);
}
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-');

// ---------- Χαλαρωμένα όρια ----------
// Κάθε κριτήριο και τα όρια (ρυθμίσεις) που το επηρεάζουν.
const CRIT_KEYS = {
  propensity: ['minGames', 'nGood', 'nBad'],
  px: ['pxGood', 'pxMin'],
  closeness: ['closeGood', 'closeMax'],
  under: ['underGood', 'underMin'],
  ev: ['evGood', 'evMin', 'wMarket', 'minGames'],
};
const LEVEL_RANK = { fail: 0, partial: 1, pass: 2 };
const PCT_KEYS = new Set(['pxGood', 'pxMin', 'closeGood', 'closeMax', 'underGood', 'underMin', 'evGood', 'evMin', 'wMarket']);
const customKeys = () => MODEL_KEYS.filter((k) => Number(state.settings[k]) !== DEFAULT_SETTINGS[k]);
const fmtSetting = (k, v) => (PCT_KEYS.has(k) ? `${+(v * 100).toFixed(1)}%` : String(v));
const settingLabel = (k) => (FIELDS.find((f) => f[0] === k) || [k, k])[1];

/** Αν το σήμα υπάρχει μόνο χάρη σε χαλαρωμένα όρια, επιστρέφει ποια κριτήρια/όρια το στηρίζουν. */
function relaxedBy(ev, f, prior, L) {
  const custom = customKeys();
  if (!custom.length) return null;
  const base = evaluateMatch(f, prior, leagueSettings(DEFAULT_SETTINGS, L.drawBase), L.prior);
  if (SIGNAL_ORDER[ev.signal] >= SIGNAL_ORDER[base.signal]) return null;
  const reasons = [];
  for (const [crit, keys] of Object.entries(CRIT_KEYS)) {
    const now = LEVEL_RANK[ev.crit[crit].level], was = LEVEL_RANK[base.crit[crit].level];
    const changedKeys = keys.filter((k) => custom.includes(k));
    if (changedKeys.length && (now ?? -1) > (was ?? -1)) {
      reasons.push(...changedKeys.map((k) => `${settingLabel(k)} ${fmtSetting(k, state.settings[k])} (προεπιλογή ${fmtSetting(k, DEFAULT_SETTINGS[k])})`));
    }
  }
  return { baseSignal: base.signal, reasons: [...new Set(reasons)] };
}

function renderStatus(d) {
  const msgs = [];
  const custom = customKeys();
  if (custom.length) msgs.push(`Χρησιμοποιείς προσαρμοσμένα όρια: ${custom.map((k) => `${settingLabel(k)} ${fmtSetting(k, state.settings[k])}`).join(' · ')}. Τα σήματα που υπάρχουν μόνο χάρη σε αυτά έχουν σήμανση ⚠.`);
  if (state.offline) msgs.push(d ? `Χωρίς σύνδεση. Βλέπεις τα αποθηκευμένα δεδομένα της ${fmtStamp(d.generatedAt)}.` : 'Χωρίς σύνδεση και χωρίς αποθηκευμένα δεδομένα.');
  if (d) {
    const ageDays = (Date.now() - new Date(d.generatedAt).getTime()) / 864e5;
    if (ageDays > STALE_DAYS) msgs.push(`Τα δεδομένα είναι ${Math.floor(ageDays)} ημερών. Η αυτόματη ενημέρωση ίσως δεν έτρεξε.`);
    const lbl = (c) => (c ? `${c.slice(0, 2)}/${c.slice(2)}` : '');
    if (d.season && d.seasonAuto === false) msgs.push(`Σεζόν ${lbl(d.season)} επιλεγμένη χειροκίνητα στην τελευταία ενημέρωση.`);
    const waiting = d.leagues.filter((L) => L.resultsStatus === 'waiting' && !state.hidden.includes(L.code));
    if (waiting.length) msgs.push(`Νέα σεζόν ${lbl(d.season)}: ακόμη χωρίς φετινά αποτελέσματα σε ${waiting.map((L) => L.name).join(', ')}. Το προφίλ Χ στηρίζεται στην περσινή σεζόν, και η εφαρμογή περνάει μόνη της στα νέα αποτελέσματα μόλις ανέβουν.`);
    for (const L of d.leagues) {
      if (L.resultsStatus === 'missing') msgs.push(L.prior ? `${L.name}: τα φετινά αποτελέσματα δεν κατέβηκαν, το προφίλ Χ στηρίζεται στην περσινή σεζόν.` : `${L.name}: τα αποτελέσματα σεζόν δεν βρέθηκαν, άρα το προφίλ Χ είναι άγνωστο.`);
      else if (L.resultsStatus === 'stale') msgs.push(`${L.name}: αποτελέσματα από προηγούμενη λήψη (${fmtStamp(L.resultsUpdatedAt)}).`);
      if (L.fixturesStatus === 'missing') msgs.push(`${L.name}: πρόγραμμα και αποδόσεις εκκρεμούν.`);
      else if (L.fixturesStatus === 'stale') msgs.push(`${L.name}: αποδόσεις από προηγούμενη λήψη (${fmtStamp(L.fixturesUpdatedAt)}).`);
    }
  }
  $('#status').innerHTML = msgs.map((m) => `<p>${esc(m)}</p>`).join('');
}

function renderChips() {
  const leagues = (state.data?.leagues ?? []).filter((l) => !state.hidden.includes(l.code));
  if (state.league !== 'ALL' && !leagues.some((l) => l.code === state.league)) state.league = 'ALL';
  const items = [{ code: 'ALL', name: 'Όλα' }, ...leagues];
  $('#league-chips').innerHTML = items.map((l) => `<button class="chip ${state.league === l.code ? 'on' : ''}" data-league="${esc(l.code)}">${l.flag ? esc(l.flag) + ' ' : ''}${esc(l.name)}</button>`).join('');
}

// ---------- Top 10 Χ: μία λίστα, όλοι οι αγώνες (σήμα ή όχι), από το πιο πιθανό Χ ----------
const TOP_X = 10;
const cardId = (code, home, away) => `m-${code}-${slug(home)}-${slug(away)}`;
const MOVE_ICON = { up: '▲', down: '▼', same: '=' };
/** «Παρασκευή @3,00 → τώρα @2,85 ▼5%»: η απόδοση Χ (μέσος όρος αγοράς) από το κλείδωμα της Παρασκευής ως την τελευταία ενημέρωση. */
function moveLine(m) {
  const mv = oddsMove(state.paper, m.key, m.mkt);
  if (!mv) return '';
  const pc = mv.dir === 'same' ? 'ίδια' : `${MOVE_ICON[mv.dir]}${Math.round(Math.abs(mv.pct) * 100)}%`;
  return `<span class="top-move ${mv.dir}${mv.notable ? ' notable' : ''}">Παρ. @${esc(fmtNum(mv.from))} → τώρα @${esc(fmtNum(mv.to))} · ${pc}</span>`;
}
function renderTop10() {
  const pool = (state.pickable || []).filter((m) => state.league === 'ALL' || m.league === state.league)
    .map((m) => ({ ...m, mkt: m.odds, odds: stakeOdds(m) }));
  const top = topX(pool, state.criteria?.leagues?.ALL?.crit, Date.now(), TOP_X);
  const where = state.league === 'ALL' ? 'όλα τα πρωταθλήματα που βλέπεις' : (state.data.leagues.find((l) => l.code === state.league)?.name || '');
  const tag = (m) => (m.signal === 'FULL' || m.signal === 'STRONG' ? `<span class="badge ${m.signal}">${SIGNAL_LABEL[m.signal]}</span>` : m.near ? '<span class="badge NEAR">ΠΑΡΑ ΛΙΓΟ</span>' : '');
  const pct1 = (x) => `${(x * 100).toFixed(1).replace('.', ',')}%`;
  const row = (m) => `<li><a href="#${cardId(m.league, m.home, m.away)}" data-top="${esc(m.league)}">
      <span class="top-no">${m.rank}</span>
      <span class="top-main"><span class="teams">${esc(m.home)} – ${esc(m.away)}</span>
        <span class="muted small">${esc(m.flag || '')} ${esc(m.leagueName || '')} · ${esc(fmtKick(m.kickoff, m.hasTime))}${m.odds > 1 ? ` · @${esc(fmtNum(m.odds))}` : ''} ${tag(m)}</span>
        ${moveLine(m)}</span>
      <span class="top-pct">${pct1(m.prio.score)}</span></a></li>`;
  $('#top10').innerHTML = `<h2>🏆 Top ${TOP_X} Χ <span class="muted small">${esc(state.range === 'week' ? '7 ημέρες' : 'Σαββατοκύριακο')}</span></h2>
    ${top.length ? `<ol class="top-list">${top.map(row).join('')}</ol>
    <p class="muted small">Από το πιο πιθανό Χ στο λιγότερο, ανάμεσα σε όλους τους αγώνες (${esc(where)}) που δεν έχουν ξεκινήσει, είτε είναι σήμα είτε όχι. Το ποσοστό λέει πόσο συχνά ήρθε Χ σε παρόμοιους αγώνες των τελευταίων σεζόν. Αγώνες χωρίς απόδοση Χ δεν μπαίνουν ακόμη.</p>
    ${top.some((m) => oddsMove(state.paper, m.key, m.mkt)) ? `<p class="muted small">«Παρ. → τώρα»: η απόδοση Χ (μέσος όρος αγοράς) όταν κλείδωσε η λίστα την Παρασκευή και στην τελευταία ενημέρωση (${esc(fmtStamp(state.data.generatedAt))}). ▼ = η απόδοση έπεσε, η αγορά βλέπει το Χ πιο πιθανό. ▲ = ανέβηκε, το βλέπει λιγότερο πιθανό. Με έντονο όσα άλλαξαν ${Math.round(MOVE_NOTABLE * 100)}% ή περισσότερο. Σάββατο και Κυριακή οι αποδόσεις ενημερώνονται περίπου ανά 2 ώρες· άνοιξε το app ή πάτα «Ανανέωση» λίγο πριν τη σέντρα.</p>` : ''}`
    : '<p class="muted small">Κανένας αγώνας με απόδοση Χ που δεν έχει ξεκινήσει σε αυτή την περίοδο.</p>'}`;
}
$('#top10').addEventListener('click', (e) => {
  const a = e.target.closest('[data-top]'); if (!a) return;
  const id = a.getAttribute('href').slice(1);
  if (!document.getElementById(id) && state.onlySignals) { state.onlySignals = false; store.set('ds.onlySignals', false); render(); }
  const el = document.getElementById(id);
  if (el) { e.preventDefault(); el.scrollIntoView({ block: 'start', behavior: 'smooth' }); if (el.tagName === 'DETAILS') el.open = true; }
});

const nearLine = (x) => `<li><a href="#${x.id}"><span class="badge NEAR">ΠΑΡΑ ΛΙΓΟ · κόπηκε: ${esc(CRIT_LABEL[x.ev.near])}</span><span class="teams">${esc(x.f.home)} – ${esc(x.f.away)}</span><span class="muted small">${esc(x.league.name)} · ${esc(fmtKick(x.f.kickoff, x.f.hasTime))}</span></a></li>`;
const SIG_SORTS = [['x', 'Πιο πιθανό Χ'], ['tier', 'FULL πρώτα'], ['time', 'Ώρα αγώνα']];
const TOP_N = 3;
const byKick = (a, b) => String(a.f.kickoff).localeCompare(String(b.f.kickoff));
const byRank = (a, b) => (a.rank ?? 999) - (b.rank ?? 999) || byKick(a, b);
/** Σειρά σημάτων στη Σύνοψη. Όσα ξεκίνησαν πάνε πάντα στο τέλος (δεν παίζονται πια). */
function sortSignals(list, mode) {
  const cmp = mode === 'time' ? byKick : mode === 'tier' ? (a, b) => SIGNAL_ORDER[a.ev.signal] - SIGNAL_ORDER[b.ev.signal] || byRank(a, b) : byRank;
  return [...list].sort((a, b) => (a.started - b.started) || cmp(a, b));
}
function renderSummary(all) {
  const full = all.filter((x) => x.ev.signal === 'FULL');
  const strong = all.filter((x) => x.ev.signal === 'STRONG');
  const near = all.filter((x) => x.ev.signal === 'NONE' && x.ev.near);
  const none = all.length - full.length - strong.length;
  const mode = SIG_SORTS.some(([k]) => k === state.sigSort) ? state.sigSort : 'x';
  const rankTag = (x) => (x.rank ? `<span class="rank ${x.rank <= TOP_N ? 'top' : ''}" title="Θέση στην κατάταξη">#${x.rank}</span>` : '');
  const chance = (x) => (x.prio?.score != null ? ` · Χ <span class="xchance">~${(x.prio.score * 100).toFixed(1).replace('.', ',')}%</span>` : '');
  const line = (x) => `<li class="${x.rank && x.rank <= TOP_N ? 'top3' : ''}${x.started ? ' started' : ''}"><a href="#${x.id}">${rankTag(x)}<span class="badge ${x.ev.signal}">${SIGNAL_LABEL[x.ev.signal]}</span>${x.relaxed ? '<span class="badge RELAXED">⚠ χαλαρωμένο όριο</span>' : ''}<span class="teams">${esc(x.f.home)} – ${esc(x.f.away)}</span><span class="muted small">${esc(x.league.name)} · ${esc(fmtKick(x.f.kickoff, x.f.hasTime))}${x.started ? ' · ξεκίνησε' : chance(x)}</span></a></li>`;
  const sorted = sortSignals([...full, ...strong], mode);
  const sortRow = sorted.length > 1 ? `<div class="sort-row" role="group" aria-label="Σειρά σημάτων"><span class="muted small">Σειρά:</span>${SIG_SORTS.map(([k, l]) => `<button type="button" class="chip ${mode === k ? 'on' : ''}" data-sigsort="${k}" aria-pressed="${mode === k}">${l}</button>`).join('')}</div>` : '';
  const hasScore = sorted.some((x) => x.prio?.score != null);
  const note = sorted.length ? `<p class="muted small">#1 = το πιο ισχυρό σήμα, δηλαδή το πιο πιθανό Χ${hasScore && state.criteria ? ' (σε παρόμοιους αγώνες των τελευταίων σεζόν ήρθε Χ τόσο συχνά)' : ' (πιθανότητα Χ της αγοράς)'}. Τα ${TOP_N} πρώτα έχουν χρωματιστή γραμμή. Η αρίθμηση μετράει όλα τα πρωταθλήματα που βλέπεις και είναι ίδια με την «Κατανομή».</p>` : '';
  $('#summary').innerHTML = `
    <h2>Σύνοψη</h2>
    <div class="counts">
      <span class="badge FULL">FULL: ${full.length}</span>
      <span class="badge STRONG">STRONG: ${strong.length}</span>
      <span class="badge NONE">NO SIGNAL: ${none}</span>
      <span class="badge NEAR">ΠΑΡΑ ΛΙΓΟ: ${near.length}</span>
    </div>
    ${sortRow}
    ${sorted.length ? `<ul>${sorted.map(line).join('')}</ul>${note}<button type="button" class="btn wide stake-go" data-goto="stake">💶 Κατανομή ποσού στα σήματα →</button>` : `<p class="muted small">${all.length ? 'Κανένα FULL ή STRONG σήμα σε αυτή την περίοδο.' : 'Δεν υπάρχουν αγώνες με πρόγραμμα σε αυτή την περίοδο.'}</p>`}
    ${near.length ? `<h3 class="sub">Παρά λίγο <span class="muted small">(κόβονται σε ένα μόνο κριτήριο, δεν είναι σήμα)</span></h3><ul>${near.map(nearLine).join('')}</ul>` : ''}
    ${alertsHtml()}
    <p class="muted small">Ενημέρωση δεδομένων: ${esc(fmtStamp(state.data.generatedAt))}</p>`;
}

// ---------- Τελευταίες αλλαγές (ό,τι στέλνουν οι ειδοποιήσεις, και χωρίς ntfy) ----------
const ALERT_ICON = { new: '🆕', upgrade: '⬆️', rise: '📈', lost: '⚠️' };
function alertText(a) {
  const m = `${a.home} – ${a.away}`;
  const odds = a.odds ? ` · Χ ${odds2(a.odds)}${a.book ? ` (${a.book})` : ''}` : '';
  if (a.type === 'new') return `Νέο ${a.signal}: ${m}${odds}`;
  if (a.type === 'upgrade') return `Έγινε FULL: ${m}${odds}`;
  if (a.type === 'rise') return `Χ ${odds2(a.prevOdds)} → ${odds2(a.odds)}${a.book ? ` (${a.book})` : ''}: ${m}`;
  return `Δεν είναι πια σήμα (ήταν ${a.prevSignal}): ${m}`;
}
function recentAlerts() {
  const since = Date.now() - 7 * 864e5;
  return (state.alerts?.log || []).filter((a) => Date.parse(a.at) > since && !state.hidden.includes(a.league));
}
function alertsHtml() {
  const list = recentAlerts();
  if (!list.length) return '';
  const rows = list.slice(0, 15).map((a) => `<li><span>${ALERT_ICON[a.type] || '•'}</span><div>${esc(alertText(a))}<div class="muted small">${esc(a.leagueName || '')} · αγώνας ${esc(fmtKick(a.kickoff))} · ενημέρωση ${esc(fmtStamp(a.at))}</div></div></li>`).join('');
  return `<details class="alerts-box"><summary>🔔 Τελευταίες αλλαγές (${list.length})</summary><ul class="alerts-list">${rows}</ul>
    <p class="muted small">Νέα σήματα, άνοδος απόδοσης Χ ≥5% και σήματα που χάθηκαν, με τα προεπιλεγμένα όρια. Τα ίδια έρχονται και ως ειδοποίηση στο κινητό, αν τη ρυθμίσεις στις ⚙.</p></details>`;
}

function renderLeagues(all) {
  const groups = new Map();
  for (const x of all) {
    if (state.onlySignals && x.ev.signal === 'NONE' && !x.ev.near) continue;
    if (!groups.has(x.league.code)) groups.set(x.league.code, { league: x.league, items: [] });
    groups.get(x.league.code).items.push(x);
  }
  const order = (state.data.leagues || []).map((l) => l.code).filter((c) => !state.hidden.includes(c) && (state.league === 'ALL' || c === state.league));
  const html = order.map((code) => {
    const L = state.data.leagues.find((l) => l.code === code);
    const g = groups.get(code);
    const items = g ? g.items.sort((a, b) => String(a.f.kickoff).localeCompare(String(b.f.kickoff))) : [];
    const body = items.length ? items.map(card).join('') : `<div class="empty">${state.onlySignals ? 'Κανένα σήμα.' : L.fixtures.length ? 'Κανένας αγώνας σε αυτή την περίοδο.' : 'Το πρόγραμμα και οι αποδόσεις εκκρεμούν. Βγαίνουν συνήθως 4–5 μέρες πριν από τον αγώνα, και η εφαρμογή ελέγχει κάθε μέρα.'}</div>`;
    return `<section class="league"><div class="league-head"><h2>${esc(L.flag)} ${esc(L.name)}</h2><span class="muted small">${items.length} αγώνες</span></div>${body}</section>`;
  }).join('');
  $('#leagues').innerHTML = html;
}

function oddsVerdict(p, raw) {
  const odds = parseFloat(String(raw || '').replace(',', '.'));
  if (!(odds > 1)) return `Γράψε την απόδοση Χ της εταιρείας σου. Αξίζει από <b>${fmtNum(1.03 / p)}</b> και πάνω.`;
  const v = valueForOdds(p, odds, state.settings);
  if (v.ev <= 0) return `<span class="lv-fail">✗ Δεν αξίζει (EV ${fmtSigned(v.ev)}). Χρειάζεσαι από ${fmtNum(1.03 / p)} και πάνω.</span>`;
  const stake = v.stake != null ? ` · Πρόταση: <b>${v.stake.toFixed(2)}€</b> (${Math.round(state.settings.kelly * 100)}% Kelly)` : state.settings.bank > 0 ? '' : ' · Όρισε ταμείο στις ⚙ για πρόταση ποσού';
  return `<span class="${v.ev >= 0.03 ? 'lv-pass' : 'lv-partial'}">${v.ev >= 0.03 ? '✓ Αξίζει' : '≈ Οριακή αξία'} (EV ${fmtSigned(v.ev)})</span>${stake}`;
}
function myOddsBox(key, p) {
  if (!(p > 0)) return '';
  const val = state.myOdds[key] ?? '';
  return `<div class="myodds"><label>Η απόδοσή μου στο Χ <input type="text" inputmode="decimal" data-myodds="${esc(key)}" data-p="${p}" value="${esc(val)}" placeholder="π.χ. 3.40"></label><div class="verdict">${oddsVerdict(p, val)}</div></div>`;
}

// ---------- Σύγκριση στοιχηματικών ----------
const pct1 = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}%`;
/** Μία γραμμή στην κάρτα (χωρίς άνοιγμα): ποια εταιρεία δίνει τα περισσότερα στο Χ. */
const odds2 = (x) => (x == null ? '—' : Number(x).toFixed(2));
const saveBookOdds = () => store.set('ds.bookOdds', state.bookOdds);
/** Οι αποδόσεις του αγώνα μαζί με όσες έγραψε ο χρήστης (η δική του τιμή υπερισχύει). */
function withManual(o, key) {
  const man = {};
  for (const [n, v] of Object.entries(state.bookOdds[key] || {})) { const x = parseNum(v); if (x > 1) man[n] = x; }
  return { odds: { ...o, books: { ...(o.books || {}), ...man } }, manual: new Set(Object.keys(man)) };
}
function bookLine(o, key) {
  const { odds } = withManual(o, key);
  const c = compareBooks(odds, state.myBooks);
  const bookies = c.rows.filter((r) => !r.exchange);
  if (!c.best) return `<div class="book-line" data-bookline="${esc(key)}"></div>`;
  const wrap = (html) => `<div class="book-line" data-bookline="${esc(key)}">${html}</div>`;
  if (bookies.length === 1) return wrap(`🏷 <b>${esc(c.best.name)} ${odds2(c.best.odds)}</b> <span class="muted">(μόνο αυτή προς το παρόν)</span>`);
  const vs = (b) => (c.avg ? ` <span class="muted">(${pct1(b.odds / c.avg - 1)} από τον μέσο όρο)</span>` : '');
  if (state.myBooks.length && !c.bestMine) return wrap(`🏷 Καλύτερη: <b>${esc(c.best.name)} ${odds2(c.best.odds)}</b>${vs(c.best)} <span class="muted">· γράψε τις δικές σου στην «Ανάλυση»</span>`);
  const b = state.myBooks.length ? c.bestMine : c.best;
  const who = state.myBooks.length ? 'Καλύτερη από τις δικές σου' : 'Καλύτερη εταιρεία';
  const other = state.myBooks.length && c.best && c.best.odds > b.odds + 1e-9 ? ` <span class="muted">· αγορά: ${esc(c.best.name)} ${odds2(c.best.odds)}</span>` : '';
  return wrap(`🏷 ${who}: <b>${esc(b.name)} ${odds2(b.odds)}</b>${vs(b)}${other}`);
}
function booksHtml(o, key) {
  const { odds, manual } = withManual(o, key);
  const c = compareBooks(odds, state.myBooks);
  const auto = o.books || {};
  const inputs = state.myBooks.length ? `<div class="mybook-odds"><p class="small"><b>Οι αποδόσεις Χ στις εταιρείες σου</b> <span class="muted">(τις γράφεις εσύ, μένουν μόνο σε αυτό το κινητό)</span></p>
      <div class="mybook-grid">${state.myBooks.map((n) => `<label>${esc(n)}<input type="text" inputmode="decimal" autocomplete="off" data-bookodds="${esc(key)}" data-book-name="${esc(n)}" value="${esc(state.bookOdds[key]?.[n] ?? '')}" placeholder="${auto[n] ? odds2(auto[n]) : 'π.χ. 3.40'}"></label>`).join('')}</div></div>` : '';
  const rows = c.rows.map((r) => `<tr class="${r.best ? 'best' : ''}${r.mine ? '' : ' not-mine'}"><td>${r.best ? '★ ' : ''}${esc(r.name)}${r.exchange ? ' <small class="muted">ανταλλακτήριο</small>' : ''}${manual.has(r.name) ? ' <small class="muted">δική σου</small>' : ''}</td><td class="num">${odds2(r.odds)}</td><td class="num ${r.vsAvg > 0.005 ? 'lv-pass' : r.vsAvg < -0.005 ? 'lv-fail' : ''}">${r.vsAvg == null ? '—' : pct1(r.vsAvg)}</td></tr>`).join('');
  const table = c.rows.length ? `<table class="jtable books-table"><thead><tr><th>Εταιρεία</th><th class="num">Χ</th><th class="num">vs μέσο</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="muted small">Μέσος όρος αγοράς: ${c.avg ? odds2(c.avg) : 'εκκρεμεί'}${c.marketMax ? ` · Μέγιστη αγοράς: ${odds2(c.marketMax)} (από όλη την αγορά, δεν λέει ποια εταιρεία)` : ''}.
    Το ανταλλακτήριο (Betfair Exchange) φαίνεται πριν από την προμήθεια, γι' αυτό δεν μετράει ως «καλύτερη». ${state.myBooks.length ? 'Με γκρι: εταιρείες που δεν έχεις.' : 'Διάλεξε τις εταιρείες σου στις ⚙.'}</p>`
    : '<p class="muted small">Δεν υπάρχουν ακόμη αποδόσεις ανά εταιρεία για αυτόν τον αγώνα. Έρχονται όταν το football-data ανεβάσει τον αγώνα (συνήθως Πέμπτη/Παρασκευή).</p>';
  return `<div class="books-box" data-booksbox="${esc(key)}"><h3>Σύγκριση στοιχηματικών (Χ)</h3>${inputs}${table}</div>`;
}
// Όταν γράφεις απόδοση σε δική σου εταιρεία: ανανεώνεται μόνο αυτή η κάρτα (μένει ανοιχτή) και
// η «Η απόδοσή μου στο Χ» παίρνει την καλύτερη από τις δικές σου.
const cardOdds = new Map();
document.addEventListener('change', (e) => {
  const key = e.target.dataset?.bookodds; if (!key) return;
  const name = e.target.dataset.bookName, v = e.target.value.trim();
  const x = parseNum(v);
  if (v && !(x > 1)) { e.target.classList.add('bad'); return; }
  e.target.classList.remove('bad');
  state.bookOdds[key] = { ...(state.bookOdds[key] || {}) };
  if (v) state.bookOdds[key][name] = v; else delete state.bookOdds[key][name];
  if (!Object.keys(state.bookOdds[key]).length) delete state.bookOdds[key];
  saveBookOdds();
  const mine = Object.values(state.bookOdds[key] || {}).map(parseNum).filter((y) => y > 1);
  const my = document.querySelector(`[data-myodds="${CSS.escape(key)}"]`);
  if (mine.length) {
    state.myOdds[key] = String(Math.max(...mine)); store.set('ds.myOdds', state.myOdds);
    if (my) { my.value = state.myOdds[key]; my.closest('.myodds').querySelector('.verdict').innerHTML = oddsVerdict(parseFloat(my.dataset.p), my.value); }
  }
  const o = cardOdds.get(key); if (!o) return;
  const line = document.querySelector(`[data-bookline="${CSS.escape(key)}"]`); if (line) line.outerHTML = bookLine(o, key);
  const box = document.querySelector(`[data-booksbox="${CSS.escape(key)}"]`);
  if (box) {
    const focusName = document.activeElement?.dataset?.bookName;
    box.outerHTML = booksHtml(o, key);
    if (focusName) document.querySelector(`[data-booksbox="${CSS.escape(key)}"] [data-book-name="${CSS.escape(focusName)}"]`)?.focus();
  }
});

// ---------- Πριν τον αγώνα: βαθμολογία, κίνητρο, ειδήσεις, καιρός ----------
function stakesNote(st) {
  if (!st?.one && !st?.both) return '';
  const b = st.one ? STAKES_BACKTEST.one : STAKES_BACKTEST.both;
  const who = st.both ? 'Καμία από τις δύο ομάδες δεν παίζει πια για κάτι' : `Μόνο η μία ομάδα παίζει ακόμα για κάτι (η ${esc(st.home.nothing ? st.home.team : st.away.team)} όχι)`;
  return `<div class="stakes-note${st.one ? ' warn' : ''}">${st.one ? '⚠' : 'ℹ'} ${who}. Σε 5 σεζόν, ${b.n} τέτοιοι αγώνες έφεραν Χ ${Math.round(b.x * 100)}%, ενώ η αγορά περίμενε ${Math.round(b.market * 100)}%.${st.both ? ' Μικρό δείγμα, δεν είναι αξιόπιστη διαφορά.' : ''}</div>`;
}
function preMatchHtml(x) {
  const { f, stakes: st } = x;
  const line = (t) => `${esc(t.team)}: ${t.pos}η με ${t.pts} βαθμούς${t.remaining != null ? `, μένουν ${t.remaining} αγώνες` : ''}${t.nothing ? ' · <b>δεν παίζει πια για κάτι</b>' : ''}`;
  const table = st?.home && st?.away ? `<ul class="plain"><li>${line(st.home)}</li><li>${line(st.away)}</li>
      <li class="muted small">${st.zoneKnown ? '«Δεν παίζει πια για κάτι» σημαίνει ότι μαθηματικά δεν φτάνει σε διακρίσεις ή άνοδο και δεν κινδυνεύει να πέσει. Εμφανίζεται συνήθως στις τελευταίες αγωνιστικές.' : 'Σε αυτό το πρωτάθλημα (play-off / play-out) το βαθμολογικό κίνητρο δεν υπολογίζεται αυτόματα.'}</li></ul>` : '<p class="muted small">Βαθμολογία: δεν υπάρχουν ακόμη αρκετά αποτελέσματα.</p>';
  const news = (f.news || []).map((n) => `<li><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a> <span class="muted small">${esc(fmtStamp(n.at))}</span></li>`).join('');
  const q = encodeURIComponent(`${f.home} ${f.away}`);
  const venue = f.venue?.city ? `${f.venue.name ? esc(f.venue.name) + ', ' : ''}${esc(f.venue.city)}` : '';
  return `<h3>Πριν τον αγώνα</h3>
    ${table}
    ${news ? `<p class="small"><b>Ειδήσεις</b> <span class="muted">(ESPN, στα αγγλικά, τελευταίες 5 μέρες)</span></p><ul class="plain news-list">${news}</ul>` : ''}
    <div class="pre-actions">
      ${venue && f.kickoff ? `<button type="button" class="btn" data-weather="${esc(f.venue.city)}|${esc(f.venue.country || '')}|${esc(f.kickoff)}">☁ Καιρός στο γήπεδο</button>` : ''}
      <a class="btn" href="https://news.google.com/search?q=${q}&hl=el&gl=GR&ceid=GR:el" target="_blank" rel="noopener">🔎 Ειδήσεις (Google)</a>
    </div>
    <div class="weather-out small" aria-live="polite">${venue ? `<span class="muted">Γήπεδο: ${venue}</span>` : '<span class="muted">Το γήπεδο δεν είναι γνωστό, οπότε δεν υπάρχει πρόγνωση καιρού.</span>'}</div>
    <p class="muted small">Τραυματισμοί και αποστολές: δεν υπάρχει δωρεάν αξιόπιστη πηγή, γι' αυτό δεν εμφανίζονται αυτόματα. Ρίξε μια ματιά στις ειδήσεις λίγο πριν παίξεις, γιατί η αγορά τα περνάει γρήγορα στις αποδόσεις.</p>`;
}
async function showWeather(btn) {
  const [city, country, kickoff] = btn.dataset.weather.split('|');
  const out = btn.closest('.detail').querySelector('.weather-out');
  if (tooFar(kickoff)) { out.textContent = 'Η πρόγνωση βγαίνει έως 15 μέρες πριν. Δες ξανά αργότερα.'; return; }
  btn.disabled = true; out.textContent = 'Φόρτωση πρόγνωσης…';
  try {
    const gk = `ds.geo.${city}|${country}`;
    let place = store.get(gk, null);
    if (!place) {
      const g = await fetch(geocodeUrl(city)); if (!g.ok) throw new Error(`HTTP ${g.status}`);
      place = pickPlace(await g.json(), country);
      if (!place) { out.textContent = `Δεν βρέθηκε η πόλη «${city}».`; return; }
      store.set(gk, place);
    }
    const r = await fetch(forecastUrl(place, kickoff)); if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const w = weatherText(pickHour(await r.json(), kickoff));
    out.innerHTML = `<b>${esc(fmtKick(kickoff))}, ${esc(city)}:</b> ${esc(w.text)}${w.rough ? '<br><span class="lv-partial">Δύσκολες συνθήκες (δυνατή βροχή ή αέρας): συνήθως λίγο λιγότερα γκολ. Η επίδραση είναι μικρή και η αγορά συνήθως την έχει ήδη υπολογίσει.</span>' : ''} <span class="muted">(Open-Meteo)</span>`;
  } catch {
    out.textContent = 'Η πρόγνωση δεν φορτώθηκε τώρα. Δοκίμασε ξανά σε λίγο.';
  } finally { btn.disabled = false; }
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-weather]'); if (b) { e.preventDefault(); showWeather(b); } });

/** Elo και xG των δύο ομάδων από το criteria.json (ενημερώνεται μία φορά τη μέρα). */
function matchRatings(code, home, away) {
  const R = state.criteria?.ratings?.[code];
  return R && (R[home] || R[away]) ? { home: R[home] || null, away: R[away] || null } : null;
}

/** «Σε αγώνες σαν αυτόν ήρθε Χ τόσο συχνά», από τον πίνακα της καρτέλας Κριτήρια. */
function histRate(key, v) {
  const t = state.criteria?.leagues?.ALL?.crit?.find((c) => c.key === key);
  const r = t ? rateAt(t.buckets, v) : null;
  return r == null ? '' : ` · σε τέτοιους αγώνες ήρθε Χ ~${Math.round(r * 100)} στους 100`;
}

function equivHtml(x) {
  const { f } = x, code = x.league.code, r = matchRatings(code, f.home, f.away);
  const v = ratingCrit(r?.home, r?.away);
  const p1 = x.ev.noVig?.p1, p2 = x.ev.noVig?.p2;
  const link = XG_LINKS[code];
  const xgLine = (name, t) => (t?.xgN ? `${esc(name)}: δημιουργεί ${fmtNum(t.xgF, 2)} · δέχεται ${fmtNum(t.xgA, 2)} xG ανά αγώνα (τελευταίοι ${t.xgN})` : `${esc(name)}: λίγοι αγώνες με σουτ ακόμα`);
  return `<h3>Ισοδυναμία ομάδων & xG</h3>
      <ul class="plain">
        <li><b>Από τις αποδόσεις</b>: 1 ${esc(fmtPct(p1))} vs 2 ${esc(fmtPct(p2))}${p1 != null && p2 != null ? ` · διαφορά ${esc(fmtPct(Math.abs(p1 - p2)))}${histRate('close', Math.abs(p1 - p2))}` : ''}</li>
        <li><b>Από τα αποτελέσματα (Elo)</b>: ${r?.home && r?.away ? `${esc(f.home)} ${r.home.elo} · ${esc(f.away)} ${r.away.elo}${v.elo != null ? ` · διαφορά με την έδρα <b>${Math.round(v.elo)}</b>${esc(histRate('elo', v.elo))}` : ' · λίγοι αγώνες ακόμα'}` : 'δεν βρέθηκαν οι ομάδες'}</li>
        <li>${xgLine(f.home, r?.home)}</li><li>${xgLine(f.away, r?.away)}</li>
        <li><b>Αναμενόμενα γκολ αγώνα (xG)</b>: ${v.xg != null ? `<b>${esc(v.xg.toFixed(1))}</b>${esc(histRate('xg', v.xg))}` : 'εκκρεμεί'}</li>
      </ul>
      <p class="muted small">Elo: βαθμοί από τα αποτελέσματα (μέσος όρος 1500), χωρίς αποδόσεις. xG: εκτίμηση από τα σουτ (κάθε σουτ ~0,03 γκολ, στην εστία ~0,25 ακόμα), γιατί το επίσημο xG δεν κατεβαίνει αυτόματα και δεν υπάρχει δωρεάν για τη Super League. Ενημερώνονται μία φορά τη μέρα. Επίσημο xG για να το δεις μόνος σου: <a href="${esc(link.url)}" target="_blank" rel="noopener">${esc(link.name)}</a>.</p>`;
}

// ---------- Νέοι δείκτες: κίνηση, εταιρείες, κίνητρο, κούραση, ντέρμπι, απουσίες ----------
const COMP_LABEL = {
  league: 'πρωτάθλημα', manual: 'δική σου σημείωση', 'uefa.champions': 'Champions League', 'uefa.europa': 'Europa League', 'uefa.europa.conf': 'Conference League',
  'uefa.champions_qual': 'Champions League (προκρ.)', 'uefa.europa_qual': 'Europa League (προκρ.)', 'uefa.europa.conf_qual': 'Conference League (προκρ.)',
  'eng.fa': 'Κύπελλο Αγγλίας', 'eng.league_cup': 'Λιγκ Καπ', 'esp.copa_del_rey': 'Κύπελλο Ισπανίας', 'ita.coppa_italia': 'Κύπελλο Ιταλίας',
  'fra.coupe_de_france': 'Κύπελλο Γαλλίας', 'sco.tennents': 'Κύπελλο Σκωτίας', 'sco.cis': 'Λιγκ Καπ Σκωτίας', 'sco.challenge': 'Challenge Cup',
};
const ppTxt = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(1).replace('.', ',')}`;
const dayTxt = (iso) => (iso ? new Intl.DateTimeFormat('el-GR', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'numeric' }).format(new Date(iso)) : '');
/** Η ετυμηγορία του ελέγχου για έναν δείκτη (από την καρτέλα Κριτήρια). */
const indNote = (k) => (CRIT_BY_KEY[k]?.note ? `<div class="muted small">${esc(CRIT_BY_KEY[k].note)}</div>` : '');
function indicatorsHtml(x) {
  const { f, ind } = x;
  if (!ind) return '';
  const key = matchKey(x.league.code, f.home, f.away, f.kickoff);
  const man = state.manualInd[key] || {};
  const d = ind.detail;
  const chk = (field, label, on) => `<label class="ind-toggle"><input type="checkbox" data-ind="${esc(key)}" data-ind-field="${field}" ${on ? 'checked' : ''}> ${label}</label>`;
  // 1. Κίνηση
  const moveLines = d.moves.length ? d.moves.map((m) => `<li>${esc(m.src)}: Χ ${odds2(m.open.d)}${m.open.at ? ` (${esc(dayTxt(m.open.at))})` : ' (άνοιγμα)'} → ${odds2(m.now.d)}${m.current ? ' τώρα' : ''} · πιθανότητα Χ <b class="${m.move >= 0.02 ? 'lv-pass' : m.move <= -0.02 ? 'lv-fail' : ''}">${ppTxt(m.move)}</b> μον.${m.move >= 0.005 ? ' (το Χ έπεσε)' : m.move <= -0.005 ? ' (το Χ ανέβηκε)' : ' (σταθερό)'}</li>`).join('')
    : '<li class="muted">Δεν έχουμε ακόμα πρώτη απόδοση γι\' αυτόν τον αγώνα. Καταγράφεται από την πρώτη ενημέρωση που τον βλέπει.</li>';
  // 2. Εταιρείες
  const b = d.books;
  const mine = Object.entries(state.bookOdds[key] || {}).map(([n, v]) => [n, parseNum(v)]).filter(([, v]) => v > 1);
  const mineTxt = b.avg && mine.length ? `<li>Οι δικές σου: ${mine.map(([n, v]) => `${esc(n)} ${odds2(v)} (<b class="${v / b.avg - 1 >= 0.05 ? 'lv-pass' : ''}">${ppTxt(v / b.avg - 1)}%</b>)`).join(' · ')} σε σχέση με τον μέσο όρο</li>` : '';
  const sharpTxt = d.sharp?.px != null && d.sharp.pxAvg != null ? `<li>${esc(d.sharp.src)}: πιθανότητα Χ ${fmtPct(d.sharp.px)} vs εταιρείες ${fmtPct(d.sharp.pxAvg)} → <b class="${ind.sharp >= 0.01 ? 'lv-pass' : ind.sharp <= -0.01 ? 'lv-fail' : ''}">${ppTxt(ind.sharp)}</b> μον.${esc(histRate('sharp', ind.sharp))}</li>` : '';
  // 4. Κούραση
  const restLine = (team, side, tiredField) => {
    const r = side.rest, n = side.next;
    return `<li>${esc(team)}: ${r ? `${r.days >= 14 ? '14+' : r.days} μέρες ξεκούραση (τελευταίος: ${esc(COMP_LABEL[r.comp] || r.comp)}${r.at ? `, ${esc(dayTxt(r.at))}` : ''})` : 'δεν ξέρουμε τον προηγούμενο αγώνα'}${n ? ` · <span class="lv-partial">παίζει ${esc(COMP_LABEL[n.c] || n.c)} ${esc(dayTxt(n.d))}</span>` : ''}
      <div>${chk(tiredField, 'Έπαιξε μέσα στην εβδομάδα κάτι που δεν φαίνεται (π.χ. Κύπελλο Ελλάδας)', man[tiredField])}</div></li>`;
  };
  const derbyAuto = d.derbyAuto ? 'ναι' : 'όχι';
  return `<h3>Νέοι δείκτες</h3>
    <p class="muted small">Κάθε δείκτης ελέγχθηκε σε 5+ σεζόν: σε αγώνες με ίδια απόδοση Χ, φέρνει Χ πιο συχνά; Η ετυμηγορία είναι κάτω από κάθε έναν. Όσοι δεν πρόσθεσαν τίποτα δεν αλλάζουν την κατάταξη.</p>
    <div class="ind-block"><b>Κίνηση απόδοσης Χ</b>${ind.move != null ? esc(histRate('move', ind.move)) : ''}<ul class="plain">${moveLines}</ul>${indNote('move')}</div>
    <div class="ind-block"><b>Διαφορά εταιρειών</b><ul class="plain">
      ${b.best && b.avg ? `<li>Καλύτερη Χ ${odds2(b.best)}${b.bestName ? ` (${esc(b.bestName)})` : ''} vs μέσος όρος ${odds2(b.avg)} → <b class="${ind.spread >= 0.08 ? 'lv-pass' : ''}">${ppTxt(ind.spread)}%</b></li>` : '<li class="muted">Λίγες εταιρείες για σύγκριση.</li>'}
      ${mineTxt || (b.avg ? '<li class="muted small">Γράψε τις αποδόσεις των δικών σου εταιρειών στο «Σύγκριση στοιχηματικών» πιο πάνω για να δεις αν ξεχωρίζουν.</li>' : '')}
      ${sharpTxt}
    </ul>${indNote('spread')}${indNote('sharp')}</div>
    <div class="ind-block"><b>Βαθμολογικό κίνητρο</b><ul class="plain"><li>${ind.stakes == null ? 'Δεν υπολογίζεται εδώ (λίγοι αγώνες ή play-off / play-out).' : ind.stakes === 0 ? 'Και οι δύο παίζουν ακόμα για κάτι.' : ind.stakes === 1 ? 'Η μία ομάδα δεν παίζει πια για τίποτα.' : 'Καμία από τις δύο δεν παίζει πια για τίποτα.'}</li></ul>${indNote('stakes')}</div>
    <div class="ind-block"><b>Κούραση</b>${ind.rest != null ? esc(histRate('rest', ind.rest)) : ''}<ul class="plain">${restLine(f.home, d.rest.home, 'tiredH')}${restLine(f.away, d.rest.away, 'tiredA')}</ul>
      <div class="muted small">Ευρώπη και κύπελλα από το ESPN (Αγγλία, Ισπανία, Ιταλία, Γαλλία, Σκωτία). Το Κύπελλο Ελλάδας δεν υπάρχει εκεί, γι' αυτό υπάρχει ο διακόπτης.</div>${indNote('rest')}</div>
    <div class="ind-block"><b>Ντέρμπι</b><ul class="plain"><li>${chk('derby', 'Είναι ντέρμπι', ind.derby === 1)} <span class="muted small">(αυτόματα: ${derbyAuto}${typeof man.derby === 'boolean' ? ', το άλλαξες εσύ' : ''})</span></li></ul>${indNote('derby')}</div>
    <div class="ind-block"><b>Απουσίες βασικών επιθετικών</b><ul class="plain">
      <li>${chk('attH', `Λείπει βασικός επιθετικός: ${esc(f.home)}`, man.attH)}</li>
      <li>${chk('attA', `Λείπει βασικός επιθετικός: ${esc(f.away)}`, man.attA)}</li>
      <li class="muted small">Δεν υπάρχει δωρεάν αξιόπιστη πηγή για τραυματίες, οπότε το σημειώνεις εσύ (δες τις ειδήσεις πιο πάνω). Μένει στο στοίχημα του Ημερολογίου, ώστε στο «Κριτήρια → Δικά μου» να φανεί με τον καιρό αν σε βοηθάει.</li>
    </ul></div>`;
}
document.addEventListener('change', (e) => {
  const t = e.target.closest?.('[data-ind]');
  if (!t) return;
  const key = t.dataset.ind, field = t.dataset.indField;
  const m = { ...(state.manualInd[key] || {}) };
  if (field === 'derby') m.derby = t.checked; else if (t.checked) m[field] = true; else delete m[field];
  if (Object.keys(m).length) state.manualInd[key] = m; else delete state.manualInd[key];
  store.set('ds.ind', state.manualInd);
  // Ξανασχεδίαση με την κάρτα ανοιχτή
  const open = t.closest('details.card')?.id;
  render();
  if (open) { const c = document.getElementById(open); if (c) c.open = true; }
});

function card(x) {
  const { f, ev } = x, o = f.odds || {}, c = ev.crit;
  cardOdds.set(matchKey(x.league.code, f.home, f.away, f.kickoff), o);
  const kpi = (label, val, lv) => `<div class="kpi"><b class="lv-${lv}${val === 'εκκρεμεί' ? ' kpi-pend' : ''}">${esc(val)}</b><span>${esc(label)}</span></div>`;
  const ph = c.propensity.home, pa = c.propensity.away;
  const checks = critChecklist(ev, leagueSettings(state.settings, x.league.drawBase));
  const chips = `<div class="crit-chips-row" aria-label="Κριτήρια">${checks.map((r) => `<span class="cchip lv-${r.level}${r.key === ev.near ? ' near' : ''}">${r.mark} ${esc(r.label)}</span>`).join('')}</div>`;
  const why = `<h3>Γιατί αυτό το σήμα</h3><p class="small">${esc(signalReason(ev))}</p>
      <ul class="why-list">${checks.map((r) => `<li class="${r.key === ev.near ? 'near' : ''}"><span class="lv-${r.level} mark">${r.mark}</span><div><b>${esc(r.label)}</b>: ${esc(r.value)}<div class="muted small">${esc(r.rule)}</div></div></li>`).join('')}</ul>
      <p class="muted small">✓ περνάει · ≈ οριακό · ✗ κόβεται · ⏳ εκκρεμεί. Τα όρια αλλάζουν από τις ⚙.</p>`;
  return `<details class="card" id="${x.id}" data-signal="${ev.signal}">
    <summary>
      <div class="card-top">
        <div><div class="teams">${esc(f.home)} – ${esc(f.away)}</div><div class="when">${esc(fmtKick(f.kickoff, f.hasTime))}${x.started ? ' · ξεκίνησε, αναμένεται αποτέλεσμα' : ''}</div></div>
        <span class="tags">${x.rank ? `<span class="rank ${x.rank <= TOP_N ? 'top' : ''}" title="Θέση στην κατάταξη σημάτων">#${x.rank}</span>` : ''}<span class="badge ${ev.signal}">${SIGNAL_LABEL[ev.signal]}</span></span>
      </div>
      ${ev.near ? `<div class="near-note">Παρά λίγο: θα ήταν σήμα, αλλά κόπηκε σε ένα κριτήριο: <b>${esc(CRIT_LABEL[ev.near])}</b></div>` : ''}
      ${x.relaxed ? `<div class="relaxed-note">⚠ Σήμα μόνο χάρη σε χαλαρωμένο όριο. Με τα προεπιλεγμένα όρια θα ήταν <b>${SIGNAL_LABEL[x.relaxed.baseSignal]}</b>.<br>Πατάει σε: ${x.relaxed.reasons.map(esc).join(' · ') || 'συνδυασμό αλλαγμένων ορίων'}</div>` : ''}
      ${chips}
      ${stakesNote(x.stakes)}
      <div class="kpis">
        ${kpi('Δίκαιη Χ', c.ev.fair ? fmtNum(c.ev.fair) : 'εκκρεμεί', c.px.level)}
        ${kpi('Καλύτερη Χ', c.ev.best ? fmtNum(c.ev.best) : 'εκκρεμεί', c.ev.level)}
        ${kpi('Αξία (EV)', c.ev.value == null ? 'εκκρεμεί' : fmtSigned(c.ev.value), c.ev.level)}
        ${kpi('Under 2.5', fmtPct(c.under.value), c.under.level)}
      </div>
      ${bookLine(o, matchKey(x.league.code, f.home, f.away, f.kickoff))}
      <div class="more">Ανάλυση</div>
    </summary>
    <div class="detail">
      ${why}
      ${booksHtml(o, matchKey(x.league.code, f.home, f.away, f.kickoff))}
      ${myOddsBox(matchKey(x.league.code, f.home, f.away, f.kickoff), c.ev.pEst)}
      ${preMatchHtml(x)}
      ${betButton({ key: matchKey(x.league.code, f.home, f.away, f.kickoff), league: x.league.code, leagueName: x.league.name, flag: x.league.flag, home: f.home, away: f.away, kickoff: f.kickoff, hasTime: f.hasTime !== false, odds: o.d, pX: c.ev.pEst })}
      ${equivHtml(x)}
      ${indicatorsHtml(x)}
      <h3>Προφίλ Χ</h3>
      ${x.league.drawBase ? `<p class="muted small">Μέσο Χ πρωταθλήματος (${x.league.calib?.seasons?.length > 1 ? `σεζόν ${esc(x.league.calib.seasons[0].slice(0, 2))}/${esc(x.league.calib.seasons[0].slice(2))} έως ${esc(x.league.calib.seasons.at(-1).slice(0, 2))}/${esc(x.league.calib.seasons.at(-1).slice(2))}, ενημερώνεται μόνο του κάθε σεζόν` : '5 σεζόν'}): ${(x.league.drawBase * 100).toFixed(1)}%. «Συχνό Χ» εδώ: 1 ανά ≤ ${leagueSettings(state.settings, x.league.drawBase).nGood} αγώνες, «σπάνιο»: πάνω από 1 ανά ${leagueSettings(state.settings, x.league.drawBase).nBad}.</p>` : ''}
      ${ph.prior || pa.prior ? `<p class="muted small">Αρχή σεζόν: μέχρι τους ${leagueSettings(state.settings, x.league.drawBase).priorGames} αγώνες, το προφίλ Χ συμπληρώνεται από την περσινή σεζόν της ομάδας (ή από τον μέσο όρο του πρωταθλήματος για όσες ανέβηκαν). Όσο παίζονται φετινοί αγώνες, η περσινή μετράει όλο και λιγότερο.</p>` : ''}
      <ul class="plain">
        <li>${esc(f.home)}: ${esc(formatProfile(ph))}${ph.since != null ? ` · τελευταίο Χ πριν από ${ph.since} αγώνες` : ''}</li>
        <li>${esc(f.away)}: ${esc(formatProfile(pa))}${pa.since != null ? ` · τελευταίο Χ πριν από ${pa.since} αγώνες` : ''}</li>
        <li class="muted small">Το «τελευταίο Χ» είναι μόνο πληροφορία: στο backtest οι ομάδες που «χρωστούσαν» Χ δεν το έφεραν πιο συχνά.</li>
      </ul>
      <h3>Υπολογισμοί</h3>
      <ul class="plain">
        <li>1-X-2: ${esc(fmtNum(o.h))} / ${esc(fmtNum(o.d))} / ${esc(fmtNum(o.a))}${o.src1x2 ? ` (${esc(o.src1x2)})` : ''}</li>
        <li>S = ${ev.noVig ? esc(fmtNum(ev.noVig.overround, 4)) : 'εκκρεμεί'} · γκανιότα ${ev.noVig ? esc(fmtPct(ev.noVig.overround - 1)) : 'εκκρεμεί'}</li>
        <li>Over / Under 2.5: ${esc(fmtNum(o.over))} / ${esc(fmtNum(o.under))}${o.srcOU ? ` (${esc(o.srcOU)})` : ''}</li>
        <li>P(X) = ${esc(fmtPct(c.ev.pEst))}${c.ev.note ? ` · ${esc(c.ev.note)}` : ''} → δίκαιη απόδοση ${esc(c.ev.fair ? fmtNum(c.ev.fair) : 'εκκρεμεί')}</li>
        <li>Καλύτερη απόδοση Χ αγοράς: ${esc(c.ev.best ? fmtNum(c.ev.best) : 'εκκρεμεί')} · EV ${esc(c.ev.value == null ? 'εκκρεμεί' : fmtSigned(c.ev.value))}</li>
        <li>Μέση απόδοση Χ: ${esc(fmtNum(o.d))} · EV ${esc(c.ev.evAvg == null ? 'εκκρεμεί' : fmtSigned(c.ev.evAvg))}</li>
      </ul>
    </div>
  </details>`;
}

function renderFinished(rows) {
  if (!rows.length) { $('#finished').innerHTML = ''; return; }
  rows.sort((a, b) => String(a.kickoff).localeCompare(String(b.kickoff)));
  $('#finished').innerHTML = `<section class="league finished"><div class="league-head"><h2>Ολοκληρωμένοι αγώνες της περιόδου</h2></div>
    <table>${rows.map((r) => `<tr><td>${esc(r.league.flag)} ${esc(r.home)}</td><td class="sc">${r.hg} – ${r.ag}</td><td>${esc(r.away)}</td></tr>`).join('')}</table></section>`;
}

/** Πριν τη σέντρα «δεν έχει παιχτεί», μετά από ~2 ώρες «τελείωσε, περιμένει σκορ». */
function finishedLabel(kickoff) {
  const t = Date.parse(kickoff), now = Date.now();
  if (!(t <= now)) return '🕒 δεν έχει παιχτεί';
  if (now - t < 2.2 * 3600e3) return '⚽ σε εξέλιξη';
  return '⌛ τελείωσε · περιμένει σκορ';
}

// ---------- Ημερολόγιο στοιχημάτων (μόνο σε αυτή τη συσκευή) ----------
const saveBets = () => store.set('ds.bets', state.bets);
const betOf = (key) => state.bets.find((b) => b.key && b.key === key);
const money = (x) => `${x < 0 ? '−' : ''}${Math.abs(x).toFixed(2)}€`;
const signedMoney = (x) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(2)}€`;
const pickLabel = (p) => (p === 'X' ? 'Χ' : p);
function betButton(m) {
  const b = betOf(m.key);
  const data = esc(JSON.stringify(m));
  return b
    ? `<button type="button" class="btn bet on" data-bet="${data}">✓ Το έπαιξα: ${esc(money(b.stake))} @ ${esc(fmtNum(b.odds))}</button>`
    : `<button type="button" class="btn bet" data-bet="${data}">＋ Το έπαιξα</button>`;
}
/** Αποτέλεσμα: αυτόματο από ιστορικό / αποτελέσματα, αλλιώς χειροκίνητο του χρήστη. */
function officialResult(m) {
  if (!m.key) return null;
  const e = state.history?.entries?.find((x) => x.key === m.key);
  if (e?.result && resultIsDraw(e.result) != null) return { ...e.result, src: 'auto' };
  const L = state.data?.leagues?.find((l) => l.code === m.league);
  const r = L?.results?.find((x) => x.home === m.home && x.away === m.away && String(x.kickoff).slice(0, 10) === String(m.kickoff).slice(0, 10));
  return r ? { hg: r.hg, ag: r.ag, src: 'auto' } : null;
}
/** Επίσημο σκορ (ESPN / football-data / history.json), αλλιώς η δική σου δήλωση σκορ σε αυτό το κινητό. */
function betResult(b) {
  const o = officialResult(b); if (o) return o;
  const m = b.key && state.manual[b.key]; if (m) return { ...m, src: 'manual' };
  return null;
}
const scoreBtn = (m) => `<button type="button" class="btn mini" data-score="${esc(JSON.stringify({ key: m.key, home: m.home, away: m.away }))}">✎ Δήλωσε σκορ</button>`;
const journalRows = () => state.bets.map((bet) => { const result = betResult(bet); return { bet, result, ...outcomeOf(bet, result) }; });

// ----- CLV: απόδοση που πήρες vs απόδοση στην έναρξη -----
const closingOf = (key) => (key ? state.closing?.entries?.[key] ?? null : null);
const clvFor = (b) => betClv(b, closingOf(b.key));
/** Μετά τη σέντρα, κράτα την απόδοση έναρξης μέσα στο στοίχημα (το closing.json κρατάει μόνο 60 μέρες). */
function syncClosing() {
  let changed = false;
  for (const b of state.bets) {
    const e = closingOf(b.key);
    if (!e || b.close?.final || !(Date.parse(b.kickoff) < Date.now())) continue;
    if (b.close && b.close.d === e.d && b.close.h === e.h && b.close.a === e.a && !!b.close.final === !!e.final) continue;
    b.close = { h: e.h, d: e.d, a: e.a, src: e.src || null, final: !!e.final };
    changed = true;
  }
  if (changed) saveBets();
}
const fmtClv = (x) => `${x > 0.0005 ? '+' : x < -0.0005 ? '−' : ''}${Math.abs(x * 100).toFixed(1).replace('.', ',')}%`;
const clvCls = (x) => (x > 0.0005 ? 'lv-pass' : x < -0.0005 ? 'lv-fail' : 'muted');
/** Γραμμή CLV για ένα στοίχημα. Πριν τη σέντρα δείχνει την απόδοση «τώρα». */
function clvLine(b) {
  const c = clvFor(b); if (!c) return '';
  const before = !(Date.parse(b.kickoff) < Date.now()) && c.src !== 'δική σου';
  return `<div class="small clv">${before ? 'Τώρα' : 'Έναρξη'} ${esc(fmtNum(c.close))} · <b class="${clvCls(c.clv)}">${before ? '' : 'CLV '}${fmtClv(c.clv)}</b>${c.src === 'δική σου' ? ' <span class="muted">(δική σου)</span>' : !c.final && !before ? ' <span class="muted">(τελευταία που είδαμε)</span>' : ''}</div>`;
}
/** Σύνοψη CLV στα στοιχήματα που έχουν ξεκινήσει. */
function clvSummary(rows) {
  const xs = rows.filter((r) => Date.parse(r.bet.kickoff) < Date.now() || r.bet.closeOdds > 1).map((r) => clvFor(r.bet)?.clv);
  const s = clvStats(xs);
  if (!s.n) return `<p class="small calib clv-box">📈 <b>CLV</b>: εδώ θα βλέπεις αν πήρες καλύτερη απόδοση από αυτή που είχε η αγορά στην έναρξη. Βγαίνει μόνο του για τα ματς από τη λίστα, μετά τη σέντρα.</p>`;
  return `<p class="small calib clv-box">📈 <b>CLV</b> (απόδοση που πήρες σε σχέση με την έναρξη): μέσο <b class="${clvCls(s.avg)}">${fmtClv(s.avg)}</b> σε ${s.n} στοιχήματα · καλύτερη τιμή σε <b>${s.beat}/${s.n}</b>.
    <span class="muted">Θετικό = έπιασες καλύτερη απόδοση από την έναρξη. Όποιος έχει σταθερά θετικό CLV, συνήθως κερδίζει μακροπρόθεσμα, και φαίνεται πολύ πιο γρήγορα από το κέρδος.${s.n < 30 ? ' Μικρό δείγμα ακόμα.' : ''}</span></p>`;
}

// ----- Kelly: πόσο να ποντάρεις, μόνο αν έχει αποδειχθεί πλεονέκτημα -----
const saveKelly = () => store.set('ds.kelly', state.kelly);
/** Πλεονέκτημα (χωρίς γκανιότα) στα κλεισμένα στοιχήματα του ημερολογίου. */
function kellyModel() {
  const edges = journalRows().filter((r) => r.status === 'won' || r.status === 'lost').map((r) => {
    const b = r.bet;
    const e = b.close?.final ? b.close : closingOf(b.key) || b.close;
    return betEdge(b, e);
  });
  return kellyGate(edges);
}
/** Ποσά Kelly για μια λίστα αποδόσεων (ίδιο Σαββατοκύριακο). */
const kellyFor = (oddsList, gate = kellyModel()) => kellyStakes(oddsList, gate, Number(state.kelly.bankroll), { fraction: state.kelly.fraction });
const pctS = (x) => (x == null ? '—' : fmtClv(x));
const FRACTIONS = [[0.125, '⅛'], [0.25, '¼'], [0.5, '½']];
function kellyBox() {
  const g = kellyModel(), k = state.kelly, bank = Number(k.bankroll);
  const ck = (ok) => `<b class="${ok ? 'lv-pass' : 'lv-fail'}">${ok ? '✓' : '✗'}</b>`;
  const ex = g.unlocked && bank > 0 ? kellyFor([3.2], g)[0] : 0;
  const status = g.unlocked
    ? (bank > 0 ? `<p class="stake-alert ok small">✓ Αποδείχθηκε πλεονέκτημα. Με ταμείο ${eur(bank)}: σε Χ @ 3,20 πόνταρε <b>${eur(ex)}</b>. Το ποσό για κάθε ματς το βλέπεις στην «Κατανομή» και στη φόρμα νέου στοιχήματος.</p>`
      : `<p class="stake-alert ok small">✓ Αποδείχθηκε πλεονέκτημα. Γράψε το ταμείο σου για να βγουν ποσά.</p>`)
    : `<p class="stake-alert warn small">🔒 <b>Kelly: 0€.</b> Δεν έχει αποδειχθεί πλεονέκτημα, οπότε το Kelly λέει να μην ανεβάσεις ποσά. Παίζεις το σταθερό σου ποσό.</p>`;
  const seg = FRACTIONS.map(([v, l]) => `<button type="button" role="radio" data-kelly-frac="${v}" aria-checked="${k.fraction === v}" class="${k.fraction === v ? 'on' : ''}">${l} Kelly</button>`).join('');
  return `<details class="jgroup kelly" ${g.unlocked ? 'open' : ''}><summary><h3>Kelly: πόσο να ποντάρω ${g.unlocked ? '<span class="lv-pass">✓ ενεργό</span>' : '<span class="muted">🔒 0€</span>'}</h3></summary>
    ${status}
    <ul class="kelly-checks small">
      <li>${ck(g.checks.sample)} Στοιχήματα με απόδοση έναρξης: <b>${g.n}/${g.minN}</b><span class="kbar"><i style="width:${Math.min(100, (g.n / g.minN) * 100).toFixed(0)}%"></i></span></li>
      <li>${ck(g.checks.edge)} Μέσο πλεονέκτημα: <b class="${g.mean == null ? '' : clvCls(g.mean)}">${pctS(g.mean)}</b> <span class="muted">(χρειάζεται ${pctS(g.minEdge)} ή πάνω)</span></li>
      <li>${ck(g.checks.sure)} Και στη χειρότερη λογική περίπτωση: <b class="${g.lower == null ? '' : clvCls(g.lower)}">${pctS(g.lower)}</b> <span class="muted">(χρειάζεται πάνω από 0)</span></li>
    </ul>
    <div class="kelly-controls">
      <label class="stake-budget">Ταμείο <input type="text" inputmode="decimal" id="kelly-bank" value="${bank > 0 ? esc(String(bank).replace('.', ',')) : ''}" placeholder="π.χ. 500"> €</label>
      <div class="seg" role="radiogroup" aria-label="Μέρος του Kelly">${seg}</div>
    </div>
    <p class="muted small">«Πλεονέκτημα» = πόσο καλύτερη απόδοση πήρες από τη <b>δίκαιη</b> απόδοση έναρξης (χωρίς τη γκανιότα). Είναι πιο αυστηρό από το CLV πιο πάνω. Ο υπολογισμός χρησιμοποιεί το «χειρότερης περίπτωσης» νούμερο, όχι το μέσο, ¼ Kelly από προεπιλογή, έως 5% του ταμείου ανά στοίχημα και έως 15% ανά Σαββατοκύριακο. Ταμείο = τα χρήματα που έχεις ξεχωρίσει μόνο για στοίχημα.</p>
  </details>`;
}

function kpi(label, val, cls = '') { return `<div class="kpi"><b class="${cls}">${val}</b><span>${label}</span></div>`; }
function statsKpis(s) {
  const pend = '—';
  return `<div class="kpis">
    ${kpi('Ποντάρισμα', s.settled ? money(s.staked) : pend)}
    ${kpi('Επιστροφές', s.settled ? money(s.returned) : pend)}
    ${kpi('Κέρδος', s.settled ? signedMoney(s.profit) : pend, s.settled ? (s.profit >= 0 ? 'lv-pass' : 'lv-fail') : '')}
    ${kpi('ROI', s.roi == null ? pend : fmtSigned(s.roi), s.roi == null ? '' : s.roi >= 0 ? 'lv-pass' : 'lv-fail')}
    ${kpi('Πέτυχαν', s.settled ? `${s.won}/${s.settled}` : pend)}
    ${kpi('Ποσοστό', s.hitRate == null ? pend : fmtPct(s.hitRate))}
    ${kpi('Μέση απόδοση', s.avgOdds == null ? pend : fmtNum(s.avgOdds))}
    ${kpi('Εκκρεμούν', s.pending ? `${s.pending} · ${money(s.pendingStake)}` : '0')}
  </div>`;
}
function groupTable(title, groups, labelFn) {
  if (groups.length < 1) return '';
  const rows = groups.map((g) => {
    const s = g.stats;
    return `<tr><td>${labelFn(g.key)}</td><td class="num">${s.won}/${s.settled}${s.pending ? `<small class="muted"> +${s.pending}</small>` : ''}</td>
      <td class="num ${s.settled ? (s.profit >= 0 ? 'lv-pass' : 'lv-fail') : ''}">${s.settled ? signedMoney(s.profit) : '—'}</td>
      <td class="num">${s.roi == null ? '—' : fmtSigned(s.roi)}</td></tr>`;
  }).join('');
  return `<details class="jgroup"><summary><h3>${title}</h3></summary><table class="jtable"><thead><tr><th></th><th class="num">Πέτυχαν</th><th class="num">Κέρδος</th><th class="num">ROI</th></tr></thead><tbody>${rows}</tbody></table></details>`;
}
const STATUS_ICON = { won: '✓', lost: '✗', void: '↺', pending: '⏳' };
function journalRow(r) {
  const { bet: b, status, src, result } = r;
  const p = betProfit(b, status);
  const score = typeof result?.hg === 'number' ? `${result.hg}–${result.ag} · ` : '';
  const started = Date.parse(b.kickoff) < Date.now();
  const cls = status === 'won' ? 'win' : status === 'lost' ? 'loss' : 'pend';
  const right = status === 'pending'
    ? `<span class="res pend">${b.key ? finishedLabel(b.kickoff) : '⏳ εκκρεμεί'}</span>
       ${started || !b.key ? `<div class="quick"><button type="button" class="btn mini ok" data-settle="${esc(b.id)}" data-to="won" aria-label="Κέρδισε">✓ Ήρθε</button><button type="button" class="btn mini no" data-settle="${esc(b.id)}" data-to="lost" aria-label="Χάθηκε">✗ Δεν ήρθε</button></div>` : ''}`
    : `<span class="res ${cls}">${STATUS_ICON[status]} ${STATUS_LABEL[status]}</span><span class="small ${p > 0 ? 'lv-pass' : p < 0 ? 'lv-fail' : 'muted'}">${signedMoney(p)}</span><span class="muted small">${src === 'auto' ? (result?.src === 'manual' ? 'από τη δήλωση σκορ' : 'αυτόματα') : 'δική σου σήμανση'}</span>`;
  return `<li class="hist-row jrow">
    <button type="button" class="jmain" data-edit="${esc(b.id)}" aria-label="Επεξεργασία">
      <div class="teams">${esc(b.flag || '')} ${esc(b.home)}${b.away ? ' – ' + esc(b.away) : ''}</div>
      <div class="muted small">${esc(fmtKick(b.kickoff, b.hasTime !== false))}${b.leagueName && !b.flag ? ' · ' + esc(b.leagueName) : ''}</div>
      <div class="small"><b>${esc(pickLabel(b.pick))}</b> @ ${esc(fmtNum(b.odds))} · ${esc(money(b.stake))}${b.pX > 0 ? ` · <span class="muted">P(Χ) ${fmtPct(b.pX)}</span>` : ''}${score ? ` · <span class="muted">${score.slice(0, -3)}</span>` : ''}</div>
      ${clvLine(b)}
      ${b.note ? `<div class="muted small">📝 ${esc(b.note)}</div>` : ''}
    </button>
    <div class="hist-res">${right}</div></li>`;
}
function renderJournal() {
  const box = $('#view-journal');
  const rows = journalRows();
  const head = `<div class="jhead"><h2>Ημερολόγιο στοιχημάτων</h2><button type="button" class="btn primary" id="btn-new-bet">＋ Νέο στοίχημα</button></div>`;
  if (!rows.length) {
    box.innerHTML = `<section class="summary mine">${head}<p class="muted small">Κατέγραψε κάθε στοίχημα που παίζεις: διάλεξε αγώνα από τη λίστα (ή γράψ' τον ελεύθερα), απόδοση και ποσό. Όταν έρθει το σκορ, το Χ κλείνει μόνο του. Αλλιώς πατάς «✓ Ήρθε» ή «✗ Δεν ήρθε». Το ROI βγαίνει αυτόματα.</p><p class="muted small">Μένει μόνο σε αυτό το κινητό. Κράτα αντίγραφο ασφαλείας πού και πού.</p>${backupHtml()}</section>`;
    return;
  }
  const all = journalStats(rows);
  const xs = journalStats(rows.filter((r) => r.bet.pick === 'X' && r.bet.pX > 0));
  const calib = xs.settled ? `<p class="small calib">Στα Χ με πιθανότητα από το app: ήρθαν <b>${xs.won}/${xs.settled} (${fmtPct(xs.hitRate)})</b>, η μέση πιθανότητα έλεγε <b>${fmtPct(xs.avgPX)}</b>.${xs.settled < 30 ? ' <span class="muted">Μικρό δείγμα, θέλει τουλάχιστον 30 για συμπέρασμα.</span>' : ''}</p>` : '';
  const dk = (b) => dayKey(b.kickoff) || String(b.kickoff || '').slice(0, 10);
  const weeks = groupStats(rows, (r) => weekOf(dk(r.bet))).sort((a, b) => String(b.key).localeCompare(String(a.key)));
  const leagues = groupStats(rows, (r) => r.bet.leagueName || 'Χωρίς πρωτάθλημα').sort((a, b) => b.stats.staked - a.stats.staked);
  const flagOf = Object.fromEntries(state.bets.filter((b) => b.leagueName).map((b) => [b.leagueName, b.flag || '']));
  const sorted = [...rows].sort((a, b) => (a.status === 'pending') - (b.status === 'pending') || String(b.bet.kickoff).localeCompare(String(a.bet.kickoff)));
  const pending = sorted.filter((r) => r.status === 'pending').sort((a, b) => String(a.bet.kickoff).localeCompare(String(b.bet.kickoff)));
  const done = sorted.filter((r) => r.status !== 'pending');
  box.innerHTML = `<section class="summary mine">${head}
      ${statsKpis(all)}
      ${calib}
      ${clvSummary(rows)}
      ${kellyBox()}
      ${all.voided ? `<p class="muted small">${all.voided} άκυρα δεν μετράνε στο ROI.</p>` : ''}
      ${groupTable('Ανά Σαββατοκύριακο', weeks, (k) => (k && k !== '—' ? weekLabel(k) : 'Χωρίς ημερομηνία'))}
      ${groupTable('Ανά πρωτάθλημα', leagues, (k) => `${esc(flagOf[k] || '')} ${esc(k)}`)}
    </section>
    ${pending.length ? `<section class="league"><div class="league-head"><h2>Εκκρεμούν</h2><span class="muted small">${pending.length}</span></div><ul class="hist-list">${pending.map(journalRow).join('')}</ul></section>` : ''}
    ${done.length ? `<section class="league"><div class="league-head"><h2>Κλεισμένα</h2><span class="muted small">${done.length}</span></div><ul class="hist-list">${done.map(journalRow).join('')}</ul></section>` : ''}
    <p class="muted small">Πάτα ένα στοίχημα για αλλαγή ή διαγραφή. Τα Χ από τη λίστα αγώνων κλείνουν αυτόματα με το σκορ. Τα 1/2/ελεύθερα τα κλείνεις εσύ. Μένουν μόνο σε αυτό το κινητό.</p>
    ${backupHtml()}`;
}
const backupHtml = () => `<div class="backup"><button type="button" class="btn ghost" id="btn-export">⬇ Αντίγραφο (JSON)</button><button type="button" class="btn ghost" id="btn-export-csv">⬇ Excel (CSV)</button><label class="btn ghost">⬆ Επαναφορά<input type="file" id="file-import" accept="application/json,.json" hidden></label></div><p id="backup-msg" class="muted small" role="status"></p>`;

// ----- Φόρμα στοιχήματος -----
let editing = null; // { id?, link? }
function matchOptions() {
  // Αγώνες της περιόδου, με το πιο πιθανό Χ πρώτο
  // Πρώτα όσοι δεν έχουν ξεκινήσει, με το πιο πιθανό Χ πρώτο· μετά όσοι έχουν ξεκινήσει/τελειώσει, πιο πρόσφατοι πρώτα
  const now = Date.now(), started = (o) => Date.parse(o.kickoff) < now;
  return [...(state.pickable || [])].sort((a, b) => started(a) - started(b) || (started(a) ? String(b.kickoff).localeCompare(String(a.kickoff)) : (b.pX || 0) - (a.pX || 0)));
}
function fillSeg(id, items, val) {
  $(id).innerHTML = items.map(([v, label]) => `<button type="button" role="radio" data-v="${esc(v)}" aria-checked="${v === val}" class="${v === val ? 'on' : ''}">${esc(label)}</button>`).join('');
}
const segVal = (id) => $(id).querySelector('.on')?.dataset.v ?? '';
function updateBetPreview() {
  const odds = parseNum($('#bet-odds').value), stake = parseNum($('#bet-stake').value);
  const kg = kellyModel(), kAmt = odds > 1 ? kellyFor([odds], kg)[0] : 0, bank = Number(state.kelly.bankroll) > 0;
  $('#bet-kelly').innerHTML = !kg.unlocked ? 'Kelly: 🔒 0€ (δεν έχει αποδειχθεί πλεονέκτημα · παίξε το σταθερό σου ποσό)'
    : !bank ? 'Kelly: γράψε το ταμείο σου στο Ημερολόγιο για να βγει ποσό.'
    : odds > 1 ? `Kelly προτείνει <b>${eur(kAmt)}</b>${kAmt > 0 && Math.abs(kAmt - stake) > 0.004 ? ` <button type="button" class="btn mini" id="bet-kelly-use">Βάλε το</button>` : ''}` : 'Kelly: γράψε απόδοση.';
  $('#bet-return').textContent = odds > 1 && stake > 0 ? `Αν έρθει: επιστροφή ${money(stake * odds)} (κέρδος ${signedMoney(stake * (odds - 1))})` : '';
  const m = currentLink();
  const auto = segVal('#bet-status') === '';
  const canAuto = m && m.key && ['X', '1', '2'].includes(segVal('#bet-pick'));
  $('#bet-status-hint').textContent = auto ? (canAuto ? 'Θα κλείσει μόνο του όταν έρθει το σκορ.' : 'Μένει «εκκρεμεί» μέχρι να το σημειώσεις εσύ.') : '';
  const ac = m?.key ? betClv({ pick: segVal('#bet-pick'), odds: odds > 1 ? odds : 2, close: editing?.id ? state.bets.find((x) => x.id === editing.id)?.close : null }, closingOf(m.key)) : null;
  $('#bet-close').placeholder = ac ? `αυτόματα: ${fmtNum(ac.close)}` : 'αυτόματα μετά τη σέντρα';
  const mc = parseNum($('#bet-close').value);
  $('#bet-close-hint').textContent = mc > 1 && odds > 1 ? `CLV ${fmtClv(odds / mc - 1)}` : '';
  $('#bet-model').innerHTML = m && m.pX > 0 ? `Πιθανότητα Χ ${fmtPct(m.pX)} · δίκαιη απόδοση ${fmtNum(1 / m.pX)}${odds > 1 && segVal('#bet-pick') === 'X' ? ` · EV ${fmtSigned(m.pX * odds - 1)}` : ''}` : '';
}
function currentLink() {
  const v = $('#bet-match').value;
  if (v === '__free') return null;
  if (v === '__cur') return editing?.link || null;
  return matchOptions()[Number(v)] || null;
}
function openBetDialog({ id = null, link = null } = {}) {
  const b = id ? state.bets.find((x) => x.id === id) : link ? betOf(link.key) : null;
  if (b) link = b.key ? { key: b.key, league: b.league, leagueName: b.leagueName, flag: b.flag, home: b.home, away: b.away, kickoff: b.kickoff, hasTime: b.hasTime, pX: b.pX, crit: b.crit } : null;
  editing = { id: b?.id || null, link };
  $('#bet-title').textContent = b ? 'Αλλαγή στοιχήματος' : 'Νέο στοίχημα';
  const opts = matchOptions();
  const inList = link ? opts.findIndex((o) => o.key === link.key) : -1;
  const opt = (o, i) => `<option value="${i}">${esc(o.flag)} ${esc(o.home)} – ${esc(o.away)} · Χ ${o.pX > 0 ? fmtPct(o.pX) : '—'} · ${esc(fmtKick(o.kickoff, o.hasTime))}</option>`;
  const nowT = Date.now(), up = opts.map((o, i) => [o, i]).filter(([o]) => !(Date.parse(o.kickoff) < nowT)), past = opts.map((o, i) => [o, i]).filter(([o]) => Date.parse(o.kickoff) < nowT);
  const optHtml = (up.length ? `<optgroup label="Επόμενοι (πιο πιθανό Χ πρώτα)">${up.map(([o, i]) => opt(o, i)).join('')}</optgroup>` : '')
    + (past.length ? `<optgroup label="Ξεκίνησαν / έγιναν">${past.map(([o, i]) => opt(o, i)).join('')}</optgroup>` : '');
  $('#bet-match').innerHTML = (link && inList < 0 ? `<option value="__cur">${esc(link.flag || '')} ${esc(link.home)} – ${esc(link.away)}</option>` : '')
    + optHtml
    + '<option value="__free">✎ Γράφω τον αγώνα ελεύθερα</option>';
  $('#bet-match').value = link ? (inList >= 0 ? String(inList) : '__cur') : b ? '__free' : (opts.length ? '0' : '__free');
  // Ελεύθερα πεδία
  const leagues = state.data?.leagues ?? [];
  $('#bet-league').innerHTML = '<option value="">Πρωτάθλημα (προαιρετικό)</option>' + leagues.map((l) => `<option value="${esc(l.code)}">${esc(l.flag)} ${esc(l.name)}</option>`).join('') + '<option value="__other">Άλλο</option>';
  $('#bet-home').value = b && !b.key ? b.home : '';
  $('#bet-away').value = b && !b.key ? (b.away || '') : '';
  $('#bet-league').value = b && !b.key ? (leagues.some((l) => l.code === b.league) ? b.league : b.leagueName ? '__other' : '') : '';
  $('#bet-date').value = b && !b.key ? (dayKey(b.kickoff) || '') : athensParts(new Date()).key;
  fillSeg('#bet-pick', PICKS.map((p) => [p, pickLabel(p)]), b?.pick || 'X');
  fillSeg('#bet-status', [['', 'Αυτόματα'], ['won', 'Κέρδισε'], ['lost', 'Χάθηκε'], ['void', 'Άκυρο']], b?.status || '');
  const myOdds = link ? parseNum(state.myOdds[link.key]) : NaN;
  $('#bet-odds').value = b ? b.odds : myOdds > 1 ? myOdds : '';
  $('#bet-stake').value = b ? b.stake : (store.get('ds.lastStake', '') || '');
  $('#bet-note').value = b?.note || '';
  $('#bet-close').value = b?.closeOdds > 1 ? String(b.closeOdds).replace('.', ',') : '';
  $('#bet-error').textContent = '';
  $('#btn-bet-delete').hidden = !b;
  disarmDelete();
  syncFree(); updateBetPreview();
  $('#bet').showModal();
}
function syncFree() {
  const free = $('#bet-match').value === '__free';
  $('#bet-free').hidden = !free;
  // Αν δεν έχει δοθεί απόδοση, προσυμπλήρωσε τη μέση απόδοση Χ της αγοράς ως αφετηρία
  const m = currentLink();
  if (m && !$('#bet-odds').value && segVal('#bet-pick') === 'X' && m.odds > 1) $('#bet-odds').value = m.odds;
}
$('#bet-match').addEventListener('change', () => { syncFree(); updateBetPreview(); });
for (const id of ['#bet-pick', '#bet-status']) {
  $(id).addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    $(id).querySelectorAll('button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
    updateBetPreview();
  });
}
['#bet-odds', '#bet-stake', '#bet-close'].forEach((s) => $(s).addEventListener('input', updateBetPreview));

$('#bet-form').addEventListener('submit', (e) => {
  if (e.submitter?.value !== 'save') return;
  const link = currentLink();
  let base;
  if (link) base = { key: link.key, league: link.league, leagueName: link.leagueName, flag: link.flag, home: link.home, away: link.away, kickoff: link.kickoff, hasTime: link.hasTime !== false, pX: link.pX > 0 ? link.pX : null, crit: link.crit || null };
  else {
    const lc = $('#bet-league').value, L = (state.data?.leagues ?? []).find((l) => l.code === lc);
    const date = $('#bet-date').value || athensParts(new Date()).key;
    base = { key: null, league: L?.code || null, leagueName: L?.name || (lc === '__other' ? 'Άλλο' : null), flag: L?.flag || '', home: $('#bet-home').value, away: $('#bet-away').value, kickoff: `${date}T12:00:00.000Z`, hasTime: false, pX: null };
  }
  const pick = segVal('#bet-pick');
  const v = validateBet({ ...base, pick, odds: $('#bet-odds').value, stake: $('#bet-stake').value, closeOdds: $('#bet-close').value, status: segVal('#bet-status') || null, note: $('#bet-note').value.trim() || null });
  if (v.error) {
    e.preventDefault();
    $('#bet-error').textContent = v.error;
    ({ home: $('#bet-home'), odds: $('#bet-odds'), stake: $('#bet-stake'), closeOdds: $('#bet-close') })[v.field]?.focus();
    return;
  }
  if (v.bet.pick !== 'X') v.bet.pX = null; // η πιθανότητα του app αφορά μόνο το Χ
  const old = editing?.id ? state.bets.find((x) => x.id === editing.id) : null;
  if (old && old.key && old.key === v.bet.key && old.pX > 0 && v.bet.pX) v.bet.pX = old.pX; // κρατάμε την πιθανότητα της στιγμής που παίχτηκε
  if (old && old.key && old.key === v.bet.key && old.crit) v.bet.crit = old.crit; // και τα κριτήρια της ίδιας στιγμής
  if (!v.bet.crit) delete v.bet.crit;
  if (old && old.key && old.key === v.bet.key && old.close) v.bet.close = old.close; // απόδοση έναρξης που ήδη βρέθηκε
  if (v.bet.closeOdds == null) delete v.bet.closeOdds;
  const bet = { ...v.bet, id: old?.id || newId(), addedAt: old?.addedAt || new Date().toISOString(), updatedAt: new Date().toISOString() };
  state.bets = state.bets.filter((x) => x.id !== bet.id).concat(bet);
  saveBets(); store.set('ds.lastStake', bet.stake);
  render();
});

let deleteArmed = null;
function disarmDelete() { clearTimeout(deleteArmed); deleteArmed = null; const b = $('#btn-bet-delete'); b.textContent = 'Διαγραφή'; b.classList.remove('danger'); }
$('#btn-bet-delete').addEventListener('click', (e) => {
  const btn = e.currentTarget;
  if (!deleteArmed) {
    btn.textContent = 'Πάτα ξανά για διαγραφή'; btn.classList.add('danger');
    deleteArmed = setTimeout(disarmDelete, 3000);
    return;
  }
  disarmDelete();
  const gone = state.bets.find((x) => x.id === editing?.id);
  state.bets = state.bets.filter((x) => x.id !== editing?.id); saveBets();
  $('#bet').close(); render();
  if (gone) toast(`Διαγράφηκε: ${gone.home}${gone.away ? ' – ' + gone.away : ''}`, () => { state.bets.push(gone); saveBets(); render(); });
});

// Μικρό μήνυμα με «Αναίρεση»
let toastTimer = null;
function toast(text, undo) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
  t.innerHTML = `<span>${esc(text)}</span>${undo ? '<button type="button" class="btn mini" id="toast-undo">Αναίρεση</button>' : ''}`;
  t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
  if (undo) $('#toast-undo').onclick = () => { undo(); t.hidden = true; };
}

function download(name, text, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
document.addEventListener('click', (e) => {
  const bb = e.target.closest('[data-bet]');
  if (bb) { e.preventDefault(); openBetDialog({ link: JSON.parse(bb.dataset.bet) }); return; }
  const ed = e.target.closest('[data-edit]');
  if (ed) { openBetDialog({ id: ed.dataset.edit }); return; }
  const st = e.target.closest('[data-settle]');
  if (st) {
    const b = state.bets.find((x) => x.id === st.dataset.settle); if (!b) return;
    const prev = b.status; b.status = st.dataset.to; saveBets(); render();
    toast(`${b.home}${b.away ? ' – ' + b.away : ''}: ${STATUS_LABEL[b.status]}`, () => { b.status = prev; saveBets(); render(); });
    return;
  }
  if (e.target.closest('#btn-new-bet')) { openBetDialog(); return; }
  const sb = e.target.closest('[data-score]');
  if (sb) { e.preventDefault(); openScoreDialog(JSON.parse(sb.dataset.score)); return; }
  const day = new Date().toISOString().slice(0, 10);
  if (e.target.closest('#btn-export')) {
    download(`draw-signals-imerologio-${day}.json`, JSON.stringify({ app: 'draw-signals', version: 2, exportedAt: new Date().toISOString(), bets: state.bets, manual: state.manual }, null, 1), 'application/json');
  }
  if (e.target.closest('#btn-export-csv')) {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Ημερομηνία', 'Πρωτάθλημα', 'Αγώνας', 'Σημείο', 'Απόδοση', 'Ποσό', 'Αποτέλεσμα', 'Κέρδος', 'P(Χ) app', 'Απόδοση έναρξης', 'CLV %', 'Σημείωση'].map(q).join(';')];
    for (const r of journalRows().sort((a, b) => String(a.bet.kickoff).localeCompare(String(b.bet.kickoff)))) {
      const b = r.bet, p = betProfit(b, r.status), c = Date.parse(b.kickoff) < Date.now() || b.closeOdds > 1 ? clvFor(b) : null;
      lines.push([dayKey(b.kickoff), b.leagueName, `${b.home}${b.away ? ' - ' + b.away : ''}`, pickLabel(b.pick), String(b.odds).replace('.', ','), String(b.stake).replace('.', ','), STATUS_LABEL[r.status], p == null ? '' : p.toFixed(2).replace('.', ','), b.pX ? (b.pX * 100).toFixed(1).replace('.', ',') : '', c ? String(c.close).replace('.', ',') : '', c ? (c.clv * 100).toFixed(1).replace('.', ',') : '', b.note].map(q).join(';'));
    }
    download(`draw-signals-imerologio-${day}.csv`, '﻿' + lines.join('\r\n'), 'text/csv');
  }
});
document.addEventListener('change', async (e) => {
  if (e.target.id !== 'file-import' || !e.target.files[0]) return;
  const msg = () => $('#backup-msg');
  try {
    const j = JSON.parse(await e.target.files[0].text());
    const incoming = Array.isArray(j) ? j : j.bets;
    if (!Array.isArray(incoming)) throw new Error('format');
    const r = mergeBets(state.bets, incoming); // συγχώνευση, όχι αντικατάσταση
    state.bets = r.bets; saveBets();
    if (j.manual && typeof j.manual === 'object') { state.manual = { ...j.manual, ...state.manual }; saveManual(); }
    render();
    if (msg()) msg().textContent = `Επαναφορά: ${r.added} νέα, ${r.updated} ενημερώθηκαν. Τίποτα δεν σβήστηκε.`;
  } catch { if (msg()) msg().textContent = 'Το αρχείο δεν είναι έγκυρο αντίγραφο του Draw Signals.'; }
  e.target.value = '';
});

// ---------- Δήλωση σκορ (τοπικά) ----------
const saveManual = () => store.set('ds.manual', state.manual);
function openScoreDialog(m) {
  const dlg = $('#score'), cur = state.manual[m.key];
  dlg.dataset.key = m.key;
  $('#score-title').textContent = `${m.home} – ${m.away}`;
  $('#score-home-label').textContent = m.home; $('#score-away-label').textContent = m.away;
  $('#score-hg').value = typeof cur?.hg === 'number' ? cur.hg : '';
  $('#score-ag').value = typeof cur?.ag === 'number' ? cur.ag : '';
  $('#btn-score-clear').hidden = !cur;
  dlg.showModal();
}
$('#score-form').addEventListener('submit', (e) => {
  const key = $('#score').dataset.key, v = e.submitter?.value;
  if (v === 'save') {
    const hg = parseInt($('#score-hg').value, 10), ag = parseInt($('#score-ag').value, 10);
    if (!(hg >= 0) || !(ag >= 0)) { e.preventDefault(); $('#score-hg').focus(); return; }
    state.manual[key] = { hg, ag };
  } else if (v === 'draw') state.manual[key] = { draw: true };
  else if (v === 'nodraw') state.manual[key] = { draw: false };
  else if (v === 'clear') delete state.manual[key];
  else return;
  // παλιό πεδίο από την προηγούμενη έκδοση
  saveManual(); render();
});

// ---------- Ιστορικό ----------
function statBox(title, st) {
  const small = st.settled < MIN_SAMPLE;
  const profitCls = st.settled ? (st.profit >= 0 ? 'lv-pass' : 'lv-fail') : '';
  return `<div class="hist-box"><h3>${title}</h3>
    <div class="kpis">
      <div class="kpi"><b>${st.wins}/${st.settled}</b><span>Χ ήρθαν</span></div>
      <div class="kpi"><b>${fmtPct(st.hitRate)}</b><span>Ποσοστό</span></div>
      <div class="kpi"><b class="${profitCls}">${st.settled ? (st.profit >= 0 ? '+' : '') + st.profit.toFixed(2) : 'εκκρεμεί'}</b><span>Μονάδες</span></div>
      <div class="kpi"><b>${st.avgOdds ? fmtNum(st.avgOdds) : 'εκκρεμεί'}</b><span>Μέση απόδοση Χ</span></div>
    </div>
    ${st.maxCount ? `<p class="small">Στην καλύτερη απόδοση της αγοράς: <b class="${st.profitMax >= 0 ? 'lv-pass' : 'lv-fail'}">${st.profitMax >= 0 ? '+' : ''}${st.profitMax.toFixed(2)} μον.</b> (${st.maxCount} αγώνες)</p>` : ''}
    <p class="muted small">${st.pending ? `${st.pending} αναμένουν αποτέλεσμα. ` : ''}${small ? `Μικρό δείγμα (${st.settled} αγώνες): χρειάζονται τουλάχιστον ${MIN_SAMPLE} για ασφαλές συμπέρασμα.` : ''}</p></div>`;
}
// ---------- Χάρτινο ημερολόγιο: η μέθοδος σε πραγματικό χρόνο ----------
const PICK_ICON = { won: '✓', lost: '✗', void: '↺', pending: '⏳' };
/** Γράφημα πορείας κέρδους (σωρευτικό ανά Σαββατοκύριακο). */
function cumChart(series) {
  if (series.length < 2) return '';
  const W = 320, H = 110, P = 8;
  const ys = [0, ...series.map((x) => x.cum)], lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
  const X = (i) => P + (i * (W - 2 * P)) / series.length, Y = (v) => P + ((hi - v) * (H - 2 * P)) / span;
  const pts = [[X(0), Y(0)], ...series.map((x, i) => [X(i + 1), Y(x.cum)])].map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ');
  const last = series[series.length - 1].cum;
  return `<svg class="cum-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Πορεία κέρδους: τώρα ${esc(eurS(last))}">
    <line x1="${P}" x2="${W - P}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" class="zero"/>
    <polyline points="${pts}" class="${last >= 0 ? 'up' : 'down'}"/></svg>
    <p class="muted small chart-cap">Πορεία κέρδους, ένα σημείο ανά Σαββατοκύριακο (γραμμή = 0).</p>`;
}
function paperVerdict(st) {
  const out = [];
  if (st.clv != null) {
    const txt = st.clv > 0.01 ? 'οι αποδόσεις των επιλογών <b>έπεσαν</b> ως την έναρξη: η αγορά κινήθηκε προς τη μεριά της μεθόδου (καλό σημάδι)'
      : st.clv < -0.01 ? 'οι αποδόσεις <b>ανέβηκαν</b> ως την έναρξη: η αγορά κινήθηκε αντίθετα (κακό σημάδι)'
      : 'οι αποδόσεις έμειναν περίπου ίδιες ως την έναρξη: η μέθοδος δεν «προλαβαίνει» την αγορά';
    out.push(`<p class="small calib clv-box">📈 Μέσο CLV <b class="${clvCls(st.clv)}">${fmtClv(st.clv)}</b> σε ${st.clvN} ματς: ${txt}.${st.clvN < 50 ? ` <span class="muted">Θέλει περίπου 50 ματς για να είναι αξιόπιστο.</span>` : ''}</p>`);
  }
  if (st.settledWeeks) {
    out.push(`<p class="small">Χ ήρθαν <b>${st.hits}/${st.picks} (${fmtPct(st.hitRate)})</b>, η αγορά περίμενε <b>${fmtPct(st.expRate)}</b>. ${st.hitRate > st.expRate ? 'Πάνω από το αναμενόμενο' : 'Όχι πάνω από το αναμενόμενο'}${st.settledWeeks < 30 ? ', αλλά με τόσο λίγα Σαββατοκύριακα αυτό είναι κυρίως τύχη.' : '.'}</p>`);
    out.push(`<p class="small">Σερί χαμένων τώρα: <b>${st.currentStreak}</b> · μεγαλύτερο: <b>${st.longestStreak}</b>. <button type="button" class="linkish" data-goto="stake">Τι είναι φυσιολογικό;</button></p>`);
  }
  return out.join('');
}
function renderPaper() {
  const pp = state.paper;
  const nSeg = [1, 2, 3, 4, 5].map((k) => `<button type="button" role="radio" data-paper-n="${k}" aria-checked="${state.paperN === k}" class="${state.paperN === k ? 'on' : ''}">${k}</button>`).join('');
  const win = weekendWindow(new Date());
  const nextFreeze = new Intl.DateTimeFormat('el-GR', { timeZone: TZ, weekday: 'long', day: '2-digit', month: '2-digit' }).format(new Date(freezeTime(win.from)));
  const intro = `<p class="muted small">Κάθε Παρασκευή απόγευμα το app κλειδώνει μόνο του τη σειρά της «Κατανομής» με τις αποδόσεις εκείνης της ώρας (προεπιλεγμένα όρια, όλα τα πρωταθλήματα). Μετά γράφει σκορ και απόδοση έναρξης. Τίποτα δεν αλλάζει εκ των υστέρων και δεν εξαρτάται από το τι έπαιξες εσύ.</p>`;
  if (!pp?.weeks?.length) {
    return `<section class="summary mine paper"><h2>Χάρτινο ημερολόγιο</h2>${intro}<div class="empty">Η πρώτη καταγραφή γίνεται ${esc(nextFreeze)} μετά τις 15:00 περίπου. Τα πρώτα αποτελέσματα φαίνονται από τη Δευτέρα.</div></section>`;
  }
  const { budget, method } = state.stake;
  const st = paperStats(pp.weeks, state.paperN, budget, method);
  const pend = '—';
  const kpis = `<div class="kpis">
      ${kpi('Σ/Κ κλεισμένα', `${st.settledWeeks}`)}
      ${kpi('Σ/Κ με κέρδος', st.settledWeeks ? `${st.wonWeeks}/${st.settledWeeks}` : pend)}
      ${kpi('Κέρδος', st.settledWeeks ? eurS(st.net) : pend, st.settledWeeks ? (st.net >= 0 ? 'lv-pass' : 'lv-fail') : '')}
      ${kpi('ROI', st.roi == null ? pend : fmtSigned(st.roi), st.roi == null ? '' : st.roi >= 0 ? 'lv-pass' : 'lv-fail')}
    </div>`;
  const weekRow = (w) => {
    const label = weekLabel(w.week);
    const done = w.picks.filter((p) => p.status === 'won' || p.status === 'lost').length;
    const head = w.empty ? 'κανένα σήμα' : done ? `${w.hits}/${done} Χ${w.pending ? ` · ${w.pending} εκκρεμούν` : ''}` : `${w.pending} ματς, εκκρεμούν`;
    const net = w.settled && !w.empty ? `<b class="${w.net >= 0 ? 'lv-pass' : 'lv-fail'}">${eurS(w.net)}</b>` : w.staked ? `<span class="muted">${eurS(w.net)} ως τώρα</span>` : '';
    const picks = w.picks.map((p) => {
      const score = typeof p.result?.hg === 'number' ? `${p.result.hg}–${p.result.ag}` : p.status === 'void' ? 'αναβολή' : finishedLabel(p.kickoff);
      return `<li class="paper-pick"><span class="pk-ico ${p.status}">${PICK_ICON[p.status]}</span>
        <div><div class="teams"><span class="rank-no">#${p.rank}</span> ${esc(p.flag || '')} ${esc(p.home)} – ${esc(p.away)}</div>
        <div class="muted small">${esc(fmtKick(p.kickoff))} · Χ @ ${esc(fmtNum(p.odds))} · ${esc(eur(p.stake))}${p.close?.d ? (Date.parse(p.kickoff) < Date.now() ? ` · έναρξη ${esc(fmtNum(p.close.d))} <b class="${clvCls(p.clv)}">${fmtClv(p.clv)}</b>` : ` · τώρα ${esc(fmtNum(p.close.d))}`) : ''}</div></div>
        <span class="small pk-res">${esc(score)}</span></li>`;
    }).join('');
    return `<details class="jgroup paper-week" ${!w.settled ? 'open' : ''}><summary><h3>${esc(label)}</h3><span class="small pw-sum">${head} ${net}</span></summary>
      <ul class="paper-picks">${picks || '<li class="muted small">Δεν υπήρχε κανένα σήμα τη στιγμή του κλειδώματος.</li>'}</ul></details>`;
  };
  const frozenNote = (wk) => { const raw = pp.weeks.find((x) => x.week === wk); return raw?.frozenAt ? `<p class="muted small">Κλείδωσε: ${esc(fmtStamp(raw.frozenAt))}${raw.picks.length > state.paperN ? ` · ${raw.picks.length} σήματα, μετράνε οι πρώτοι ${state.paperN}` : ''}</p>` : ''; };
  const weeks = [...st.weeks].reverse();
  return `<section class="summary mine paper"><h2>Χάρτινο ημερολόγιο</h2>${intro}
      <div class="paper-n"><span class="small">Πόσα ματς κάθε Σ/Κ:</span><div class="seg" role="radiogroup" aria-label="Πόσα ματς">${nSeg}</div></div>
      <p class="muted small">Με ${esc(eur(budget))} και «${method === 'equal' ? 'Ίσα' : 'Ίδια επιστροφή'}», όπως στην Κατανομή σου, στη μέση απόδοση της αγοράς.</p>
      ${kpis}
      ${cumChart(st.series)}
      ${paperVerdict(st)}
      ${st.settledWeeks < 30 ? `<p class="muted small">Για συμπέρασμα από το κέρδος χρειάζονται 30+ Σαββατοκύριακα (τώρα ${st.settledWeeks}). Το CLV δείχνει την τάση πιο νωρίς.</p>` : ''}
      ${weeks.map((w) => weekRow(w) + (w.settled ? '' : frozenNote(w.week))).join('')}
      ${!pp.weeks.some((w) => w.week === win.week) ? `<p class="muted small">Επόμενο κλείδωμα: ${esc(nextFreeze)} μετά τις 15:00 περίπου.</p>` : ''}
    </section>`;
}

// ---------- Πόσα Χ ήρθαν (όλα τα προτεινόμενα, ανεξάρτητα από το αν παίχτηκαν) ----------
const PAPER_EDIT_URL = 'https://github.com/pxrissafidis-hash/draw-signals/edit/main/public/paper.json';
const srcName = (r) => (!r?.source ? '' : r.source === 'auto' ? 'football-data' : r.source === 'espn' ? 'ESPN' : r.source === 'espn-live' ? 'ESPN, προσωρινό' : r.source === 'local' ? 'δική σου δήλωση' : r.source);
const rateTxt = (t) => (t.settled ? `${t.hits}/${t.settled} (${fmtPct(t.rate)})` : '—');
/** Σύντομη ένδειξη για τη στενή στήλη: πριν τη σέντρα η ώρα φαίνεται ήδη από κάτω. */
function shortPending(kickoff) {
  const t = Date.parse(kickoff), now = Date.now();
  if (!(t <= now)) return '🕒';
  return now - t < 2.2 * 3600e3 ? '⚽ παίζεται' : '⌛ αναμονή';
}
/** Ιστορικό ανά εβδομάδα: κάθε Παρ–Δευ με το δικό της ποσοστό, για να φαίνεται αν το ~40% επαναλαμβάνεται. */
function renderWeekly(st, nst = null, tst = null) {
  const h = weeklyHistory(st);
  const nearOf = new Map((nst?.weeks || []).map((w) => [w.week, w]));
  const topOf = new Map((tst?.weeks || []).map((w) => [w.week, w]));
  if (!h.rows.some((r) => r.settled || r.pending) && !nst?.settled && !tst?.settled) return '';
  const dm = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');
  const rows = h.rows.map((r) => {
    const w = r.rate == null ? 0 : Math.min(100, r.rate * 100 / 0.6);
    const be = r.breakEven == null ? null : Math.min(100, r.breakEven * 100 / 0.6);
    const live = r.done ? '' : ' <span class="muted">· σε εξέλιξη</span>';
    return `<tr><td>${esc(dm(r.from))}–${esc(dm(r.to))}${live}</td>
      <td><b>${r.settled ? `${r.hits}/${r.settled}` : r.empty ? '<span class="muted">κανένα σήμα</span>' : '—'}</b> ${r.settled ? `<b class="${r.net > 0 ? 'lv-pass' : 'lv-fail'}">${fmtPct(r.rate)}</b>` : ''}
        ${r.empty ? '' : `<div class="wk-bar" aria-hidden="true"><span style="width:${w.toFixed(0)}%"></span>${be == null ? '' : `<i style="left:${be.toFixed(0)}%"></i>`}</div>`}
        ${r.settled ? `<span class="muted small">αγορά ${fmtPct(r.expRate)}</span>` : ''}
        ${topOf.get(r.week)?.settled ? `<div class="small">🏆 Top 10 <b>${topOf.get(r.week).hits}/${topOf.get(r.week).settled}</b> ${fmtPct(topOf.get(r.week).rate)}</div>` : ''}
        ${nearOf.get(r.week)?.settled ? `<div class="small near-wk">παρά λίγο <b>${nearOf.get(r.week).hits}/${nearOf.get(r.week).settled}</b> ${fmtPct(nearOf.get(r.week).rate)}</div>` : ''}</td>
      <td class="num">${r.settled ? `<b class="${r.net > 0 ? 'lv-pass' : r.net < 0 ? 'lv-fail' : ''}">${eurS(r.net)}</b>` : '—'}</td>
      <td class="num">${r.cumSettled ? `${fmtPct(r.cumRate)}<br><span class="muted small">${eurS(r.cumNet)}</span>` : '—'}</td></tr>`;
  }).join('');
  const ci = h.ci && st.settled ? `<p class="muted small">Με ${st.settled} ματς, το πραγματικό ποσοστό του μοντέλου είναι πιθανότατα (95%) κάπου ανάμεσα σε ${fmtPct(h.ci.lo)} και ${fmtPct(h.ci.hi)}. Το διάστημα στενεύει όσο μαζεύονται εβδομάδες.</p>` : '';
  const tally = h.closedWeeks ? `<p class="small">Κλειστές εβδομάδες: <b>${h.closedWeeks}</b> · με κέρδος: <b>${h.aboveBreakEven}/${h.closedWeeks}</b>${h.closedWeeks > 1 ? ` · ποσοστό από ${fmtPct(h.minRate)} έως ${fmtPct(h.maxRate)}` : ''}${h.emptyWeeks ? ` · χωρίς κανένα σήμα: <b>${h.emptyWeeks}</b>` : ''}</p>` : '';
  return `<h3 class="wk-title">Ιστορικό ανά εβδομάδα</h3>
    <p class="muted small">Κάθε εβδομάδα (Παρασκευή–Δευτέρα) μένει ξεχωριστή με το δικό της ποσοστό. «1€ σε όλα» = 1€ στο Χ σε κάθε σήμα με την απόδοση του κλειδώματος. Η κάθετη γραμμή στη μπάρα είναι το νεκρό σημείο (1 / μέση απόδοση): πάνω από αυτήν η εβδομάδα βγαίνει κερδισμένη.</p>
    <table class="hits-tbl wk-tbl"><thead><tr><th>Εβδομάδα</th><th>Χ ήρθαν</th><th class="num">1€ σε όλα</th><th class="num">Σύνολο ως τότε</th></tr></thead><tbody>${rows}</tbody></table>
    ${tally}${ci}
    <p class="muted small">Με ~15 ματς την εβδομάδα, το ποσοστό μιας εβδομάδας ανεβοκατεβαίνει φυσιολογικά πολύ (από ~15% έως ~50%) ακόμη κι αν το μοντέλο μένει ίδιο. Η απόφαση κρίνεται από τη στήλη «Σύνολο» μετά από αρκετές εβδομάδες, όχι από μία.</p>`;
}

function renderHits() {
  const pp = state.paper;
  if (!pp?.weeks?.length) return '';
  const played = new Set(state.bets.filter((b) => b.key).map((b) => b.key));
  const st = hitStats(pp.weeks, { manual: state.manual, played });
  const nst = hitStats(pp.weeks, { manual: state.manual, played, list: 'near' });
  const tst = hitStats(pp.weeks, { manual: state.manual, played, list: 'top' });
  const nearOf = new Map(nst.weeks.map((w) => [w.week, w]));
  const topOf = new Map(tst.weeks.map((w) => [w.week, w]));
  const vs = (t) => (t.settled ? `<span class="muted">αγορά ${fmtPct(t.expRate)}</span>` : '');
  const bandRows = st.bands.map((b) => `<tr><td>${esc(b.label)}</td><td><b>${esc(rateTxt(b))}</b></td><td>${vs(b)}</td></tr>`).join('');
  const lgRows = st.leagues.map((l) => `<tr><td>${esc(l.flag || '')} ${esc(l.leagueName || l.league)}</td><td><b>${esc(rateTxt(l))}</b></td><td>${vs(l)}</td></tr>`).join('');
  const pickLi = (p) => {
    const score = typeof p.result?.hg === 'number' ? `${p.result.hg}–${p.result.ag}` : p.status === 'void' ? 'αναβολή' : p.local ? (p.status === 'won' ? 'Χ' : 'όχι Χ') : shortPending(p.kickoff);
    const canDeclare = Date.parse(p.kickoff) < Date.now() - 2.2 * 3600e3 && (p.status === 'pending' || p.local);
    const tag = p.near ? `<span class="badge NEAR">κόπηκε: ${esc(CRIT_LABEL[p.near] || p.near)}</span> ` : `<span class="rank-no">#${p.rank}</span> `;
    return `<li class="paper-pick${p.status === 'won' ? ' hit' : ''}"><span class="pk-ico ${p.status}">${PICK_ICON[p.status]}</span>
        <div><div class="teams">${tag}${esc(p.flag || '')} ${esc(p.home)} – ${esc(p.away)}${p.played ? ' <span class="played-tag" title="Το έπαιξες (Ημερολόγιο)">🎟 έπαιξες</span>' : ''}</div>
        <div class="muted small">${esc(fmtKick(p.kickoff))} · Χ @ ${esc(fmtNum(p.odds))}${p.result && srcName(p.result) ? ` · σκορ: ${esc(srcName(p.result))}` : ''}</div>
        ${canDeclare ? scoreBtn(p) : ''}</div>
        <span class="small pk-res">${esc(score)}</span></li>`;
  };
  const weekRow = (w, i) => {
    const nw = nearOf.get(w.week);
    const head = (w.picks.length ? (w.settled ? `<b>${w.hits}/${w.settled} Χ</b>${w.pending ? ` · ${w.pending} εκκρεμούν` : ''}` : `${w.pending} ματς, εκκρεμούν`) : 'κανένα σήμα')
      + (nw?.picks.length ? ` · <span class="near-wk">παρά λίγο ${nw.settled ? `${nw.hits}/${nw.settled}` : `${nw.pending} εκκρεμούν`}</span>` : '')
      + (topOf.get(w.week)?.settled ? ` · 🏆 ${topOf.get(w.week).hits}/${topOf.get(w.week).settled}` : '');
    const drawsLine = w.draws.length ? `<p class="small hits-line">✓ Ήρθαν Χ: ${w.draws.map((p) => `<b>#${p.rank}</b> ${esc(p.home)} – ${esc(p.away)}`).join(' · ')}</p>` : w.settled ? '<p class="small muted hits-line">Κανένα Χ ακόμη.</p>' : '';
    const tw = topOf.get(w.week);
    const topBlock = tw?.picks.length ? `<h4 class="near-h">🏆 Top 10 της Παρασκευής <span class="muted small">${tw.settled ? `${tw.hits}/${tw.settled} Χ` : `${tw.pending} εκκρεμούν`} · σήματα και μη</span></h4><ul class="paper-picks">${tw.picks.map(pickLi).join('')}</ul>` : '';
    const nearBlock = nw?.picks.length ? `<h4 class="near-h">Παρά λίγο <span class="muted small">(δεν ήταν σήματα: κόπηκαν σε ένα μόνο κριτήριο)</span></h4><ul class="paper-picks">${nw.picks.map(pickLi).join('')}</ul>` : '';
    return `<details class="jgroup paper-week" ${i === 0 ? 'open' : ''}><summary><h3>${esc(weekLabel(w.week))}</h3><span class="small pw-sum">${head}</span></summary>
      ${drawsLine}<ul class="paper-picks">${w.picks.map(pickLi).join('') || '<li class="muted small">Δεν υπήρχε κανένα σήμα τη στιγμή του κλειδώματος.</li>'}</ul>${nearBlock}${topBlock}</details>`;
  };
  // Σήματα vs Παρά λίγο: ίδιος τρόπος μέτρησης, για να φαίνεται αν τα κριτήρια κόβουν Χ που έρχονται
  const cmpRow = (label, t) => `<tr><td>${label}</td><td><b>${esc(rateTxt(t))}</b></td><td>${vs(t)}</td><td class="num">${t.settled ? `<b class="${t.net > 0 ? 'lv-pass' : t.net < 0 ? 'lv-fail' : ''}">${eurS(t.net)}</b>` : '—'}</td></tr>`;
  const critRows = nst.crits.map((c) => cmpRow(`κόπηκε: ${esc(CRIT_LABEL[c.crit] || c.crit)}`, c)).join('');
  const nearCmp = nst.weeks.some((w) => w.picks.length) ? `<h3 class="wk-title">Σήματα vs Παρά λίγο</h3>
      <p class="muted small">«Παρά λίγο» = ματς που δεν ήταν σήμα επειδή κόπηκαν σε <b>ένα μόνο</b> κριτήριο. Κλειδώνουν την Παρασκευή μαζί με τα σήματα και μετράνε χωριστά, ώστε να φαίνεται αν κάποιο κριτήριο κόβει Χ που τελικά έρχονται.</p>
      <table class="hits-tbl"><thead><tr><th></th><th>Χ ήρθαν</th><th></th><th class="num">1€ σε όλα</th></tr></thead><tbody>
      ${cmpRow('Σήματα', st)}${cmpRow('Παρά λίγο', nst)}${critRows}</tbody></table>
      ${nst.settled && nst.settled < 100 ? `<p class="muted small">Με ${nst.settled} «παρά λίγο» ματς η σύγκριση είναι ακόμη κυρίως τύχη.</p>` : ''}` : '';
  const local = [...st.weeks, ...nst.weeks, ...tst.weeks].some((w) => w.picks.some((p) => p.local));
  // Με μια ματιά: 3 γραμμές (όσα έπαιξες, Top 10 Παρασκευής, όλα όσα προτάθηκαν)
  const mine = journalRows().filter((r) => r.bet.pick === 'X' && (r.status === 'won' || r.status === 'lost'));
  const mineT = { hits: mine.filter((r) => r.status === 'won').length, settled: mine.length };
  mineT.rate = mineT.settled ? mineT.hits / mineT.settled : null;
  const sum = (a, b) => { const hits = a.hits + b.hits, settled = a.settled + b.settled; return { hits, settled, rate: settled ? hits / settled : null }; };
  const glRow = (label, note, t) => `<tr><td>${label}<div class="muted small">${note}</div></td><td class="num"><b>${esc(rateTxt(t))}</b></td></tr>`;
  const glance = `<table class="hits-tbl glance"><thead><tr><th></th><th class="num">Χ ήρθαν</th></tr></thead><tbody>
      ${glRow('🎟 Όσα έπαιξες', 'Χ στο Ημερολόγιο', mineT)}
      ${glRow('🏆 Top 10', 'τα 10 πιθανότερα Χ της Παρασκευής', tst)}
      ${glRow('Σήματα + Παρά λίγο', 'όλα όσα προτάθηκαν', sum(st, nst))}</tbody></table>`;
  return `<section class="summary hits"><h2>Πόσα Χ ήρθαν</h2>
      <p class="muted small">Όλα τα σήματα που κλείδωσαν την Παρασκευή, με τη σειρά κατάταξης, είτε τα έπαιξες είτε όχι (🎟 = το έπαιξες). Τα σκορ έρχονται μόνα τους από το ESPN λίγο μετά τη λήξη και επιβεβαιώνονται από το football-data.co.uk. Όταν κλείσει το Σ/Κ έρχεται και σύνοψη στο κινητό.</p>
      ${glance}
      <h3 class="wk-title">Σήματα</h3>
      <div class="kpis">
        ${kpi('Χ ήρθαν', st.settled ? `${st.hits}/${st.settled}` : '—')}
        ${kpi('Ποσοστό', st.settled ? fmtPct(st.rate) : '—', st.settled ? (st.rate >= st.expRate ? 'lv-pass' : 'lv-fail') : '')}
        ${kpi('Η αγορά περίμενε', st.settled ? fmtPct(st.expRate) : '—')}
        ${kpi('Εκκρεμούν', `${st.pending}`)}
      </div>
      ${renderWeekly(st, nst, tst)}
      ${nearCmp}
      ${st.settled ? `<div class="hits-tables"><table class="hits-tbl"><caption class="small muted">Ανά θέση κατάταξης</caption>${bandRows}</table>
        <table class="hits-tbl"><caption class="small muted">Ανά πρωτάθλημα</caption>${lgRows}</table></div>
        ${st.settled < 100 ? `<p class="muted small">Με ${st.settled} ματς η διαφορά από την αγορά είναι κυρίως τύχη. Θέλει 150+ για συμπέρασμα.</p>` : ''}` : ''}
      ${st.weeks.map(weekRow).join('')}
      ${local ? '<p class="muted small">Περιλαμβάνει δικές σου δηλώσεις σκορ (μόνο σε αυτό το κινητό). Το επίσημο σκορ τις αντικαθιστά όταν έρθει.</p>' : ''}
      <p class="muted small">Λάθος ή αργεί κάποιο σκορ; Πάτα «✎ Δήλωσε σκορ», ή πέρασέ το για όλους στο <a href="${esc(PAPER_EDIT_URL)}" target="_blank" rel="noopener">paper.json</a> ως <code>"result": {"hg": 1, "ag": 1, "source": "χρήστης"}</code>.</p>
    </section>`;
}

function renderHistory() {
  const box = $('#view-history');
  const h = state.history;
  if (!h || !h.entries?.length) { box.innerHTML = renderHits() + renderPaper() + '<div class="empty">Δεν υπάρχει ακόμα ιστορικό μοντέλου. Καταγράφεται αυτόματα από κάθε λήψη.</div>'; return; }
  // Τοπικές δηλώσεις μετράνε μόνο όσο δεν υπάρχει επίσημο σκορ
  const entries = h.entries.map((e) => (resultIsDraw(e.result) == null && state.manual[e.key] ? { ...e, result: { ...state.manual[e.key], source: 'local' } } : e));
  const localCount = entries.filter((e) => e.result?.source === 'local').length;
  const sig = historyStats(entries, ['FULL', 'STRONG']);
  const near = historyStats(entries, ['NEAR']);
  const srcLabel = (r) => (!r?.source || r.source === 'auto' ? '' : r.source === 'espn' ? ' · σκορ ESPN' : r.source === 'espn-live' ? ' · σκορ ESPN (προσωρινό)' : r.source === 'local' ? ' · δική σου δήλωση' : ` · χειροκίνητα (${r.source})`);
  const row = (e) => {
    const p = entryProfit(e);
    const score = typeof e.result?.hg === 'number' ? `${e.result.hg}–${e.result.ag} ` : '';
    const res = p == null ? `<span class="res pend">${finishedLabel(e.kickoff)}</span>`
      : `<span class="res ${p > 0 ? 'win' : 'loss'}">${score}${p > 0 ? '✓ Χ' : '✗ όχι Χ'}</span>`;
    const canDeclare = Date.parse(e.kickoff) < Date.now() && (p == null || e.result?.source === 'local');
    const kind = e.kind === 'NEAR' ? `<span class="badge NEAR">ΠΑΡΑ ΛΙΓΟ · ${esc(CRIT_LABEL[e.near] || '')}</span>` : `<span class="badge ${e.kind}">${SIGNAL_LABEL[e.kind]}</span>`;
    return `<li class="hist-row"><div><div class="teams">${esc(e.flag || '')} ${esc(e.home)} – ${esc(e.away)}</div>
      <div class="muted small">${esc(fmtKick(e.kickoff))} · Χ @ ${esc(fmtNum(e.odds.d))}${esc(srcLabel(e.result))}${e.result && !score ? ' (χωρίς σκορ)' : ''}</div>${kind}
      ${betButton({ key: e.key, league: e.league, leagueName: e.leagueName, flag: e.flag, home: e.home, away: e.away, kickoff: e.kickoff, odds: e.odds.d, pX: e.pX })}</div>
      <div class="hist-res">${res}<span class="muted small">${p == null ? '' : (p >= 0 ? '+' : '') + p.toFixed(2) + ' μον.'}</span>${canDeclare ? scoreBtn(e) : ''}</div></li>`;
  };
  box.innerHTML = `${renderHits()}${renderPaper()}
    <section class="summary"><h2>Πώς πάει το μοντέλο</h2>
      <p class="muted small">1 μονάδα στο Χ σε κάθε αγώνα, με την απόδοση πριν τη σέντρα. Μετράει πάντα με τα προεπιλεγμένα όρια, ανεξάρτητα από τις δικές σου ρυθμίσεις.</p>
      ${statBox('Σήματα (FULL + STRONG)', sig)}
      ${statBox('Παρά λίγο', near)}
      ${localCount ? `<p class="muted small">Περιλαμβάνει ${localCount} δικές σου δηλώσεις σκορ (μόνο σε αυτό το κινητό). Το επίσημο σκορ τις αντικαθιστά όταν έρθει.</p>` : ''}
    </section>
    <section class="league"><div class="league-head"><h2>Αγώνες</h2><span class="muted small">${h.entries.length}</span></div>
      <ul class="hist-list">${entries.map(row).join('')}</ul></section>
    <p class="muted small">Τα σκορ έρχονται αυτόματα από το ESPN λίγο μετά τη λήξη (ανά 2 ώρες τα Σαββατοκύριακα) και επιβεβαιώνονται από το football-data.co.uk. Αργεί κάποιο; Πάτα «✎ Δήλωσε σκορ» (μόνο για το κινητό σου). Για άμεση ενημέρωση: <a href="${esc(UPDATE_URL)}" target="_blank" rel="noopener">Run workflow</a>, ή πέρασέ το με το χέρι στο <a href="${esc(HISTORY_EDIT_URL)}" target="_blank" rel="noopener">history.json</a> ως <code>"result": {"hg": 1, "ag": 1, "source": "χρήστης"}</code> (ή <code>{"draw": true, "source": "χρήστης"}</code> αν δεν ξέρεις το σκορ). Το επίσημο σκορ αντικαθιστά αυτόματα το χειροκίνητο όταν βγει.</p>`;
}

// ---------- Κριτήρια: ποιο σχετίζεται πιο πολύ με το Χ ----------
const pc = (x) => (x == null ? '—' : `${(x * 100).toFixed(1).replace('.', ',')}%`);
const seasonLabel = (s) => `${s.slice(0, 2)}/${s.slice(2)}`;

/** Δείγματα για «Σήματα του app» και «Τα στοιχήματά μου». */
function localCritSamples(src) {
  if (src === 'signals') {
    return (state.history?.entries ?? []).map((e) => {
      const r = resultIsDraw(e.result) == null && state.manual[e.key] ? state.manual[e.key] : e.result;
      const draw = resultIsDraw(r);
      return draw == null ? null : { ...critFromOdds(e.odds), draw };
    }).filter(Boolean);
  }
  const byKey = new Map((state.history?.entries ?? []).map((e) => [e.key, e]));
  return journalRows().filter((r) => r.bet.pick === 'X' && (r.status === 'won' || r.status === 'lost')).map(({ bet: b, status }) => {
    const h = b.key ? byKey.get(b.key) : null;
    const c = b.crit || (h ? critFromOdds(h.odds) : {});
    return { ...c, px: b.pX > 0 ? b.pX : c.px ?? null, draw: status === 'won' };
  });
}

function critCard(a, rank, maxLift) {
  const c = CRIT_BY_KEY[a.key];
  const best = a.buckets[0], worst = a.buckets[a.buckets.length - 1];
  const parts = a.buckets.length;
  const share = parts === 5 ? 'Στο 20% των αγώνων' : parts === 3 ? 'Στο 1/3 των αγώνων' : 'Στους μισούς αγώνες';
  const per100 = (x) => (x == null ? '—' : String(Math.round(x * 100)));
  const w = a.lift != null && maxLift > 0 ? Math.max(0, Math.min(100, (a.lift / maxLift) * 100)) : 0;
  const ex = best?.exp;
  const extra = best && ex != null ? Math.round(best.rate * 100) - Math.round(ex * 100) : null;
  const edgeTxt = a.key === 'px' ? '<span class="muted">Αυτό είναι η ίδια η πρόβλεψη των στοιχηματικών.</span>'
    : a.lift == null || ex == null ? ''
    : `<span class="${extra >= 2 ? 'lv-pass' : 'muted'}">Οι στοιχηματικές περίμεναν εκεί ${per100(ex)} Χ στους 100. ${extra >= 2 ? `Ήρθαν ${extra} παραπάνω.` : extra <= -2 ? `Ήρθαν ${-extra} λιγότερα.` : 'Ήρθαν περίπου όσα περίμεναν: το είχαν ήδη υπολογίσει.'}</span>`;
  const rows = a.buckets.map((b, i) => `<tr${i === 0 ? ' class="best"' : ''}><td>${esc(rangeLabel(b, c))}</td><td class="num">${b.n}</td><td class="num"><b>${per100(b.rate)}</b></td><td class="num">${per100(b.exp)}</td></tr>`).join('');
  const seasons = a.perSeason?.length > 1 ? `<p class="small">Ανά σεζόν: πόσα περισσότερα Χ στους 100 έφερε το καλύτερο 1/3 σε σχέση με το χειρότερο 1/3 (πράσινο = δούλεψε εκείνη τη σεζόν):</p>
    <div class="season-row">${a.perSeason.map((s) => `<span class="season ${s.lift > 0.02 ? 'lv-pass' : s.lift < 0 ? 'lv-fail' : 'muted'}"><small>${esc(seasonLabel(s.season))}</small>${s.lift == null ? '—' : (s.lift >= 0 ? '+' : '') + Math.round(s.lift * 100)}</span>`).join('')}</div>` : '';
  return `<li><details class="card crit-card">
    <summary>
      <div class="card-top"><div class="teams">${rank}. ${esc(c.label)}</div></div>
      <div class="muted small">${esc(c.hint)}</div>
      <div class="bar" aria-hidden="true"><span style="width:${w.toFixed(0)}%"></span></div>
      <div class="small">${a.lift == null ? `Λίγοι αγώνες με τιμή (${a.n}) για σύγκριση.` : `${share} όπου ήταν <b>πιο ευνοϊκό</b>: <b>${per100(best.rate)} Χ στους 100</b>. Όπου ήταν <b>λιγότερο ευνοϊκό</b>: <b>${per100(worst.rate)} στους 100</b>.`}</div>
      <div class="small">${edgeTxt}</div>
      ${c.note ? `<div class="small crit-note">${esc(c.note)}</div>` : ''}
      <div class="more">Ανάλυση</div>
    </summary>
    <div class="detail">
      <p class="muted small">Όλοι οι αγώνες (${a.n}) χωρισμένοι σε ${parts} ίσες ομάδες ανάλογα με την τιμή. Πρώτη γραμμή = η πιο ευνοϊκή για Χ.</p>
      <table class="jtable crit-table"><thead><tr><th>${c.key === 'since' ? 'Αγώνες χωρίς Χ' : c.unit ? `Τιμή (${esc(c.unit)})` : 'Τιμή'}</th><th class="num">Αγώνες</th><th class="num">Χ στους 100</th><th class="num">Περίμεναν</th></tr></thead><tbody>${rows}</tbody></table>
      ${seasons}
    </div></details></li>`;
}

function renderCriteria() {
  const box = $('#view-criteria');
  if (state.view !== 'criteria') { box.innerHTML = ''; return; }
  const src = state.critSrc;
  const C = state.criteria;
  let res, meta = '', warn = '';
  if (src === 'all') {
    const lg = C?.leagues?.[state.critLeague] ? state.critLeague : 'ALL';
    res = C?.leagues?.[lg] || null;
    if (C) {
      const chips = Object.entries(C.leagues).map(([k, L]) => `<button type="button" class="chip ${k === lg ? 'on' : ''}" data-critleague="${esc(k)}">${esc(L.flag || '')} ${esc(L.name)}</button>`).join('');
      meta = `<div class="chips crit-chips">${chips}</div>
        <p class="muted small">${res ? `${res.n.toLocaleString('el-GR')} αγώνες · σεζόν ${esc(seasonLabel(C.seasons[0]))} έως ${esc(seasonLabel(C.seasons[C.seasons.length - 1]))} · Χ συνολικά ${pc(res.base)}` : ''} · ενημέρωση ${esc(fmtStamp(C.generatedAt))}</p>`;
    }
  } else {
    const samples = localCritSamples(src);
    res = samples.length ? analyzeAll(samples) : null;
    const what = src === 'signals' ? 'σήματα και «παρά λίγο» του app με αποτέλεσμα' : 'δικά σου κλεισμένα στοιχήματα στο Χ';
    meta = `<p class="muted small">${samples.length} ${what}${res ? ` · Χ ήρθε ${pc(res.base)}` : ''}.</p>`;
    if (samples.length < MIN_SAMPLE) warn = `<p class="small calib">Μικρό δείγμα: με λιγότερους από ${MIN_SAMPLE} αγώνες οι διαφορές είναι κυρίως τύχη. Δες το ως ένδειξη, όχι συμπέρασμα.</p>`;
    if (src === 'signals') warn += '<p class="muted small">Εδώ μετράνε μόνο αγώνες που το app ήδη διάλεξε, οπότε όλοι έχουν παρόμοιες τιμές και οι διαφορές βγαίνουν μικρότερες.</p>';
    if (src === 'mine') warn += '<p class="muted small">Μετράνε μόνο τα στοιχήματα στο Χ, με τις τιμές της στιγμής που τα πέρασες. Τα ελεύθερα (χωρίς αγώνα από τη λίστα) έχουν μόνο όσα ξέρουμε.</p>';
  }
  const seg = `<div class="seg seg-full crit-src" role="group" aria-label="Δείγμα">${[['all', 'Όλοι οι αγώνες'], ['signals', 'Σήματα'], ['mine', 'Δικά μου']].map(([v, l]) => `<button type="button" data-critsrc="${v}" class="${v === src ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const maxLift = res ? Math.max(0, ...res.crit.map((a) => a.lift ?? 0)) : 0;
  const top = src === 'all' || (res && res.n >= MIN_SAMPLE) ? res?.crit.find((a) => a.lift != null) : null;
  const verdict = top ? `<p class="small">Πιο δυνατό κριτήριο εδώ: <b>${esc(CRIT_BY_KEY[top.key].label)}</b>. Όπου ήταν πιο ευνοϊκό ήρθαν ${Math.round(top.buckets[0].rate * 100)} Χ στους 100 αγώνες, ενώ όπου ήταν λιγότερο ευνοϊκό μόνο ${Math.round(top.buckets[top.buckets.length - 1].rate * 100)}.</p>` : '';
  const list = res?.crit.length
    ? `<ol class="crit-list">${res.crit.map((a, i) => critCard(a, i + 1, maxLift)).join('')}</ol>`
    : `<div class="empty">${src === 'all' ? (C ? 'Δεν υπάρχουν αγώνες για αυτή την επιλογή.' : 'Η ανάλυση δεν έχει φτιαχτεί ακόμα. Φτιάχνεται αυτόματα στην επόμενη ενημέρωση δεδομένων (μία φορά τη μέρα). Για άμεσα: <a href="' + esc(UPDATE_URL) + '" target="_blank" rel="noopener">Run workflow</a>.') : src === 'signals' ? 'Δεν υπάρχουν ακόμα σήματα με αποτέλεσμα.' : 'Δεν υπάρχουν ακόμα κλεισμένα στοιχήματα στο Χ στο ημερολόγιο.'}</div>`;
  box.innerHTML = `<section class="summary">
      <h2>Ποιο κριτήριο φέρνει Χ</h2>
      <p class="muted small">Μετράμε σε <b>όλους</b> τους αγώνες, όχι μόνο στα κερδισμένα. Αν κοιτάξεις μόνο όσα ήρθαν Χ, κάθε κριτήριο μοιάζει καλό, γιατί δεν φαίνεται πόσες φορές είχε την ίδια τιμή και δεν ήρθε Χ.</p>
      ${seg}${meta}${warn}${verdict}
    </section>
    ${list}
    <p class="muted small">Πώς διαβάζεται: για κάθε κριτήριο χωρίζουμε τους αγώνες σε ίσες ομάδες, από τους πιο ευνοϊκούς για Χ (π.χ. πολύ ψηλό Under) ως τους λιγότερο ευνοϊκούς, και μετράμε πόσα Χ ήρθαν σε κάθε ομάδα στους 100 αγώνες. Όσο μεγαλύτερη η απόσταση ανάμεσα στην καλύτερη και τη χειρότερη ομάδα, τόσο πιο ψηλά στη λίστα. Το «περίμεναν» είναι πόσα Χ στους 100 έδιναν οι αποδόσεις των στοιχηματικών. Αν ήρθαν περίπου όσα περίμεναν, το κριτήριο δεν σου δίνει πλεονέκτημα στην απόδοση, γιατί οι στοιχηματικές το έχουν ήδη μετρήσει. Ενημερώνεται αυτόματα όσο έρχονται αποτελέσματα.</p>`;
}
$('#view-criteria').addEventListener('click', (e) => {
  const s = e.target.closest('[data-critsrc]');
  if (s) { state.critSrc = s.dataset.critsrc; store.set('ds.critSrc', state.critSrc); renderCriteria(); return; }
  const l = e.target.closest('[data-critleague]');
  if (l) { state.critLeague = l.dataset.critleague; store.set('ds.critLeague', state.critLeague); renderCriteria(); }
});

// ---------- Ρυθμίσεις ----------
const FIELDS = [
  ['wMarket', 'Βάρος αγοράς στην πιθανότητα Χ', 'Backtest 5 σεζόν: το 1 (μόνο αγορά) είναι το πιο ακριβές', 0.05],
  ['minGames', 'Ελάχιστοι αγώνες για γνωστό προφίλ Χ', 'Λιγότεροι = «άγνωστη / ουδέτερη τάση»', 1],
  ['nGood', 'Συχνό Χ: 1 Χ ανά N ≤', '', 0.1],
  ['nBad', 'Σπάνιο Χ: 1 Χ ανά N >', '', 0.1],
  ['pxGood', 'No-vig P(X) περνάει από', '', 0.01],
  ['pxMin', 'No-vig P(X) κόβεται κάτω από', '', 0.01],
  ['closeGood', 'Ισορροπημένο: |P1 − P2| ≤', '', 0.01],
  ['closeMax', 'Έντονο φαβορί: |P1 − P2| >', '', 0.01],
  ['underGood', 'Under 2.5 περνάει από', 'Το πιο ασφαλές όριο για χαλάρωμα: έως 0.50', 0.01],
  ['underMin', 'Under 2.5 κόβεται κάτω από', '', 0.01],
  ['evGood', 'EV θετικό από', '', 0.01],
  ['evMin', 'EV κόβεται κάτω από', 'Το EV μετριέται στην καλύτερη απόδοση της αγοράς', 0.01],
  ['bank', 'Το ταμείο μου (€)', 'Για την πρόταση ποσού. 0 = καμία πρόταση', 10],
  ['kelly', 'Κλάσμα Kelly', '0.25 = συντηρητικό', 0.05],
  ['maxStakePct', 'Ανώτατο ποσό ανά στοίχημα', 'ως ποσοστό του ταμείου (0.02 = 2%)', 0.01],
];
function renderSettings() {
  $('#settings-fields').innerHTML = FIELDS.map(([k, label, hint, step]) => `
    <div class="field"><label for="f-${k}">${esc(label)}${hint ? `<small>${esc(hint)}</small>` : ''}<small>Προεπιλογή: ${DEFAULT_SETTINGS[k]}</small></label>
    <input id="f-${k}" data-key="${k}" type="number" inputmode="decimal" step="${step}" value="${state.settings[k]}"></div>`).join('');
  document.querySelectorAll('input[name=theme]').forEach((r) => (r.checked = r.value === state.theme));
  $('#league-picks').innerHTML = (state.data?.leagues ?? []).map((l) => `<label><input type="checkbox" data-pick="${esc(l.code)}" ${state.hidden.includes(l.code) ? '' : 'checked'}> ${esc(l.flag)} ${esc(l.name)} <span class="muted small">${l.drawBase ? 'Χ ' + (l.drawBase * 100).toFixed(1) + '%' : ''}</span></label>`).join('');
  renderBookPicks();
  renderNotify();
  $('#update-hint').innerHTML = UPDATE_URL
    ? `Τα δεδομένα ανανεώνονται αυτόματα κάθε Παρασκευή και Σάββατο. Για άμεση νέα λήψη: <a href="${esc(UPDATE_URL)}" target="_blank" rel="noopener">GitHub → Run workflow</a>.`
    : 'Τα δεδομένα ανανεώνονται αυτόματα κάθε Παρασκευή και Σάββατο.';
}
function renderBookPicks() {
  const names = [...new Set([...GREEK_BOOKS, ...state.myBooks, ...allBookNames(state.data)])];
  $('#book-picks').innerHTML = names.length
    ? names.map((n) => `<label><input type="checkbox" data-book="${esc(n)}" ${state.myBooks.includes(n) ? 'checked' : ''}> ${esc(n)}</label>`).join('')
    : '<p class="muted small">Δεν υπάρχουν ακόμη αποδόσεις ανά εταιρεία στα δεδομένα.</p>';
}
const NTFY_ANDROID = 'https://play.google.com/store/apps/details?id=io.heckel.ntfy';
const NTFY_IOS = 'https://apps.apple.com/app/ntfy/id1625396347';
const validTopic = (t) => /^[A-Za-z0-9_-]{6,64}$/.test(t);
function renderNotify() {
  const t = state.ntfyTopic;
  const last = state.alerts?.log?.[0];
  const status = !state.alerts ? 'Δεν έχει τρέξει ακόμη ο έλεγχος αλλαγών.'
    : state.alerts.topicSet ? `Οι ειδοποιήσεις είναι ενεργές.${last?.push === 'sent' ? ` Τελευταία αλλαγή: ${fmtStamp(last.at)}.` : ''}`
    : last?.push === 'sent' ? `Οι ειδοποιήσεις είναι ενεργές. Τελευταία αποστολή: ${fmtStamp(last.at)}.`
    : last?.push === 'off' ? 'Οι ειδοποιήσεις δεν έχουν ενεργοποιηθεί ακόμη στο GitHub (λείπει το NTFY_TOPIC). Οι αλλαγές φαίνονται στη «Σύνοψη» → «Τελευταίες αλλαγές».'
    : 'Ο έλεγχος αλλαγών τρέχει σε κάθε ενημέρωση δεδομένων.';
  $('#notify-box').innerHTML = `
    <p class="small">${esc(status)}</p>
    <ol class="small steps">
      <li>Εγκατάστησε το δωρεάν app <b>ntfy</b>: <a href="${NTFY_ANDROID}" target="_blank" rel="noopener">Android</a> · <a href="${NTFY_IOS}" target="_blank" rel="noopener">iPhone</a>.</li>
      <li>Γράψε εδώ το θέμα (topic) που σου έδωσα και πάτα «Άνοιγμα στο ntfy» → Subscribe.</li>
      <li>Πάτα «Δοκιμή» για να δεις ότι φτάνει.</li>
    </ol>
    <div class="two"><input id="ntfy-topic" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="π.χ. ds-xxxxxxxx" value="${esc(t)}" aria-label="Θέμα ntfy"></div>
    <div class="pre-actions">
      <a class="btn${validTopic(t) ? '' : ' disabled'}" id="ntfy-open" href="${validTopic(t) ? `https://ntfy.sh/${encodeURIComponent(t)}` : '#'}" target="_blank" rel="noopener">Άνοιγμα στο ntfy</a>
      <button type="button" class="btn" id="ntfy-test" ${validTopic(t) ? '' : 'disabled'}>Δοκιμή</button>
    </div>
    <p class="muted small" id="ntfy-msg" aria-live="polite"></p>
    <p class="muted small">Έρχεται ένα μήνυμα όταν: εμφανιστεί νέο STRONG ή FULL, ανέβει η καλύτερη απόδοση Χ σε σήμα κατά 5% ή περισσότερο, ή χαθεί ένα σήμα. Μετράνε τα προεπιλεγμένα όρια και όλα τα πρωταθλήματα. Ώρες ησυχίας 23:00–08:00. Ο έλεγχος γίνεται σε κάθε αυτόματη ενημέρωση (κάθε πρωί, απόγευμα καθημερινών, και ανά 2 ώρες το Σαββατοκύριακο).</p>`;
}
document.addEventListener('input', (e) => {
  if (e.target.id !== 'ntfy-topic') return;
  state.ntfyTopic = e.target.value.trim(); store.set('ds.ntfyTopic', state.ntfyTopic);
  const ok = validTopic(state.ntfyTopic), a = $('#ntfy-open');
  a.classList.toggle('disabled', !ok); a.href = ok ? `https://ntfy.sh/${encodeURIComponent(state.ntfyTopic)}` : '#';
  $('#ntfy-test').disabled = !ok;
  $('#ntfy-msg').textContent = !state.ntfyTopic || ok ? '' : 'Το θέμα έχει 6–64 χαρακτήρες: γράμματα, αριθμούς, - ή _.';
});
document.addEventListener('click', async (e) => {
  if (e.target.id === 'ntfy-open' && e.target.classList.contains('disabled')) { e.preventDefault(); return; }
  if (e.target.id !== 'ntfy-test') return;
  const b = e.target, msg = $('#ntfy-msg');
  b.disabled = true; msg.textContent = 'Αποστολή…';
  try {
    const r = await fetch('https://ntfy.sh/', { method: 'POST', body: JSON.stringify({ topic: state.ntfyTopic, title: 'Draw Signals: δοκιμή', message: 'Αν το βλέπεις, οι ειδοποιήσεις φτάνουν στο κινητό σου.', tags: ['soccer'] }) });
    msg.textContent = r.ok ? 'Στάλθηκε. Αν δεν ήρθε σε λίγα δευτερόλεπτα, έλεγξε ότι έκανες Subscribe στο ίδιο θέμα.' : `Δεν στάλθηκε (HTTP ${r.status}).`;
  } catch { msg.textContent = 'Δεν στάλθηκε. Έλεγξε τη σύνδεση και ξαναδοκίμασε.'; }
  finally { b.disabled = false; }
});
document.addEventListener('change', (e) => {
  const n = e.target.dataset?.book; if (!n) return;
  state.myBooks = e.target.checked ? [...new Set([...state.myBooks, n])] : state.myBooks.filter((x) => x !== n);
  store.set('ds.myBooks', state.myBooks); render();
});
function applyTheme() {
  if (state.theme === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', state.theme);
}

// ---------- Κατανομή πονταρίσματος σε πολλά Χ ----------
const saveStake = () => store.set('ds.stake', state.stake);
const eur = (x) => `${(Math.round(x * 100) / 100).toFixed(2).replace('.', ',')}€`;
const eurS = (x) => `${x > 0.004 ? '+' : x < -0.004 ? '−' : ''}${eur(Math.abs(x))}`;
const pct0 = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);
/** Αγώνες που μπορούν να μπουν: δεν έχουν ξεκινήσει και έχουν απόδοση Χ. */
function stakeCandidates() {
  const now = Date.now();
  return (state.pickable || []).filter((m) => m.signal && !(Date.parse(m.kickoff) < now) && (stakeOdds(m) > 1));
}
/** Η απόδοσή σου (ίδια με το «Η απόδοσή μου στο Χ» της κάρτας), αλλιώς η μέση της αγοράς. */
function stakeOdds(m) { const o = parseNum(state.myOdds[m.key]); return o > 1 ? o : m.odds; }
/** Κατάταξη των σημάτων (FULL/STRONG που δεν ξεκίνησαν), με το ίδιο σκορ που χρησιμοποιεί η «Κατανομή». */
function signalRanking() {
  const now = Date.now();
  const pool = (state.pickable || []).filter((m) => (m.signal === 'FULL' || m.signal === 'STRONG') && !(Date.parse(m.kickoff) < now));
  return new Map(rankMatches(pool.map((m) => ({ ...m, odds: stakeOdds(m) })), state.criteria?.leagues?.ALL?.crit).map((m) => [m.key, m]));
}
function stakeModel() {
  const cands = stakeCandidates();
  const byKey = new Map(cands.map((m) => [m.key, m]));
  let keys = (state.stake.picks || []).filter((k) => byKey.has(k));
  const pool = cands.filter((m) => m.signal === 'FULL' || m.signal === 'STRONG' || (state.stake.near && m.near));
  const ranked = rankMatches(pool.map((m) => ({ ...m, odds: stakeOdds(m) })), state.criteria?.leagues?.ALL?.crit);
  const rankOf = new Map(ranked.map((m) => [m.key, m]));
  const n = state.stake.n || 5;
  if (!state.stake.picks || (!keys.length && state.stake.picks.length)) keys = ranked.slice(0, n).map((m) => m.key);
  const sel = keys.map((k) => byKey.get(k)).sort((a, b) => (rankOf.get(a.key)?.rank ?? 999) - (rankOf.get(b.key)?.rank ?? 999));
  const compare = compareN(ranked.map((m) => ({ odds: m.odds, p: m.pMkt ?? m.pX })), state.stake.budget, state.stake.method);
  const topKeys = (k) => ranked.slice(0, k).map((m) => m.key).sort().join('|');
  const activeN = [...sel.map((x) => x.key)].sort().join('|') === topKeys(sel.length) && !Object.keys(state.stake.locks).length ? sel.length : null;
  const picks = sel.map((m) => ({ odds: stakeOdds(m), p: m.pMkt ?? m.pX, locked: state.stake.locks[m.key] != null, stake: state.stake.locks[m.key] }));
  const stakes = allocate(picks, state.stake.budget, state.stake.method);
  return { cands, sel, picks, stakes, ranked, rankOf, compare, activeN, sum: sel.length ? stakeSummary(picks, stakes) : null };
}
const WHY_LABEL = { px: 'Χ αγοράς', close: 'Διαφορά 1–2', under: 'Under 2.5', team: 'Χ ομάδων', since: 'Χ που αργεί' };
function whyHtml(r) {
  if (!r?.prio?.parts?.length && !r?.prio?.adj?.length) return r?.prio?.score != null ? `<div class="why-rank muted small">Σειρά με βάση την πιθανότητα Χ της αγοράς.</div>` : '';
  return `<div class="why-rank small"><span class="muted">Σε τέτοια ματς ήρθε Χ</span> <b>${pct0(r.prio.score)}</b><div class="why-chips">${r.prio.parts.map((p) => `<span class="cchip">${WHY_LABEL[p.key] || p.key} ${p.key === 'since' ? fmtNum(p.value, 1) : pct0(p.value)} → ${pct0(p.rate)}</span>`).join('')}${(r.prio.adj || []).map(() => '<span class="cchip lv-fail">Μόνο η μία παίζει για κάτι −5</span>').join('')}</div></div>`;
}
function stakeCompareHtml(model) {
  const { compare, activeN } = model;
  if (!compare.length) return '';
  const best = compare.reduce((a, c) => (c.pProfit != null && (a == null || c.pProfit > a.pProfit + 1e-9) ? c : a), null);
  const rows = compare.map((c) => `<tr class="${c.n === activeN ? 'be' : ''}" data-stake-n="${c.n}">
    <td><b>${c.n}</b>${best && c.n === best.n ? ' ★' : ''}</td>
    <td class="num">${c.breakEven ? `${c.breakEven} Χ` : '—'}</td>
    <td class="num ${c.net1 > 0 ? 'lv-pass' : 'lv-fail'}">${c.net1 == null ? '—' : eurS(c.net1)}</td>
    <td class="num ${c.net2 == null ? '' : c.net2 > 0 ? 'lv-pass' : 'lv-fail'}">${c.net2 == null ? '—' : eurS(c.net2)}</td>
    <td class="num"><b>${pct0(c.pProfit)}</b></td></tr>`).join('');
  return `<table class="jtable stake-table stake-cmp"><thead><tr><th>Ματς</th><th class="num">Αρκούν</th><th class="num">1 Χ</th><th class="num">2 Χ</th><th class="num">Κέρδος</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="muted small">Πάντα οι πρώτοι της σειράς, με ${eur(state.stake.budget)} και «${state.stake.method === 'equal' ? 'Ίσα' : 'Ίδια επιστροφή'}». Πάτα μια γραμμή για να τη διαλέξεις. ★ = κερδίζεις πιο συχνά, όχι όμως το μεγαλύτερο ποσό. «Αρκούν» = πόσα Χ φέρνουν κέρδος, «1 Χ» και «2 Χ» = καθαρό αν έρθουν τόσα, «Κέρδος» = πιθανότητα κέρδους.</p>`;
}
function stakeResultsHtml(model) {
  const { sel, sum, stakes } = model;
  if (!sel.length) return '';
  const B = sum.total, budget = state.stake.budget;
  const be = sum.breakEven, row = (k) => sum.rows[k];
  const over = B > budget + 0.004 ? `<p class="stake-alert warn small">Τα κλειδωμένα ποσά ξεπερνούν το ποσό: παίζεις ${eur(B)} αντί για ${eur(budget)}.</p>` : '';
  let head;
  if (be === 1) head = `<p class="stake-alert ok">✓ Ακόμα και <b>1 Χ</b> φέρνει κέρδος.</p>`;
  else if (be === 2) head = `<p class="stake-alert ok">✓ <b>2 Χ αρκούν</b>: επιστροφή ${row(2).min === row(2).max ? eur(row(2).min) : `${eur(row(2).min)}–${eur(row(2).max)}`} (<b>${eurS(row(2).netMin)}</b>${row(2).netMax !== row(2).netMin ? ` ως ${eurS(row(2).netMax)}` : ''}).</p>`;
  else {
    const r2 = sel.length >= 2 ? row(2) : null;
    const lowOdds = state.stake.method === 'return' && sum.harmonic < sum.harmonicNeeded;
    head = `<div class="stake-alert bad"><b>⚠ ${r2 ? `Με 2 Χ δεν βγαίνεις: επιστροφή ${eur(r2.min)}${r2.max !== r2.min ? `–${eur(r2.max)}` : ''} από ${eur(B)} που παίζεις.` : 'Με ένα ματς χρειάζεται να έρθει το Χ.'}</b>
      ${be ? `<br>Χρειάζονται <b>${be} Χ</b> για σίγουρο κέρδος${sum.breakEvenBest && sum.breakEvenBest < be ? ` (ή ${sum.breakEvenBest}, αν έρθουν τα «σωστά»)` : ''}.` : '<br>Ούτε όλα μαζί δεν φέρνουν κέρδος.'}
      ${lowOdds ? `<br><span class="small">Για να αρκούν 2 Χ σε ${sel.length} ματς, οι αποδόσεις πρέπει να είναι κατά μέσο όρο τουλάχιστον <b>${fmtNum(sum.harmonicNeeded)}</b> (τώρα ${fmtNum(sum.harmonic)}). Βγάλε ένα ματς με χαμηλή απόδοση ή βάλε λιγότερα.</span>` : ''}</div>`;
  }
  const pBe = be ? sum.pAtLeast(be) : null;
  const probs = sum.rows[0].p == null ? '<p class="muted small">Λείπει η πιθανότητα της αγοράς για κάποιο ματς, οπότε δεν βγαίνουν πιθανότητες.</p>' : `
    <div class="kpis stake-kpis">
      ${kpi('Πιθανότητα κέρδους', pct0(sum.pProfit), '')}
      ${be ? kpi(`Να έρθουν ≥ ${be} Χ`, pct0(pBe)) : ''}
      ${kpi('Μέσα Χ που έρχονται', fmtNum(model.picks.reduce((a, p) => a + p.p, 0), 1))}
      ${kpi('Αναμενόμενο', eurS(sum.expected), sum.expected >= 0 ? 'lv-pass' : 'lv-fail')}
    </div>
    <p class="muted small">Πιθανότητες της αγοράς (χωρίς γκανιότα), κάθε ματς ανεξάρτητα. Το «αναμενόμενο» είναι ο μέσος όρος σε πολλά Σαββατοκύριακα: αρνητικό σημαίνει ότι οι αποδόσεις κρατάνε το περιθώριο της εταιρείας.</p>`;
  const rng = (a, b) => (Math.abs(a - b) < 0.01 ? eur(a) : `${eur(a)}–<wbr>${eur(b)}`);
  const rngS = (a, b) => (Math.abs(a - b) < 0.01 ? eurS(a) : `${eurS(a)} ως<wbr> ${eurS(b)}`);
  const table = `<table class="jtable stake-table"><thead><tr><th>Έρχονται</th><th class="num">Επιστροφή</th><th class="num">Καθαρό</th><th class="num">Πιθαν.</th></tr></thead><tbody>
    ${sum.rows.map((r) => `<tr class="${r.k === be ? 'be' : ''}"><td>${r.k} Χ</td><td class="num">${rng(r.min, r.max)}</td><td class="num ${r.netMin > 0 ? 'lv-pass' : r.netMax < 0 ? 'lv-fail' : 'lv-partial'}">${rngS(r.netMin, r.netMax)}</td><td class="num">${r.p == null ? '—' : pct0(r.p)}</td></tr>`).join('')}
  </tbody></table>
  <p class="muted small">Όπου βλέπεις εύρος, το ποσό εξαρτάται από το ποια ματς φέρνουν το Χ.</p>`;
  const n = stakes.filter((x) => x > 0).length;
  return `${over}${head}${probs}${table}
    <button type="button" class="btn primary wide" id="btn-stake-journal" ${n ? '' : 'disabled'}>➜ Στο Ημερολόγιο: ${n} στοιχήματα, ${eur(B)}</button>
    <p class="muted small">Μπαίνουν ως Χ με την απόδοση και το ποσό του πίνακα. Αν ένα ματς υπάρχει ήδη στο ημερολόγιο, ενημερώνεται αντί να διπλογραφτεί.</p>
    ${varianceHtml(model)}`;
}
/** Σερί χασούρας: τι να περιμένεις σε πολλά Σαββατοκύριακα με το ίδιο σχέδιο. */
function varianceHtml(model) {
  const dist = weekendDist(model.picks, model.stakes);
  if (!dist) return '';
  const W = state.stake.weeks || 20;
  const q = lossProb(dist), ls = longestStreak(q, W), sim = simulate(dist, W);
  const inTen = Math.round(q * 10);
  const wSeg = [10, 20, 40].map((k) => `<button type="button" role="radio" data-var-w="${k}" aria-checked="${W === k}" class="${W === k ? 'on' : ''}">${k} Σ/Κ</button>`).join('');
  const maxL = Math.min(W, Math.max(8, ls.quantile(0.995)));
  const pmax = Math.max(...ls.p.slice(0, maxL + 1));
  const bars = ls.p.slice(0, maxL + 1).map((p, L) => `<div class="vbar ${L === ls.median ? 'med' : ''}" title="${L}: ${pct0(p)}"><i style="height:${Math.max(2, (p / pmax) * 100).toFixed(0)}%"></i><span>${L}${L === maxL && maxL < W ? '+' : ''}</span></div>`).join('');
  const five = ls.atLeast(5);
  return `<details class="jgroup variance" id="variance" ${state.stake.varOpen ? 'open' : ''}><summary><h3>Σερί χασούρας: τι είναι φυσιολογικό</h3></summary>
    <p class="small">Με αυτό το σχέδιο χάνεις περίπου <b>${inTen} στα 10</b> Σαββατοκύριακα (${pct0(q)}).</p>
    <div class="seg seg-full" role="radiogroup" aria-label="Πόσα Σαββατοκύριακα">${wSeg}</div>
    <div class="kpis stake-kpis">
      ${kpi('Μεγαλύτερο σερί χαμένων, συνήθως', `${ls.median} στη σειρά`)}
      ${kpi('Σε 9 στα 10 σενάρια, έως', `${ls.q90} στη σειρά`)}
      ${kpi('5+ χαμένα στη σειρά', pct0(five))}
      ${kpi('Να είσαι μείον στο τέλος', pct0(sim.pBehind))}
    </div>
    <p class="muted small vbars-cap">Μεγαλύτερο σερί χαμένων Σαββατοκύριακων σε ${W} Σ/Κ (πόσο συχνά βγαίνει το καθένα):</p>
    <div class="vbars" role="img" aria-label="Συνηθέστερο μεγαλύτερο σερί: ${ls.median}">${bars}</div>
    <table class="jtable stake-table"><thead><tr><th>Μετά από ${W} Σ/Κ</th><th class="num">Καθαρό</th></tr></thead><tbody>
      <tr><td>Κακό σενάριο (1 στα 10)</td><td class="num ${sim.final.p10 >= 0 ? 'lv-pass' : 'lv-fail'}">${eurS(sim.final.p10)}</td></tr>
      <tr><td>Μέτριο σενάριο</td><td class="num ${sim.final.p50 >= 0 ? 'lv-pass' : 'lv-fail'}">${eurS(sim.final.p50)}</td></tr>
      <tr><td>Καλό σενάριο (1 στα 10)</td><td class="num ${sim.final.p90 >= 0 ? 'lv-pass' : 'lv-fail'}">${eurS(sim.final.p90)}</td></tr>
      <tr><td>Βουτιά από το καλύτερο σημείο, συνήθως</td><td class="num lv-fail">${eurS(-sim.drawdown.p50)}</td></tr>
      <tr><td>Βουτιά, σε 1 στα 10 σενάρια</td><td class="num lv-fail">${eurS(-sim.drawdown.p90)}</td></tr>
    </tbody></table>
    <p class="stake-alert warn small">Αν σου έρθουν ${Math.max(3, ls.median)} χαμένα Σαββατοκύριακα στη σειρά, είναι μέσα στα φυσιολογικά: δεν σημαίνει ότι κάτι χάλασε. <b>Μην ανεβάζεις ποσά για να τα «πάρεις πίσω».</b></p>
    <p class="muted small">Ίδιο σχέδιο (ματς, αποδόσεις, ποσά) κάθε Σαββατοκύριακο, με τις πιθανότητες της αγοράς και κάθε ματς ανεξάρτητα. Το σερί είναι ακριβής υπολογισμός, τα σενάρια βγαίνουν από 4.000 προσομοιώσεις.</p>
  </details>`;
}
function renderStake() {
  const box = $('#view-stake'); if (!box) return;
  const model = stakeModel();
  state.stakeModel = model;
  const { cands, sel, stakes, rankOf, ranked } = model;
  const m = state.stake.method;
  const nSeg = [1, 2, 3, 4, 5].map((k) => `<button type="button" role="radio" data-stake-n="${k}" aria-checked="${model.activeN === k}" class="${model.activeN === k ? 'on' : ''}" ${k > ranked.length ? 'disabled' : ''}>${k}</button>`).join('');
  const rankBox = `<div class="rank-box">
      <h3>Πόσα ματς να παίξω;</h3>
      <p class="muted small">Τα σήματα μπαίνουν σε σειρά προτεραιότητας: πρώτα όσα μοιάζουν με αγώνες όπου το Χ ήρθε πιο συχνά στα τελευταία 5+ χρόνια (πιθανότητα Χ αγοράς, ισορροπία 1–2, Under 2.5, λίγο και το Χ των ομάδων). Σε ισοβαθμία, πρώτα η μεγαλύτερη απόδοση.</p>
      <div class="seg seg-full stake-n" role="radiogroup" aria-label="Πόσα ματς">${nSeg}</div>
      <label class="toggle small"><input type="checkbox" id="stake-near" ${state.stake.near ? 'checked' : ''}> Μαζί και τα «παρά λίγο»</label>
      <div id="stake-compare">${stakeCompareHtml(model)}</div>
      <p class="stake-alert warn small">Η σειρά ανεβάζει λίγο το πόσο συχνά έρχεται Χ, δεν εγγυάται κέρδος. Οι αποδόσεις ήδη «ξέρουν» τα περισσότερα από αυτά, γι' αυτό το αναμενόμενο μένει λίγο αρνητικό.</p>
    </div>`;
  const inJ = (k) => state.bets.some((b) => b.key === k && b.pick === 'X');
  const kg = kellyModel(), kel = kellyFor(sel.map(stakeOdds), kg);
  const kellyLine = (amt) => `<div class="small kelly-line">${kg.unlocked ? (Number(state.kelly.bankroll) > 0 ? `Kelly προτείνει <b>${eur(amt)}</b>` : '<span class="muted">Kelly: γράψε το ταμείο σου στο Ημερολόγιο</span>') : '<span class="muted">Kelly: 🔒 0€ (δεν έχει αποδειχθεί πλεονέκτημα)</span>'}</div>`;
  const rows = sel.map((x, i) => {
    const locked = state.stake.locks[x.key] != null;
    return `<li class="stake-row" data-key="${esc(x.key)}">
      <div class="stake-top">
        <div class="stake-name">${rankOf.get(x.key) ? `<span class="rank-no">#${rankOf.get(x.key).rank}</span> ` : ''}<span class="badge ${x.signal}">${SIGNAL_LABEL[x.signal]}</span> <b>${esc(x.home)} – ${esc(x.away)}</b>
          <div class="muted small">${esc(x.flag || '')} ${esc(x.leagueName || '')} · ${esc(fmtKick(x.kickoff, x.hasTime))}${x.pMkt ? ` · P(Χ) αγοράς ${pct0(x.pMkt)}` : ''}${inJ(x.key) ? ' · <span class="lv-pass">✓ στο ημερολόγιο</span>' : ''}</div>${whyHtml(rankOf.get(x.key))}</div>
        <button type="button" class="btn icon mini-x" data-stake-remove="${esc(x.key)}" aria-label="Αφαίρεση ${esc(x.home)} – ${esc(x.away)}">✕</button>
      </div>
      <div class="stake-fields">
        <label>Απόδοση Χ<input type="text" inputmode="decimal" data-stake-odds="${esc(x.key)}" value="${esc(state.myOdds[x.key] ?? '')}" placeholder="${esc(fmtNum(x.odds))}"></label>
        <label>Ποσό €${locked ? ` <button type="button" class="unlock" data-stake-unlock="${esc(x.key)}" aria-label="Ξεκλείδωμα">🔒 αυτόματο</button>` : ''}<input type="text" inputmode="decimal" class="${locked ? 'locked' : ''}" data-stake-amt="${esc(x.key)}" value="${stakes[i].toFixed(2)}"></label>
        <div class="stake-ret"><span class="muted small">Αν έρθει</span><b data-stake-ret="${esc(x.key)}">${eur(stakes[i] * stakeOdds(x))}</b></div>
      </div>${kellyLine(kel[i])}</li>`;
  }).join('');
  const rk = (c) => rankOf.get(c.key)?.rank ?? 999;
  const others = cands.filter((c) => !sel.includes(c)).sort((a, b) => rk(a) - rk(b) || SIGNAL_ORDER[a.signal] - SIGNAL_ORDER[b.signal] || (b.pMkt ?? 0) - (a.pMkt ?? 0));
  const addList = others.length ? `<details class="jgroup stake-add" ${sel.length ? '' : 'open'}><summary><h3>＋ Πρόσθεσε αγώνα (${others.length})</h3></summary>
    <ul class="stake-add-list">${others.map((c) => `<li><button type="button" class="btn ghost wide" data-stake-add="${esc(c.key)}">${rankOf.get(c.key) ? `<span class="rank-no">#${rankOf.get(c.key).rank}</span>` : ''}<span class="badge ${c.signal}">${SIGNAL_LABEL[c.signal]}</span> <span class="teams">${esc(c.home)} – ${esc(c.away)}</span><span class="muted small">@ ${esc(fmtNum(stakeOdds(c)))}${c.pMkt ? ` · ${pct0(c.pMkt)}` : ''}</span></button></li>`).join('')}</ul></details>` : '';
  box.innerHTML = `<section class="summary mine">
    <h2>Κατανομή πονταρίσματος</h2>
    <p class="muted small">Μοιράζει ένα ποσό σε πολλά Χ. Με «Ίδια επιστροφή» όποιο Χ κι αν έρθει επιστρέφει περίπου το ίδιο ποσό, οπότε ξέρεις από πριν πόσα Χ χρειάζεσαι για κέρδος.</p>
    <div class="stake-controls">
      <label class="stake-budget">Ποσό <input type="text" inputmode="decimal" id="stake-budget" value="${esc(String(state.stake.budget).replace('.', ','))}"> €</label>
      <div class="seg" role="radiogroup" aria-label="Τρόπος">
        <button type="button" role="radio" data-stake-method="return" aria-checked="${m === 'return'}" class="${m === 'return' ? 'on' : ''}">Ίδια επιστροφή</button>
        <button type="button" role="radio" data-stake-method="equal" aria-checked="${m === 'equal'}" class="${m === 'equal' ? 'on' : ''}">Ίσα</button>
      </div>
    </div>
    <p id="stake-err" class="err small" role="alert"></p>
    ${rankBox}
    ${sel.length ? '' : `<div class="empty">${cands.length ? 'Δεν έχεις διαλέξει αγώνα. Πρόσθεσε από τη λίστα από κάτω.' : 'Δεν υπάρχουν αγώνες με απόδοση Χ που να μην έχουν ξεκινήσει σε αυτή την περίοδο.'}</div>`}
    <ul class="stake-list">${rows}</ul>
    ${addList}
    ${sel.length ? `<p class="muted small">Γράψε την απόδοση της εταιρείας σου αν διαφέρει (κενό = μέση αγοράς). Αν αλλάξεις ένα ποσό με το χέρι, κλειδώνει 🔒 και τα υπόλοιπα μοιράζουν ό,τι μένει.</p>` : ''}
    <div id="stake-results">${stakeResultsHtml(model)}</div>
    <button type="button" class="btn ghost" id="btn-stake-reset">↺ Πίσω στους πρώτους της σειράς, χωρίς κλειδώματα</button>
  </section>`;
}
/** Ενημέρωση μόνο των αποτελεσμάτων και των ποσών, χωρίς να χάνεται το πεδίο που γράφεις. */
function refreshStakeOutputs() {
  const model = stakeModel(); state.stakeModel = model;
  model.sel.forEach((x, i) => {
    const amt = document.querySelector(`[data-stake-amt="${CSS.escape(x.key)}"]`);
    if (amt && amt !== document.activeElement) amt.value = model.stakes[i].toFixed(2);
    const r = document.querySelector(`[data-stake-ret="${CSS.escape(x.key)}"]`);
    if (r) r.textContent = eur(model.stakes[i] * stakeOdds(x));
  });
  $('#stake-results').innerHTML = stakeResultsHtml(model);
  $('#stake-compare').innerHTML = stakeCompareHtml(model);
}
const stakeKeys = () => state.stakeModel?.sel.map((x) => x.key) ?? [];
document.addEventListener('click', (e) => {
  const ss = e.target.closest('[data-sigsort]');
  if (ss) { state.sigSort = ss.dataset.sigsort; store.set('ds.sigSort', state.sigSort); render(); return; }
  const go = e.target.closest('[data-goto]');
  if (go) {
    state.view = go.dataset.goto; store.set('ds.view', state.view);
    if (go.dataset.goto === 'stake') state.stake.varOpen = true;
    render();
    const v = go.dataset.goto === 'stake' && $('#variance');
    if (v) v.scrollIntoView({ block: 'start' }); else window.scrollTo(0, 0);
    return;
  }
  const pn = e.target.closest('[data-paper-n]');
  if (pn) { state.paperN = +pn.dataset.paperN; store.set('ds.paperN', state.paperN); renderHistory(); return; }
  if (!e.target.closest('#view-stake')) return;
  const vw = e.target.closest('[data-var-w]');
  if (vw) { state.stake.weeks = +vw.dataset.varW; state.stake.varOpen = true; saveStake(); refreshStakeOutputs(); return; }
  const nb = e.target.closest('[data-stake-n]');
  if (nb && !nb.disabled) { state.stake.n = +nb.dataset.stakeN; state.stake.picks = null; state.stake.locks = {}; saveStake(); renderStake(); return; }
  const meth = e.target.closest('[data-stake-method]');
  if (meth) { state.stake.method = meth.dataset.stakeMethod; saveStake(); renderStake(); return; }
  const rm = e.target.closest('[data-stake-remove]');
  if (rm) { const k = rm.dataset.stakeRemove; state.stake.picks = stakeKeys().filter((x) => x !== k); delete state.stake.locks[k]; saveStake(); renderStake(); return; }
  const add = e.target.closest('[data-stake-add]');
  if (add) { state.stake.picks = [...stakeKeys(), add.dataset.stakeAdd]; saveStake(); renderStake(); return; }
  const un = e.target.closest('[data-stake-unlock]');
  if (un) { e.preventDefault(); delete state.stake.locks[un.dataset.stakeUnlock]; saveStake(); renderStake(); return; }
  if (e.target.closest('#btn-stake-reset')) { state.stake.picks = null; state.stake.locks = {}; saveStake(); renderStake(); return; }
  if (e.target.closest('#btn-stake-journal')) {
    const { sel, stakes } = state.stakeModel || {}; if (!sel?.length) return;
    const before = state.bets.map((b) => ({ ...b }));
    let added = 0, updated = 0;
    sel.forEach((m, i) => {
      if (!(stakes[i] > 0)) return;
      const old = state.bets.find((b) => b.key === m.key && b.pick === 'X');
      const now = new Date().toISOString();
      const base = { key: m.key, league: m.league, leagueName: m.leagueName, flag: m.flag, home: m.home, away: m.away, kickoff: m.kickoff, hasTime: m.hasTime !== false, pick: 'X', odds: Math.round(stakeOdds(m) * 100) / 100, stake: stakes[i] };
      if (old) { Object.assign(old, base, { updatedAt: now }); updated++; }
      else { state.bets.push({ ...base, id: newId(), status: null, pX: m.pX > 0 ? m.pX : null, ...(m.crit ? { crit: m.crit } : {}), note: null, addedAt: now, updatedAt: now }); added++; }
    });
    saveBets(); render();
    toast(`Ημερολόγιο: ${added} νέα${updated ? `, ${updated} ενημερώθηκαν` : ''}`, () => { state.bets = before; saveBets(); render(); });
  }
});
document.addEventListener('toggle', (e) => {
  if (e.target.id === 'variance') { state.stake.varOpen = e.target.open; saveStake(); }
}, true);
document.addEventListener('input', (e) => {
  const t = e.target; if (!t.closest?.('#view-stake')) return;
  if (t.id === 'stake-budget') {
    const v = parseNum(t.value);
    if (!(v > 0)) { $('#stake-err').textContent = 'Γράψε ποσό πάνω από 0'; return; }
    $('#stake-err').textContent = '';
    state.stake.budget = Math.round(v * 100) / 100; saveStake(); refreshStakeOutputs(); return;
  }
  if (t.dataset.stakeOdds) {
    const k = t.dataset.stakeOdds;
    if (t.value.trim()) state.myOdds[k] = t.value; else delete state.myOdds[k];
    store.set('ds.myOdds', state.myOdds); refreshStakeOutputs(); return;
  }
  if (t.dataset.stakeAmt) {
    const v = parseNum(t.value); if (!(v >= 0)) return;
    state.stake.locks[t.dataset.stakeAmt] = Math.round(v * 100) / 100; t.classList.add('locked'); saveStake(); refreshStakeOutputs();
  }
});
// Όταν φεύγεις από ένα πεδίο, ξαναχτίζεται η λίστα (κλειδαριές, κενά πεδία)
document.addEventListener('change', (e) => { if (e.target.id === 'stake-near') { state.stake.near = e.target.checked; state.stake.picks = null; saveStake(); renderStake(); } });
document.addEventListener('change', (e) => { if (e.target.closest?.('#view-stake') && (e.target.dataset.stakeAmt || e.target.dataset.stakeOdds || e.target.id === 'stake-budget')) render(); });

// ---------- Events ----------
$('#btn-refresh').addEventListener('click', () => loadData({ manual: true }));
document.querySelector('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-view]'); if (!b) return;
  state.view = b.dataset.view; store.set('ds.view', state.view); render(); window.scrollTo(0, 0);
});
$('#btn-settings').addEventListener('click', () => { renderSettings(); $('#settings').showModal(); });
$('#league-chips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-league]'); if (!b) return;
  state.league = b.dataset.league; store.set('ds.league', state.league); render();
});
document.querySelector('.seg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-range]'); if (!b) return;
  state.range = b.dataset.range; store.set('ds.range', state.range); render();
});
$('#only-signals').addEventListener('change', (e) => { state.onlySignals = e.target.checked; store.set('ds.onlySignals', state.onlySignals); render(); });
$('#settings-fields').addEventListener('change', (e) => {
  const k = e.target.dataset.key; if (!k) return;
  const v = parseFloat(e.target.value);
  if (!isFinite(v)) { e.target.value = state.settings[k]; return; }
  state.settings[k] = v; store.set('ds.settings', state.settings); render();
});
document.addEventListener('input', (e) => {
  const k = e.target.dataset?.myodds; if (!k) return;
  state.myOdds[k] = e.target.value; store.set('ds.myOdds', state.myOdds);
  e.target.closest('.myodds').querySelector('.verdict').innerHTML = oddsVerdict(parseFloat(e.target.dataset.p), e.target.value);
});
$('#league-picks').addEventListener('change', (e) => {
  const c = e.target.dataset.pick; if (!c) return;
  state.hidden = e.target.checked ? state.hidden.filter((x) => x !== c) : [...new Set([...state.hidden, c])];
  store.set('ds.hiddenLeagues', state.hidden); render();
});
document.querySelector('.theme-pick').addEventListener('change', (e) => { state.theme = e.target.value; store.set('ds.theme', state.theme); applyTheme(); });
// Επαναφορά σε δύο βήματα, ώστε να μη χαθούν οι ρυθμίσεις από τυχαίο πάτημα
let resetArmed = null;
$('#btn-reset').addEventListener('click', (e) => {
  const b = e.currentTarget;
  if (!resetArmed) {
    b.textContent = 'Πάτα ξανά για επιβεβαίωση'; b.classList.add('danger');
    resetArmed = setTimeout(() => { resetArmed = null; b.textContent = 'Επαναφορά προεπιλογών'; b.classList.remove('danger'); }, 3000);
    return;
  }
  clearTimeout(resetArmed); resetArmed = null;
  state.settings = { ...DEFAULT_SETTINGS, bank: state.settings.bank, kelly: state.settings.kelly, maxStakePct: state.settings.maxStakePct }; store.set('ds.settings', state.settings);
  b.textContent = 'Επαναφορά προεπιλογών'; b.classList.remove('danger');
  renderSettings(); render();
});
// Άνοιγμα κάρτας όταν πατάς σήμα στη σύνοψη
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#m-"]'); if (!a) return;
  const el = document.getElementById(a.getAttribute('href').slice(1)); if (el) el.open = true;
});
// Αυτόματη ανανέωση όταν ανοίγεις ξανά το app
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - state.lastFetch > AUTO_REFRESH_MIN * 60000) loadData();
});

applyTheme();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
loadData();

// ----- Kelly: ταμείο, μέρος του Kelly, «Βάλε το» στη φόρμα -----
document.addEventListener('click', (e) => {
  const fr = e.target.closest('[data-kelly-frac]');
  if (fr) { state.kelly.fraction = +fr.dataset.kellyFrac; saveKelly(); render(); return; }
  if (e.target.id === 'bet-kelly-use') {
    const amt = kellyFor([parseNum($('#bet-odds').value)])[0];
    if (amt > 0) { $('#bet-stake').value = amt.toFixed(2); updateBetPreview(); }
  }
});
document.addEventListener('change', (e) => {
  if (e.target.id !== 'kelly-bank') return;
  const raw = String(e.target.value).trim(), v = parseNum(raw);
  state.kelly.bankroll = raw === '' ? null : v > 0 ? Math.round(v * 100) / 100 : state.kelly.bankroll;
  saveKelly(); render();
});

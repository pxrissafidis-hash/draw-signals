import { DEFAULT_SETTINGS, evaluateMatch, formatProfile, fmtPct, fmtNum, fmtSigned, SIGNAL_LABEL, CRIT_LABEL, historyStats, entryProfit, matchKey, resultIsDraw, leagueSettings, valueForOdds, MODEL_KEYS } from './logic.js';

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

const state = {
  data: null,
  history: null,
  bets: store.get('ds.bets', []),
  manual: store.get('ds.manual', {}),
  hidden: store.get('ds.hiddenLeagues', []),
  myOdds: store.get('ds.myOdds', {}),
  view: store.get('ds.view', 'matches'),
  lastFetch: 0,
  offline: false,
  settings: { ...DEFAULT_SETTINGS, ...store.get('ds.settings', {}) },
  league: store.get('ds.league', 'ALL'),
  range: store.get('ds.range', 'weekend'),
  onlySignals: store.get('ds.onlySignals', false),
  theme: store.get('ds.theme', 'auto'),
};

// Μεταφορά παλιών «Ήρθε Χ / Δεν ήρθε» στις δηλώσεις σκορ
for (const b of state.bets) {
  if (b.manual && !state.manual[b.key]) state.manual[b.key] = { draw: b.manual === 'won' };
  delete b.manual;
}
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
    state.lastFetch = Date.now();
  } catch (e) {
    state.offline = true;
    if (!state.data) {
      try { const c = await caches.match('data.json'); if (c) state.data = await c.json(); } catch {}
      try { const c = await caches.match('history.json'); if (c) state.history = await c.json(); } catch {}
    }
  } finally {
    btn.disabled = false; btn.textContent = manual ? '✓ Ενημερώθηκε' : '↻ Ανανέωση';
    if (manual) setTimeout(() => (btn.textContent = '↻ Ανανέωση'), 1800);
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
  renderHistory();

  const d = state.data;
  renderStatus(d);
  if (!d || !d.leagues?.length) {
    $('#summary').innerHTML = '<div class="empty">Δεν υπάρχουν ακόμα δεδομένα. Πάτησε «Ανανέωση» όταν έχεις σύνδεση.</div>';
    $('#leagues').innerHTML = ''; $('#finished').innerHTML = '';
    return;
  }
  const now = Date.now();
  const all = [], finished = [];
  for (const L of d.leagues) {
    if (state.hidden.includes(L.code)) continue;
    if (state.league !== 'ALL' && state.league !== L.code) continue;
    const played = new Set(L.results.map((r) => `${r.home}|${r.away}|${dayKey(r.kickoff)}`));
    for (const r of L.results) {
      const k = dayKey(r.kickoff);
      if (k && k >= win.from && k <= win.to) finished.push({ ...r, league: L });
    }
    for (const f of L.fixtures) {
      const k = dayKey(f.kickoff);
      if (!k || k < win.from || k > win.to) continue;
      if (played.has(`${f.home}|${f.away}|${k}`)) continue; // ήδη ολοκληρωμένος
      const prior = L.results.filter((r) => !f.kickoff || !r.kickoff || r.kickoff < f.kickoff);
      const ev = evaluateMatch(f, prior, leagueSettings(state.settings, L.drawBase));
      const relaxed = relaxedBy(ev, f, prior, L);
      all.push({ f, ev, relaxed, league: L, started: f.kickoff && new Date(f.kickoff).getTime() < now, id: `m-${L.code}-${slug(f.home)}-${slug(f.away)}` });
    }
  }
  renderSummary(all);
  renderUpcomingNote(d, all, now);
  renderLeagues(all);
  renderFinished(finished);
}
/** Όταν δεν υπάρχει κανένας επόμενος αγώνας, το λέει καθαρά αντί να μοιάζει ότι κάτι χάλασε. */
function renderUpcomingNote(d, all, now) {
  if (all.some((x) => !x.started)) return;
  const future = d.leagues.filter((L) => !state.hidden.includes(L.code))
    .flatMap((L) => L.fixtures).filter((f) => f.kickoff && new Date(f.kickoff).getTime() > now)
    .sort((a, b) => a.kickoff.localeCompare(b.kickoff));
  const msg = future.length
    ? `Κανένας επόμενος αγώνας σε αυτή την περίοδο. Ο επόμενος είναι ${esc(future[0].home)} – ${esc(future[0].away)}, ${fmtKick(future[0].kickoff, future[0].hasTime)}. Δες «7 ημέρες».`
    : 'Δεν υπάρχουν ακόμη επόμενοι αγώνες. Το πρόγραμμα με αποδόσεις βγαίνει συνήθως Πέμπτη με Παρασκευή, και η εφαρμογή το παίρνει αυτόματα.';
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
  const base = evaluateMatch(f, prior, leagueSettings(DEFAULT_SETTINGS, L.drawBase));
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
    for (const L of d.leagues) {
      if (L.resultsStatus === 'missing') msgs.push(`${L.name}: τα αποτελέσματα σεζόν δεν βρέθηκαν, άρα το προφίλ Χ είναι άγνωστο.`);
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

const nearLine = (x) => `<li><a href="#${x.id}"><span class="badge NEAR">ΠΑΡΑ ΛΙΓΟ · κόπηκε: ${esc(CRIT_LABEL[x.ev.near])}</span><span class="teams">${esc(x.f.home)} – ${esc(x.f.away)}</span><span class="muted small">${esc(x.league.name)} · ${esc(fmtKick(x.f.kickoff, x.f.hasTime))}</span></a></li>`;
function renderSummary(all) {
  const full = all.filter((x) => x.ev.signal === 'FULL');
  const strong = all.filter((x) => x.ev.signal === 'STRONG');
  const near = all.filter((x) => x.ev.signal === 'NONE' && x.ev.near);
  const none = all.length - full.length - strong.length;
  const line = (x) => `<li><a href="#${x.id}"><span class="badge ${x.ev.signal}">${SIGNAL_LABEL[x.ev.signal]}</span>${x.relaxed ? '<span class="badge RELAXED">⚠ χαλαρωμένο όριο</span>' : ''}<span class="teams">${esc(x.f.home)} – ${esc(x.f.away)}</span><span class="muted small">${esc(x.league.name)} · ${esc(fmtKick(x.f.kickoff, x.f.hasTime))}</span></a></li>`;
  const sorted = [...full, ...strong].sort((a, b) => SIGNAL_ORDER[a.ev.signal] - SIGNAL_ORDER[b.ev.signal] || String(a.f.kickoff).localeCompare(String(b.f.kickoff)));
  $('#summary').innerHTML = `
    <h2>Σύνοψη</h2>
    <div class="counts">
      <span class="badge FULL">FULL: ${full.length}</span>
      <span class="badge STRONG">STRONG: ${strong.length}</span>
      <span class="badge NONE">NO SIGNAL: ${none}</span>
      <span class="badge NEAR">ΠΑΡΑ ΛΙΓΟ: ${near.length}</span>
    </div>
    ${sorted.length ? `<ul>${sorted.map(line).join('')}</ul>` : `<p class="muted small">${all.length ? 'Κανένα FULL ή STRONG σήμα σε αυτή την περίοδο.' : 'Δεν υπάρχουν αγώνες με πρόγραμμα σε αυτή την περίοδο.'}</p>`}
    ${near.length ? `<h3 class="sub">Παρά λίγο <span class="muted small">(κόβονται σε ένα μόνο κριτήριο, δεν είναι σήμα)</span></h3><ul>${near.map(nearLine).join('')}</ul>` : ''}
    <p class="muted small">Ενημέρωση δεδομένων: ${esc(fmtStamp(state.data.generatedAt))}</p>`;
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
    const body = items.length ? items.map(card).join('') : `<div class="empty">${state.onlySignals ? 'Κανένα σήμα.' : L.fixtures.length ? 'Κανένας αγώνας σε αυτή την περίοδο.' : 'Το πρόγραμμα και οι αποδόσεις εκκρεμούν. Η πηγή τα ανεβάζει συνήθως Παρασκευή και η εφαρμογή τα παίρνει αυτόματα.'}</div>`;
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

function card(x) {
  const { f, ev } = x, o = f.odds || {}, c = ev.crit;
  const kpi = (label, val, lv) => `<div class="kpi"><b class="lv-${lv}${val === 'εκκρεμεί' ? ' kpi-pend' : ''}">${esc(val)}</b><span>${esc(label)}</span></div>`;
  const list = (cls, title, arr) => (arr.length ? `<h3>${title}</h3><ul class="${cls}">${arr.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '');
  const ph = c.propensity.home, pa = c.propensity.away;
  return `<details class="card" id="${x.id}" data-signal="${ev.signal}">
    <summary>
      <div class="card-top">
        <div><div class="teams">${esc(f.home)} – ${esc(f.away)}</div><div class="when">${esc(fmtKick(f.kickoff, f.hasTime))}${x.started ? ' · ξεκίνησε, αναμένεται αποτέλεσμα' : ''}</div></div>
        <span class="badge ${ev.signal}">${SIGNAL_LABEL[ev.signal]}</span>
      </div>
      ${ev.near ? `<div class="near-note">Παρά λίγο: θα ήταν σήμα, αλλά κόπηκε σε ένα κριτήριο: <b>${esc(CRIT_LABEL[ev.near])}</b></div>` : ''}
      ${x.relaxed ? `<div class="relaxed-note">⚠ Σήμα μόνο χάρη σε χαλαρωμένο όριο. Με τα προεπιλεγμένα όρια θα ήταν <b>${SIGNAL_LABEL[x.relaxed.baseSignal]}</b>.<br>Πατάει σε: ${x.relaxed.reasons.map(esc).join(' · ') || 'συνδυασμό αλλαγμένων ορίων'}</div>` : ''}
      <div class="kpis">
        ${kpi('Δίκαιη Χ', c.ev.fair ? fmtNum(c.ev.fair) : 'εκκρεμεί', c.px.level)}
        ${kpi('Καλύτερη Χ', c.ev.best ? fmtNum(c.ev.best) : 'εκκρεμεί', c.ev.level)}
        ${kpi('Αξία (EV)', c.ev.value == null ? 'εκκρεμεί' : fmtSigned(c.ev.value), c.ev.level)}
        ${kpi('Under 2.5', fmtPct(c.under.value), c.under.level)}
      </div>
      <div class="more">Ανάλυση</div>
    </summary>
    <div class="detail">
      ${myOddsBox(matchKey(x.league.code, f.home, f.away, f.kickoff), c.ev.pEst)}
      ${betButton({ key: matchKey(x.league.code, f.home, f.away, f.kickoff), league: x.league.code, leagueName: x.league.name, flag: x.league.flag, home: f.home, away: f.away, kickoff: f.kickoff, odds: o.d })}
      ${list('ok', 'Τι περνάει', ev.passes)}
      ${list('mid', 'Οριακά (περνάει με ένσταση)', ev.partials)}
      ${list('cut', 'Τι δεν περνάει', ev.cuts)}
      ${list('pend', 'Εκκρεμεί', ev.pending)}
      <h3>Προφίλ Χ</h3>
      ${x.league.drawBase ? `<p class="muted small">Μέσο Χ πρωταθλήματος (5 σεζόν): ${(x.league.drawBase * 100).toFixed(1)}%. «Συχνό Χ» εδώ: 1 ανά ≤ ${leagueSettings(state.settings, x.league.drawBase).nGood} αγώνες, «σπάνιο»: πάνω από 1 ανά ${leagueSettings(state.settings, x.league.drawBase).nBad}.</p>` : ''}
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

// ---------- Τα στοιχήματά μου (μόνο σε αυτή τη συσκευή) ----------
const saveBets = () => store.set('ds.bets', state.bets);
const betOf = (key) => state.bets.find((b) => b.key === key);
function betButton(m) {
  const b = betOf(m.key);
  const data = esc(JSON.stringify(m));
  return b
    ? `<button type="button" class="btn bet on" data-bet="${data}">✓ Το έπαιξα: ${b.stake ? esc(fmtNum(b.stake)) + '€' : '1 μον.'} @ ${esc(fmtNum(b.odds))}</button>`
    : `<button type="button" class="btn bet" data-bet="${data}">＋ Το έπαιξα</button>`;
}
/** Αποτέλεσμα: αυτόματο από ιστορικό / αποτελέσματα, αλλιώς χειροκίνητο του χρήστη. */
function officialResult(m) {
  const e = state.history?.entries?.find((x) => x.key === m.key);
  if (e?.result && resultIsDraw(e.result) != null) return { ...e.result, src: 'auto' };
  const L = state.data?.leagues?.find((l) => l.code === m.league);
  const r = L?.results?.find((x) => x.home === m.home && x.away === m.away && String(x.kickoff).slice(0, 10) === String(m.kickoff).slice(0, 10));
  return r ? { hg: r.hg, ag: r.ag, src: 'auto' } : null;
}
/** Επίσημο σκορ (ESPN / football-data / history.json), αλλιώς η δική σου δήλωση σε αυτό το κινητό. */
function betResult(b) {
  const o = officialResult(b); if (o) return o;
  const m = state.manual[b.key]; if (m) return { ...m, src: 'manual' };
  if (b.manual) return { draw: b.manual === 'won', src: 'manual' };
  return null;
}
const scoreBtn = (m) => `<button type="button" class="btn mini" data-score="${esc(JSON.stringify({ key: m.key, home: m.home, away: m.away }))}">✎ Δήλωσε σκορ</button>`;
const betWon = (r) => (r == null ? null : resultIsDraw(r));
function myBetsHtml() {
  if (!state.bets.length) return `<section class="summary mine"><h2>Τα στοιχήματά μου</h2><p class="muted small">Πάτα «＋ Το έπαιξα» στην ανάλυση ενός αγώνα για να τον καταγράψεις. Μένει μόνο σε αυτό το κινητό.</p>${backupHtml()}</section>`;
  let settled = 0, won = 0, staked = 0, net = 0;
  const rows = [...state.bets].sort((a, b) => String(b.kickoff).localeCompare(String(a.kickoff))).map((b) => {
    const r = betResult(b), w = betWon(r), stake = b.stake || 1, unit = b.stake ? '€' : ' μον.';
    if (w != null) { settled++; staked += stake; if (w) { won++; net += stake * (b.odds - 1); } else net -= stake; }
    const started = Date.parse(b.kickoff) < Date.now();
    const res = w == null
      ? (started ? `<span class="res pend">${finishedLabel(b.kickoff)}</span>${scoreBtn(b)}` : '<span class="res pend">δεν έχει παιχτεί</span>')
      : `<span class="res ${w ? 'win' : 'loss'}">${typeof r.hg === 'number' ? `${r.hg}–${r.ag} ` : ''}${w ? '✓ κέρδος' : '✗ χάθηκε'}</span><span class="muted small">${w ? '+' + (stake * (b.odds - 1)).toFixed(2) : '−' + stake.toFixed(2)}${unit}${r.src === 'manual' ? ' · δική σου δήλωση' : ''}</span>${r.src === 'manual' ? scoreBtn(b) : ''}`;
    return `<li class="hist-row"><div><div class="teams">${esc(b.flag || '')} ${esc(b.home)} – ${esc(b.away)}</div><div class="muted small">${esc(fmtKick(b.kickoff))} · Χ @ ${esc(fmtNum(b.odds))} · ${b.stake ? esc(fmtNum(b.stake)) + '€' : '1 μονάδα'}</div></div><div class="hist-res">${res}</div></li>`;
  }).join('');
  return `<section class="summary mine"><h2>Τα στοιχήματά μου</h2>
    <div class="kpis">
      <div class="kpi"><b>${won}/${settled}</b><span>Κερδισμένα</span></div>
      <div class="kpi"><b class="${net >= 0 ? 'lv-pass' : 'lv-fail'}">${settled ? (net >= 0 ? '+' : '') + net.toFixed(2) : 'εκκρεμεί'}</b><span>Καθαρό</span></div>
      <div class="kpi"><b>${settled ? staked.toFixed(2) : 'εκκρεμεί'}</b><span>Ποντάρισμα</span></div>
      <div class="kpi"><b>${settled ? fmtSigned(net / staked) : 'εκκρεμεί'}</b><span>ROI</span></div>
    </div>
    <p class="muted small">Μόνο σε αυτό το κινητό. Αν ανακατεύεις € με μονάδες, τα σύνολα τα αθροίζουν όπως είναι.</p>
    <ul class="hist-list">${rows}</ul>${backupHtml()}</section>`;
}
const backupHtml = () => `<div class="backup"><button type="button" class="btn ghost" id="btn-export">⬇ Αντίγραφο ασφαλείας</button><label class="btn ghost">⬆ Επαναφορά<input type="file" id="file-import" accept="application/json" hidden></label></div>`;

function openBetDialog(m) {
  const b = betOf(m.key);
  const dlg = $('#bet');
  dlg.dataset.match = JSON.stringify(m);
  $('#bet-title').textContent = `${m.home} – ${m.away}`;
  $('#bet-odds').value = b?.odds ?? (parseFloat(String(state.myOdds[m.key] || '').replace(',', '.')) || m.odds) ?? '';
  $('#bet-stake').value = b?.stake ?? '';
  $('#btn-bet-delete').hidden = !b;
  $('#btn-bet-delete').textContent = 'Διαγραφή';
  $('#btn-bet-delete').classList.remove('danger');
  dlg.showModal();
}
let deleteArmed = null;
document.addEventListener('click', (e) => {
  const bb = e.target.closest('[data-bet]');
  if (bb) { e.preventDefault(); openBetDialog(JSON.parse(bb.dataset.bet)); return; }
  const sb = e.target.closest('[data-score]');
  if (sb) { e.preventDefault(); openScoreDialog(JSON.parse(sb.dataset.score)); return; }
  if (e.target.closest('#btn-export')) {
    const blob = new Blob([JSON.stringify({ app: 'draw-signals', exportedAt: new Date().toISOString(), bets: state.bets, manual: state.manual }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `draw-signals-stoixhmata-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
});
document.addEventListener('change', async (e) => {
  if (e.target.id !== 'file-import' || !e.target.files[0]) return;
  try {
    const j = JSON.parse(await e.target.files[0].text());
    const incoming = Array.isArray(j) ? j : j.bets;
    if (!Array.isArray(incoming)) throw new Error('format');
    const map = new Map(state.bets.map((b) => [b.key, b]));
    for (const b of incoming) if (b && b.key && b.odds) map.set(b.key, b); // συγχώνευση, όχι αντικατάσταση
    state.bets = [...map.values()]; saveBets();
    if (j.manual && typeof j.manual === 'object') { state.manual = { ...j.manual, ...state.manual }; saveManual(); }
    render();
  } catch { alert('Το αρχείο δεν είναι έγκυρο αντίγραφο του Draw Signals.'); }
});
$('#bet-form').addEventListener('submit', (e) => {
  if (e.submitter?.value !== 'save') return;
  const m = JSON.parse($('#bet').dataset.match);
  const odds = parseFloat(String($('#bet-odds').value).replace(',', '.'));
  const stake = parseFloat(String($('#bet-stake').value).replace(',', '.'));
  if (!(odds > 1)) { e.preventDefault(); $('#bet-odds').focus(); return; }
  const old = betOf(m.key);
  const b = { ...m, ...(old || {}), odds, stake: stake > 0 ? stake : null, pick: 'X', addedAt: old?.addedAt || new Date().toISOString() };
  state.bets = state.bets.filter((x) => x.key !== m.key).concat(b); saveBets(); render();
});
$('#btn-bet-delete').addEventListener('click', (e) => {
  const btn = e.currentTarget;
  if (!deleteArmed) {
    btn.textContent = 'Πάτα ξανά για διαγραφή'; btn.classList.add('danger');
    deleteArmed = setTimeout(() => { deleteArmed = null; btn.textContent = 'Διαγραφή'; btn.classList.remove('danger'); }, 3000);
    return;
  }
  clearTimeout(deleteArmed); deleteArmed = null;
  const m = JSON.parse($('#bet').dataset.match);
  state.bets = state.bets.filter((x) => x.key !== m.key); saveBets();
  $('#bet').close(); render();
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
  const b = betOf(key); if (b && b.manual) { delete b.manual; saveBets(); }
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
function renderHistory() {
  const box = $('#view-history');
  const h = state.history;
  if (!h || !h.entries?.length) { box.innerHTML = myBetsHtml() + '<div class="empty">Δεν υπάρχει ακόμα ιστορικό μοντέλου. Καταγράφεται αυτόματα από κάθε λήψη.</div>'; return; }
  // Τοπικές δηλώσεις μετράνε μόνο όσο δεν υπάρχει επίσημο σκορ
  const entries = h.entries.map((e) => (resultIsDraw(e.result) == null && state.manual[e.key] ? { ...e, result: { ...state.manual[e.key], source: 'local' } } : e));
  const localCount = entries.filter((e) => e.result?.source === 'local').length;
  const sig = historyStats(entries, ['FULL', 'STRONG']);
  const near = historyStats(entries, ['NEAR']);
  const srcLabel = (r) => (!r?.source || r.source === 'auto' ? '' : r.source === 'espn' ? ' · σκορ ESPN' : r.source === 'local' ? ' · δική σου δήλωση' : ` · χειροκίνητα (${r.source})`);
  const row = (e) => {
    const p = entryProfit(e);
    const score = typeof e.result?.hg === 'number' ? `${e.result.hg}–${e.result.ag} ` : '';
    const res = p == null ? `<span class="res pend">${finishedLabel(e.kickoff)}</span>`
      : `<span class="res ${p > 0 ? 'win' : 'loss'}">${score}${p > 0 ? '✓ Χ' : '✗ όχι Χ'}</span>`;
    const canDeclare = Date.parse(e.kickoff) < Date.now() && (p == null || e.result?.source === 'local');
    const kind = e.kind === 'NEAR' ? `<span class="badge NEAR">ΠΑΡΑ ΛΙΓΟ · ${esc(CRIT_LABEL[e.near] || '')}</span>` : `<span class="badge ${e.kind}">${SIGNAL_LABEL[e.kind]}</span>`;
    return `<li class="hist-row"><div><div class="teams">${esc(e.flag || '')} ${esc(e.home)} – ${esc(e.away)}</div>
      <div class="muted small">${esc(fmtKick(e.kickoff))} · Χ @ ${esc(fmtNum(e.odds.d))}${esc(srcLabel(e.result))}${e.result && !score ? ' (χωρίς σκορ)' : ''}</div>${kind}
      ${betButton({ key: e.key, league: e.league, leagueName: e.leagueName, flag: e.flag, home: e.home, away: e.away, kickoff: e.kickoff, odds: e.odds.d })}</div>
      <div class="hist-res">${res}<span class="muted small">${p == null ? '' : (p >= 0 ? '+' : '') + p.toFixed(2) + ' μον.'}</span>${canDeclare ? scoreBtn(e) : ''}</div></li>`;
  };
  box.innerHTML = myBetsHtml() + `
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
  $('#update-hint').innerHTML = UPDATE_URL
    ? `Τα δεδομένα ανανεώνονται αυτόματα κάθε Παρασκευή και Σάββατο. Για άμεση νέα λήψη: <a href="${esc(UPDATE_URL)}" target="_blank" rel="noopener">GitHub → Run workflow</a>.`
    : 'Τα δεδομένα ανανεώνονται αυτόματα κάθε Παρασκευή και Σάββατο.';
}
function applyTheme() {
  if (state.theme === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', state.theme);
}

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

// Draw Signals: όλη η λογική αξιολόγησης σε ένα σημείο.
// Χρησιμοποιείται και από το app (στο κινητό) και από το script ενημέρωσης / τα tests.
// Κανόνας: ποτέ δεν εφευρίσκουμε τιμές. Ό,τι λείπει γίνεται null και εμφανίζεται ως «εκκρεμεί».

export const DEFAULT_SETTINGS = {
  // Βάρη για το P_est(X): w * no-vig P(X) + (1 - w) * μέσος όρος ποσοστού Χ των δύο ομάδων.
  // Backtest 5 σεζόν (13.766 αγώνες): το καλύτερο είναι 1.0, δηλαδή μόνο η αγορά.
  wMarket: 1,
  // Ελάχιστοι αγώνες για να θεωρηθεί γνωστό το προφίλ Χ μιας ομάδας
  minGames: 4,
  // Αρχή σεζόν: μέχρι να παίξει τόσους αγώνες μια ομάδα, το προφίλ Χ συμπληρώνεται από την περσινή της
  // σεζόν (ή, για ομάδα που ανέβηκε, από τον μέσο όρο του πρωταθλήματος). Μετά μετράει μόνο η φετινή.
  priorGames: 10,
  // Προφίλ Χ: «συχνό Χ» όταν N <= nGood (π.χ. 1 Χ ανά 3.5 αγώνες), «σπάνιο» όταν N > nBad ή 0 Χ
  nGood: 3.5,
  nBad: 5,
  // No-vig P(X)
  pxGood: 0.28,
  pxMin: 0.25,
  // Closeness: |P(1) - P(2)| no-vig
  closeGood: 0.15,
  closeMax: 0.25,
  // Under 2.5 no-vig
  underGood: 0.52,
  underMin: 0.48,
  // EV πάνω στην ΚΑΛΥΤΕΡΗ απόδοση της αγοράς (backtest: ισορροπία+Under με EV ≥ 0 → +7%, ≥ 2% → +20%)
  evGood: 0.02,
  evMin: 0,
  // Προσωπικά: ταμείο σε € (0 = δεν έχει οριστεί), κλάσμα Kelly, ανώτατο ποσό ως % του ταμείου
  bank: 0,
  kelly: 0.25,
  maxStakePct: 0.02,
};
/** Τα όρια του μοντέλου (όχι τα προσωπικά), για τη σήμανση «χαλαρωμένο όριο». */
export const MODEL_KEYS = ['wMarket', 'minGames', 'nGood', 'nBad', 'pxGood', 'pxMin', 'closeGood', 'closeMax', 'underGood', 'underMin', 'evGood', 'evMin'];

/** Δίκαιη απόδοση και προτεινόμενο ποσό (κλασματικό Kelly) για απόδοση που βρήκε ο χρήστης. */
export function valueForOdds(p, odds, settings = DEFAULT_SETTINGS) {
  if (!(p > 0) || !(odds > 1)) return null;
  const ev = p * odds - 1, b = odds - 1;
  const kellyFull = (b * p - (1 - p)) / b; // = ev / b
  const s = { ...DEFAULT_SETTINGS, ...settings };
  let stake = null;
  if (s.bank > 0 && kellyFull > 0) stake = Math.min(s.bank * kellyFull * s.kelly, s.bank * s.maxStakePct);
  return { ev, fair: 1 / p, kellyFull, stake };
}

export const SIGNAL = { FULL: 'FULL', STRONG: 'STRONG', NONE: 'NONE' };
export const PASS = 'pass', PARTIAL = 'partial', FAIL = 'fail', UNKNOWN = 'unknown';

const isOdd = (o) => typeof o === 'number' && isFinite(o) && o > 1;

/** No-vig πιθανότητες από 1-X-2. Επιστρέφει null αν λείπει έστω και μία απόδοση. */
export function noVig1x2(o1, ox, o2) {
  if (!isOdd(o1) || !isOdd(ox) || !isOdd(o2)) return null;
  const s = 1 / o1 + 1 / ox + 1 / o2;
  return { p1: 1 / o1 / s, px: 1 / ox / s, p2: 1 / o2 / s, overround: s };
}

/** No-vig πιθανότητα Under 2.5. */
export function noVigUnder(oOver, oUnder) {
  if (!isOdd(oOver) || !isOdd(oUnder)) return null;
  const s = 1 / oOver + 1 / oUnder;
  return { under: 1 / oUnder / s, over: 1 / oOver / s, overround: s };
}

/**
 * Πού «ακουμπάει» το προφίλ Χ μιας ομάδας στην αρχή της σεζόν.
 * prior: { base, teams: { Ομάδα: [αγώνες, ισοπαλίες] } } από την περσινή σεζόν (data.json → league.prior).
 * Η περσινή επίδοση μαζεύεται λίγο προς τον μέσο όρο (10 «εικονικοί» αγώνες), γιατί το Χ μιας ομάδας
 * αλλάζει πολύ από χρονιά σε χρονιά. Ομάδα που δεν ήταν πέρσι στην κατηγορία (ανέβηκε/έπεσε) → μέσος όρος.
 */
export function priorRate(team, prior) {
  const base = prior?.base;
  if (!(base > 0)) return null;
  const t = prior.teams?.[team];
  if (Array.isArray(t) && t[0] > 0) return { rate: (t[1] + 10 * base) / (t[0] + 10), src: 'last', lastPlayed: t[0], lastDraws: t[1] };
  return { rate: base, src: 'league' };
}

/** Προφίλ Χ ομάδας από αποτελέσματα σεζόν (και, στις πρώτες αγωνιστικές, από την περσινή). */
export function teamDrawProfile(team, results, settings = DEFAULT_SETTINGS, prior = null) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  let played = 0, draws = 0, since = 0;
  const list = results.filter((r) => (r.home === team || r.away === team) && typeof r.hg === 'number' && typeof r.ag === 'number')
    .sort((a, b) => String(a.kickoff).localeCompare(String(b.kickoff)));
  for (const r of list) {
    played++;
    if (r.hg === r.ag) { draws++; since = 0; } else since++;
  }
  // Συμπλήρωση με «εικονικούς» αγώνες που σβήνουν όσο παίζονται οι φετινοί
  const pr = played < s.priorGames ? priorRate(team, prior) : null;
  const w = pr ? s.priorGames - played : 0;
  const effP = played + w, effD = draws + (pr ? w * pr.rate : 0);
  const known = effP >= s.minGames;
  const n = effD > 0 ? effP / effD : null; // null = καμία ισοπαλία
  let level = UNKNOWN;
  if (known) {
    if (effD === 0 || n > s.nBad) level = FAIL;
    else if (n <= s.nGood) level = PASS;
    else level = PARTIAL;
  }
  // since: αγώνες από την τελευταία ισοπαλία (μόνο πληροφορία, δεν επηρεάζει το σήμα)
  return {
    team, played, draws, rate: effP ? effD / effP : null, n, known, level, since: draws ? since : null,
    prior: pr ? { ...pr, weight: w } : null,
  };
}

export function formatProfile(p) {
  if (p?.prior && p.known) {
    const now = p.played ? `${p.draws} Χ σε ${p.played} φέτος` : 'κανένας αγώνας φέτος';
    const from = p.prior.src === 'last' ? `μαζί με την περσινή (${p.prior.lastDraws} Χ σε ${p.prior.lastPlayed})` : 'νέα στην κατηγορία, μαζί με τον μέσο όρο του πρωταθλήματος';
    return `${now} · ${from} ≈ 1 Χ ανά ${fmtNum(p.n, 1)} αγώνες`;
  }
  if (!p || !p.known) {
    const extra = p && p.played ? ` (μόνο ${p.played} αγώνες)` : '';
    return `άγνωστη / ουδέτερη τάση${extra}`;
  }
  if (p.draws === 0) return `0 Χ σε ${p.played} αγώνες (καμία ισοπαλία)`;
  return `${p.draws} Χ σε ${p.played} αγώνες = 1 Χ ανά ${fmtNum(p.n, 1)} αγώνες`;
}

export const fmtPct = (x) => (x == null ? 'εκκρεμεί' : `${(x * 100).toFixed(1)}%`);
export const fmtNum = (x, d = 2) => (x == null ? 'εκκρεμεί' : Number(x).toFixed(d).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1'));
export const fmtSigned = (x) => (x == null ? 'εκκρεμεί' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`);

/**
 * Αξιολόγηση ενός αγώνα. fixture: {home, away, odds:{h,d,a,over,under}}
 * prior (προαιρετικό): league.prior από το data.json, για τις πρώτες αγωνιστικές της σεζόν.
 */
export function evaluateMatch(fixture, results, settings = DEFAULT_SETTINGS, prior = null) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const o = fixture.odds || {};
  const m = noVig1x2(o.h, o.d, o.a);
  const u = noVigUnder(o.over, o.under);
  const ph = teamDrawProfile(fixture.home, results, s, prior);
  const pa = teamDrawProfile(fixture.away, results, s, prior);

  const crit = {};
  const passes = [], partials = [], cuts = [], pending = [];

  // 1. Προφίλ Χ
  {
    let level;
    if (!ph.known || !pa.known) level = UNKNOWN;
    else if (ph.level === PASS && pa.level === PASS) level = PASS;
    else if (ph.level === FAIL && pa.level === FAIL) level = FAIL;
    else if (ph.level === FAIL || pa.level === FAIL) level = ph.level === PASS || pa.level === PASS ? PARTIAL : FAIL;
    else level = PARTIAL;
    crit.propensity = { level, home: ph, away: pa };
    const txt = `Προφίλ Χ: ${fixture.home} ${formatProfile(ph)} · ${fixture.away} ${formatProfile(pa)}`;
    if (level === PASS) passes.push(txt + ' (και οι δύο με συχνό Χ)');
    else if (level === FAIL) cuts.push(txt + ' (σπάνιο Χ)');
    else if (level === PARTIAL) partials.push(txt + ' (μικτό / μέτριο προφίλ)');
    else pending.push(txt);
  }

  // 2. No-vig P(X)
  if (!m) {
    crit.px = { level: UNKNOWN, value: null };
    pending.push('Αποδόσεις 1-X-2: εκκρεμούν / δεν επιβεβαιώνονται');
  } else {
    const level = m.px >= s.pxGood ? PASS : m.px >= s.pxMin ? PARTIAL : FAIL;
    crit.px = { level, value: m.px, overround: m.overround };
    const txt = `No-vig P(X) ${fmtPct(m.px)}`;
    (level === PASS ? passes : level === PARTIAL ? partials : cuts).push(txt + (level === PASS ? '' : level === PARTIAL ? ' (οριακή)' : ' (χαμηλή)'));
  }

  // 3. Closeness
  if (!m) crit.closeness = { level: UNKNOWN, value: null };
  else {
    const d = Math.abs(m.p1 - m.p2);
    const level = d <= s.closeGood ? PASS : d <= s.closeMax ? PARTIAL : FAIL;
    crit.closeness = { level, value: d, p1: m.p1, p2: m.p2 };
    const txt = `Ισορροπία: 1 ${fmtPct(m.p1)} vs 2 ${fmtPct(m.p2)} (διαφορά ${fmtPct(d)})`;
    if (level === PASS) passes.push(txt + ', ισορροπημένο ζευγάρι');
    else (level === PARTIAL ? partials : cuts).push(txt + (level === PARTIAL ? ', ελαφρύ φαβορί' : ', έντονο φαβορί'));
  }

  // 4. Under 2.5
  if (!u) {
    crit.under = { level: UNKNOWN, value: null };
    pending.push('Αποδόσεις Under/Over 2.5: εκκρεμούν / δεν επιβεβαιώνονται');
  } else {
    const level = u.under >= s.underGood ? PASS : u.under >= s.underMin ? PARTIAL : FAIL;
    crit.under = { level, value: u.under };
    const txt = `No-vig Under 2.5 ${fmtPct(u.under)}`;
    if (level === PASS) passes.push(txt + ', κλειστό ματς χαμηλού σκορ');
    else (level === PARTIAL ? partials : cuts).push(txt + (level === PARTIAL ? ', ουδέτερο προφίλ γκολ' : ', ανοιχτό ματς με γκολ'));
  }

  // 5. P_est & EV (πάνω στην καλύτερη απόδοση της αγοράς)
  let pEst = null, pEstNote = '';
  if (m) {
    if (s.wMarket < 1 && ph.known && pa.known) {
      const teamRate = (ph.rate + pa.rate) / 2;
      pEst = s.wMarket * m.px + (1 - s.wMarket) * teamRate;
      pEstNote = `${Math.round(s.wMarket * 100)}% αγορά + ${Math.round((1 - s.wMarket) * 100)}% προφίλ Χ ομάδων (${fmtPct(teamRate)})`;
    } else {
      pEst = m.px;
      pEstNote = 'πιθανότητα της αγοράς χωρίς γκανιότα';
    }
    const fair = 1 / pEst;
    const best = isOdd(o.dMax) && o.dMax >= o.d ? o.dMax : null;
    const evAvg = pEst * o.d - 1;
    if (!best) {
      crit.ev = { level: UNKNOWN, value: null, evAvg, pEst, fair, best: null, breakEven: 1 / o.d, note: pEstNote };
      pending.push(`Καλύτερη απόδοση αγοράς: εκκρεμεί. Δίκαιη απόδοση Χ ${fmtNum(fair)}, μέση ${fmtNum(o.d)}`);
    } else {
      const ev = pEst * best - 1;
      const level = ev >= s.evGood ? PASS : ev >= s.evMin ? PARTIAL : FAIL;
      crit.ev = { level, value: ev, evAvg, pEst, fair, best, breakEven: 1 / best, note: pEstNote };
      const txt = `Αξία: καλύτερη απόδοση ${fmtNum(best)} vs δίκαιη ${fmtNum(fair)} → EV ${fmtSigned(ev)} (στη μέση ${fmtNum(o.d)}: ${fmtSigned(evAvg)})`;
      (level === PASS ? passes : level === PARTIAL ? partials : cuts).push(txt + (level === PASS ? ', υπάρχει αξία' : level === PARTIAL ? ', μικρή αξία' : ', καμία αξία'));
    }
  } else crit.ev = { level: UNKNOWN, value: null };

  const signal = classify(crit);
  return { signal, near: nearMiss(signal, crit), crit, passes, partials, cuts, pending, noVig: m, underNoVig: u };
}

/** Τριβάθμια κλίμακα. */
export function classify(c) {
  const lv = (k) => c[k].level;
  // Χωρίς 1-X-2 δεν στηρίζεται σήμα
  if (lv('px') === UNKNOWN) return SIGNAL.NONE;
  const all = ['propensity', 'px', 'closeness', 'under', 'ev'];
  if (all.every((k) => lv(k) === PASS)) return SIGNAL.FULL;
  // Βασικές αποκλειστικές συνθήκες
  if ([lv('closeness'), lv('px'), lv('ev'), lv('under')].includes(FAIL)) return SIGNAL.NONE;
  // Δομικά στοιχεία: ισορροπία + (χαμηλό σκορ ή συχνό Χ)
  const structural = lv('closeness') !== FAIL && (lv('under') === PASS || lv('propensity') === PASS);
  if (structural && lv('propensity') !== FAIL) return SIGNAL.STRONG;
  return SIGNAL.NONE;
}

export const SIGNAL_LABEL = {
  FULL: 'FULL DRAW SIGNAL',
  STRONG: 'STRONG / QUALIFIED',
  NONE: 'NO SIGNAL',
};

export const CRIT_LABEL = {
  propensity: 'Προφίλ Χ', px: 'Πιθανότητα Χ', closeness: 'Ισορροπία', under: 'Under 2.5', ev: 'EV',
};

/** «Παρά λίγο»: NO SIGNAL που κόβεται σε ΕΝΑ μόνο κριτήριο και θα ήταν σήμα αν αυτό περνούσε. */
export function nearMiss(signal, crit) {
  if (signal !== SIGNAL.NONE || crit.px.level === UNKNOWN) return null;
  const fails = Object.keys(crit).filter((k) => crit[k].level === FAIL);
  if (fails.length !== 1) return null;
  const k = fails[0];
  const alt = { ...crit, [k]: { ...crit[k], level: PASS } };
  return classify(alt) !== SIGNAL.NONE ? k : null;
}

// ---------- Ιστορικό ----------
export const matchKey = (code, home, away, kickoff) => `${code}|${home}|${away}|${String(kickoff || '').slice(0, 10)}`;

/** Κέρδος σε μονάδες για 1 μονάδα στο Χ. null αν δεν υπάρχει αποτέλεσμα. */
/** Ήρθε Χ; Δέχεται σκορ {hg, ag} ή, χωρίς σκορ, {draw: true|false} από χρήστη. null = άγνωστο. */
export function resultIsDraw(r) {
  if (!r) return null;
  if (typeof r.hg === 'number' && typeof r.ag === 'number') return r.hg === r.ag;
  if (typeof r.draw === 'boolean') return r.draw;
  return null;
}
export function entryProfit(e) {
  const d = resultIsDraw(e.result);
  if (d == null) return null;
  return d ? e.odds.d - 1 : -1;
}

export function historyStats(entries, kinds) {
  const list = entries.filter((e) => kinds.includes(e.kind));
  const settled = list.filter((e) => entryProfit(e) != null);
  const wins = settled.filter((e) => resultIsDraw(e.result)).length;
  const profit = settled.reduce((a, e) => a + entryProfit(e), 0);
  const withMax = settled.filter((e) => e.odds.dMax > 1);
  const profitMax = withMax.reduce((a, e) => a + (resultIsDraw(e.result) ? e.odds.dMax - 1 : -1), 0);
  return {
    total: list.length, settled: settled.length, pending: list.length - settled.length, wins,
    hitRate: settled.length ? wins / settled.length : null,
    profit, roi: settled.length ? profit / settled.length : null,
    avgOdds: settled.length ? settled.reduce((a, e) => a + e.odds.d, 0) / settled.length : null,
    maxCount: withMax.length, profitMax,
  };
}

/**
 * Βαθμονόμηση ανά πρωτάθλημα: τα όρια «συχνό / σπάνιο Χ» προσαρμόζονται στο μέσο ποσοστό Χ της λίγκας
 * (συχνό = 10% πάνω από τον μέσο όρο, σπάνιο = 23% κάτω). Με μέσο όρο 26% δίνει τις προεπιλογές 3.5 / 5.
 * Αν ο χρήστης έχει αλλάξει αυτά τα όρια, ισχύουν τα δικά του.
 */
export function leagueSettings(settings, drawBase) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  if (!(drawBase > 0)) return s;
  if (Number(s.nGood) === DEFAULT_SETTINGS.nGood) s.nGood = +(1 / (1.1 * drawBase)).toFixed(1);
  if (Number(s.nBad) === DEFAULT_SETTINGS.nBad) s.nBad = +(1 / (0.77 * drawBase)).toFixed(1);
  return s;
}

// ---------- Γιατί αυτό το σήμα ----------
const pctR = (x) => (x == null ? 'εκκρεμεί' : `${Math.round(x * 100)}%`);
const LEVEL_MARK = { pass: '✓', partial: '≈', fail: '✗', unknown: '⏳' };

/**
 * Λίστα κριτηρίων για την κάρτα: για το καθένα η τιμή του αγώνα και το όριο, με απλά λόγια.
 * settings: τα όρια που ισχύουν (με τη βαθμονόμηση του πρωταθλήματος).
 */
export function critChecklist(ev, settings = DEFAULT_SETTINGS) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const c = ev.crit;
  const prof = (p) => (!p.known ? 'άγνωστο' : p.prior ? `1 Χ ανά ${fmtNum(p.n, 1)} (με πέρσι)` : p.draws === 0 ? `0 Χ σε ${p.played}` : `1 Χ ανά ${fmtNum(p.n, 1)}`);
  const rows = [
    { key: 'closeness', value: c.closeness.value == null ? 'εκκρεμεί' : `1: ${pctR(c.closeness.p1)} · 2: ${pctR(c.closeness.p2)} (διαφορά ${pctR(c.closeness.value)})`,
      rule: `περνάει αν η διαφορά ≤ ${pctR(s.closeGood)}, κόβεται αν > ${pctR(s.closeMax)}` },
    { key: 'under', value: pctR(c.under.value), rule: `περνάει από ${pctR(s.underGood)}, κόβεται κάτω από ${pctR(s.underMin)}` },
    { key: 'px', value: pctR(c.px.value), rule: `περνάει από ${pctR(s.pxGood)}, κόβεται κάτω από ${pctR(s.pxMin)}` },
    { key: 'ev', value: c.ev.value == null ? 'εκκρεμεί (λείπει η καλύτερη απόδοση)' : `${fmtSigned(c.ev.value)} στην απόδοση ${fmtNum(c.ev.best)}`,
      rule: `περνάει από ${fmtSigned(s.evGood)}, κόβεται κάτω από ${fmtSigned(s.evMin)}` },
    { key: 'propensity', value: `${prof(c.propensity.home)} · ${prof(c.propensity.away)}`,
      rule: `συχνό αν 1 Χ ανά ≤ ${s.nGood} αγώνες, σπάνιο αν > ${s.nBad}` },
  ];
  return rows.map((r) => ({ ...r, label: CRIT_LABEL[r.key], level: c[r.key].level, mark: LEVEL_MARK[c[r.key].level] }));
}

/** Μία πρόταση: γιατί ο αγώνας πήρε αυτό το σήμα (ή γιατί όχι). */
export function signalReason(ev) {
  const c = ev.crit, L = (k) => CRIT_LABEL[k];
  if (c.px.level === UNKNOWN) return 'Χωρίς αποδόσεις 1-X-2 δεν βγαίνει σήμα.';
  if (ev.signal === SIGNAL.FULL) return 'FULL: περνάνε και τα 5 κριτήρια.';
  const hard = ['closeness', 'px', 'ev', 'under'].filter((k) => c[k].level === FAIL);
  const rule = 'Για STRONG χρειάζεται: κανένα από Ισορροπία, Πιθανότητα Χ, Under 2.5, EV να μην κόβεται, και να περνάει τουλάχιστον ένα από Under 2.5 ή Προφίλ Χ (χωρίς να κόβεται το Προφίλ Χ).';
  if (ev.signal === SIGNAL.STRONG) {
    const why = [c.under.level === PASS && 'το Under 2.5 περνάει', c.propensity.level === PASS && 'το Προφίλ Χ περνάει'].filter(Boolean).join(' και ');
    return `STRONG: κανένα βασικό κριτήριο δεν κόβεται και ${why}.`;
  }
  if (ev.near) return `Παρά λίγο: κόβεται μόνο στο «${L(ev.near)}». Αν περνούσε αυτό, θα ήταν σήμα. ${rule}`;
  if (hard.length) return `Χωρίς σήμα: κόβεται σε ${hard.map((k) => `«${L(k)}»`).join(', ')}. ${rule}`;
  if (c.propensity.level === FAIL) return `Χωρίς σήμα: κόβεται στο «${L('propensity')}». ${rule}`;
  return `Χωρίς σήμα: τίποτα δεν κόβεται, αλλά ούτε το Under 2.5 ούτε το Προφίλ Χ περνάει καθαρά. ${rule}`;
}

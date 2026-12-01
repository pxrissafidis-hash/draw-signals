// Αποδόσεις κλεισίματος (λίγο πριν τη σέντρα), για το CLV στο Ημερολόγιο και στο χάρτινο ημερολόγιο.
// 1. Όσο ο αγώνας δεν έχει ξεκινήσει: κρατάμε την τελευταία απόδοση που είδαμε (final: false).
// 2. Όταν το football-data ανεβάσει το αποτέλεσμα: η επίσημη απόδοση κλεισίματος (final: true), που δεν αλλάζει πια.
// Κρατάμε μόνο τους τελευταίους KEEP_DAYS· το app αντιγράφει την τελική τιμή μέσα σε κάθε στοίχημα.
import { matchKey } from '../public/logic.js';

export const KEEP_DAYS = 60;
const num = (v) => { const n = parseFloat(v); return isFinite(n) && n > 1 ? n : null; };

/** Απόδοση κλεισίματος από γραμμή αποτελεσμάτων του football-data: μέσος όρος αγοράς, αλλιώς Pinnacle, αλλιώς Bet365. */
export function closingFromRow(r) {
  const sets = [
    ['Κλείσιμο · μέσος όρος αγοράς', 'AvgCH', 'AvgCD', 'AvgCA'],
    ['Κλείσιμο · Pinnacle', 'PSCH', 'PSCD', 'PSCA'],
    ['Κλείσιμο · Bet365', 'B365CH', 'B365CD', 'B365CA'],
  ];
  for (const [src, h, d, a] of sets) {
    if (num(r[h]) && num(r[d]) && num(r[a])) return { h: num(r[h]), d: num(r[d]), a: num(r[a]), src, final: true };
  }
  return null;
}

/**
 * prev: προηγούμενο closing.json. data: το νέο data.json.
 * rowsByCode: { SP1: [γραμμές CSV αποτελεσμάτων], ... } με ήδη υπολογισμένο kickoff (ISO) σε κάθε γραμμή.
 */
export function updateClosing(prev, data, rowsByCode, now = new Date()) {
  const entries = { ...(prev?.entries || {}) };
  let snaps = 0, finals = 0;
  for (const L of data?.leagues || []) {
    const snap = Date.parse(L.fixturesUpdatedAt || data.generatedAt);
    for (const f of L.fixtures || []) {
      const o = f.odds || {};
      if (!f.kickoff || !(snap < Date.parse(f.kickoff)) || !(o.h > 1 && o.d > 1 && o.a > 1)) continue;
      const key = matchKey(L.code, f.home, f.away, f.kickoff);
      if (entries[key]?.final) continue;
      entries[key] = { h: o.h, d: o.d, a: o.a, src: `Τελευταία πριν τη σέντρα · ${o.src1x2 || 'αγορά'}`, at: new Date(snap).toISOString(), final: false };
      snaps++;
    }
    for (const r of rowsByCode?.[L.code] || []) {
      if (!r.kickoff || !r.HomeTeam || !r.AwayTeam) continue;
      const c = closingFromRow(r);
      if (!c) continue;
      const key = matchKey(L.code, r.HomeTeam, r.AwayTeam, r.kickoff);
      if (entries[key]?.final && entries[key].d === c.d) continue;
      entries[key] = c;
      finals++;
    }
  }
  // Καθάρισμα παλιών (η ημερομηνία είναι το τελευταίο κομμάτι του κλειδιού)
  const cutoff = new Date(+new Date(now) - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
  for (const k of Object.keys(entries)) if ((k.split('|').pop() || '') < cutoff) delete entries[k];
  return { closing: { updatedAt: new Date(now).toISOString(), keepDays: KEEP_DAYS, entries }, snaps, finals };
}

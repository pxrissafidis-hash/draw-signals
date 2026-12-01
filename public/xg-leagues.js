// Πού βλέπεις χειροκίνητα το επίσημο xG ανά πρωτάθλημα (το app χρησιμοποιεί εκτίμηση από σουτ του football-data).
const FOTMOB = { name: 'FotMob', url: 'https://www.fotmob.com/' };
export const XG_LINKS = new Proxy({
  E0: { name: 'Understat', url: 'https://understat.com/league/EPL' },
  SP1: { name: 'Understat', url: 'https://understat.com/league/La_liga' },
  I1: { name: 'Understat', url: 'https://understat.com/league/Serie_A' },
  F1: { name: 'Understat', url: 'https://understat.com/league/Ligue_1' },
}, { get: (t, k) => t[k] || FOTMOB });

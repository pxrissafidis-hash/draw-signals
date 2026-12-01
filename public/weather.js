// Πρόγνωση καιρού για την ώρα του αγώνα, από το Open-Meteo (δωρεάν, χωρίς κλειδί).
// Καλείται από το κινητό μόνο όταν πατήσεις «Καιρός» (από το GitHub Actions το Open-Meteo απαντά συχνά «overloaded»).
// Καθαρές συναρτήσεις εδώ· το fetch γίνεται στο app.js.

const COUNTRY = { England: 'GB', Scotland: 'GB', Wales: 'GB', Spain: 'ES', Italy: 'IT', France: 'FR', Greece: 'GR', Monaco: 'MC' };
export const FORECAST_DAYS = 15;

export const geocodeUrl = (city) => `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=10&language=en&format=json`;

/** Διαλέγει το σωστό αποτέλεσμα γεωκωδικοποίησης: ίδια χώρα, η πιο μεγάλη πόλη. null αν δεν είναι σίγουρο. */
export function pickPlace(json, country) {
  const cc = COUNTRY[country] || null;
  const list = (json?.results || []).filter((r) => typeof r.latitude === 'number' && typeof r.longitude === 'number' && (!cc || r.country_code === cc));
  if (!list.length) return null;
  list.sort((a, b) => (b.population || 0) - (a.population || 0));
  return { lat: list[0].latitude, lon: list[0].longitude, name: list[0].name };
}

export function forecastUrl(place, kickoffIso) {
  const day = String(kickoffIso).slice(0, 10);
  return `https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&hourly=temperature_2m,precipitation,precipitation_probability,wind_speed_10m&timezone=UTC&start_date=${day}&end_date=${day}`;
}

/** Η ώρα της σέντρας (στρογγυλεμένη στην πιο κοντινή ώρα). null αν λείπει. */
export function pickHour(json, kickoffIso) {
  const h = json?.hourly; if (!h?.time?.length) return null;
  const t = new Date(Math.round(Date.parse(kickoffIso) / 3600e3) * 3600e3).toISOString().slice(0, 13) + ':00';
  const i = h.time.indexOf(t);
  if (i < 0) return null;
  const v = (k) => (Array.isArray(h[k]) && typeof h[k][i] === 'number' ? h[k][i] : null);
  return { temp: v('temperature_2m'), rain: v('precipitation'), rainProb: v('precipitation_probability'), wind: v('wind_speed_10m') };
}

/** Πόσες μέρες πριν βγαίνει η πρόγνωση: για αγώνες πιο μακριά απαντάμε «αργότερα». */
export const tooFar = (kickoffIso, now = Date.now()) => Date.parse(kickoffIso) - now > FORECAST_DAYS * 864e5;

/** Κείμενο για την κάρτα. */
export function weatherText(w) {
  if (!w) return { text: 'Η πρόγνωση για αυτή την ώρα δεν είναι διαθέσιμη.', rough: false };
  const parts = [];
  if (w.temp != null) parts.push(`${Math.round(w.temp)}°C`);
  if (w.rain != null) parts.push(w.rain >= 0.1 ? `βροχή ${w.rain.toFixed(1)} mm/ώρα` : 'χωρίς βροχή');
  if (w.rainProb != null && w.rain != null && w.rain < 0.1 && w.rainProb >= 40) parts.push(`πιθανότητα βροχής ${w.rainProb}%`);
  if (w.wind != null) parts.push(`άνεμος ${Math.round(w.wind)} km/h`);
  const rough = (w.rain ?? 0) >= 2 || (w.wind ?? 0) >= 35;
  return { text: parts.join(' · '), rough };
}

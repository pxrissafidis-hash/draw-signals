// Offline λειτουργία: το app ανοίγει χωρίς ίντερνετ με τα τελευταία δεδομένα.
const CACHE = 'draw-signals-v27';
const SHELL = ['./', 'index.html', 'app.css', 'theme.css', 'app.js', 'logic.js', 'journal.js', 'kelly.js', 'stake.js', 'criteria.js', 'paper.js', 'espn.js', 'variance.js', 'books.js', 'motivation.js', 'indicators.js', 'weather.js', 'xg-leagues.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Τα JSON δεδομένων αποθηκεύονται χωρίς το ?t=..., ώστε να βρίσκονται offline
const cacheKey = (url, req) => (/\/(data|history|criteria|paper|closing|alerts|othercomps)\.json$/.test(url.pathname) ? url.pathname.split('/').pop() : req);
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Network-first για όλα, ώστε οι ενημερώσεις να φτάνουν αμέσως· cache όταν δεν υπάρχει δίκτυο.
  e.respondWith(
    // no-cache: ρωτά πάντα το GitHub (ETag), αλλιώς ο browser κρατά παλιά αρχεία έως 10 λεπτά μετά από κάθε δημοσίευση.
    fetch(e.request, { cache: 'no-cache' }).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(cacheKey(url, e.request), copy)); }
      return res;
    }).catch(() => caches.match(cacheKey(url, e.request)))
  );
});

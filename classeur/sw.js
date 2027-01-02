// Réseau d'abord, cache en secours : l'appli s'ouvre hors ligne avec les derniers prix connus.
// Le site Parler Noir partage la même origine : on ne touche qu'à nos propres caches.
const CACHE = 'classeur-v14';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'calc.js', 'sources.js', 'sync.js', 'scanner.js', 'scan-worker.js', 'vision.js', 'manifest.webmanifest', 'fonts/archivo-latin-wdth-normal.woff2', 'icons/icon.svg', 'icons/icon-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('classeur-') && k !== CACHE && k !== 'classeur-scan').map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    // Base d'empreintes et lecteur de numéros : gros fichiers, gardés tant que leur version (?v=) ne change pas.
    if (/\/scan\/(?!meta\.json)/.test(e.request.url)) {
      const big = await caches.open('classeur-scan'), hit = await big.match(e.request); if (hit) return hit;
      const r = await fetch(e.request); if (r.ok) { const copy = r.clone(); e.waitUntil(big.delete(e.request, { ignoreSearch: true }).then(() => big.put(e.request, copy))); } return r;
    }
    try { const r = await fetch(e.request); if (r.ok) e.waitUntil(c.put(e.request, r.clone())); return r; }
    catch { return await c.match(e.request, { ignoreSearch: true }) || (e.request.mode === 'navigate' && await c.match('index.html')) || Response.error(); }
  })());
});

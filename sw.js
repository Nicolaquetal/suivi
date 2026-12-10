// Service worker : l'app fonctionne hors ligne. Les fichiers sont servis depuis le cache
// puis rafraîchis en arrière-plan (une mise à jour apparaît donc au 2e chargement).
// Changer VERSION force le renouvellement complet du cache.
const VERSION = 'suivi-v7';
const FICHIERS = ['./', 'index.html', 'style.css', 'app.js', 'db.js', 'calc.js', 'manifest.json', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  // cache:'reload' contourne le cache HTTP (GitHub Pages garde les fichiers ~10 min côté navigateur).
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FICHIERS.map(f => new Request(f, {cache: 'reload'})))));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, {ignoreSearch: true}).then(cache => {
    const reseau = fetch(e.request, {cache: 'no-cache'}).then(r => {
      if (r.ok) { const copie = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copie)); }
      return r;
    }).catch(() => cache);
    return cache || reseau;
  }));
});

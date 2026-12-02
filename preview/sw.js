/* SkyView360 service worker.
   - The app shell: network first, cached copy when offline (so a new release is picked up on the next visit, never stuck on an old one).
   - engine/<x.y.z>/ files never change once released: cached for good (instant reopen, offline-capable).
   - engine/stable.json and engine/next/: always from the network. */
const CACHE = 'skyview360-shell-3';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== 'skyview360-engine').map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (/\/engine\/\d+\.\d+\.\d+\//.test(u.pathname)){
    e.respondWith(caches.open('skyview360-engine').then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; })));
    return;
  }
  if (/\/engine\//.test(u.pathname)) return;   // stable.json and the preview channel: always live
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok){ const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); } return r; }).catch(() => caches.match(e.request).then(m => m || caches.match('index.html'))));
});

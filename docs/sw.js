// Caches only this app's own files so it opens instantly, even with no signal or a very slow connection.
// Never caches searches, map tiles or your data (those are other websites, which this worker ignores).
//
// Updating the app: you do not edit the version below by hand. Run tools\stamp.bat after changing any file: it works out a
// short code from the files themselves and writes it here. The phone sees a new code, downloads every file fresh in the
// background, and switches over the next time you open the app. (The checker in /tests fails if you forget.)
const CACHE = 'foodspots-bd975e8e';
const FILES = ['./', 'index.html', 'css/style.css', 'js/logic.js', 'js/app.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'vendor/leaflet.js', 'vendor/leaflet.css', 'vendor/LEAFLET-LICENSE'];

self.addEventListener('install', e => {
  // cache: 'reload' skips the browser's own cache so a new version never installs half-old files
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f => c.add(new Request(f, { cache: 'reload' }))))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Cached copy first (instant), refreshed from the network in the background for next time.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async cache => {
    const hit = await cache.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(r => { if (r.status === 200 && r.type === 'basic') cache.put(e.request, r.clone()); return r; });
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    return net.catch(async () => (await cache.match('index.html')) || Response.error());
  }));
});

/* Chirrelay service worker. The precache list and version are injected at build time. */
const VERSION = '__VERSION__';
const CACHE = `chirrelay-shell-${VERSION}`;
const PRECACHE = __PRECACHE__;

self.addEventListener('install', (event) => {
  // addAll rejects if any file fails, so a finished install means the whole shell is cached.
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith('chirrelay-shell-') && k !== CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const opts = { ignoreSearch: true, ignoreVary: true };
        const cached = (await cache.match(req, opts)) || (await cache.match('./index.html', opts));
        return cached || fetch(req);
      }),
    );
    return;
  }

  // ignoreVary: servers may send "Vary: Origin", and crossorigin module scripts carry an
  // Origin header the precache request did not. These are same-origin static files.
  event.respondWith(
    caches
      .open(CACHE)
      .then(async (cache) => (await cache.match(req, { ignoreVary: true })) || fetch(req)),
  );
});

/* Chirrelay service worker. The precache list and version are injected at build time. */
const VERSION = '__VERSION__';
const SCOPE = new URL(self.registration.scope);
const CACHE_PREFIX = `chirrelay-shell:${SCOPE.pathname}:`;
const CACHE = `${CACHE_PREFIX}${VERSION}`;
const PRECACHE = __PRECACHE__;

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'CHECK_OFFLINE_READY' || !event.ports[0]) return;
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      const hits = await Promise.all(PRECACHE.map((u) => cache.match(u, { ignoreVary: true })));
      event.ports[0].postMessage(hits.every(Boolean));
    }).catch(() => event.ports[0].postMessage(false)),
  );
});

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
  // Keep earlier releases' assets for tabs that still run their JavaScript. Browser storage
  // eviction can clear old caches later; activation must never strand an open tab.
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;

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
      .then(async (cache) => {
        const current = await cache.match(req, { ignoreVary: true });
        if (current) return current;
        for (const key of await caches.keys()) {
          if (key.startsWith(CACHE_PREFIX) && key !== CACHE) {
            const previous = await (await caches.open(key)).match(req, { ignoreVary: true });
            if (previous) return previous;
          }
        }
        return fetch(req);
      }),
  );
});

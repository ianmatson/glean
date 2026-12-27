// Template. vite.config.ts fills in the version and file list at build time.
const VERSION = '__VERSION__';
const FILES = __FILES__;
const CACHE = `glean-app-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('glean-app-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// A new version waits until the person chooses to reload, so an update never
// interrupts a recording.
self.addEventListener('message', (event) => {
  if (event.data === 'activate-update') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin) return;
  // The server owns the API and OAuth discovery, page loads included. Never answer for it.
  if (pathname === '/api' || pathname.startsWith('/api/') || pathname.startsWith('/.well-known/')) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      // Real files first, so opening the credits offline shows the credits.
      // Hosts add Vary: Origin, which would otherwise hide our own scripts.
      const hit = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
      return hit ?? (request.mode === 'navigate' ? await cache.match('/') : undefined) ?? fetch(request);
    }),
  );
});

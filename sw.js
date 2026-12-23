const CACHE_NAME = 'buddi-shell-v123';
const APP_SHELL = [
  './',
  './index.html',
  './styles.css?v=20261223-palette',
  './icons.js?v=20261223-palette',
  './app.js?v=20261223-palette',
  './google-login.js?v=20261223-palette',
  './features.js?v=20261223-palette',
  './connections.js?v=20261223-palette',
  './bill.js?v=20261223-palette',
  './dashboard.js?v=20261223-palette',
  './supabase-client.js?v=20261223-palette',
  './assets/vendor/supabase-2.121.0.js',
  './manifest.webmanifest',
  './assets/buddi-icon.svg',
  './assets/buddi-icon-32.png',
  './assets/buddi-icon-180.png'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith('buddi-shell-') && key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(response => {
      // Only the app itself is the offline page, not website/ or an error page.
      const path = new URL(request.url).pathname;
      const root = new URL('./', self.location.href).pathname;
      if (response.ok && (path === root || path === root + 'index.html')) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put('./index.html', copy));
      }
      return response;
    }).catch(() => caches.match('./index.html')));
    return;
  }

  event.respondWith(caches.match(request).then(cached => {
    if (cached) return cached;
    return fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      }
      return response;
    });
  }));
});

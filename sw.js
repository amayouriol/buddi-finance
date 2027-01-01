const CACHE_NAME = 'buddi-shell-v149';
const APP_SHELL = [
  './app/',
  './app/index.html',
  './styles.css?v=20270101-group-editor',
  './icons.js?v=20270101-group-editor',
  './app.js?v=20270101-group-editor',
  './split.js?v=20270101-group-editor',
  './google-login.js?v=20270101-group-editor',
  './features.js?v=20270101-group-editor',
  './connections.js?v=20270101-group-editor',
  './bill.js?v=20270101-group-editor',
  './dashboard.js?v=20270101-group-editor',
  './trips.js?v=20270101-group-editor',
  './entry-ui.js?v=20270101-group-editor',
  './supabase-client.js?v=20270101-group-editor',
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
      // Only the app itself is the offline page, not the home page, sign-in, website/ or an error page.
      const path = new URL(request.url).pathname;
      const appRoot = new URL('./app/', self.location.href).pathname;
      if (response.ok && (path === appRoot || path === appRoot + 'index.html')) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put('./app/index.html', copy));
      }
      return response;
    }).catch(() => caches.match('./app/index.html')));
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

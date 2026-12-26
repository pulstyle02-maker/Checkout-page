// Blockify Service Worker — Instant Offline Shell, SPA Router & Mobile Notifications
const CACHE_NAME = 'blockify-v2';
const ASSETS_TO_CACHE = [
  './app.html',
  './index.html',
  'https://www.modmedicalis.com/IMG_0638.jpeg',
  'https://unpkg.com/react@18/umd/react.production.min.js',
  'https://unpkg.com/react-dom@18/umd/react-dom.production.min.js',
  'https://cdn.tailwindcss.com',
  'https://unpkg.com/lucide@latest',
  'https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js'
];

// Install: Cache core app shell immediately
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        ASSETS_TO_CACHE.map((url) => cache.add(url).catch(() => {}))
      );
    })
  );
});

// Activate: Clean old caches and claim clients immediately
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.map((k) => (k !== CACHE_NAME ? caches.delete(k) : null))))
      .then(() => self.clients.claim())
  );
});

// Fetch: Instant cache-first shell for navigations (0ms splash) + background update
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  // Never intercept Firebase, Firestore, API, or live JSON data endpoints
  if (
    req.url.includes('firestore.googleapis.com') ||
    req.url.includes('googleapis.com') ||
    req.url.includes('firebaseio.com') ||
    req.url.includes('groq.com') ||
    req.url.includes('raw.githubusercontent.com') ||
    req.url.includes('cdn.jsdelivr.net')
  ) {
    return;
  }

  // Handle HTML navigations: serve cached shell immediately so splash launches instantaneously
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = (await cache.match('./app.html')) || (await cache.match('./index.html')) || (await cache.match(req));

        const networkUpdate = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              cache.put('./app.html', res.clone()).catch(() => {});
            }
            return res;
          })
          .catch(() => null);

        // Return cached shell immediately if available; update silently in background
        return cached || (await networkUpdate) || caches.match('./app.html');
      })
    );
    return;
  }

  // Stale-while-revalidate for static assets (JS/CSS/icons)
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(req);
      const networkFetch = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            cache.put(req, res.clone()).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});

// Native mobile notification tap handler
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './app.html';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});

// Background Web Push notification handler (shows in mobile notification tray)
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {}

  const title = data.title || (data.notification && data.notification.title) || 'Blockify';
  const body = data.body || (data.notification && data.notification.body) || 'New update available.';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: 'https://www.modmedicalis.com/IMG_0638.jpeg',
      badge: 'https://www.modmedicalis.com/IMG_0638.jpeg',
      tag: data.tag || 'blockify_push',
      renotify: true,
      vibrate: [100, 40, 100],
      data: { url: (data.data && data.data.url) || './app.html' }
    })
  );
});

// Blockify Service Worker — Offline Shell & SPA Router for app.html
const CACHE_NAME = 'blockify-v1';
const ASSETS_TO_CACHE = [
  './app.html',
  'https://www.modmedicalis.com/IMG_0638.jpeg',
  'https://unpkg.com/react@18/umd/react.production.min.js',
  'https://unpkg.com/react-dom@18/umd/react-dom.production.min.js',
  'https://cdn.tailwindcss.com',
  'https://unpkg.com/lucide@latest',
  'https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js'
];

// Install: Cache core app shell
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE).catch(() => {});
    })
  );
});

// Activate: Clean old caches and claim clients immediately
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) return caches.delete(key);
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch: Route SPA navigations to app.html (Preserves URL, Query, and Hash)
self.addEventListener('fetch', (event) => {
  const req = event.request;
  
  // Never intercept Firebase, API or Firestore requests
  if (req.url.includes('firestore.googleapis.com') ||
      req.url.includes('googleapis.com') ||
      req.url.includes('firebaseio.com') ||
      req.url.includes('groq.com')) {
    return;
  }

  // Handle HTML navigations (like opening shared links or refreshing)
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => {
        return caches.match('./app.html');
      })
    );
    return;
  }

  // Stale-while-revalidate for static assets
  event.respondWith(
    caches.match(req).then((cachedResponse) => {
      if (cachedResponse) return cachedResponse;
      return fetch(req).then((networkResponse) => {
        return networkResponse;
      }).catch(() => cachedResponse);
    })
  );
});

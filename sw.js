/* Blockify Service Worker — Instant HTML Shell Launch
 * Host:  https://www.modmedicalis.com/app/
 * Place: https://www.modmedicalis.com/app/sw.js (scope: /app/)
 * Cache: Matches app.html's 'blockify-shell-v2' so shell stays intact across updates.
 */

const SHELL_CACHE = 'blockify-shell-v2';
const RUNTIME_CACHE = 'blockify-runtime-v2';

const SHELL_URLS = [
  '/app/',
  '/app/index.html'
];

// Never intercept or cache live AI/API/database calls or manual nocache fetches
const BYPASS_HOSTS = [
  'api.groq.com',
  'generativelanguage.googleapis.com',
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firebaseio.com',
  'firebaseinstallations.googleapis.com',
  'fcmregistrations.googleapis.com',
  'supabase.co',
  'raw.githubusercontent.com',
  'api.github.com'
];

function shouldBypass(url) {
  if (url.searchParams.has('nocache')) return true;
  if (BYPASS_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith('.' + h))) return true;
  return false;
}

function isHtmlResponse(res) {
  const ct = (res && res.headers && res.headers.get('content-type')) || '';
  return res && res.ok && ct.includes('text/html');
}

async function getCachedShell(cache, request) {
  return (
    (await cache.match(request, { ignoreSearch: true })) ||
    (await cache.match('/app/index.html')) ||
    (await cache.match('/app/')) ||
    (await cache.match('/app/app.html')) ||
    (await cache.match('https://www.modmedicalis.com/app/')) ||
    (await cache.match('https://www.modmedicalis.com/app/index.html'))
  );
}

async function refreshShellInBackground(cache, url) {
  try {
    const res = await fetch(url, { cache: 'no-cache', credentials: 'same-origin' });
    if (isHtmlResponse(res)) {
      await cache.put('/app/', res.clone());
      await cache.put('/app/index.html', res.clone());
      const cleanPath = url.origin + url.pathname;
      if (cleanPath === url.origin + '/app/app.html' || cleanPath === url.origin + '/app/' || cleanPath === url.origin + '/app') {
        await cache.put(cleanPath, res.clone());
      }
    }
  } catch (err) {
    // Offline or flaky connection — silently keep existing cached shell
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      for (const target of SHELL_URLS) {
        try {
          const res = await fetch(target, { cache: 'no-cache', credentials: 'same-origin' });
          if (isHtmlResponse(res)) {
            await cache.put(target, res.clone());
            if (target === '/app/') {
              await cache.put('/app/index.html', res.clone());
            }
          }
        } catch (err) {
          // Don't fail SW install if one alias isn't present
        }
      }
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== SHELL_CACHE && k !== RUNTIME_CACHE)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (shouldBypass(url)) return;

  // 1. HTML / Page Navigations -> INSTANT Cache-First with silent background refresh
  const isNav = req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html');
  if (isNav && url.origin === self.location.origin && url.pathname.startsWith('/app')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await getCachedShell(cache, req);

        // Fire background update without blocking the instant shell launch
        const refreshPromise = refreshShellInBackground(cache, url);
        if (event.waitUntil) event.waitUntil(refreshPromise);

        if (cached) {
          return cached;
        }

        // First-ever visit (empty cache): fetch from network and store
        try {
          const networkRes = await fetch(req, { cache: 'no-cache', credentials: 'same-origin' });
          if (isHtmlResponse(networkRes)) {
            cache.put('/app/', networkRes.clone()).catch(() => {});
            cache.put('/app/index.html', networkRes.clone()).catch(() => {});
          }
          return networkRes;
        } catch (err) {
          return new Response(
            '<!doctype html><html><body style="font-family:-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#000;color:#fff;text-align:center;padding:24px;"><div><h2 style="margin:0 0 8px">Offline</h2><p style="opacity:.7;margin:0">Reconnect once to save Blockify on this device.</p></div></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        }
      })()
    );
    return;
  }

  // 2. Static Assets (JS, CSS, fonts, images, icons, manifest) -> Cache-First + silent revalidate
  const isStaticAsset =
    /\.(js|mjs|css|woff2?|ttf|otf|png|jpe?g|webp|svg|ico|json)$/i.test(url.pathname) ||
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com' ||
    url.hostname === 'unpkg.com' ||
    url.hostname === 'cdn.tailwindcss.com' ||
    url.hostname === 'cdnjs.cloudflare.com' ||
    url.hostname === 'cdn.jsdelivr.net';

  // Never cache manifest/sw.js aggressively so updates always propagate cleanly
  if (url.pathname.endsWith('/sw.js') || url.pathname.endsWith('/manifest.json')) {
    return;
  }

  if (isStaticAsset) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(RUNTIME_CACHE);
        const cached = await cache.match(req);

        const fetchAndUpdate = fetch(req)
          .then((res) => {
            if (res && (res.ok || res.type === 'opaque')) {
              cache.put(req, res.clone()).catch(() => {});
            }
            return res;
          })
          .catch(() => null);

        if (cached) {
          if (event.waitUntil) event.waitUntil(fetchAndUpdate);
          return cached;
        }

        const fresh = await fetchAndUpdate;
        return fresh || Response.error();
      })()
    );
  }
});

// Focus or reopen /app/ when user taps a push/test notification
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes('/app') && 'focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('/app/');
      }
    })
  );
});

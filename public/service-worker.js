const CACHE_NAME = 'diksha-shell-v10';
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/offline.html',
  '/styles.css?v=10',
  '/styles-app.css?v=10',
  '/app.js?v=10',
  '/motion.js?v=10',
  '/js/route-hint.js?v=10',
  '/js/core.js?v=10',
  '/js/landing.js?v=10',
  '/js/auth.js?v=10',
  '/js/client-app.js?v=10',
  '/js/weight-chart.js?v=10',
  '/js/offline.js?v=10',
  '/fonts/plus-jakarta-sans-latin.woff2',
  '/fonts/instrument-serif-latin.woff2',
  '/icons/icon-192.svg',
  '/manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {})).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith('diksha-shell-') && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API, health, medical, or export responses
  if (url.pathname.startsWith('/api/')) return;

  // Navigation requests: network first, offline shell fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        return (await cache.match('/offline.html')) || (await cache.match('/index.html')) || Response.error();
      })
    );
    return;
  }

  // Static shell assets: stale-while-revalidate
  const isStatic = /\.(css|js|mjs|woff2|svg|png|jpg|webp|webmanifest)$/.test(url.pathname);
  if (isStatic) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        const fetchPromise = fetch(req)
          .then((netRes) => {
            if (netRes && netRes.ok) cache.put(req, netRes.clone());
            return netRes;
          })
          .catch(() => cached);
        return cached || fetchPromise;
      })
    );
  }
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'Diksha Studio',
    body: 'Tap to open today’s session clip.',
    url: '/?view=client&tab=today',
    actions: [{ action: 'open_clip', title: 'Open clip' }],
  };

  if (event.data) {
    try {
      payload = { ...payload, ...event.data.json() };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/icons/icon-192.svg',
      badge: '/icons/icon-192.svg',
      tag: payload.sessionId ? `diksha-${payload.sessionId}` : 'diksha-reminder',
      data: {
        url: payload.url || '/?view=client&tab=today',
        sessionId: payload.sessionId || null,
      },
      actions: payload.actions || [],
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  let targetUrl = data.url || '/?view=client&tab=today';

  if (event.action === 'cant_make_it' && data.sessionId) {
    targetUrl = `/?view=client&reschedule=${encodeURIComponent(data.sessionId)}`;
  } else if (event.action === 'call' && data.callUrl) {
    event.waitUntil(self.clients.openWindow(data.callUrl));
    return;
  } else if (event.action === 'whatsapp' && data.whatsappUrl) {
    event.waitUntil(self.clients.openWindow(data.whatsappUrl));
    return;
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
      for (const client of clientsList) {
        if ('focus' in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});

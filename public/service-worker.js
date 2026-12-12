self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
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

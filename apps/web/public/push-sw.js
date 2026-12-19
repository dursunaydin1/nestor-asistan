// Web Push handlers, loaded into the generated service worker (vite.config.ts importScripts).
// The payload comes from supabase/functions/deliver-push: { title, body, url, tag }.
function readMessage(event) {
  try {
    return (event.data && event.data.json()) || {};
  } catch {
    return {};
  }
}

self.addEventListener('push', (event) => {
  const message = readMessage(event);
  const title = typeof message.title === 'string' ? message.title : 'Nestor Asistan';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof message.body === 'string' ? message.body : '',
      tag: typeof message.tag === 'string' ? message.tag : undefined,
      icon: '/pwa-192x192.png',
      badge: '/pwa-64x64.png',
      lang: 'tr',
      data: { url: typeof message.url === 'string' ? message.url : '/' },
    }),
  );
});

// Opens the app on the notification's page, reusing an open window when there is one
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = event.notification.data && event.notification.data.url;
  // Only pages of this app: "//elsewhere" also starts with "/", so the origin is compared too
  let target = new URL('/', self.location.origin);
  if (typeof path === 'string') {
    try {
      const candidate = new URL(path, self.location.origin);
      if (candidate.origin === self.location.origin) target = candidate;
    } catch {
      // Not a URL: the home page
    }
  }
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if (new URL(client.url).origin === target.origin && 'focus' in client) {
          return client
            .focus()
            .then((focused) => focused.navigate(target.href))
            .catch(() => self.clients.openWindow(target.href));
        }
      }
      return self.clients.openWindow(target.href);
    }),
  );
});

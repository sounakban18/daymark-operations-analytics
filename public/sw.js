// Daymark's service worker: shows push alerts and opens the app when one is tapped.
// It caches nothing, so it can never serve an old version of the app. The words in an
// alert come from the database (push_text) and never name a person, chat, task or message.

const inApp = (url) => (typeof url === 'string' && /^\/(?![/\\])/.test(url) ? url : '/notifications');
const openWindows = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let message = {};
      try {
        message = event.data.json() ?? {};
      } catch {
        // Show the plain alert below: something did happen.
      }
      // Chrome requires a visible notification for each userVisibleOnly push.
      // A focused client can also be behind Daymark's PIN screen.
      await self.registration.showNotification(message.title || 'Daymark', {
        body: message.body || 'You have a new notification',
        icon: '/icon-192.png',
        badge: '/notification-badge.png',
        tag: message.tag,
        renotify: !!message.tag,
        data: { url: inApp(message.url) },
      });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = inApp(event.notification.data?.url);
  event.waitUntil(
    (async () => {
      const [open] = await openWindows();
      if (!open) return self.clients.openWindow(url);
      await open.focus();
      // Move inside the running app rather than reloading it, so drafts survive.
      open.postMessage({ type: 'daymark-open', url });
    })(),
  );
});

// Order notifications for the /admin app. Nothing is cached, so the order list is never stale.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data.json() || {}; } catch {}
  event.waitUntil(Promise.all([
    self.registration.showNotification(d.title || "Kyle's Bakes", { body: d.body || 'Open the app to see your orders.', tag: d.tag, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png' }),
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((all) => all.forEach((c) => c.postMessage('refresh'))),
  ]));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((all) => {
    const open = all.find((c) => new URL(c.url).pathname.startsWith('/admin'));
    return open ? open.focus() : self.clients.openWindow('/admin');
  }));
});

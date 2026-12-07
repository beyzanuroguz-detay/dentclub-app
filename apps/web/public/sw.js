// Dentclub hekim bildirimleri (DENT-13). Önbellek tutmaz; yalnız push gösterir.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Dentclub', body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Dentclub', { body: d.body || '', icon: '/icon.svg', badge: '/icon.svg', data: { link: d.link || 'pano' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = '/#' + (e.notification.data && e.notification.data.link || 'pano');
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((list) => {
    const c = list[0];
    return c ? c.navigate(url).then((w) => (w || c).focus()) : self.clients.openWindow(url);
  }));
});

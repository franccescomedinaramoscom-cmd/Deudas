function dayInLima(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

self.addEventListener('push', event => {
  let data;
  try {
    data = event.data?.json();
  } catch {
    return;
  }
  // El equipo puede volver a conectarse pasada la medianoche.
  if (data?.dueDate !== dayInLima() || !data.body) return;
  event.waitUntil(
    self.registration.showNotification(data.title || 'Vence hoy', {
      body: data.body,
      tag: data.tag,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      requireInteraction: true
    })
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
      const client = cs.find(c => new URL(c.url).origin === self.location.origin);
      return client ? client.focus() : self.clients.openWindow('/');
    })
  );
});

// Service worker : notifications push de la fiche du mois et des alertes.
self.addEventListener("push", (event) => {
  const data = event.data ? event.data.json() : { title: "PEA", body: "" };
  event.waitUntil(self.registration.showNotification(data.title, { body: data.body, icon: "/icon.svg", data: { url: data.url || "/" } }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow(event.notification.data.url));
});

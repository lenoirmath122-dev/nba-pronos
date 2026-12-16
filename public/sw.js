// Service worker — rappels ciblés (Web Push, backlog "Rappels ciblés").
// Fichier JS brut servi tel quel depuis public/ (pas de bundling Next.js) :
// c'est une contrainte de la Push API, le service worker doit être un
// fichier statique atteignable à une URL fixe (/sw.js).
// Version remontée à l'app (accusés de réception des envois admin). Garder égale
// à SW_VERSION de lib/admin-notify/config.ts.
const SW_VERSION = "2";

// Le worker ne met rien en cache : prendre la main tout de suite est sans risque.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("message", (event) => {
  if (event.data === "sw-version" && event.ports[0]) event.ports[0].postMessage(SW_VERSION);
});

self.addEventListener("push", (event) => {
  let payload = { title: "NBA Pronos", body: "" };
  try {
    if (event.data) payload = event.data.json();
  } catch {
    // payload non-JSON : garde le titre/corps par défaut ci-dessus.
  }

  const shown = self.registration.showNotification(payload.title, {
    body: payload.body,
    icon: "/favicon.ico",
    data: { url: payload.url || "/" },
    // Même tag : remplace la précédente, en re-signalant (renotify exige un tag).
    ...(payload.tag ? { tag: payload.tag, renotify: true } : {}),
  });
  // Accusé de réception : un échec réseau ne doit jamais empêcher l'affichage.
  const ack = payload.deliveryId
    ? fetch("/api/push/ack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ d: payload.deliveryId }),
      }).catch(() => {})
    : Promise.resolve();

  event.waitUntil(Promise.all([shown, ack]));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data && event.notification.data.url ? event.notification.data.url : "/";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.includes(targetUrl) && "focus" in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});

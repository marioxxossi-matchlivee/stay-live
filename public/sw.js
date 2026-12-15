// Stay Live — service worker: solo notifiche push (nessuna cache, nessun intercetto delle richieste).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Stay Live", { body: d.body || "", tag: d.tag || undefined, renotify: Boolean(d.tag), icon: "/icons/icon-192.png", badge: "/icons/favicon-32.png", data: { url: d.url || "/", fixture: d.fixture ?? null } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = e.notification.data?.url || "/", fixture = e.notification.data?.fixture ?? null;
  // Il tocco su un segnale live apre la partita: app già aperta = messaggio alla pagina; app chiusa = si apre con ?live=<partita>.
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) if ("focus" in c) { if (fixture != null) c.postMessage({ type: "open-live", fixture }); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});

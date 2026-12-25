// Nur Benachrichtigungen. Es wird bewusst nichts zwischengespeichert, damit
// keine Personaldaten auf dem Geraet liegen bleiben.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let notice = {};
  try { notice = event.data.json(); } catch { /* Standardtext */ }
  event.waitUntil(self.registration.showNotification(notice.title || "Dienstplan", {
    body: notice.text || "Es gibt etwas Neues.", icon: "/icon-192.png", badge: "/badge-96.png", lang: "de", data: { link: notice.link || "/dashboard" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.link || "/dashboard", self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of windows) if ("focus" in w) { await w.focus(); if ("navigate" in w) await w.navigate(target.href).catch(() => {}); return; }
    await self.clients.openWindow(target.href);
  })());
});

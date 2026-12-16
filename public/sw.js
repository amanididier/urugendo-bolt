// Keep the PWA service worker lightweight. No global cache purges or
// fetch interception: page requests use the browser's normal HTTP cache.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

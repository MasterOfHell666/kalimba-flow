// The network first, then the cache: the app opens without internet, as the installed Android app
// does, and a new version of the site arrives by itself whenever there is a connection. Every file
// the app loads is kept as it comes; partial answers (video ranges) are not.

const CACHE = "kalimba-flow";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(request).then(
      (response) => {
        if (response.status === 200) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)));
        }
        return response;
      },
      () => caches.match(request, { ignoreSearch: true }),
    ),
  );
});

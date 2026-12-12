const CACHE_NAME = "la2-coaching-v7";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/login.html",
  "/classroom.html",
  "/study-room.html",
  "/ai.html",
  "/ai-cloud.js",
  "/theme.css",
  "/theme.js",
  "/home.html",
  "/progress.html",
  "/inbox.html",
  "/library.html",
  "/about.html",
  "/manifest.json"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then((networkResponse) => {
        const copy = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        return networkResponse;
      })
      .catch(() => caches.match(request))
  );
});

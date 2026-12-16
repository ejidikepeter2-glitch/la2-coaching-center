importScripts("https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyCMPBRt92wEbU1DBo_-G256urDmKxugvx0",
  authDomain: "jamb-cbt-mock.firebaseapp.com",
  projectId: "jamb-cbt-mock",
  storageBucket: "jamb-cbt-mock.firebasestorage.app",
  messagingSenderId: "29718557456",
  appId: "1:29718557456:web:dd251a12876195ea872b95",
  measurementId: "G-F2RS355KL4"
});

const messaging = firebase.messaging();
messaging.onBackgroundMessage((payload) => {
  const data = payload.data || {};
  const title = data.title || "LA2 Coaching Center";
  const options = {
    body: data.body || "You have a new LA2 update.",
    data: { url: data.url || "/inbox.html", callId: data.callId || "" },
    tag: data.callId ? "la2-call-" + data.callId : "la2-update",
    renotify: Boolean(data.callId),
    requireInteraction: data.type === "incoming_call",
    vibrate: data.type === "incoming_call" ? [400, 180, 400, 180, 700] : [180, 100, 180],
    ...(data.type === "incoming_call" ? { actions: [{ action: "open-call", title: "Open to answer" }] } : {})
  };
  return self.registration.showNotification(title, options);
});

// Bump this when the static shell changes so clients install a fresh cache.
const CACHE_NAME = "la2-coaching-v23";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/login.html",
  "/theme.css",
  "/theme.js",
  "/auth-guard.js",
  "/firebase-config.js",
  "/incoming-call.js",
  "/manifest.json",
  "/icon.svg",
  "/network-help.html"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch((error) => {
      console.warn("LA2 static pre-cache was incomplete:", error);
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key.startsWith("la2-coaching-v") && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// Return cached pages immediately, while refreshing them in the background.
// API requests and Firebase data listeners are deliberately never cached.
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/__/")) return;

  const isNavigation = request.mode === "navigate";
  const isStaticAsset = /\.(?:html|js|css|svg|json|webmanifest|png|jpe?g|webp|ico|woff2?)$/i.test(url.pathname);
  if (!isNavigation && !isStaticAsset) return;

  const cacheKey = isNavigation
    ? new Request(url.origin + (url.pathname || "/") + url.search)
    : request;

  const cachePromise = caches.open(CACHE_NAME);
  const cachedPromise = cachePromise.then(async (cache) =>
    (await cache.match(cacheKey)) || (await cache.match(request))
  );

  // Navigation is cache-first: a slow carrier route must not replace a
  // page the learner already opened with the generic connection-help screen.
  // Refresh the cached page in the background so normal online use stays current.
  if (isNavigation) {
    event.respondWith((async () => {
      const pathKey = new Request(url.origin + (url.pathname || "/"));
      const cached = await cachePromise.then(async (cache) =>
        (await cache.match(cacheKey)) ||
        (await cache.match(pathKey)) ||
        (await cache.match(request))
      ).catch(() => null);

      if (cached) {
        fetch(request).then((response) => {
          if (response && response.ok && response.type === "basic") {
            cachePromise.then((cache) => cache.put(pathKey, response.clone())).catch(() => {});
          }
        }).catch(() => {});
        return cached;
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const response = await fetch(request, { signal: controller.signal });
        clearTimeout(timeout);
        if (response && response.ok && response.type === "basic") {
          cachePromise.then((cache) => cache.put(pathKey, response.clone())).catch(() => {});
        }
        if (response && response.ok) return response;
        const helpPage = await cachePromise.then((cache) => cache.match("/network-help.html")).catch(() => null);
        return helpPage || response;
      } catch (error) {
        clearTimeout(timeout);
        const helpPage = await cachePromise.then((cache) => cache.match("/network-help.html")).catch(() => null);
        if (helpPage) return helpPage;
        return new Response("Connection is taking too long. Open LA2 Connection Help when you reconnect.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" }
        });
      }
    })());
    return;
  }

  // Static assets remain cache-first so normal page startup stays fast.
  event.respondWith((async () => {
    const cached = await cachedPromise;
    if (cached) {
      fetch(request).then((response) => {
        if (response && response.ok && response.type === "basic") {
          cachePromise.then((cache) => cache.put(request, response.clone())).catch(() => {});
        }
      }).catch(() => {});
      return cached;
    }
    try {
      const response = await fetch(request);
      if (response && response.ok && response.type === "basic") {
        cachePromise.then((cache) => cache.put(request, response.clone())).catch(() => {});
      }
      return response;
    } catch (error) {
      return new Response("", { status: 504, statusText: "Network unavailable" });
    }
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/inbox.html", self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
    for (const client of clients) {
      if ("focus" in client) {
        return client.navigate(target).then(() => client.focus());
      }
    }
    return self.clients.openWindow(target);
  }));
});

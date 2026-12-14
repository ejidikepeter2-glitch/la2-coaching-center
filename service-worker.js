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
const CACHE_NAME = "la2-coaching-v19";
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
  "/icon.svg"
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

  // Keep navigation cache keys independent of query strings so links such as
  // page.html?tab=... can still use the cached page shell.
  const cacheKey = isNavigation
    ? new Request(url.origin + (url.pathname || "/"))
    : request;
  const cachePromise = caches.open(CACHE_NAME);
  const cachedPromise = cachePromise.then(async (cache) =>
    (await cache.match(cacheKey)) || (await cache.match(request))
  );

  // A cache-write/quota error must never turn a successful page response into
  // an apparent offline failure. Return the network response even if caching
  // it is unavailable.
  const networkPromise = fetch(request).then(async (response) => {
    if (response && response.ok && response.type === "basic") {
      try {
        const cache = await cachePromise;
        await cache.put(cacheKey, response.clone());
      } catch (cacheError) {
        console.warn("LA2 could not cache this response; using network response:", cacheError);
      }
    }
    return response;
  }).catch(async () => {
    // Retry once for brief mobile-network interruptions before using cache.
    try {
      return await fetch(request);
    } catch {
      return null;
    }
  });

  event.waitUntil(networkPromise.then(() => undefined));
  event.respondWith((async () => {
    const cached = await cachedPromise.catch(() => null);
    const networkResponse = await networkPromise;
    if (networkResponse) return networkResponse;
    if (cached) return cached;

    return new Response("LA2 could not load this page because the connection request failed. Check your connection and try again.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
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

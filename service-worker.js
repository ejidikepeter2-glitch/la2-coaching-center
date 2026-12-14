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
const CACHE_NAME = "la2-coaching-v16";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/login.html",
  "/classroom.html",
  "/ai.html",
  "/ai-cloud.js",
  "/push.js",
  "/theme.css",
  "/theme.js",
  "/auth-guard.js",
  "/firebase-config.js",
  "/incoming-call.js",
  "/home.html",
  "/progress.html",
  "/inbox.html",
  "/community.html",
  "/profile.html",
  "/library.html",
  "/reader.html",
  "/announcements.html",
  "/about.html",
  "/admin.html",
  "/tutor-class.html",
  "/study-room.html",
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

// Serve the app shell and its own static files from cache immediately, then
// refresh the cache quietly. This prevents repeat visits from waiting on a
// slow mobile connection just to download unchanged HTML/CSS/JS again.
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/__/")) return;

  const isNavigation = request.mode === "navigate";
  const isStaticAsset = /\\.(?:html|js|css|svg|json|webmanifest|png|jpe?g|webp|ico|woff2?)$/i.test(url.pathname);
  if (!isNavigation && !isStaticAsset) return;

  const cacheKey = isNavigation
    ? new Request(url.origin + (url.pathname || "/"))
    : request;
  const cachePromise = caches.open(CACHE_NAME);
  const refreshPromise = cachePromise.then((cache) =>
    fetch(request).then((response) => {
      if (response && response.ok && response.type === "basic") {
        cache.put(cacheKey, response.clone()).catch(() => {});
      }
      return response;
    })
  );

  // Register background refresh while the fetch event is still being dispatched.
  event.waitUntil(refreshPromise.catch(() => {}));

  event.respondWith((async () => {
    try {
      const cache = await cachePromise;
      const cached = await cache.match(cacheKey) || await cache.match(request);
      // Return a saved copy immediately; the network refresh updates the next visit.
      if (cached) return cached;
      return await refreshPromise;
    } catch (error) {
      return new Response("You appear to be offline. Reconnect and reload LA2.", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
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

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

const CACHE_NAME = "la2-coaching-v15";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/login.html",
  "/classroom.html",
  "/ai.html",
  "/ai.html",
  "/ai-cloud.js",
  "/push.js",
  "/theme.css",
  "/theme.js",
  "/home.html",
  "/progress.html",
  "/inbox.html",
  "/community.html",
  "/profile.html",
  "/library.html",
  "/announcements.html",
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

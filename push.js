import { auth, db, firebaseConfig, fcmVapidKey } from "./firebase-config.js";
import { getMessaging, getToken, onMessage } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging.js";
import { doc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

let messaging;
export async function enableLA2Push(status = () => {}) {
  if (!("serviceWorker" in navigator) || !("Notification" in window)) throw new Error("Push notifications are not supported by this browser.");
  if (!fcmVapidKey || fcmVapidKey.length < 50) throw new Error("The Firebase Web Push certificate key has not been added to firebase-config.js yet.");
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in before enabling notifications.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notification permission was not granted.");
  const registration = await navigator.serviceWorker.register("./service-worker.js");
  messaging = getMessaging();
  const token = await getToken(messaging, { vapidKey: fcmVapidKey, serviceWorkerRegistration: registration });
  if (!token) throw new Error("Firebase did not return a notification token.");
  const tokenDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const tokenId = [...new Uint8Array(tokenDigest)].map(b => b.toString(16).padStart(2, "0")).join("");
  await setDoc(doc(db, "users", user.uid, "fcmTokens", tokenId), { token, platform: "web", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: true });
  onMessage(messaging, payload => {
    const title = payload.notification?.title || "LA2 Coaching Center";
    status(payload.notification?.body || "You have a new LA2 update.");
    if (document.visibilityState === "visible") {
      window.dispatchEvent(new CustomEvent("la2-foreground-notification", { detail: { title, body: payload.notification?.body || "" } }));
    }
  });
  return true;
}

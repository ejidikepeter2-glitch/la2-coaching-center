import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured.");
  return initializeApp({ credential: cert(JSON.parse(raw)) });
}

export default async function handler(request) {
  if (request.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: { "content-type": "application/json" } });
  try {
    const token = (request.headers.get("authorization") || "").startsWith("Bearer ") ? request.headers.get("authorization").slice(7) : "";
    if (!token) return new Response(JSON.stringify({ error: "Sign-in token required." }), { status: 401, headers: { "content-type": "application/json" } });
    const app = adminApp(), decoded = await getAuth(app).verifyIdToken(token);
    const body = await request.json().catch(() => ({})), callId = body.callId;
    if (typeof callId !== "string" || !callId || callId.length > 160) return new Response(JSON.stringify({ error: "A valid call reference is required." }), { status: 400, headers: { "content-type": "application/json" } });
    const db = getFirestore(app), callRef = db.collection("callSessions").doc(callId), callSnap = await callRef.get();
    if (!callSnap.exists) return new Response(JSON.stringify({ error: "Call invitation not found." }), { status: 404, headers: { "content-type": "application/json" } });
    const call = callSnap.data();
    if (call.callerUid !== decoded.uid || call.status !== "ringing") return new Response(JSON.stringify({ error: "You cannot send a notification for this call." }), { status: 403, headers: { "content-type": "application/json" } });
    const user = await db.collection("users").doc(call.calleeUid).get(), data = user.exists ? user.data() : {};
    const started = data.examStartedAt?.toDate?.().getTime?.() || 0;
    if (data.isTakingExam === true && started > 0 && Date.now() - started < 4 * 60 * 60 * 1000) return new Response(JSON.stringify({ sent: 0, reason: "Recipient is taking a CBT exam; call notification suppressed." }), { status: 200, headers: { "content-type": "application/json" } });
    const tokenSnap = await db.collection("users").doc(call.calleeUid).collection("fcmTokens").get();
    const docs = tokenSnap.docs.filter(d => typeof d.data().token === "string" && d.data().token);
    if (!docs.length) return new Response(JSON.stringify({ sent: 0, reason: "Recipient has not enabled push notifications." }), { status: 200, headers: { "content-type": "application/json" } });
    const profile = await db.collection("publicProfiles").doc(decoded.uid).get();
    const name = profile.exists ? (profile.data().displayName || decoded.name || "LA2 member") : (decoded.name || "LA2 member");
    const type = call.type === "video" ? "video" : "voice";
    const result = await getMessaging(app).sendEachForMulticast({ tokens: docs.map(d => d.data().token), data: { type: "incoming_call", title: "Incoming " + type + " call", body: name + " is calling you on LA2.", url: "/inbox.html?call=" + encodeURIComponent(callId), callId, callType: type }, webpush: { headers: { TTL: "45", Urgency: "high" } } });
    const invalid = [];
    result.responses.forEach((item, i) => { if (!item.success && ["messaging/registration-token-not-registered", "messaging/invalid-registration-token"].includes(item.error?.code)) invalid.push(docs[i]?.ref); });
    await Promise.all(invalid.filter(Boolean).map(ref => ref.delete()));
    return new Response(JSON.stringify({ sent: result.successCount, failed: result.failureCount }), { status: 200, headers: { "content-type": "application/json" } });
  } catch (error) {
    console.error("Incoming call push failed:", error);
    return new Response(JSON.stringify({ error: error.message || "Call notification delivery failed." }), { status: 500, headers: { "content-type": "application/json" } });
  }
}

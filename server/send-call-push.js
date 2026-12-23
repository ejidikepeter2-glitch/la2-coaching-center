import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { assertAccountAllowed } from "../api/_account-access.js";

function getAdmin() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured.");
  return initializeApp({ credential: cert(JSON.parse(raw)) });
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const authHeader = req.headers.authorization || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!idToken) return res.status(401).json({ error: "Sign-in token required." });
    const app = getAdmin();
    const decoded = await getAuth(app).verifyIdToken(idToken);
    const { callId } = req.body || {};
    if (typeof callId !== "string" || !callId || callId.length > 160) return res.status(400).json({ error: "A valid call reference is required." });
    const db = getFirestore(app);
    await assertAccountAllowed(db, decoded.uid);
    const callRef = db.collection("callSessions").doc(callId);
    const callSnap = await callRef.get();
    if (!callSnap.exists) return res.status(404).json({ error: "Call invitation not found." });
    const call = callSnap.data();
    if (call.callerUid !== decoded.uid || call.status !== "ringing") return res.status(403).json({ error: "You cannot send a notification for this call." });
    const recipientAccount = await db.collection("users").doc(call.calleeUid).get();
    const recipientData = recipientAccount.exists ? recipientAccount.data() : {};
    const examStartedAt = recipientData.examStartedAt?.toDate?.().getTime?.() || 0;
    const examStillActive = recipientData.isTakingExam === true && examStartedAt > 0 && Date.now() - examStartedAt < 4 * 60 * 60 * 1000;
    if (examStillActive) return res.status(200).json({ sent: 0, reason: "Recipient is taking a CBT exam; call notification suppressed." });
    const tokenSnap = await db.collection("users").doc(call.calleeUid).collection("fcmTokens").get();
    const tokenDocs = tokenSnap.docs.filter(d => typeof d.data().token === "string" && d.data().token);
    if (!tokenDocs.length) return res.status(200).json({ sent: 0, reason: "Recipient has not enabled push notifications." });
    const callerProfile = await db.collection("publicProfiles").doc(decoded.uid).get();
    const callerName = callerProfile.exists ? (callerProfile.data().displayName || decoded.name || "LA2 member") : (decoded.name || "LA2 member");
    const callType = call.type === "video" ? "video" : "voice";
    const url = "/inbox.html?call=" + encodeURIComponent(callId);
    const result = await getMessaging(app).sendEachForMulticast({
      tokens: tokenDocs.map(d => d.data().token),
      data: { type: "incoming_call", title: "Incoming " + callType + " call", body: callerName + " is calling you on LA2.", url, callId, callType },
      webpush: { headers: { TTL: "45", Urgency: "high" } }
    });
    const invalid = [];
    result.responses.forEach((response, index) => {
      if (!response.success && ["messaging/registration-token-not-registered", "messaging/invalid-registration-token"].includes(response.error?.code)) invalid.push(tokenDocs[index]?.ref);
    });
    await Promise.all(invalid.filter(Boolean).map(ref => ref.delete()));
    return res.status(200).json({ sent: result.successCount, failed: result.failureCount });
  } catch (error) {
    console.error("Incoming call push failed:", error);
    return res.status(500).json({ error: error.message || "Call notification delivery failed." });
  }
}
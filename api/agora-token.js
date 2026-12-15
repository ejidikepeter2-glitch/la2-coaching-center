import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import agoraToken from "agora-token";
import { assertAccountAllowed } from "./_account-access.js";

const { RtcTokenBuilder, RtcRole } = agoraToken;
function getAdmin() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured.");
  return initializeApp({ credential: cert(JSON.parse(raw)) });
}
export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  try {
    const bearer = req.headers.authorization || "";
    if (!bearer.startsWith("Bearer ")) return res.status(401).json({ error: "Sign in before joining a live class." });
    const app = getAdmin();
    const decoded = await getAuth(app).verifyIdToken(bearer.slice(7));
    await assertAccountAllowed(getFirestore(app), decoded.uid);
    const appId = process.env.AGORA_APP_ID;
    const appCertificate = process.env.AGORA_APP_CERTIFICATE;
    if (!appId || !appCertificate) return res.status(500).json({ error: "Missing AGORA_APP_ID or AGORA_APP_CERTIFICATE" });
    const channelName = String(req.query.channelName || "LA2-Live-Classroom").trim();
    if (!channelName || channelName.length > 64 || /[\u0000-\u001f]/.test(channelName)) return res.status(400).json({ error: "Invalid live-class channel." });
    const uid = 0, role = RtcRole.PUBLISHER, expirationInSeconds = 7200;
    const currentTimestamp = Math.floor(Date.now() / 1000);
    const privilegeExpiredTs = currentTimestamp + expirationInSeconds;
    const token = RtcTokenBuilder.buildTokenWithUid(appId, appCertificate, channelName, uid, role, expirationInSeconds, privilegeExpiredTs);
    return res.status(200).json({ appId, token, channelName });
  } catch (err) {
    const status = err?.statusCode || 500;
    return res.status(status).json({ error: err.message || "Token generation failed" });
  }
}

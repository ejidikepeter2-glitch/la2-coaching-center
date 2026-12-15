import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { assertAccountAllowed } from "./_account-access.js";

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
    await assertAccountAllowed(getFirestore(app), decoded.uid);

    const iceServers = [
      { urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }
    ];
    let turnConfigured = false;

    // Supply your own TURN service credentials through deployment environment variables.
    // TURN_URLS accepts a comma-separated list, e.g. turns:turn.example.com:5349?transport=tcp,turn:turn.example.com:3478?transport=udp
    const turnUrls = String(process.env.TURN_URLS || "").split(",").map(value => value.trim()).filter(Boolean);
    const turnUsername = process.env.TURN_USERNAME || "";
    const turnCredential = process.env.TURN_CREDENTIAL || "";
    if (turnUrls.length && turnUsername && turnCredential) {
      iceServers.push({ urls: turnUrls, username: turnUsername, credential: turnCredential });
      turnConfigured = true;
    }

    // Optional JSON form supports providers that issue multiple credential sets.
    if (process.env.TURN_SERVERS_JSON) {
      const configured = JSON.parse(process.env.TURN_SERVERS_JSON);
      if (!Array.isArray(configured) || configured.some(server =>
        !server || !(typeof server.urls === "string" || Array.isArray(server.urls)) ||
        !server.username || !server.credential
      )) throw new Error("TURN_SERVERS_JSON must be an array of authenticated ICE server objects.");
      iceServers.push(...configured);
      turnConfigured = true;
    }

    return res.status(200).json({ iceServers, turnConfigured });
  } catch (error) {
    console.error("LA2 RTC configuration failed:", error);
    return res.status(500).json({ error: error.message || "RTC configuration unavailable." });
  }
}

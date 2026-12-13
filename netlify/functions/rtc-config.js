import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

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
    await getAuth(adminApp()).verifyIdToken(token);
    const iceServers = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];
    const urls = String(process.env.TURN_URLS || "").split(",").map(x => x.trim()).filter(Boolean);
    if (urls.length && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
      iceServers.push({ urls, username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL });
    }
    if (process.env.TURN_SERVERS_JSON) {
      const extra = JSON.parse(process.env.TURN_SERVERS_JSON);
      if (!Array.isArray(extra) || extra.some(x => !x || !(typeof x.urls === "string" || Array.isArray(x.urls)) || !x.username || !x.credential)) throw new Error("TURN_SERVERS_JSON must be an array of authenticated ICE server objects.");
      iceServers.push(...extra);
    }
    return new Response(JSON.stringify({ iceServers, turnConfigured: iceServers.length > 1 }), { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch (error) {
    console.error("LA2 RTC configuration failed:", error);
    return new Response(JSON.stringify({ error: error.message || "RTC configuration unavailable." }), { status: 500, headers: { "content-type": "application/json" } });
  }
}

import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { v2 as cloudinary } from "cloudinary";
import { assertAccountAllowed } from "./_account-access.js";

function getAdmin() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured.");
  return initializeApp({ credential: cert(JSON.parse(raw)) });
}
function getCloudinary() {
  if (!process.env.CLOUDINARY_URL) throw new Error("CLOUDINARY_URL is not configured in Netlify or Vercel.");
  cloudinary.config({ secure: true });
}
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const token = (req.headers.authorization || "").startsWith("Bearer ") ? req.headers.authorization.slice(7) : "";
    if (!token) return res.status(401).json({ error: "Please sign in before uploading media." });
    const app = getAdmin(), user = await getAuth(app).verifyIdToken(token);
    await assertAccountAllowed(getFirestore(app), user.uid);
    const { action, threadId = "", mediaType = "image", publicId = "", format = "", purpose = "" } = req.body || {};
    const isVideo = mediaType === "video";
    if (purpose && purpose !== "profile") return res.status(400).json({ error: "Unsupported media purpose." });
    if (!["image", "video"].includes(mediaType)) return res.status(400).json({ error: "Unsupported media type." });
    if (threadId) {
      const thread = await getFirestore(app).collection("inboxThreads").doc(threadId).get();
      if (!thread.exists || !Array.isArray(thread.data()?.participantUids) || !thread.data().participantUids.includes(user.uid))
        return res.status(403).json({ error: "You must belong to this conversation to upload media." });
    }
    if (purpose === "profile" && threadId) return res.status(400).json({ error: "Profile pictures cannot be uploaded to a conversation." });
    const folder = purpose === "profile" ? `la2/profiles/${user.uid}` : (threadId ? `la2/inbox/${threadId}/${user.uid}` : `la2/ai/${user.uid}`);
    getCloudinary();
    if (action === "sign") {
      const timestamp = Math.floor(Date.now() / 1000);
      const id = `asset_${timestamp}_${Math.random().toString(36).slice(2, 12)}`;
      const params = { public_id: folder + "/" + id, timestamp, type: "authenticated" };
      const signature = cloudinary.utils.api_sign_request(params, cloudinary.config().api_secret);
      return res.status(200).json({ ...params, signature, apiKey: cloudinary.config().api_key, cloudName: cloudinary.config().cloud_name, resourceType: isVideo ? "video" : "image" });
    }
    if (action === "url") {
      const expected = folder + "/";
      if (typeof publicId !== "string" || !publicId.startsWith(expected) || publicId.length > 500)
        return res.status(403).json({ error: "This media does not belong to your account or conversation." });
      const url = cloudinary.url(publicId, { resource_type: isVideo ? "video" : "image", type: "authenticated", sign_url: true, secure: true, ...(format ? { format } : {}) });
      return res.status(200).json({ url });
    }
    return res.status(400).json({ error: "Unknown media action." });
  } catch (error) {
    console.error("LA2 Cloudinary media request failed:", error);
    return res.status(500).json({ error: error?.message || "Media service unavailable." });
  }
}
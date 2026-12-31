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

function cleanFileName(value) {
  return String(value || "book.pdf")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .toLowerCase()
    .slice(-100) || "book.pdf";
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const authHeader = req.headers.authorization || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!idToken) return res.status(401).json({ error: "Sign in before uploading a library PDF." });

    const app = getAdmin();
    const decoded = await getAuth(app).verifyIdToken(idToken);
    const db = getFirestore(app);
    await assertAccountAllowed(db, decoded.uid);
    const account = await db.collection("users").doc(decoded.uid).get();
    const role = String(account.data()?.role || "").toLowerCase();
    const isAdmin = role === "admin" || String(decoded.email || "").trim().toLowerCase() === "peterejidike53@gmail.com";
    if (!isAdmin) return res.status(403).json({ error: "Only LA2 Admins can upload library PDFs." });

    const { fileName, size, contentType } = req.body || {};
    const bytes = Number(size);
    if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > 50 * 1024 * 1024) {
      return res.status(400).json({ error: "PDF files must be larger than 0 bytes and no larger than 50 MB." });
    }
    if (contentType !== "application/pdf" || !/\.pdf$/i.test(String(fileName || ""))) {
      return res.status(400).json({ error: "Only PDF files are accepted." });
    }

    const supabaseUrl = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
    const supabaseKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
    const bucket = process.env.SUPABASE_LIBRARY_BUCKET || "la2-library";
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl) || !supabaseKey) {
      return res.status(503).json({ error: "Supabase storage is not configured yet. Add the Supabase URL and server secret to Vercel." });
    }

    const path = decoded.uid + "/" + crypto.randomUUID() + "-" + cleanFileName(fileName);
    const encodedPath = path.split("/").map(encodeURIComponent).join("/");
    const signEndpoint = supabaseUrl + "/storage/v1/object/upload/sign/" + encodeURIComponent(bucket) + "/" + encodedPath;
    const signResponse = await fetch(signEndpoint, {
      method: "POST",
      headers: {
        "apikey": supabaseKey,
        "Authorization": "Bearer " + supabaseKey,
        "Content-Type": "application/json",
        "x-upsert": "false"
      },
      body: "{}"
    });
    const signText = await signResponse.text();
    let signData = {};
    try { signData = signText ? JSON.parse(signText) : {}; } catch {}
    if (!signResponse.ok || typeof signData.url !== "string") {
      console.error("Supabase signed upload URL request failed:", signResponse.status, signData.message || signData.error || signText.slice(0, 300));
      return res.status(502).json({ error: "Supabase could not prepare the upload. Check that the la2-library bucket exists." });
    }

    const signedUrl = new URL(supabaseUrl + "/storage/v1" + signData.url).toString();
    const token = new URL(signedUrl).searchParams.get("token");
    if (!token) return res.status(502).json({ error: "Supabase did not return a valid upload token." });
    const publicUrl = supabaseUrl + "/storage/v1/object/public/" + encodeURIComponent(bucket) + "/" + encodedPath;
    return res.status(200).json({ uploadUrl: signedUrl, publicUrl, path });
  } catch (error) {
    console.error("Library upload authorization failed:", error);
    return res.status(500).json({ error: error.message || "Could not authorize this library upload." });
  }
}

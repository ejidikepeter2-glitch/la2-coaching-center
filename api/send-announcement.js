import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { assertAccountAllowed } from "./_account-access.js";

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured.");
  return initializeApp({ credential: cert(JSON.parse(raw)) });
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const bearer = req.headers.authorization || "";
    if (!bearer.startsWith("Bearer ")) return res.status(401).json({ error: "Sign-in token required." });
    const app = adminApp();
    const auth = getAuth(app);
    const decoded = await auth.verifyIdToken(bearer.slice(7));
    const db = getFirestore(app);
    await assertAccountAllowed(db, decoded.uid);
    const userSnap = await db.collection("users").doc(decoded.uid).get();
    const isOwner = String(decoded.email || "").toLowerCase() === "peterejidike53@gmail.com";
    const role = String(userSnap.data()?.role || "").toLowerCase();
    if (!isOwner && !["tutor","admin"].includes(role)) return res.status(403).json({ error: "Only LA2 tutors can publish announcements." });

    const { title, body, category = "Announcement", link = "/announcements.html" } = req.body || {};
    const cleanTitle = String(title || "").trim().slice(0, 100);
    const cleanBody = String(body || "").trim().slice(0, 1200);
    if (!cleanTitle || !cleanBody) return res.status(400).json({ error: "A title and announcement message are required." });
    const doc = await db.collection("announcements").add({
      title: cleanTitle, body: cleanBody, category: String(category).slice(0, 40),
      link: String(link).startsWith("/") ? String(link).slice(0, 200) : "/announcements.html",
      createdBy: decoded.uid, createdByName: decoded.name || decoded.email || "LA2 Tutor",
      createdAt: new Date()
    });

    const tokenSnap = await db.collectionGroup("fcmTokens").get();
    const tokens = tokenSnap.docs.map(d => d.data().token).filter(t => typeof t === "string" && t);
    let sent = 0;
    for (let i = 0; i < tokens.length; i += 500) {
      const batch = tokens.slice(i, i + 500);
      const result = await getMessaging(app).sendEachForMulticast({
        tokens: batch,
        notification: { title: cleanTitle, body: cleanBody.slice(0, 160) },
        data: { url: link, announcementId: doc.id },
        webpush: { fcmOptions: { link: `https://la2-coaching-center.vercel.app${link}` } }
      });
      sent += result.successCount;
    }
    return res.status(200).json({ ok: true, announcementId: doc.id, pushSent: sent, devices: tokens.length });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Announcement could not be published." });
  }
}

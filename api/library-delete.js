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
    if (!idToken) return res.status(401).json({ error: "Sign in before deleting a library resource." });

    const app = getAdmin();
    const decoded = await getAuth(app).verifyIdToken(idToken);
    const db = getFirestore(app);
    await assertAccountAllowed(db, decoded.uid);
    const account = await db.collection("users").doc(decoded.uid).get();
    const role = String(account.data()?.role || "").toLowerCase();
    const isTutor = role === "tutor" || role === "admin" || String(decoded.email || "").trim().toLowerCase() === "peterejidike53@gmail.com";
    if (!isTutor) return res.status(403).json({ error: "Only LA2 tutors and admins can delete library resources." });

    const bookId = String(req.body?.bookId || "").trim();
    if (!bookId || bookId.length > 180 || bookId.includes("/")) {
      return res.status(400).json({ error: "A valid library resource ID is required." });
    }
    const bookRef = db.collection("libraryBooks").doc(bookId);
    const bookSnap = await bookRef.get();
    if (!bookSnap.exists) return res.status(404).json({ error: "This resource is no longer in the library." });

    const book = bookSnap.data() || {};
    const supabaseUrl = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
    const supabaseKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
    const bucket = process.env.SUPABASE_LIBRARY_BUCKET || "la2-library";
    const resourceUrl = String(book.url || "");
    let removedFile = false;

    // Only remove objects that belong to this configured public Supabase bucket.
    if (resourceUrl.includes("/storage/v1/object/public/")) {
      if (!supabaseUrl || !supabaseKey) {
        return res.status(503).json({ error: "Supabase storage credentials are missing. The book was kept so its PDF is not orphaned." });
      }
      try {
        const parsed = new URL(resourceUrl);
        const prefix = "/storage/v1/object/public/" + bucket + "/";
        if (parsed.protocol !== "https:" || parsed.origin !== new URL(supabaseUrl).origin || !parsed.pathname.startsWith(prefix)) {
          return res.status(400).json({ error: "The stored PDF does not match the configured library bucket. The book was kept." });
        }
        const objectPath = parsed.pathname.slice(prefix.length).split("/").map(decodeURIComponent).join("/");
        const segments = objectPath.split("/");
        if (!objectPath || segments.some(part => !part || part === "." || part === "..")) {
          return res.status(400).json({ error: "The stored PDF path is invalid; the resource was not deleted." });
        }
        const storageResponse = await fetch(supabaseUrl + "/storage/v1/object/" + encodeURIComponent(bucket), {
          method: "DELETE",
          headers: {
            "apikey": supabaseKey,
            "Authorization": "Bearer " + supabaseKey,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ prefixes: [objectPath] })
        });
        if (!storageResponse.ok && storageResponse.status !== 404) {
          const detail = await storageResponse.text().catch(() => "");
          console.error("Supabase library file deletion failed:", storageResponse.status, detail.slice(0, 300));
          return res.status(502).json({ error: "The PDF could not be removed from storage, so the library record was kept." });
        }
        removedFile = storageResponse.status !== 404;
      } catch (storageError) {
        console.error("Library storage cleanup failed:", storageError);
        return res.status(502).json({ error: "Could not verify the stored PDF location. The library record was kept." });
      }
    }

    await bookRef.delete();
    return res.status(200).json({ success: true, removedFile });
  } catch (error) {
    console.error("Library resource deletion failed:", error);
    return res.status(500).json({ error: error.message || "Could not delete this library resource." });
  }
}

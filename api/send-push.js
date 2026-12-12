import admin from "firebase-admin";

function getAdmin() {
  if (!admin.apps.length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured.");
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
  }
  return admin;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const authHeader = req.headers.authorization || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!idToken) return res.status(401).json({ error: "Sign-in token required." });
    const firebase = getAdmin();
    const decoded = await firebase.auth().verifyIdToken(idToken);
    const { threadId, message, messageId } = req.body || {};
    if (typeof threadId !== "string" || typeof messageId !== "string" || typeof message !== "string" || !threadId || !messageId || !message.trim()) {
      return res.status(400).json({ error: "A thread and message are required." });
    }
    const db = firebase.firestore();
    const threadRef = db.collection("inboxThreads").doc(threadId);
    const threadSnap = await threadRef.get();
    if (!threadSnap.exists) return res.status(404).json({ error: "Conversation not found." });
    const thread = threadSnap.data();
    const members = Array.isArray(thread.participantUids) ? thread.participantUids : [];
    if (!members.includes(decoded.uid)) return res.status(403).json({ error: "You are not a participant in this conversation." });
    const messageSnap = await threadRef.collection("messages").doc(messageId).get();
    if (!messageSnap.exists || messageSnap.data().senderUid !== decoded.uid || messageSnap.data().text !== message) {
      return res.status(403).json({ error: "Message verification failed." });
    }
    const recipientUid = members.find(uid => uid !== decoded.uid);
    if (!recipientUid) return res.status(400).json({ error: "No recipient found." });
    const tokenSnap = await db.collection("users").doc(recipientUid).collection("fcmTokens").get();
    const tokenDocs = tokenSnap.docs.filter(d => typeof d.data().token === "string" && d.data().token);
    const tokens = tokenDocs.map(d => d.data().token);
    if (!tokens.length) return res.status(200).json({ sent: 0, reason: "Recipient has not enabled push notifications." });
    const senderName = thread.participantNames?.[decoded.uid] || decoded.name || decoded.email || "LA2 member";
    const result = await firebase.messaging().sendEachForMulticast({
      tokens,
      notification: { title: senderName, body: message.trim().slice(0, 160) },
      data: { url: "/inbox.html", threadId },
      webpush: { fcmOptions: { link: "https://la2-coaching-center.vercel.app/inbox.html" } }
    });
    const invalid = [];
    result.responses.forEach((r, i) => {
      if (!r.success && ["messaging/registration-token-not-registered", "messaging/invalid-registration-token"].includes(r.error?.code)) invalid.push(tokenDocs[i]?.ref);
    });
    await Promise.all(invalid.filter(Boolean).map(ref => ref.delete()));
    return res.status(200).json({ sent: result.successCount });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Push delivery failed." });
  }
}

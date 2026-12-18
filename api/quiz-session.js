import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { assertAccountAllowed } from "./_account-access.js";

function getAdmin() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured.");
  return initializeApp({ credential: cert(JSON.parse(raw)), storageBucket: "jamb-cbt-mock.firebasestorage.app" });
}
function publicQuiz(data) {
  return {
    title: String(data.title || "LA2 Practice Quiz"),
    description: String(data.description || "Answer once. Your result appears when the quiz is complete."),
    questions: (data.questions || []).map(q => ({
      question: String(q.question || ""),
      options: q.options.map(option => String(option)),
      diagram: typeof q.diagram === "string" ? q.diagram.slice(0, 5000) : "",
      imageUrl: /^https:\/\/(?:firebasestorage\.googleapis\.com|res\.cloudinary\.com)\//i.test(String(q.imageUrl || "")) ? String(q.imageUrl).slice(0, 2000) : "",
      imageError: String(q.imageError || "").slice(0, 260)
    }))
  };
}
function quizResult(session, attempts, uid) {
  if (!session.participantUids.every(id => attempts[id])) return null;
  const attempt = attempts[uid];
  if (!attempt) return null;
  const answers = session.questions.map((q, i) => {
    const chosen = Number(attempt.answers[i] ?? -1);
    const answerIndex = Number(session.answerKey[i].answerIndex);
    return {
      chosen,
      answerIndex,
      correct: chosen === answerIndex,
      explanation: String(session.answerKey[i].explanation || "")
    };
  });
  return { score: answers.filter(a => a.correct).length, total: answers.length, answers };
}
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const token = (req.headers.authorization || "").startsWith("Bearer ") ? req.headers.authorization.slice(7) : "";
    if (!token) return res.status(401).json({ error: "Please sign in." });
    const app = getAdmin();
    const decoded = await getAuth(app).verifyIdToken(token);
    const db = getFirestore(app);
    await assertAccountAllowed(db, decoded.uid);
    const body = req.body || {};
    const action = String(body.action || "");
    const sessionId = String(body.sessionId || "");
    if (!/^[A-Za-z0-9_-]{10,80}$/.test(sessionId)) return res.status(400).json({ error: "Invalid quiz session." });
    const sessionRef = db.collection("quizSessions").doc(sessionId);
    const sessionSnap = await sessionRef.get();
    if (!sessionSnap.exists) return res.status(404).json({ error: "This quiz is no longer available." });
    const session = sessionSnap.data();
    if (!Array.isArray(session.participantUids) || !session.participantUids.includes(decoded.uid)) {
      return res.status(403).json({ error: "You are not a participant in this quiz." });
    }
    const attemptsRef = sessionRef.collection("attempts");
    if (action === "submit") {
      const answers = body.answers;
      if (!Array.isArray(answers) || answers.length !== session.questions.length ||
          answers.some(value => !Number.isInteger(Number(value)) || Number(value) < -1 || Number(value) > 3)) {
        return res.status(400).json({ error: "Please submit one answer for every question." });
      }
      const ownAttemptRef = attemptsRef.doc(decoded.uid);
      await db.runTransaction(async tx => {
        const existing = await tx.get(ownAttemptRef);
        if (existing.exists) throw new Error("You have already submitted this quiz. A second attempt is not allowed.");
        tx.create(ownAttemptRef, { uid: decoded.uid, answers: answers.map(Number), submittedAt: FieldValue.serverTimestamp() });
      });
    } else if (action !== "get" && action !== "status") {
      return res.status(400).json({ error: "Unknown quiz action." });
    }
    const attemptSnaps = await attemptsRef.get();
    const attempts = {};
    attemptSnaps.docs.forEach(doc => { attempts[doc.id] = doc.data(); });
    const complete = session.participantUids.every(uid => attempts[uid]);
    const result = complete ? quizResult(session, attempts, decoded.uid) : null;
    const payload = { submitted: !!attempts[decoded.uid], submittedAnswers: attempts[decoded.uid]?.answers || null, otherSubmitted: session.participantUids.some(uid => uid !== decoded.uid && !!attempts[uid]), complete, result, mode: session.mode || "private" };
    if (action === "get") payload.quiz = publicQuiz(session);
    return res.status(200).json(payload);
  } catch (error) {
    const message = error?.message || "Quiz request failed.";
    if (message.includes("already submitted")) return res.status(409).json({ error: message });
    console.error("LA2 quiz session error:", error);
    return res.status(500).json({ error: "Could not process this quiz right now. Please try again." });
  }
}

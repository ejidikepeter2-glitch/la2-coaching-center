const { requireUser, sendError } = require("../_lib/firebase-admin");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }
  try {
    const { app, decoded } = await requireUser(req);
    const examCode = String(req.query.examCode || "").trim().toUpperCase();
    if (!/^[A-Z0-9_-]{2,40}$/.test(examCode)) return res.status(400).json({ error: "Invalid exam code." });

    const db = app.firestore();
    const profileSnap = await db.collection("students").doc(decoded.uid).get();
    if (!profileSnap.exists) return res.status(403).json({ error: "Candidate profile not found." });
    const profile = profileSnap.data();
    const candidateCode = String(profile.candidateCode || "").trim().toUpperCase();
    if (!/^[A-Z0-9_-]{1,40}$/.test(candidateCode)) {
      return res.status(403).json({ error: "Candidate registration code is missing or invalid." });
    }

    const examSnap = await db.collection("exams").doc(examCode).get();
    if (!examSnap.exists) return res.status(404).json({ error: "Exam not found." });
    const resultSnap = await db.collection("results").doc(`${examCode}_${candidateCode}`).get();
    if (!resultSnap.exists || resultSnap.data().uid !== decoded.uid) {
      return res.status(404).json({ error: "No result record found for this account and exam." });
    }
    const result = resultSnap.data();
    const submittedAt = result.submittedAt && typeof result.submittedAt.toDate === "function"
      ? { seconds: Math.floor(result.submittedAt.toDate().getTime() / 1000) }
      : null;

    if (examSnap.data().resultsReleased !== true) {
      return res.status(200).json({
        status: "pending",
        examCode,
        studentName: result.studentName || "Candidate",
        studentCode: result.studentCode || candidateCode,
        submittedAt
      });
    }

    const [questionsSnap, keysSnap] = await Promise.all([
      db.collection("questions").where("examCode", "==", examCode).get(),
      db.collection("answer_keys").where("examCode", "==", examCode).get()
    ]);
    const keys = new Map();
    keysSnap.forEach((doc) => keys.set(doc.id, doc.data()));
    const corrections = [];
    questionsSnap.forEach((doc) => {
      const q = doc.data();
      const key = keys.get(doc.id) || {};
      const chosen = result.answers && result.answers[doc.id] ? result.answers[doc.id] : "";
      corrections.push({
        subject: q.subject || "",
        questionText: q.questionText || "",
        chosen,
        correctOption: key.correctOption || "",
        explanation: key.explanation || "No explanation provided."
      });
    });

    return res.status(200).json({
      status: "released",
      result: {
        ...result,
        submittedAt,
        corrections
      }
    });
  } catch (error) {
    return sendError(res, error);
  }
};

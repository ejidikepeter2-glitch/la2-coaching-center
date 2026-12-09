const { requireUser, sendError } = require("../_lib/firebase-admin");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }
  try {
    const { app } = await requireUser(req);
    const examCode = String(req.query.examCode || "").trim().toUpperCase();
    if (!/^[A-Z0-9_-]{2,40}$/.test(examCode)) return res.status(400).json({ error: "Invalid exam code." });
    const db = app.firestore();
    const exam = await db.collection("exams").doc(examCode).get();
    if (!exam.exists || exam.data().resultsReleased !== true) {
      return res.status(403).json({ error: "The leaderboard is not released." });
    }
    const snap = await db.collection("results").where("examCode", "==", examCode).get();
    const rows = snap.docs.map((doc) => {
      const d = doc.data();
      return {
        studentName: String(d.studentName || "Candidate"),
        studentCode: String(d.studentCode || ""),
        totalScore: Number(d.totalScore || 0),
        submittedAt: d.submittedAt && typeof d.submittedAt.toDate === "function"
          ? { seconds: Math.floor(d.submittedAt.toDate().getTime() / 1000) }
          : null
      };
    });
    rows.sort((a, b) => b.totalScore - a.totalScore || (a.submittedAt?.seconds || 0) - (b.submittedAt?.seconds || 0));
    let position = 0, previous = null;
    rows.forEach((row, index) => {
      if (row.totalScore !== previous) { position = index + 1; previous = row.totalScore; }
      row.position = position;
    });
    return res.status(200).json({ rows });
  } catch (error) {
    return sendError(res, error);
  }
};

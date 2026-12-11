const { Timestamp } = require("firebase-admin/firestore");
const { requireUser, sendError } = require("../_lib/firebase-admin");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  try {
    const { db, decoded } = await requireUser(req);
    const uid = decoded.uid;
    const examCode = String((req.body || {}).examCode || "").trim().toUpperCase();
    const answers = (req.body || {}).answers;
    const submitReason = ["manual", "time", "minimized", "left_page"].includes((req.body || {}).submitReason)
      ? (req.body || {}).submitReason : "manual";

    if (!/^[A-Z0-9_-]{2,40}$/.test(examCode)) {
      return res.status(400).json({ error: "Invalid exam code." });
    }
    if (!answers || typeof answers !== "object" || Array.isArray(answers) || Object.keys(answers).length > 500) {
      return res.status(400).json({ error: "Invalid answer submission." });
    }
    for (const [questionId, option] of Object.entries(answers)) {
      if (!/^[A-Za-z0-9_-]{1,150}$/.test(questionId) || !["A", "B", "C", "D"].includes(option)) {
        return res.status(400).json({ error: "One or more answers are invalid." });
      }
    }

    const studentSnap = await db.collection("students").doc(uid).get();
    if (!studentSnap.exists) return res.status(403).json({ error: "Complete your candidate profile before taking an exam." });
    const student = studentSnap.data();
    const candidateCode = String(student.candidateCode || "").trim().toUpperCase();
    if (!/^[A-Z0-9_-]{1,40}$/.test(candidateCode)) {
      return res.status(403).json({ error: "Your candidate registration code is missing or invalid. Contact LA2 support." });
    }

    const examSnap = await db.collection("exams").doc(examCode).get();
    if (!examSnap.exists || examSnap.data().isOpenForExam !== true) {
      return res.status(409).json({ error: "This examination is not currently open." });
    }

    const questionSnap = await db.collection("questions").where("examCode", "==", examCode).get();
    if (questionSnap.empty) return res.status(409).json({ error: "This exam has no questions available." });

    const questionMap = new Map();
    const subjectTotals = {};
    const subjectCorrect = {};
    questionSnap.forEach((doc) => {
      const q = doc.data();
      if (typeof q.subject !== "string" || !q.subject.trim()) return;
      questionMap.set(doc.id, q);
      subjectTotals[q.subject] = (subjectTotals[q.subject] || 0) + 1;
      subjectCorrect[q.subject] = subjectCorrect[q.subject] || 0;
    });
    if (!questionMap.size) return res.status(409).json({ error: "Exam question data is incomplete." });

    const answerIds = Object.keys(answers);
    if (answerIds.some((id) => !questionMap.has(id))) {
      return res.status(400).json({ error: "Submission contains answers for questions outside this exam." });
    }

    const keySnap = await db.collection("answer_keys").where("examCode", "==", examCode).get();
    const keys = new Map();
    keySnap.forEach((snap) => keys.set(snap.id, snap.data()));
    const missingKeys = [...questionMap.keys()].filter((id) => {
      const key = keys.get(id);
      return !key || !["A", "B", "C", "D"].includes(key.correctOption);
    });
    if (missingKeys.length) {
      return res.status(409).json({ error: "This exam's answer key is incomplete. Please contact the tutor; no result was submitted." });
    }

    for (const [id, q] of questionMap.entries()) {
      const key = keys.get(id);
      if (key && answers[id] === key.correctOption) {
        subjectCorrect[q.subject] = (subjectCorrect[q.subject] || 0) + 1;
      }
    }

    const subjectScores = {};
    let sumScaled = 0;
    const subjects = Object.keys(subjectTotals).sort();
    for (const subject of subjects) {
      const scaled = Math.round((subjectCorrect[subject] / subjectTotals[subject]) * 100);
      subjectScores[subject] = scaled;
      sumScaled += scaled;
    }
    const totalScore = subjects.length
      ? Math.round((sumScaled / (subjects.length * 100)) * 400)
      : 0;

    const resultId = `${examCode}_${candidateCode}`;
    const resultRef = db.collection("results").doc(resultId);
    const now = Timestamp.now();
    const result = {
      uid,
      examCode,
      studentName: String(student.fullName || decoded.name || "Candidate"),
      studentCode: candidateCode,
      candidateDetails: {
        age: student.age || "",
        phone: student.phone || "",
        gender: student.gender || "",
        state: student.state || "",
        school: student.school || "",
        photoUrl: student.photoUrl || ""
      },
      answers,
      subjectScores,
      totalScore,
      submitReason,
      submittedAt: now,
      gradingVersion: 2
    };

    await db.runTransaction(async (transaction) => {
      const existing = await transaction.get(resultRef);
      if (existing.exists) {
        const error = new Error("A submission already exists for this candidate and exam.");
        error.status = 409;
        throw error;
      }
      transaction.create(resultRef, result);
    });

    return res.status(200).json({
      success: true,
      result: { examCode, candidateCode, subjectScores, totalScore, submittedAt: now.toDate().toISOString() }
    });
  } catch (error) {
    return sendError(res, error);
  }
};

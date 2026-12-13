export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "GEMINI_API_KEY is missing in Vercel Environment Variables."
    });
  }

  try {
    const { message = "", subject = "General", history = [], image = null } = req.body || {};
    const cleanMessage = String(message || "").trim();
    const hasImage =
      image &&
      typeof image.base64 === "string" &&
      image.base64.length > 0 &&
      typeof image.mimeType === "string" &&
      image.mimeType.startsWith("image/");

    if (!cleanMessage && !hasImage) {
      return res.status(400).json({ error: "Enter a question or attach an image." });
    }

    const contents = [
      ...history.slice(-10).map((item) => ({
        role: item.role === "model" ? "model" : "user",
        parts: [{ text: String(item.text || "") }]
      }))
    ];

    const currentParts = [];
    if (hasImage) {
      currentParts.push({
        inlineData: {
          mimeType: image.mimeType,
          data: image.base64
        }
      });
    }
    currentParts.push({
      text: cleanMessage || "Read the question in this image and solve it step-by-step for a JAMB/WAEC candidate."
    });

    contents.push({
      role: "user",
      parts: currentParts
    });

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: `You are the LA2 Coaching Center AI STUDY TUTOR. Your main job is to help Nigerian learners prepare for JAMB, WAEC and NECO. Stay focused on school subjects, lessons, past questions, revision, exam techniques and study planning. If a student asks an unrelated casual question, briefly redirect them toward learning while remaining polite. SUBJECT: ${subject}.\n\nTEACHING STYLE: Be patient, encouraging and precise. Explain at a clear secondary-school level. For maths, physics and chemistry calculations, show the formula, identify values, substitute, calculate step by step, include units and clearly state the final answer. For theory questions, use a short definition followed by well-organised points and examples. Do not invent a question from an image. Inspect the uploaded image itself; if it is a phone notification, unrelated picture, blurry, cropped or unreadable, say what you can actually identify and ask the student to upload the correct clear question. If there are multiple questions, ask which number they want solved unless they clearly request all. If information is missing, ask one short clarification instead of guessing.\n\nFORMATTING: Use Markdown headings, readable paragraphs, numbered steps and bullet points. Put equations in KaTeX-compatible LaTeX using \\( ... \\) inline or \\[ ... \\] for display equations. Never output raw HTML. Avoid excessive headings or unnecessarily long answers. Finish worked questions with **Final Answer:**.\n\nStudent memory: ${String(req.body?.memory || "").slice(0, 5000)}`
              }
            ]
          },
          contents
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.error?.message || "Gemini API error."
      });
    }

    const reply =
      data?.candidates?.[0]?.content?.parts
        ?.map((part) => part.text || "")
        .join("")
        .trim() || "";

    if (!reply) {
      return res.status(502).json({ error: "No reply returned from AI." });
    }

    return res.status(200).json({ reply });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || "Server error while contacting AI Tutor."
    });
  }
}

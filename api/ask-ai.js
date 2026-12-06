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
    const { message, subject = "General", history = [] } = req.body || {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: "Message is required." });
    }

    const contents = [
      ...history.slice(-10).map((item) => ({
        role: item.role === "model" ? "model" : "user",
        parts: [{ text: String(item.text || "") }]
      })),
      {
        role: "user",
        parts: [{ text: String(message) }]
      }
    ];

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: `You are the LA2 Coaching Center AI Study Tutor for Nigerian students preparing for JAMB, WAEC, and NECO. Current subject focus: ${subject}. Explain concepts clearly, step-by-step, with worked examples and encouraging, concise formatting.`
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

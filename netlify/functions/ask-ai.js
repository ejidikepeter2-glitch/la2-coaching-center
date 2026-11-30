export async function handler(event) {
  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "Method not allowed" })
    };
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        error: "GEMINI_API_KEY is not set in Netlify Environment Variables."
      })
    };
  }

  try {
    const { message, subject = "General", history = [] } = JSON.parse(event.body || "{}");

    if (!message || !String(message).trim()) {
      return {
        statusCode: 400,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ error: "Please enter a study question." })
      };
    }

    const systemInstruction =
      `You are the official AI Study Tutor for LA2 Coaching Center. ` +
      `Current focus subject: ${subject}. ` +
      `Explain concepts clearly, show step-by-step worked solutions for math/science/exam questions, ` +
      `and keep explanations encouraging, structured, and easy for students to follow.`;

    const contents = [];
    if (Array.isArray(history)) {
      for (const item of history.slice(-8)) {
        if (item && (item.role === "user" || item.role === "model") && item.text) {
          contents.push({
            role: item.role,
            parts: [{ text: String(item.text) }]
          });
        }
      }
    }

    contents.push({
      role: "user",
      parts: [{ text: String(message).trim() }]
    });

    const endpoint =
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent";

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }]
        },
        contents,
        generationConfig: {
          temperature: 0.5,
          maxOutputTokens: 1200
        }
      })
    });

    const data = await response.json();

    if (!response.ok) {
      return {
        statusCode: response.status,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          error: data?.error?.message || "Gemini API request failed."
        })
      };
    }

    const reply =
      data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || "")
        .join("")
        .trim() || "No response generated.";

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reply })
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: err.message || "Server error" })
    };
  }
}

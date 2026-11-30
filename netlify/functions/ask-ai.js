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

    // Try primary model first, then lighter/alternative models if busy or unavailable
    const candidateModels = [
      "gemini-3.8-flash",
      "gemini-2.5-flash-lite",
      "gemini-2.5-flash"
    ];

    const payload = JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemInstruction }]
      },
      contents,
      generationConfig: {
        temperature: 0.5,
        maxOutputTokens: 1200
      }
    });

    let lastError = "Gemini API request failed.";
    let lastStatus = 503;

    for (const model of candidateModels) {
      const endpoint =
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

      // Up to 2 quick attempts per model on temporary overload (429 / 503)
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey
          },
          body: payload
        });

        const data = await response.json();

        if (response.ok) {
          const reply =
            data?.candidates?.[0]?.content?.parts
              ?.map((p) => p.text || "")
              .join("")
              .trim() || "No response generated.";

          return {
            statusCode: 200,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reply, modelUsed: model })
          };
        }

        lastStatus = response.status;
        lastError = data?.error?.message || `Request failed with ${model}.`;

        const isBusy =
          response.status === 429 ||
          response.status === 503 ||
          /high demand|overloaded|unavailable/i.test(lastError);

        if (!isBusy) {
          return {
            statusCode: response.status,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ error: lastError })
          };
        }

        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 600));
        }
      }
    }

    return {
      statusCode: lastStatus,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        error: `Models are busy right now (${lastError}). Please tap Send again in a moment.`
      })
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: err.message || "Server error" })
    };
  }
}

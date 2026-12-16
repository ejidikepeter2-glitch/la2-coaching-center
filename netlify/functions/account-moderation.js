import accountModerationHandler from "../../api/account-moderation.js";

export default async function handler(request) {
  let body = {};
  try {
    body = await request.json();
  } catch (_) {
    return new Response(JSON.stringify({ error: "Invalid request body." }), {
      status: 400,
      headers: { "Content-Type": "application/json" }
    });
  }

  const headers = Object.fromEntries(request.headers.entries());
  const req = {
    method: request.method,
    headers,
    body
  };

  let statusCode = 200;
  let responseBody = {};
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(value) {
      responseBody = value;
      return this;
    }
  };

  await accountModerationHandler(req, res);

  return new Response(JSON.stringify(responseBody), {
    status: statusCode,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    }
  });
}

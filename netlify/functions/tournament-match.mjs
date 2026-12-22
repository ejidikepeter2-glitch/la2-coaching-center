import tournamentMatchHandler from "../../api/tournament-match.js";

export default async function handler(request) {
  let body = {};
  if (request.method === "POST") {
    try { body = await request.json(); } catch { body = {}; }
  }
  let statusCode = 200, responseBody = {};
  const req = { method: request.method, headers: Object.fromEntries(request.headers.entries()), body };
  const res = {
    status(code) { statusCode = code; return this; },
    json(value) { responseBody = value; return this; }
  };
  await tournamentMatchHandler(req, res);
  return new Response(JSON.stringify(responseBody), {
    status: statusCode,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

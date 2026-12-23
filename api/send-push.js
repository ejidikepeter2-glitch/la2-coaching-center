import messagePushHandler from "../server/send-push.js";
import callPushHandler from "../server/send-call-push.js";

// Preserve both public endpoints while serving them through one Vercel Function.
export default async function handler(req, res) {
  let route = req.query?.handler;
  if (Array.isArray(route)) route = route[0];
  if (!route && req.url) {
    try { route = new URL(req.url, "http://localhost").searchParams.get("handler"); }
    catch { route = ""; }
  }
  if (route === "call") return callPushHandler(req, res);
  return messagePushHandler(req, res);
}

import tournamentHandler from "../server/tournament.js";
import tournamentMatchHandler from "../server/tournament-match.js";

// Keep both public API URLs working while using a single Vercel Function.
export default async function handler(req, res) {
  let route = req.query?.handler;
  if (Array.isArray(route)) route = route[0];
  if (!route && req.url) {
    try { route = new URL(req.url, "http://localhost").searchParams.get("handler"); }
    catch { route = ""; }
  }
  if (route === "match") return tournamentMatchHandler(req, res);
  return tournamentHandler(req, res);
}

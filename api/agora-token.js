const { RtcTokenBuilder, RtcRole } = require("agora-token");
const { requireUser, sendError } = require("./_lib/firebase-admin");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }

  try {
    const { decoded } = await requireUser(req);
    const allowed = decoded.superAdmin === true
      || decoded.admin === true
      || decoded.tutor === true
      || String(decoded.email || "").toLowerCase() === "peterejidike53@gmail.com";
    if (!allowed) return res.status(403).json({ error: "Tutor or administrator access required." });

    const appId = process.env.AGORA_APP_ID;
    const appCertificate = process.env.AGORA_APP_CERTIFICATE;
    if (!appId || !appCertificate) {
      return res.status(503).json({ error: "Live classroom service is not configured." });
    }

    const channelName = String((req.query || {}).channelName || "LA2-Live-Classroom").trim();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(channelName)) {
      return res.status(400).json({ error: "Invalid classroom channel." });
    }

    const uid = 0;
    const expirationInSeconds = 7200;
    const currentTimestamp = Math.floor(Date.now() / 1000);
    const privilegeExpiredTs = currentTimestamp + expirationInSeconds;
    const token = RtcTokenBuilder.buildTokenWithUid(
      appId, appCertificate, channelName, uid, RtcRole.PUBLISHER,
      expirationInSeconds, privilegeExpiredTs
    );
    return res.status(200).json({ appId, token, channelName });
  } catch (error) {
    return sendError(res, error);
  }
};

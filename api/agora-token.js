const { RtcTokenBuilder, RtcRole } = require("agora-token");

module.exports = async function handler(req, res) {
  const appId = process.env.AGORA_APP_ID;
  const appCertificate = process.env.AGORA_APP_CERTIFICATE;

  if (!appId || !appCertificate) {
    return res.status(500).json({ error: "Missing AGORA_APP_ID or AGORA_APP_CERTIFICATE" });
  }

  const channelName = String(req.query.channelName || "LA2-Live-Classroom").trim();
  const uid = 0;
  const role = RtcRole.PUBLISHER;
  const expirationInSeconds = 7200;
  const currentTimestamp = Math.floor(Date.now() / 1000);
  const privilegeExpiredTs = currentTimestamp + expirationInSeconds;

  try {
    const token = RtcTokenBuilder.buildTokenWithUid(
      appId,
      appCertificate,
      channelName,
      uid,
      role,
      expirationInSeconds,
      privilegeExpiredTs
    );

    return res.status(200).json({ appId, token, channelName });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Token generation failed" });
  }
};

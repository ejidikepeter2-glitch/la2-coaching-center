const admin = require("firebase-admin");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");

function getAdminApp() {
  if (admin.apps.length) return admin.app();

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) {
    const error = new Error("Server Firebase credentials are not configured.");
    error.code = "CONFIG_MISSING";
    throw error;
  }

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(raw);
    if (serviceAccount.project_id !== "jamb-cbt-mock" || !serviceAccount.client_email || !serviceAccount.private_key) {
      const error = new Error("The Firebase service account does not match the LA2 project.");
      error.code = "CONFIG_INVALID";
      throw error;
    }
    serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, "\n");
  } catch {
    const error = new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON.");
    error.code = "CONFIG_INVALID";
    throw error;
  }

  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: serviceAccount.project_id
  });
  return admin.app();
}

async function requireUser(req) {
  const header = String(req.headers.authorization || "");
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    const error = new Error("Sign in is required.");
    error.status = 401;
    throw error;
  }
  const app = getAdminApp();
  try {
    const auth = getAuth(app);
    const decoded = await auth.verifyIdToken(match[1]);
    return { app, auth, db: getFirestore(app), decoded };
  } catch {
    const error = new Error("Your session is invalid or expired. Sign in again.");
    error.status = 401;
    throw error;
  }
}

function isSuperAdmin(decoded) {
  return String(decoded.email || "").toLowerCase() === "peterejidike53@gmail.com"
    || decoded.superAdmin === true;
}

function isAdmin(decoded) {
  return isSuperAdmin(decoded) || decoded.admin === true;
}

function sendError(res, error) {
  const status = error.status || (error.code === "CONFIG_MISSING" || error.code === "CONFIG_INVALID" ? 503 : 500);
  if (status >= 500) console.error("LA2 API error:", error);
  return res.status(status).json({
    error: status >= 500 ? "The secure service is not ready. Check the server configuration." : error.message
  });
}

module.exports = { getAdminApp, requireUser, isSuperAdmin, isAdmin, sendError };

const { FieldValue } = require("firebase-admin/firestore");
const { requireUser, isSuperAdmin, isAdmin, sendError } = require("../_lib/firebase-admin");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  try {
    const { auth, db, decoded } = await requireUser(req);
    const body = req.body || {};
    const action = String(body.action || "").toLowerCase();
    const email = String(body.email || "").trim().toLowerCase();
    const role = String(body.role || "").trim().toLowerCase();

    if (!isAdmin(decoded)) return res.status(403).json({ error: "Administrator access required." });
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "Enter a valid staff email address." });
    }
    if (!["set", "remove"].includes(action)) {
      return res.status(400).json({ error: "Action must be set or remove." });
    }
    if (action === "set" && !["tutor", "admin"].includes(role)) {
      return res.status(400).json({ error: "Role must be tutor or admin." });
    }
    if ((action === "remove" || role === "admin") && !isSuperAdmin(decoded)) {
      return res.status(403).json({ error: "Only the Super Admin can appoint or remove administrators." });
    }

    // Use the verified Firebase Authentication Admin client.
    const target = await auth.getUserByEmail(email);
    if (target.uid === decoded.uid && isSuperAdmin(decoded)) {
      return res.status(400).json({ error: "The Super Admin account cannot be changed here." });
    }

    const previous = target.customClaims || {};
    const next = { ...previous };
    delete next.superAdmin;
    delete next.admin;
    delete next.tutor;
    delete next.role;

    if (action === "set") {
      if (role === "admin") {
        next.admin = true;
        next.role = "admin";
      } else {
        next.tutor = true;
        next.role = "tutor";
      }
    } else {
      next.role = "student";
    }

    await auth.setCustomUserClaims(target.uid, next);
    const timestamp = FieldValue.serverTimestamp();

    await db.collection("users").doc(target.uid).set({
      email: target.email || email,
      role: action === "set" ? role : "student",
      roleUpdatedAt: timestamp,
      roleUpdatedBy: decoded.uid
    }, { merge: true });

    await db.collection("activity_logs").add({
      action: action === "set" ? "STAFF_ROLE_ASSIGNED" : "STAFF_ROLE_REMOVED",
      actorUid: decoded.uid,
      actorEmail: decoded.email || "",
      targetUid: target.uid,
      targetEmail: target.email || email,
      assignedRole: action === "set" ? role : "student",
      createdAt: timestamp
    });

    return res.status(200).json({
      success: true,
      message: action === "set" ? `${email} is now a ${role}. They must sign out and back in.` : `${email} staff access has been removed. They must sign out and back in.`
    });
  } catch (error) {
    if (error.code === "auth/user-not-found") {
      return res.status(404).json({ error: "No Firebase account exists for that email. Ask the person to register first." });
    }
    return sendError(res, error);
  }
};

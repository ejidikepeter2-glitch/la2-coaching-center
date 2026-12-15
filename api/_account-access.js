export async function assertAccountAllowed(db, uid) {
  const snapshot = await db.collection("accountRestrictions").doc(uid).get();
  if (!snapshot.exists) return;
  const restriction = snapshot.data() || {};
  if (restriction.active !== true) return;
  const expiry = restriction.expiresAt?.toDate ? restriction.expiresAt.toDate().getTime() :
    restriction.expiresAt ? new Date(restriction.expiresAt).getTime() : 0;
  if (restriction.permanent === true || expiry > Date.now()) {
    const error = new Error(restriction.permanent
      ? "This LA2 account has been permanently banned."
      : "This LA2 account is temporarily restricted. " + (restriction.reason || "Please contact LA2 support."));
    error.statusCode = 403;
    throw error;
  }
}

import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

const ADMIN_EMAIL = "peterejidike53@gmail.com";
function getAdmin() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured.");
  return initializeApp({ credential: cert(JSON.parse(raw)) });
}
const clean = value => String(value || "").trim();
const activeNow = (data, now = Date.now()) => !!data?.active &&
  (data.permanent === true || (data.expiresAt?.toDate ? data.expiresAt.toDate().getTime() : data.expiresAt ? new Date(data.expiresAt).getTime() : 0) > now);
const expiryText = data => data?.permanent ? "permanently" : data?.expiresAt?.toDate ? data.expiresAt.toDate().toISOString() : data?.expiresAt || null;

async function findActiveRestriction(db, { uid, email, deviceKeyHash }) {
  const candidates = [];
  if (uid) {
    const snap = await db.collection("accountRestrictions").doc(uid).get();
    if (snap.exists) candidates.push({ id: snap.id, ...snap.data() });
  }
  if (!candidates.some(x => activeNow(x)) && email) {
    const snaps = await db.collection("accountRestrictions").where("email", "==", email).limit(10).get();
    snaps.forEach(s => candidates.push({ id: s.id, ...s.data() }));
  }
  if (!candidates.some(x => activeNow(x)) && deviceKeyHash) {
    const snaps = await db.collection("accountRestrictions").where("deviceKeyHashes", "array-contains", deviceKeyHash).limit(20).get();
    snaps.forEach(s => candidates.push({ id: s.id, ...s.data() }));
  }
  return candidates.find(x => activeNow(x)) || null;
}
function restrictionMessage(data) {
  if (data.permanent) return "This LA2 account has been permanently banned. Creating another account on this browser/device may also be blocked. Contact LA2 support if you believe this is a mistake.";
  const expiry = data.expiresAt?.toDate ? data.expiresAt.toDate() : new Date(data.expiresAt);
  return "This LA2 account is temporarily restricted for: " + (data.reason || "a community-guideline violation") +
    (Number.isNaN(expiry.getTime()) ? "." : ". Access is expected to return on " + expiry.toLocaleString() + ".");
}
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const body = req.body || {};
    const action = clean(body.action);
    const db = getFirestore(getAdmin());
    const auth = getAuth(getAdmin());
    if (action === "check") {
      const email = clean(body.email).toLowerCase();
      const deviceKeyHash = clean(body.deviceKeyHash);
      let uid = "";
      const header = req.headers.authorization || "";
      if (header.startsWith("Bearer ")) {
        try { uid = (await auth.verifyIdToken(header.slice(7))).uid; } catch (_) {}
      }
      const restriction = await findActiveRestriction(db, { uid, email, deviceKeyHash });
      return res.status(200).json({ blocked: !!restriction, message: restriction ? restrictionMessage(restriction) : "", restriction: restriction ? {
        type: restriction.permanent ? "permanent" : "temporary",
        reason: restriction.reason || "",
        expiresAt: expiryText(restriction),
        uid: restriction.uid || restriction.id
      } : null });
    }

    const token = (req.headers.authorization || "").startsWith("Bearer ") ? req.headers.authorization.slice(7) : "";
    if (!token) return res.status(401).json({ error: "Please sign in with an LA2 administrator account." });
    const decoded = await auth.verifyIdToken(token);

    // Every signed-in member may register only their own device hash.
    if (action === "register-device") {
      const hash = clean(body.deviceKeyHash);
      if (!/^[a-f0-9]{64}$/.test(hash)) return res.status(400).json({ error: "Invalid device registration." });
      await db.collection("users").doc(decoded.uid).set({
        deviceKeyHashes: FieldValue.arrayUnion(hash),
        email: clean(decoded.email).toLowerCase(),
        deviceRegisteredAt: FieldValue.serverTimestamp()
      }, { merge: true });
      return res.status(200).json({ success: true });
    }

    const actorSnap = await db.collection("users").doc(decoded.uid).get();
    const actorRole = clean(actorSnap.data()?.role).toLowerCase();
    const isSuperAdmin = clean(decoded.email).toLowerCase() === ADMIN_EMAIL;
    const isAdmin = isSuperAdmin || actorRole === "admin";
    const isModerator = isAdmin || actorRole === "moderator";
    if (!isModerator) return res.status(403).json({ error: "Only authorized LA2 moderators can manage moderation records." });

    if (action === "list") {
      const snap = await db.collection("accountRestrictions").limit(300).get();
      const items = snap.docs.map(d => ({ uid: d.id, ...d.data() }))
        .filter(x => x.active === true)
        .sort((a,b) => {
          const at = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
          const bt = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
          return bt-at;
        }).slice(0,200).map(x => ({
          uid:x.uid,email:x.email||"",displayName:x.displayName||"",permanent:!!x.permanent,
          reason:x.reason||"",expiresAt:expiryText(x),createdAt:x.createdAt?.toDate ? x.createdAt.toDate().toISOString() : null,
          active:activeNow(x),liftedAt:x.liftedAt?.toDate ? x.liftedAt.toDate().toISOString() : null
        }));
      const historySnap = await db.collection("moderationActions").orderBy("createdAt","desc").limit(100).get();
      const history = historySnap.docs.map(d => { const x=d.data(); return {id:d.id,targetUid:x.targetUid||"",targetEmail:x.targetEmail||"",action:x.action||"",reason:x.reason||"",durationLabel:x.durationLabel||"",performedBy:x.performedBy||"",performedByEmail:x.performedByEmail||"",createdAt:x.createdAt?.toDate ? x.createdAt.toDate().toISOString() : null}; });
      return res.status(200).json({ restrictions: items, history });
    }

    const allowedContentCollections = new Set(["announcements","libraryBooks","pastQuestions","testimonials","classes","lessons"]);
    const safeId = value => {
      const id = clean(value);
      return id && id.length <= 128 && !id.includes("/") ? id : "";
    };

    if (action === "warn" || action === "list-warnings") {
      const uid = safeId(body.targetUid);
      if (!uid) return res.status(400).json({ error: "A valid account is required." });
      if (action === "list-warnings") {
        const snap = await db.collection("userWarnings").doc(uid).collection("items").orderBy("createdAt", "desc").limit(50).get();
        return res.status(200).json({ warnings: snap.docs.map(d => ({ id:d.id, ...d.data(), createdAt:d.data().createdAt?.toDate ? d.data().createdAt.toDate().toISOString() : null })) });
      }
      const reason = clean(body.reason).slice(0,500);
      if (reason.length < 5) return res.status(400).json({ error: "Enter a warning reason of at least 5 characters." });
      const targetAuth = await auth.getUser(uid);
      const targetSnap = await db.collection("users").doc(uid).get();
      const targetRole = clean(targetSnap.data()?.role).toLowerCase();
      if (clean(targetAuth.email).toLowerCase() === ADMIN_EMAIL || targetRole === "super_admin" || (targetRole === "admin" && !isSuperAdmin)) {
        return res.status(403).json({ error: "This administrator account is protected." });
      }
      const warningRef = db.collection("userWarnings").doc(uid).collection("items").doc();
      await warningRef.set({ targetUid:uid, targetEmail:clean(targetAuth.email).toLowerCase(), reason, status:"active", issuedBy:decoded.uid, issuedByEmail:clean(decoded.email).toLowerCase(), createdAt:FieldValue.serverTimestamp() });
      await db.collection("moderationActions").add({ targetUid:uid,targetEmail:targetAuth.email||"",action:"warning_issued",reason,performedBy:decoded.uid,performedByEmail:clean(decoded.email).toLowerCase(),createdAt:FieldValue.serverTimestamp() });
      return res.status(200).json({ success:true,message:"Warning issued and saved to the member's moderation record.",warningId:warningRef.id });
    }

    if (action === "remove-content") {
      const collectionName = clean(body.collection);
      const contentId = safeId(body.contentId);
      const reason = clean(body.reason).slice(0,500);
      if (!allowedContentCollections.has(collectionName) || !contentId) return res.status(400).json({ error:"Choose a supported content collection and valid content ID." });
      if (reason.length < 5) return res.status(400).json({ error:"Enter a reason of at least 5 characters." });
      const contentRef = db.collection(collectionName).doc(contentId);
      const contentSnap = await contentRef.get();
      if (!contentSnap.exists) return res.status(404).json({ error:"That content item could not be found." });
      const originalData = contentSnap.data();
      const recordRef = db.collection("contentModeration").doc();
      await recordRef.set({
        collection:collectionName,contentId,reason,status:"removed",originalData,
        removedBy:decoded.uid,removedByEmail:clean(decoded.email).toLowerCase(),
        removedAt:FieldValue.serverTimestamp(),restoredAt:null
      });
      await contentRef.delete();
      await db.collection("moderationActions").add({
        action:"content_removed",contentCollection:collectionName,contentId,contentRecordId:recordRef.id,
        reason,performedBy:decoded.uid,performedByEmail:clean(decoded.email).toLowerCase(),createdAt:FieldValue.serverTimestamp()
      });
      return res.status(200).json({success:true,message:"Content removed. A protected restore record was saved.",recordId:recordRef.id});
    }

    if (action === "restore-content") {
      const recordId = safeId(body.recordId);
      if (!recordId) return res.status(400).json({error:"A valid moderation record is required."});
      const recordRef = db.collection("contentModeration").doc(recordId);
      const recordSnap = await recordRef.get();
      if (!recordSnap.exists || recordSnap.data()?.status !== "removed") return res.status(404).json({error:"No restorable removed content was found."});
      const record = recordSnap.data();
      if (!allowedContentCollections.has(record.collection) || !safeId(record.contentId) || !record.originalData) return res.status(409).json({error:"The saved content record is incomplete or unsupported."});
      const targetRef = db.collection(record.collection).doc(record.contentId);
      const targetSnap = await targetRef.get();
      if (targetSnap.exists) return res.status(409).json({error:"A content item with this ID already exists. Nothing was overwritten."});
      await targetRef.set(record.originalData);
      await recordRef.update({status:"restored",restoredAt:FieldValue.serverTimestamp(),restoredBy:decoded.uid});
      await db.collection("moderationActions").add({
        action:"content_restored",contentCollection:record.collection,contentId:record.contentId,contentRecordId:recordId,
        reason:clean(body.reason).slice(0,500)||"Content restored after review.",performedBy:decoded.uid,
        performedByEmail:clean(decoded.email).toLowerCase(),createdAt:FieldValue.serverTimestamp()
      });
      return res.status(200).json({success:true,message:"Content restored successfully."});
    }

    if (action === "list-removed-content") {
      const snap = await db.collection("contentModeration").orderBy("removedAt","desc").limit(100).get();
      return res.status(200).json({items:snap.docs.map(d=>{const x=d.data();return {id:d.id,collection:x.collection,contentId:x.contentId,reason:x.reason||"",status:x.status||"",removedByEmail:x.removedByEmail||"",removedAt:x.removedAt?.toDate?x.removedAt.toDate().toISOString():null};})});
    }

    if (!isAdmin) return res.status(403).json({ error: "Only the Super Admin or an Admin can apply or lift account restrictions." });

    const targetUid = clean(body.targetUid);
    if (!targetUid || targetUid.length > 128 || targetUid.includes("/")) return res.status(400).json({ error: "A valid reported account is required." });
    if (targetUid === decoded.uid) return res.status(400).json({ error: "You cannot restrict your own account." });
    const targetRef = db.collection("users").doc(targetUid);
    const targetSnap = await targetRef.get();
    if (!targetSnap.exists) return res.status(404).json({ error: "The reported account could not be found." });
    const target = targetSnap.data() || {};
    const targetEmail = clean(target.email).toLowerCase();
    const targetRole = clean(target.role).toLowerCase();
    if (targetEmail === ADMIN_EMAIL || targetRole === "super_admin" ||
        (targetRole === "admin" && !isSuperAdmin)) {
      return res.status(403).json({ error: "This administrator account is protected. Only the Super Admin can manage other administrator accounts." });
    }
    const restrictionRef = db.collection("accountRestrictions").doc(targetUid);
    const existing = await restrictionRef.get();

    if (action === "lift") {
      if (!existing.exists || !existing.data()?.active) return res.status(409).json({ error: "This account does not have an active restriction." });
      const old = existing.data();
      const liftReason = clean(body.reason).slice(0,500) || "Restriction lifted by LA2 staff.";
      if (old.permanent === true && old.authWasDisabled !== true) {
        await auth.updateUser(targetUid, { disabled:false }).catch(error => {
          console.error("Could not re-enable account after lifting ban:", error);
          throw new Error("Firebase could not re-enable this account. The restriction remains active; please retry or contact support.");
        });
      }
      await restrictionRef.set({
        active:false, liftedAt:FieldValue.serverTimestamp(), liftedBy:decoded.uid,
        liftReason, updatedAt:FieldValue.serverTimestamp()
      }, { merge:true });
      await db.collection("moderationActions").add({
        targetUid, targetEmail, action:"lift", reason:liftReason, performedBy:decoded.uid,performedByEmail:clean(decoded.email).toLowerCase(),
        createdAt:FieldValue.serverTimestamp()
      });
      return res.status(200).json({ success:true, message:"Restriction lifted. The account can use LA2 again." });
    }

    if (action !== "apply") return res.status(400).json({ error: "Unknown moderation action." });
    const reason = clean(body.reason).slice(0,500);
    if (reason.length < 5) return res.status(400).json({ error: "Enter a reason of at least 5 characters." });
    const permanent = body.permanent === true;
    let expiresAt = null, durationLabel = "Permanent";
    if (!permanent) {
      const amount = Number(body.durationValue);
      const unit = clean(body.durationUnit);
      if (!Number.isInteger(amount) || amount < 1 || amount > 10000 || !["minutes","days","months"].includes(unit)) {
        return res.status(400).json({ error: "Choose a valid restriction duration in minutes, days, or months." });
      }
      expiresAt = new Date();
      if (unit === "minutes") expiresAt = new Date(expiresAt.getTime() + amount * 60000);
      if (unit === "days") expiresAt.setDate(expiresAt.getDate() + amount);
      if (unit === "months") expiresAt.setMonth(expiresAt.getMonth() + amount);
      durationLabel = amount + " " + unit;
    }
    let authWasDisabled = false;
    if (permanent) {
      const authUser = await auth.getUser(targetUid);
      authWasDisabled = !!authUser.disabled;
    }
    const deviceKeyHashes = Array.isArray(target.deviceKeyHashes) ? target.deviceKeyHashes.filter(x => /^[a-f0-9]{64}$/.test(x)).slice(-10) : [];
    await restrictionRef.set({
      uid:targetUid,email:targetEmail,displayName:clean(target.displayName || target.name).slice(0,160),
      active:true,permanent,restrictionType:permanent ? "permanent" : "temporary",
      reason,durationLabel,expiresAt,deviceKeyHashes,authWasDisabled,
      createdBy:decoded.uid,createdAt:FieldValue.serverTimestamp(),updatedAt:FieldValue.serverTimestamp(),
      liftedAt:null,liftedBy:null,liftReason:""
    }, { merge:true });
    if (permanent) await auth.updateUser(targetUid, { disabled:true });
    await auth.revokeRefreshTokens(targetUid);
    await db.collection("moderationActions").add({
      targetUid,targetEmail,action:permanent ? "permanent_ban" : "temporary_restriction",
      reason,durationLabel,expiresAt,performedBy:decoded.uid,performedByEmail:clean(decoded.email).toLowerCase(),createdAt:FieldValue.serverTimestamp()
    });
    return res.status(200).json({ success:true, message:permanent ? "Account permanently banned." : "Account restricted for " + durationLabel + ".", expiresAt });
  } catch (error) {
    console.error("Account moderation request failed:", error);
    return res.status(500).json({ error:error?.message || "Could not complete the moderation action." });
  }
}

import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";
import { assertAccountAllowed } from "../api/_account-access.js";
import { randomUUID } from "node:crypto";

const OWNER_EMAIL = "peterejidike53@gmail.com";
const clean = (v, max = 120) => String(v ?? "").trim().slice(0, max);
function getAdmin() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured.");
  return initializeApp({ credential: cert(JSON.parse(raw)), storageBucket: "jamb-cbt-mock.firebasestorage.app" });
}
function fail(status, message) { const e = new Error(message); e.statusCode = status; throw e; }
function safeId(value) { const s = clean(value, 128); return /^[A-Za-z0-9_-]{1,128}$/.test(s) ? s : ""; }
async function profileName(db, uid, fallback = "LA2 Student") {
  const snap = await db.collection("publicProfiles").doc(uid).get();
  const data = snap.exists ? snap.data() : {};
  return clean(data.displayName || data.username || fallback, 80);
}
async function notify(db, uid, title, body, extra = {}) {
  await db.collection("tournamentNotifications").doc(uid).collection("items").add({
    title: clean(title, 100), body: clean(body, 500), ...extra, read: false,
    createdAt: FieldValue.serverTimestamp()
  });
}
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const token = (req.headers.authorization || "").startsWith("Bearer ") ? req.headers.authorization.slice(7) : "";
    if (!token) return res.status(401).json({ error: "Please sign in to LA2." });
    const app = getAdmin(), auth = getAuth(app), db = getFirestore(app);
    const actor = await auth.verifyIdToken(token);
    await assertAccountAllowed(db, actor.uid);
    const body = req.body || {}, action = clean(body.action, 40);
    const userSnap = await db.collection("users").doc(actor.uid).get();
    const role = clean(userSnap.data()?.role || "student").toLowerCase();
    const isOwner = clean(actor.email).toLowerCase() === OWNER_EMAIL;
    const isAdmin = isOwner || role === "admin";
    const tournamentId = safeId(body.tournamentId);
    const teamId = safeId(body.teamId);

    if (action === "list") {
      const [tournaments, myTeams, invites] = await Promise.all([
        db.collection("tournaments").orderBy("createdAt", "desc").limit(30).get(),
        db.collection("tournamentTeams").where("memberUids", "array-contains", actor.uid).limit(10).get(),
        db.collection("tournamentInvites").where("inviteeUid", "==", actor.uid).limit(30).get()
      ]);
      const notices = await db.collection("tournamentNotifications").doc(actor.uid).collection("items").orderBy("createdAt","desc").limit(20).get();
      const result = {
        tournaments: tournaments.docs.map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt?.toDate?.().toISOString?.() || null })),
        teams: myTeams.docs.filter(d => d.data().status !== "deleted").map(d => ({ id: d.id, ...d.data() })),
        invites: invites.docs.filter(d => d.data().status === "pending").map(d => ({ id: d.id, ...d.data() })),
        notifications: notices.docs.map(d => ({ id:d.id, ...d.data(), createdAt:d.data().createdAt?.toDate?.().toISOString?.() || null }))
      };
      if (isAdmin) {
        const [pending, allTeams] = await Promise.all([
          db.collection("tournamentTeams").where("status", "==", "pending_approval").limit(100).get(),
          db.collection("tournamentTeams").orderBy("createdAt", "desc").limit(150).get()
        ]);
        result.pendingTeams = pending.docs.map(d => ({ id: d.id, ...d.data() }));
        result.adminTeams = allTeams.docs.filter(d => d.data().status !== "deleted").map(d => ({ id: d.id, ...d.data() }));
      }
      return res.status(200).json(result);
    }

    if (action === "create-tournament") {
      if (!isAdmin) return res.status(403).json({ error: "Only the LA2 Super Admin or an Admin can officially host a tournament." });
      const title = clean(body.title, 100);
      const teamLimit = Number(body.teamLimit);
      const registrationOpensAt = new Date(body.registrationOpensAt);
      const registrationClosesAt = new Date(body.registrationClosesAt);
      if (title.length < 4 || ![4, 8, 16, 32].includes(teamLimit) ||
          !Number.isFinite(registrationOpensAt.getTime()) || !Number.isFinite(registrationClosesAt.getTime()) ||
          registrationClosesAt <= registrationOpensAt) {
        return res.status(400).json({ error: "Enter a title, choose 4, 8, 16 or 32 teams, and provide a valid registration window." });
      }
      const ref = db.collection("tournaments").doc(randomUUID().replace(/-/g, ""));
      await ref.set({
        title, description: clean(body.description, 600), teamLimit,
        format: teamLimit === 4 ? "4-team-knockout" : teamLimit === 8 ? "8-team" : teamLimit === 16 ? "16-team" : "32-team",
        teamSize: 4, teamScoring: "average", schedulingMode: "both",
        timezone: "Africa/Lagos", status: "registration",
        registrationOpensAt: Timestamp.fromDate(registrationOpensAt),
        registrationClosesAt: Timestamp.fromDate(registrationClosesAt),
        subjects: Array.isArray(body.subjects) ? body.subjects.map(v => clean(v, 50)).filter(Boolean).slice(0, 12) : [],
        questionCount: Math.max(5, Math.min(60, Number(body.questionCount) || 20)),
        matchDurationMinutes: Math.max(5, Math.min(120, Number(body.matchDurationMinutes) || 30)),
        createdBy: actor.uid, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
      });
      return res.status(201).json({ success: true, tournamentId: ref.id, message: "Tournament created. Team registration is ready." });
    }

    if (action === "create-team") {
      if (!tournamentId) return res.status(400).json({ error: "Choose a tournament." });
      const tournamentRef = db.collection("tournaments").doc(tournamentId);
      const tournamentSnap = await tournamentRef.get();
      if (!tournamentSnap.exists || tournamentSnap.data().status !== "registration") return res.status(409).json({ error: "Team registration is not open." });
      const now = Date.now(), t = tournamentSnap.data();
      if (t.registrationOpensAt?.toDate?.().getTime() > now || t.registrationClosesAt?.toDate?.().getTime() < now) return res.status(409).json({ error: "Team registration is not open at this time." });
      const existing = await db.collection("tournamentTeams").where("memberUids", "array-contains", actor.uid).limit(100).get();
      if (existing.docs.some(d => d.data().tournamentId === tournamentId && d.data().status !== "deleted")) return res.status(409).json({ error: "You already belong to a team in this tournament." });
      const teamName = clean(body.teamName, 50);
      if (teamName.length < 3) return res.status(400).json({ error: "Team name must contain at least 3 characters." });
      const name = await profileName(db, actor.uid, actor.name || actor.email);
      const ref = db.collection("tournamentTeams").doc(randomUUID().replace(/-/g, ""));
      await ref.set({
        tournamentId, tournamentTitle: t.title, teamName,
        captainUid: actor.uid, captainName: name,
        memberUids: [actor.uid], memberNames: [name], memberCount: 1,
        status: "forming", approvalStatus: "not_submitted",
        createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
      });
      return res.status(201).json({ success: true, teamId: ref.id, message: "Team created. Invite three more students." });
    }

    if (action === "invite-member") {
      if (!teamId) return res.status(400).json({ error: "Choose a team." });
      let inviteeUid = safeId(body.inviteeUid);
      const inviteTarget = clean(body.invitee, 254).replace(/^@/, "").toLowerCase();
      if (!inviteeUid && inviteTarget) {
        if (inviteTarget.includes("@")) {
          try { inviteeUid = (await auth.getUserByEmail(inviteTarget)).uid; } catch { inviteeUid = ""; }
        } else {
          const claim = await db.collection("usernameClaims").doc(inviteTarget).get();
          if (claim.exists) inviteeUid = safeId(claim.data().uid);
        }
      }
      if (!inviteeUid || inviteeUid === actor.uid) return res.status(404).json({ error: "Student not found. Enter their registered LA2 username or email address." });
      const teamRef = db.collection("tournamentTeams").doc(teamId), teamSnap = await teamRef.get();
      if (!teamSnap.exists) return res.status(404).json({ error: "Team not found." });
      const team = teamSnap.data();
      if (team.captainUid !== actor.uid || team.status !== "forming" || team.memberCount >= 4) return res.status(403).json({ error: "Only the captain can invite students while the team has open slots." });
      if (team.memberUids.includes(inviteeUid)) return res.status(409).json({ error: "That student is already on this team." });
      const membership = await db.collection("tournamentTeams").where("memberUids", "array-contains", inviteeUid).limit(100).get();
      if (membership.docs.some(d => d.data().tournamentId === team.tournamentId && d.data().status !== "deleted")) return res.status(409).json({ error: "That student already belongs to a team in this tournament." });
      const profile = await db.collection("publicProfiles").doc(inviteeUid).get();
      if (!profile.exists) return res.status(404).json({ error: "Student profile not found." });
      const inviteRef = db.collection("tournamentInvites").doc(teamId + "_" + inviteeUid);
      const oldInvite = await inviteRef.get();
      if (oldInvite.exists && oldInvite.data().status === "pending") return res.status(409).json({ error: "An invitation is already pending." });
      const inviteeName = clean(profile.data().displayName || profile.data().username || "LA2 Student", 80);
      await inviteRef.set({
        tournamentId: team.tournamentId, tournamentTitle: team.tournamentTitle, teamId,
        teamName: team.teamName, captainUid: actor.uid, captainName: team.captainName,
        inviteeUid, inviteeName, status: "pending",
        createdAt: FieldValue.serverTimestamp()
      });
      await notify(db, inviteeUid, "Tournament team invitation", team.captainName + " invited you to join " + team.teamName + ".", { type: "team_invite", teamId, tournamentId: team.tournamentId });
      return res.status(200).json({ success: true, message: "Invitation sent to " + inviteeName + "." });
    }

    if (action === "respond-invite") {
      const inviteId = clean(body.inviteId, 180), decision = clean(body.decision, 12);
      if (!inviteId || !["accept", "decline"].includes(decision)) return res.status(400).json({ error: "Invalid invitation response." });
      const inviteRef = db.collection("tournamentInvites").doc(inviteId);
      const inviteSnap = await inviteRef.get();
      if (!inviteSnap.exists || inviteSnap.data().inviteeUid !== actor.uid || inviteSnap.data().status !== "pending") return res.status(404).json({ error: "This invitation is no longer available." });
      const invite = inviteSnap.data(), teamRef = db.collection("tournamentTeams").doc(invite.teamId);
      const displayName = await profileName(db, actor.uid, actor.name || actor.email);
      await db.runTransaction(async tx => {
        const [freshInvite, freshTeam] = await Promise.all([tx.get(inviteRef), tx.get(teamRef)]);
        if (!freshInvite.exists || freshInvite.data().status !== "pending" || freshInvite.data().inviteeUid !== actor.uid) fail(409, "This invitation has already been answered.");
        if (!freshTeam.exists || freshTeam.data().status !== "forming") fail(409, "This team is no longer accepting members.");
        const team = freshTeam.data();
        if (decision === "accept") {
          if (team.memberCount >= 4 || team.memberUids.includes(actor.uid)) fail(409, "This team is already full or you are already a member.");
          const other = await tx.get(db.collection("tournamentTeams").where("memberUids", "array-contains", actor.uid).limit(100));
          if (other.docs.some(d => d.data().tournamentId === invite.tournamentId && d.data().status !== "deleted")) fail(409, "You already belong to another team in this tournament.");
          tx.update(teamRef, { memberUids: [...team.memberUids, actor.uid], memberNames: [...team.memberNames, displayName], memberCount: team.memberCount + 1, updatedAt: FieldValue.serverTimestamp() });
        }
        tx.update(inviteRef, { status: decision === "accept" ? "accepted" : "declined", respondedAt: FieldValue.serverTimestamp() });
      });
      await notify(db, invite.captainUid, "Team invitation " + (decision === "accept" ? "accepted" : "declined"), displayName + (decision === "accept" ? " joined " : " declined the invitation to ") + invite.teamName + ".", { type: "team_invite_response", teamId: invite.teamId });
      return res.status(200).json({ success: true, message: decision === "accept" ? "You joined the team." : "Invitation declined." });
    }

    if (action === "remove-member") {
      if (!teamId) return res.status(400).json({ error: "Choose a team." });
      const targetUid = safeId(body.memberUid);
      const ref = db.collection("tournamentTeams").doc(teamId), snap = await ref.get();
      if (!snap.exists || snap.data().status === "deleted") return res.status(404).json({ error: "Team not found." });
      const team = snap.data();
      if (team.captainUid !== actor.uid || !["forming", "pending_approval"].includes(team.status)) return res.status(403).json({ error: "Only the team owner can remove members before approval." });
      if (!targetUid || targetUid === team.captainUid || !(team.memberUids || []).includes(targetUid)) return res.status(400).json({ error: "Choose a team member other than the team owner." });
      const index = team.memberUids.indexOf(targetUid), removedName = team.memberNames?.[index] || "A team member";
      const memberUids = team.memberUids.filter(uid => uid !== targetUid), memberNames = (team.memberNames || []).filter((_, i) => i !== index);
      await ref.update({ memberUids, memberNames, memberCount: memberUids.length, status: "forming", approvalStatus: "not_submitted", updatedAt: FieldValue.serverTimestamp() });
      const pending = await db.collection("tournamentInvites").where("teamId", "==", teamId).where("inviteeUid", "==", targetUid).get();
      for (const d of pending.docs) if (d.data().status === "pending" || d.data().status === "accepted") await d.ref.update({ status: "removed", respondedAt: FieldValue.serverTimestamp() });
      await notify(db, targetUid, "Removed from tournament team", "The owner removed you from " + team.teamName + ".", { type: "team_member_removed", teamId });
      for (const uid of memberUids) await notify(db, uid, "Team membership updated", removedName + " was removed from " + team.teamName + ".", { type: "team_update", teamId });
      return res.status(200).json({ success: true, message: removedName + " was removed from the team." });
    }

    if (action === "delete-team") {
      if (!teamId) return res.status(400).json({ error: "Choose a team." });
      const ref = db.collection("tournamentTeams").doc(teamId), snap = await ref.get();
      if (!snap.exists || snap.data().status === "deleted") return res.status(404).json({ error: "Team not found." });
      const team = snap.data(), owner = team.captainUid === actor.uid;
      if (!isAdmin && !owner) return res.status(403).json({ error: "Only the team owner or an LA2 Admin can delete this team." });
      if (owner && !isAdmin && !["forming", "pending_approval", "rejected"].includes(team.status)) return res.status(403).json({ error: "The owner can delete a team only before it is approved. Ask an Admin for help after approval." });
      await ref.update({ status: "deleted", approvalStatus: "deleted", deletedAt: FieldValue.serverTimestamp(), deletedBy: actor.uid, deletionReason: clean(body.reason, 240) || (isAdmin && !owner ? "Removed by an LA2 Admin." : "Deleted by the team owner."), updatedAt: FieldValue.serverTimestamp() });
      const invites = await db.collection("tournamentInvites").where("teamId", "==", teamId).get();
      for (const invite of invites.docs) if (invite.data().status === "pending") await invite.ref.update({ status: "cancelled", respondedAt: FieldValue.serverTimestamp() });
      for (const uid of team.memberUids || []) await notify(db, uid, "Tournament team deleted", team.teamName + " was deleted by " + (isAdmin ? "an LA2 Admin." : "the team owner."), { type: "team_deleted", teamId });
      return res.status(200).json({ success: true, message: "Team deleted. Its match history is preserved." });
    }

    if (action === "submit-team") {
      if (!teamId) return res.status(400).json({ error: "Choose a team." });
      const ref = db.collection("tournamentTeams").doc(teamId), snap = await ref.get();
      if (!snap.exists) return res.status(404).json({ error: "Team not found." });
      const team = snap.data();
      if (team.captainUid !== actor.uid) return res.status(403).json({ error: "Only the team captain can submit the team." });
      if (team.status !== "forming" || team.memberCount !== 4 || team.memberUids.length !== 4) return res.status(409).json({ error: "Your team needs four accepted members before submission." });
      await ref.update({ status: "pending_approval", approvalStatus: "pending", submittedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      return res.status(200).json({ success: true, message: "Team submitted to the Super Admin for approval." });
    }

    if (action === "approve-team") {
      if (!isAdmin) return res.status(403).json({ error: "Only the Super Admin or an Admin can approve tournament teams." });
      if (!teamId || !["approve", "reject"].includes(body.decision)) return res.status(400).json({ error: "Choose a team and approval decision." });
      const ref = db.collection("tournamentTeams").doc(teamId), snap = await ref.get();
      if (!snap.exists || snap.data().status !== "pending_approval") return res.status(404).json({ error: "Pending team not found." });
      const team = snap.data();
      await ref.update({ status: body.decision === "approve" ? "approved" : "rejected", approvalStatus: body.decision, reviewedBy: actor.uid, reviewedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      for (const uid of team.memberUids || []) await notify(db, uid, "Tournament team " + (body.decision === "approve" ? "approved" : "not approved"), team.teamName + (body.decision === "approve" ? " has been approved for the tournament." : " was not approved. Contact the Super Admin for details."), { type: "team_approval", teamId });
      return res.status(200).json({ success: true, message: body.decision === "approve" ? "Team approved." : "Team rejected." });
    }

    if (action === "admin-teams") {
      if (!isAdmin) return res.status(403).json({ error: "Admin access required." });
      const snap = await db.collection("tournamentTeams").where("status", "==", "pending_approval").limit(100).get();
      return res.status(200).json({ teams: snap.docs.map(d => ({ id: d.id, ...d.data() })) });
    }

    return res.status(400).json({ error: "Unknown tournament action." });
  } catch (error) {
    const status = Number(error.statusCode) || (error.message?.includes("already") ? 409 : 500);
    if (status >= 500) console.error("LA2 tournament API error:", error);
    return res.status(status).json({ error: status >= 500 ? "Tournament service is temporarily unavailable. Please try again." : error.message });
  }
}

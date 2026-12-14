import { auth, db } from "./firebase-config.js";
import { startIncomingCallAlerts } from "./incoming-call.js";
import {
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteField,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

// ONLY put tutor/admin emails here. Anyone else is forced to "student".
const TUTOR_EMAILS = [
  "peterejidike53@gmail.com"
];

document.documentElement.style.visibility = "hidden";

function isTutorRole(role) {
  const r = String(role || "").trim().toLowerCase();
  return r === "tutor" || r === "admin";
}

async function getVerifiedRole(user) {
  const email = String(user.email || "").trim().toLowerCase();
  const whitelistedTutor = TUTOR_EMAILS.map((e) => e.toLowerCase()).includes(email);
  const userRef = doc(db, "users", user.uid);

  try {
    const snap = await getDoc(userRef);

    if (snap.exists()) {
      const data = snap.data() || {};
      const dbRole = String(data.role || "student").trim().toLowerCase();

      // If whitelisted email isn't marked tutor yet, promote it; otherwise trust DB role if tutor/admin
      if (whitelistedTutor && !isTutorRole(dbRole)) {
        await setDoc(userRef, { role: "tutor", email: user.email || "" }, { merge: true });
        return "tutor";
      }

      // If NOT whitelisted and DB isn't explicitly tutor/admin, force "student"
      if (!whitelistedTutor && !isTutorRole(dbRole)) {
        return "student";
      }

      return isTutorRole(dbRole) ? "tutor" : "student";
    }

    // First-time user: always create as "student" unless in TUTOR_EMAILS
    const initialRole = whitelistedTutor ? "tutor" : "student";
    await setDoc(userRef, {
      uid: user.uid,
      email: user.email || "",
      displayName: user.displayName || "",
      role: initialRole,
      createdAt: serverTimestamp()
    });
    return initialRole;
  } catch (err) {
    console.error("Role check error:", err);
    return whitelistedTutor ? "tutor" : "student";
  }
}

function applyRoleVisibility(role) {
  const tutorAllowed = isTutorRole(role);
  document.querySelectorAll('[data-tutor-only="true"]').forEach((el) => {
    el.style.display = tutorAllowed ? "" : "none";
  });
}

// These profile and presence tasks are useful, but must not hold the page
// behind a blank screen after the user's role has already been verified.
async function initializeOptionalProfileAndPresence(user, role) {
  const publicProfileRef = doc(db, "publicProfiles", user.uid);
  const fallbackProfile = {
    uid: user.uid,
    displayName: user.displayName || (user.email || "LA2 member").split("@")[0],
    role,
    photoURL: user.photoURL || "",
    profileVisible: true,
    showOnlineStatus: false,
    allowFriendRequests: true,
    updatedAt: serverTimestamp()
  };
  let isNewPublicProfile = false;

  try {
    const existingPublicProfile = await getDoc(publicProfileRef);
    if (!existingPublicProfile.exists()) {
      await setDoc(publicProfileRef, fallbackProfile, { merge: true });
      isNewPublicProfile = true;
    } else {
      // Backfill defaults only when a preference has never been set; preserve user choices.
      const existingData = existingPublicProfile.data() || {};
      // Public directory documents must never expose login email addresses.
      if (Object.prototype.hasOwnProperty.call(existingData, "email")) {
        await updateDoc(publicProfileRef, { email: deleteField() });
      }
      const defaults = {};
      if (typeof existingData.profileVisible !== "boolean") defaults.profileVisible = true;
      if (typeof existingData.showOnlineStatus !== "boolean") defaults.showOnlineStatus = false;
      if (typeof existingData.allowFriendRequests !== "boolean") defaults.allowFriendRequests = true;
      if (Object.keys(defaults).length) await setDoc(publicProfileRef, defaults, { merge: true });
    }
  } catch (directoryError) {
    console.warn("LA2 member directory registration failed:", directoryError.message);
  }

  // Enrich only a brand-new directory entry; never overwrite a profile the member edited.
  if (isNewPublicProfile) {
    try {
      const studentSnap = await getDoc(doc(db, "students", user.uid));
      if (studentSnap.exists()) {
        const studentData = studentSnap.data() || {};
        await setDoc(publicProfileRef, {
          displayName: studentData.fullName || fallbackProfile.displayName,
          photoURL: studentData.photoUrl || fallbackProfile.photoURL,
          updatedAt: serverTimestamp()
        }, { merge: true });
      }
    } catch (profileError) {
      console.warn("Optional student profile enrichment skipped:", profileError.message);
    }
  }

  // Presence remains strictly opt-in. Its listeners and update behavior are unchanged.
  let presenceTimer = null;
  let presenceEnabled = false;
  const publishPresence = () => {
    if (!presenceEnabled || document.visibilityState === "hidden") return;
    setDoc(publicProfileRef, { isOnline: true, lastSeenAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: true }).catch(err => console.warn("Presence update skipped:", err.message));
  };
  const markAway = () => {
    if (!presenceEnabled) return;
    window.clearInterval(presenceTimer);
    presenceTimer = null;
    setDoc(publicProfileRef, { isOnline: false, lastSeenAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
  };

  try {
    const prefs = await getDoc(publicProfileRef);
    presenceEnabled = prefs.exists() && prefs.data().showOnlineStatus === true;
  } catch (e) {
    presenceEnabled = false;
  }

  if (presenceEnabled) {
    publishPresence();
    presenceTimer = window.setInterval(publishPresence, 60000);
    window.addEventListener("pagehide", markAway, { once: true });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        publishPresence();
        if (!presenceTimer) presenceTimer = window.setInterval(publishPresence, 60000);
      } else {
        markAway();
      }
    });
  } else {
    await setDoc(publicProfileRef, { isOnline: false }, { merge: true }).catch(() => {});
  }
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    const currentPage = window.location.pathname.split("/").pop() || "index.html";
    window.location.replace(`login.html?next=${encodeURIComponent(currentPage)}`);
    return;
  }

  const pageRequiresTutor =
    (document.documentElement.dataset.requireRole || "").trim().toLowerCase() === "tutor";

  // Ordinary student pages can render as soon as Firebase confirms the signed-in
  // user. Keep tutor-only controls hidden until the Firestore role check finishes.
  // Firestore rules and the API continue to enforce all actual permissions.
  if (!pageRequiresTutor) {
    applyRoleVisibility("student");
    document.documentElement.style.visibility = "visible";
  }

  const role = await getVerifiedRole(user);
  window.LA2_USER_ROLE = role;

  if (pageRequiresTutor && !isTutorRole(role)) {
    window.location.replace("index.html");
    return;
  }

  // Reveal tutor controls only after the verified role is known.
  applyRoleVisibility(role);
  document.documentElement.style.visibility = "visible";

  // Profile creation, profile enrichment and presence are non-blocking.
  initializeOptionalProfileAndPresence(user, role).catch((err) => {
    console.warn("Optional LA2 profile/presence initialization failed:", err);
  });

  // Existing incoming-call alert startup is preserved; no call/listener implementation changed.
  if ((window.location.pathname.split("/").pop() || "").toLowerCase() !== "inbox.html") {
    window.LA2_STOP_CALL_ALERTS?.();
    window.LA2_STOP_CALL_ALERTS = startIncomingCallAlerts({ db, user });
  }

  // Re-apply after DOM is ready in case dynamic elements load slightly later.
  window.addEventListener("DOMContentLoaded", () => applyRoleVisibility(role), { once: true });

  const logoutBtn = document.getElementById("logoutBtn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      await signOut(auth);
      window.location.replace("login.html");
    });
  }
});

// LA2 page guard: render the public page shell immediately, then verify the
// Firebase session and role in the background. Firestore rules and API
// endpoints remain the authority for access to protected data and actions.

const requiredRole = (document.documentElement.dataset.requireRole || "").trim().toLowerCase();
const pageRequiresTutor = requiredRole === "tutor" || requiredRole === "admin";
const pageRequiresModerator = requiredRole === "moderator";
const pageRequiresClassStaff = requiredRole === "class_staff" || requiredRole === "class_rep" || requiredRole === "class_assistant_rep";

// Tutor-only controls stay hidden until the verified role is known.
const roleGuardStyle = document.createElement("style");
roleGuardStyle.id = "la2-role-guard";
roleGuardStyle.textContent =
  'html:not([data-la2-auth-role="super_admin"]):not([data-la2-auth-role="admin"]) [data-tutor-only="true"]{display:none!important} html:not([data-la2-auth-role="super_admin"]):not([data-la2-auth-role="admin"]):not([data-la2-auth-role="moderator"]) [data-moderator-only="true"]{display:none!important} html:not([data-la2-auth-role="super_admin"]):not([data-la2-auth-role="admin"]):not([data-la2-auth-role="moderator"]):not([data-la2-auth-role="class_rep"]):not([data-la2-auth-role="class_assistant_rep"]) [data-class-staff-only="true"]{display:none!important}';
document.head.appendChild(roleGuardStyle);

// Ordinary signed-in pages must not wait for Firebase's network modules or
// the role document before showing their page shell. Tutor-only pages remain
// hidden until the account and tutor role have both been verified.
if (pageRequiresTutor) {
  document.documentElement.style.visibility = "hidden";
} else {
  document.documentElement.style.visibility = "visible";
}

const firebaseRuntimePromise = Promise.all([
  import("./firebase-config.js"),
  import("https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js"),
  import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js")
]);

// Load call-alert code in parallel with authentication, but do not make page
// rendering wait for it. Inbox handles private calls itself; this module also handles live-class invitations globally.
const incomingCallModulePromise = import("./incoming-call.js");

const TUTOR_EMAILS = ["peterejidike53@gmail.com"];

function isTutorRole(role) {
  const value = String(role || "").trim().toLowerCase();
  return value === "super_admin" || value === "admin";
}
function isModeratorRole(role) {
  return isTutorRole(role) || String(role || "").trim().toLowerCase() === "moderator";
}
function isClassStaffRole(role) {
  return isModeratorRole(role) || ["class_rep","class_assistant_rep"].includes(String(role || "").trim().toLowerCase());
}

function applyRoleVisibility(role) {
  const normalized = String(role || "student").trim().toLowerCase();
  const tutorAllowed = isTutorRole(normalized);
  document.documentElement.dataset.la2AuthRole = normalized;

  document.querySelectorAll('[data-tutor-only="true"]').forEach((element) => {
    element.style.display = tutorAllowed ? "" : "none";
  });
  document.querySelectorAll('[data-moderator-only="true"]').forEach((element) => {
    element.style.display = isModeratorRole(normalized) ? "" : "none";
  });
  document.querySelectorAll('[data-class-staff-only="true"]').forEach((element) => {
    element.style.display = isClassStaffRole(normalized) ? "" : "none";
  });
}

function installLA2RoleBadges(db, firestore) {
  const labels={super_admin:"SUPER ADMIN",admin:"ADMIN",moderator:"MODERATOR",class_rep:"CLASS REP",class_assistant_rep:"ASSISTANT REP"};
  const cache=new Map();
  const style=document.createElement("style");
  style.textContent='.la2-role-badge{display:inline-flex;align-items:center;vertical-align:middle;margin-inline-start:5px;padding:2px 6px;border-radius:999px;font-size:9px;line-height:1.4;font-weight:800;letter-spacing:.035em;background:#e8f1ff;color:#174ea6;border:1px solid #c8dcff;white-space:nowrap}.la2-role-badge[data-role="super_admin"]{background:#fff0c2;color:#754b00;border-color:#f0d27b}.la2-role-badge[data-role="admin"]{background:#e8e0ff;color:#4c2695;border-color:#d2c3ff}.la2-role-badge[data-role="moderator"]{background:#dff5ec;color:#12613e;border-color:#b8e7d2}.la2-role-badge[data-role="class_rep"],.la2-role-badge[data-role="class_assistant_rep"]{background:#e5f3f7;color:#15566b;border-color:#c5e3eb}';
  document.head.appendChild(style);
  const decorate=async(element,uid,knownRole)=>{
    if(!element||!uid||element.querySelector(":scope > .la2-role-badge"))return;
    try{
      let role=knownRole||cache.get(uid);
      if(!role){
        const snap=await firestore.getDoc(firestore.doc(db,"publicProfiles",uid));
        role=snap.exists()?String(snap.data()?.role||"student").toLowerCase():"student";
        cache.set(uid,role);
      }
      const label=labels[role];
      if(!label||!element.isConnected)return;
      const badge=document.createElement("span");
      badge.className="la2-role-badge";badge.dataset.role=role;badge.textContent=label;
      badge.setAttribute("aria-label",label);
      element.appendChild(badge);
    }catch(error){console.warn("LA2 role badge lookup skipped:",error?.message||error);}
  };
  const scan=root=>{
    if(root?.nodeType===1&&(root.matches?.("[data-user-uid],[data-la2-role-uid]")))decorate(root,root.dataset.userUid||root.dataset.la2RoleUid,root.dataset.userRole);
    root?.querySelectorAll?.("[data-user-uid],[data-la2-role-uid]").forEach(el=>decorate(el,el.dataset.userUid||el.dataset.la2RoleUid,el.dataset.userRole));
  };
  window.LA2DecorateRoleBadge=(element,uid,role)=>decorate(element,uid,role);
  scan(document);
  new MutationObserver(records=>records.forEach(record=>record.addedNodes.forEach(node=>scan(node)))).observe(document.body,{childList:true,subtree:true});
}

async function getVerifiedRole(user, db, firestore) {
  const email = String(user.email || "").trim().toLowerCase();
  const isOwner = TUTOR_EMAILS.some(candidate => candidate.toLowerCase() === email);
  const userRef = firestore.doc(db, "users", user.uid);
  const desiredOwnerRole = "super_admin";
  try {
    const snapshot = await firestore.getDoc(userRef);
    if (isOwner) {
      if (snapshot.exists()) {
        if (String(snapshot.data()?.role || "").toLowerCase() !== desiredOwnerRole) {
          await firestore.setDoc(userRef,{role:desiredOwnerRole,email:user.email||""},{merge:true});
        }
      } else {
        await firestore.setDoc(userRef,{
          uid:user.uid,email:user.email||"",displayName:user.displayName||"",role:desiredOwnerRole,
          createdAt:firestore.serverTimestamp()
        });
      }
      return desiredOwnerRole;
    }
    if (!snapshot.exists()) {
      await firestore.setDoc(userRef,{
        uid:user.uid,email:user.email||"",displayName:user.displayName||"",role:"student",
        createdAt:firestore.serverTimestamp()
      });
      return "student";
    }
    const role=String(snapshot.data()?.role||"student").trim().toLowerCase();
    return ["admin","moderator","class_rep","class_assistant_rep"].includes(role) ? role : "student";
  } catch(error) {
    console.error("LA2 role verification failed:",error);
    return isOwner ? desiredOwnerRole : "student";
  }
}

// Profile creation and opt-in presence are deliberately non-blocking. They
// run after the page is visible and never delay navigation.
async function initializeOptionalProfileAndPresence(user, role, db, firestore) {
  const publicProfileRef = firestore.doc(db, "publicProfiles", user.uid);
  const fallbackProfile = {
    uid: user.uid,
    displayName: user.displayName ||
      (user.email || "LA2 member").split("@")[0],
    role,
    photoURL: user.photoURL || "",
    profileVisible: true,
    showOnlineStatus: false,
    allowFriendRequests: true,
    updatedAt: firestore.serverTimestamp()
  };

  let isNewPublicProfile = false;
  try {
    const existingPublicProfile = await firestore.getDoc(publicProfileRef);
    if (!existingPublicProfile.exists()) {
      await firestore.setDoc(publicProfileRef, fallbackProfile, { merge: true });
      isNewPublicProfile = true;
    } else {
      const existingData = existingPublicProfile.data() || {};
      if (Object.prototype.hasOwnProperty.call(existingData, "email")) {
        await firestore.updateDoc(publicProfileRef, {
          email: firestore.deleteField()
        });
      }
      const defaults = {};
      if (typeof existingData.profileVisible !== "boolean") {
        defaults.profileVisible = true;
      }
      if (typeof existingData.showOnlineStatus !== "boolean") {
        defaults.showOnlineStatus = false;
      }
      if (typeof existingData.allowFriendRequests !== "boolean") {
        defaults.allowFriendRequests = true;
      }
      if (Object.keys(defaults).length) {
        await firestore.setDoc(publicProfileRef, defaults, { merge: true });
      }
    }
  } catch (directoryError) {
    console.warn(
      "LA2 member directory registration failed:",
      directoryError?.message || directoryError
    );
  }

  if (isNewPublicProfile) {
    try {
      const studentSnapshot = await firestore.getDoc(
        firestore.doc(db, "students", user.uid)
      );
      if (studentSnapshot.exists()) {
        const studentData = studentSnapshot.data() || {};
        await firestore.setDoc(publicProfileRef, {
          displayName: studentData.fullName || fallbackProfile.displayName,
          photoURL: studentData.photoUrl || fallbackProfile.photoURL,
          updatedAt: firestore.serverTimestamp()
        }, { merge: true });
      }
    } catch (profileError) {
      console.warn(
        "Optional LA2 student profile enrichment skipped:",
        profileError?.message || profileError
      );
    }
  }

  let presenceTimer = null;
  let presenceEnabled = false;

  const publishPresence = () => {
    if (!presenceEnabled || document.visibilityState === "hidden") return;
    firestore.setDoc(publicProfileRef, {
      isOnline: true,
      lastSeenAt: firestore.serverTimestamp(),
      updatedAt: firestore.serverTimestamp()
    }, { merge: true }).catch((error) => {
      console.warn("LA2 presence update skipped:", error?.message || error);
    });
  };

  const markAway = () => {
    if (!presenceEnabled) return;
    window.clearInterval(presenceTimer);
    presenceTimer = null;
    firestore.setDoc(publicProfileRef, {
      isOnline: false,
      lastSeenAt: firestore.serverTimestamp(),
      updatedAt: firestore.serverTimestamp()
    }, { merge: true }).catch(() => {});
  };

  try {
    const preferences = await firestore.getDoc(publicProfileRef);
    presenceEnabled =
      preferences.exists() &&
      preferences.data().showOnlineStatus === true;
  } catch {
    presenceEnabled = false;
  }

  if (presenceEnabled) {
    publishPresence();
    presenceTimer = window.setInterval(publishPresence, 60000);
    window.addEventListener("pagehide", markAway, { once: true });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        publishPresence();
        if (!presenceTimer) {
          presenceTimer = window.setInterval(publishPresence, 60000);
        }
      } else {
        markAway();
      }
    });
  } else {
    await firestore.setDoc(
      publicProfileRef,
      { isOnline: false },
      { merge: true }
    ).catch(() => {});
  }
}

async function startLA2PageGuard() {
  try {
    const [firebaseConfig, authApi, firestore] = await firebaseRuntimePromise;
    const { auth, db } = firebaseConfig;
    const { onAuthStateChanged, signOut } = authApi;

    onAuthStateChanged(auth, async (user) => {
      if (!user) {
        const currentPage =
          window.location.pathname.split("/").pop() || "index.html";
        window.location.replace(
          `login.html?next=${encodeURIComponent(currentPage)}`
        );
        return;
      }

      try { await user.reload(); } catch (verificationRefreshError) { console.warn("Could not refresh email verification state:", verificationRefreshError); }
      if (user.email && user.emailVerified !== true) {
        try {
          const activationProfile = await firestore.getDoc(firestore.doc(db, "publicProfiles", user.uid));
          if ((activationProfile.exists() && activationProfile.data().activationRequired === true) || sessionStorage.getItem("la2_signup_activation_pending") === "1") {
            sessionStorage.setItem("la2_verification_message", "Email activation is required before opening LA2. Check your inbox for the verification link, then sign in again.");
            await signOut(auth).catch(() => {});
            window.location.replace("login.html?verify=1");
            return;
          }
        } catch (activationCheckError) {
          console.error("LA2 activation requirement check failed:", activationCheckError);
          await signOut(auth).catch(() => {});
          window.location.replace("login.html?verify=1");
          return;
        }
      }

      try {
        const restrictionRef = firestore.doc(db, "accountRestrictions", user.uid);
        const restrictionSnap = await firestore.getDoc(restrictionRef);
        if (restrictionSnap.exists()) {
          const restriction = restrictionSnap.data() || {};
          const expiry = restriction.expiresAt?.toDate ? restriction.expiresAt.toDate().getTime() : restriction.expiresAt ? new Date(restriction.expiresAt).getTime() : 0;
          const active = restriction.active === true && (restriction.permanent === true || expiry > Date.now());
          if (active) {
            sessionStorage.setItem("la2_account_restriction_message", restriction.permanent
              ? "This LA2 account has been permanently banned. Contact LA2 support if you believe this is a mistake."
              : "This LA2 account is temporarily restricted. Reason: " + (restriction.reason || "Community guidelines") + (expiry ? " Access is expected to return on " + new Date(expiry).toLocaleString() + "." : ""));
            await signOut(auth);
            window.location.replace("login.html?restricted=1");
            return;
          }
        }
      } catch (restrictionError) {
        console.error("LA2 account restriction check failed:", restrictionError);
        // Fail closed when restriction status cannot be verified.
        await signOut(auth).catch(()=>{});
        window.location.replace("login.html?restricted=1");
        return;
      }
      const role = await getVerifiedRole(user, db, firestore);
      window.LA2_USER_ROLE = role;
      try {
        const key = localStorage.getItem("la2_device_key");
        if (key && crypto?.subtle) {
          const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(key));
          const hash = Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,"0")).join("");
          const token = await user.getIdToken();
          fetch("/api/account-moderation",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+token},body:JSON.stringify({action:"register-device",deviceKeyHash:hash})}).catch(()=>{});
        }
      } catch (deviceError) { console.warn("LA2 device registration skipped:",deviceError?.message||deviceError); }

      if ((pageRequiresTutor && !isTutorRole(role)) || (pageRequiresModerator && !isModeratorRole(role)) || (pageRequiresClassStaff && !isClassStaffRole(role)) || (requiredRole === "class_rep" && !["class_rep","admin","super_admin"].includes(role)) || (requiredRole === "class_assistant_rep" && !["class_assistant_rep","class_rep","admin","super_admin"].includes(role))) {
        window.location.replace("index.html");
        return;
      }

      applyRoleVisibility(role);
      installLA2RoleBadges(db, firestore);
      document.documentElement.style.visibility = "visible";

      initializeOptionalProfileAndPresence(
        user,
        role,
        db,
        firestore
      ).catch((error) => {
        console.warn(
          "Optional LA2 profile/presence initialization failed:",
          error?.message || error
        );
      });

      incomingCallModulePromise.then((module) => {
        if (!module?.startIncomingCallAlerts) return;
        window.LA2_STOP_CALL_ALERTS?.();
        window.LA2_STOP_CALL_ALERTS =
          module.startIncomingCallAlerts({ db, user });
      }).catch((error) => {
        console.warn(
          "LA2 incoming-call alerts could not start:",
          error?.message || error
        );
      });

      const logoutButton = document.getElementById("logoutBtn");
      if (logoutButton && !logoutButton.dataset.la2LogoutBound) {
        logoutButton.dataset.la2LogoutBound = "true";
        logoutButton.addEventListener("click", async () => {
          try {
            await signOut(auth);
            window.location.replace("login.html");
          } catch (error) {
            console.error("LA2 sign-out failed:", error);
          }
        });
      }
    }, (error) => {
      console.error("LA2 authentication state listener failed:", error);
      if (pageRequiresTutor || pageRequiresModerator || pageRequiresClassStaff) {
        window.location.replace("login.html");
      }
    });
  } catch (error) {
    console.error("LA2 page authentication could not initialise:", error);
    applyRoleVisibility("student");
    if (pageRequiresTutor || pageRequiresModerator || pageRequiresClassStaff) {
      document.documentElement.style.visibility = "visible";
      window.location.replace("login.html");
    }
  }
}

startLA2PageGuard();

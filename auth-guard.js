import { auth, db } from "./firebase-config.js";
import {
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const TUTOR_EMAILS = [
  "peterejidike53@gmail.com"
];

document.documentElement.style.visibility = "hidden";

async function resolveUserRole(user) {
  const email = (user.email || "").toLowerCase();
  const isDefaultTutor = TUTOR_EMAILS.map((e) => e.toLowerCase()).includes(email);
  const userRef = doc(db, "users", user.uid);

  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const role = String(snap.data().role || "student").toLowerCase();
      if (isDefaultTutor && role !== "tutor" && role !== "admin") {
        return "tutor";
      }
      return role;
    }

    const assignedRole = isDefaultTutor ? "tutor" : "student";
    await setDoc(userRef, {
      email: user.email || "",
      displayName: user.displayName || "",
      role: assignedRole,
      createdAt: serverTimestamp()
    });
    return assignedRole;
  } catch {
    return isDefaultTutor ? "tutor" : "student";
  }
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    const currentPage = window.location.pathname.split("/").pop() || "index.html";
    window.location.replace(`login.html?next=${encodeURIComponent(currentPage)}`);
    return;
  }

  const role = await resolveUserRole(user);
  window.LA2_USER_ROLE = role;

  const requiredRole = (document.documentElement.dataset.requireRole || "").toLowerCase();
  if (requiredRole === "tutor" && role !== "tutor" && role !== "admin") {
    alert("Access restricted: Only authorized LA2 tutors can open this page.");
    window.location.replace("index.html");
    return;
  }

  document.documentElement.style.visibility = "visible";

  if (role !== "tutor" && role !== "admin") {
    document.querySelectorAll('[data-tutor-only="true"]').forEach((el) => {
      el.style.display = "none";
    });
  }

  const logoutBtn = document.getElementById("logoutBtn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      await signOut(auth);
      window.location.replace("login.html");
    });
  }
});

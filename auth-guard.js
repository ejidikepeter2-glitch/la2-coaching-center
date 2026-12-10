import { auth } from "./firebase-config.js";
import { auth } from "./firebase-config.js";
import {
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";

// Bootstrap owner only. Other staff roles must come from trusted Firebase
// Authentication custom claims set by a trusted server/Admin SDK.
const SUPER_ADMIN_EMAILS = ["peterejidike53@gmail.com"];

document.documentElement.style.visibility = "hidden";

function normalizeRole(value) {
  const role = String(value || "").trim().toLowerCase();
  if (role === "super_admin" || role === "admin" || role === "tutor") return role;
  return "student";
}

function isStaffRole(role) {
  return role === "super_admin" || role === "admin" || role === "tutor";
}

async function getVerifiedRole(user) {
  const email = String(user.email || "").trim().toLowerCase();
  if (SUPER_ADMIN_EMAILS.includes(email)) return "super_admin";

  try {
    // Custom claims are signed by Firebase Authentication. Never trust the
    // editable users/{uid}.role Firestore field for authorization.
    const tokenResult = await user.getIdTokenResult();
    const claims = tokenResult.claims || {};
    if (claims.superAdmin === true) return "super_admin";
    if (claims.admin === true) return "admin";
    if (claims.tutor === true) return "tutor";
    return normalizeRole(claims.role);
  } catch (err) {
    console.error("Secure role check failed:", err);
    return "student";
  }
}

function applyRoleVisibility(role) {
  const staffAllowed = isStaffRole(role);
  document.querySelectorAll('[data-tutor-only="true"]').forEach((el) => {
    el.style.display = staffAllowed ? "" : "none";
  });
  document.querySelectorAll('[data-admin-only="true"]').forEach((el) => {
    el.style.display = role === "super_admin" || role === "admin" ? "" : "none";
  });
  document.querySelectorAll('[data-super-admin-only="true"]').forEach((el) => {
    el.style.display = role === "super_admin" ? "" : "none";
  });
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    const currentPage = window.location.pathname.split("/").pop() || "index.html";
    window.location.replace(`login.html?next=${encodeURIComponent(currentPage)}`);
    return;
  }

  const role = await getVerifiedRole(user);
  window.LA2_USER_ROLE = role;

  const requiredRole =
    (document.documentElement.dataset.requireRole || "").trim().toLowerCase();
  const pageRequiresStaff = requiredRole === "tutor" || requiredRole === "staff";
  const pageRequiresAdmin = requiredRole === "admin";
  const pageRequiresSuperAdmin = requiredRole === "super_admin";

  if (
    (pageRequiresStaff && !isStaffRole(role)) ||
    (pageRequiresAdmin && role !== "admin" && role !== "super_admin") ||
    (pageRequiresSuperAdmin && role !== "super_admin")
  ) {
    window.location.replace("index.html");
    return;
  }

  applyRoleVisibility(role);
  document.documentElement.style.visibility = "visible";
  window.addEventListener("DOMContentLoaded", () => applyRoleVisibility(role), { once: true });

  const logoutBtn = document.getElementById("logoutBtn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      await signOut(auth);
      window.location.replace("login.html");
    });
  }
});

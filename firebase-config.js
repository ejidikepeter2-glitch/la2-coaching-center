import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";

export const firebaseConfig = {
  apiKey: "AIzaSyCMPBRt92wEbU1DBo_-G256urDmKxugvx0",
  authDomain: "jamb-cbt-mock.firebaseapp.com",
  projectId: "jamb-cbt-mock",
  storageBucket: "jamb-cbt-mock.firebasestorage.app",
  messagingSenderId: "29718557456",
  appId: "1:29718557456:web:dd251a12876195ea872b95",
  measurementId: "G-F2RS355KL4"
};

// Firebase Storage is not used by the current LA2 pages. Library PDFs use the
// server-authorised Supabase flow and Inbox media uses Cloudinary, so avoid
// loading and initialising the Firebase Storage SDK on every page.
const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

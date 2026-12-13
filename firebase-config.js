import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-storage.js";

export const firebaseConfig = {
  apiKey: "AIzaSyCMPBRt92wEbU1DBo_-G256urDmKxugvx0",
  authDomain: "jamb-cbt-mock.firebaseapp.com",
  projectId: "jamb-cbt-mock",
  storageBucket: "jamb-cbt-mock.firebasestorage.app",
  messagingSenderId: "29718557456",
  appId: "1:29718557456:web:dd251a12876195ea872b95",
  measurementId: "G-F2RS355KL4"
};

// Firebase Cloud Messaging Web Push certificate public key.
export const fcmVapidKey = "BHLh0kXCNaQuOHSf9gJahMZu0I2YlUnq7AchXTJ70pa1ZNNVoiOGJMd__3gwjhKbsZ6BqnPd5Q2bz9745YsNGzk";

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
export const storage = getStorage(app);

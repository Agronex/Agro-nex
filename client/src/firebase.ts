// src/firebase.ts
import { initializeApp, getApps } from "firebase/app";
import { connectAuthEmulator, getAuth, GoogleAuthProvider } from "firebase/auth";
import { connectFirestoreEmulator, Firestore, getFirestore, initializeFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyAhoquiKJ6S2OTM3A5PaSeX0JOQsD1jJcE",
  authDomain: "agronex-e9a1a.firebaseapp.com",
  projectId: "agronex-e9a1a",
  storageBucket: "agronex-e9a1a.firebasestorage.app",
  messagingSenderId: "590109501565",
  appId: "1:590109501565:web:c1086b2ea6ee9872efe914",
  measurementId: "G-G26J2WK5FD"
};

const local = import.meta.env.VITE_USE_EMULATORS === "true";
if (local && !["localhost", "127.0.0.1"].includes(location.hostname)) {
  throw new Error("Firebase emulators require a local host");
}
const config = local ? { apiKey: "demo", projectId: "demo-agronex", authDomain: "localhost" } : firebaseConfig;
const app = getApps().length === 0 ? initializeApp(config) : getApps()[0];

export const auth = getAuth(app);

let db: Firestore;
try {
  db = initializeFirestore(app, {
    experimentalForceLongPolling: true,
  });
} catch {
  db = getFirestore(app);
}

if (local) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099");
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
}

export { db };
export const googleProvider = new GoogleAuthProvider();

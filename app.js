// app.js
// Shared Firebase + realtime room logic for Timer + Supervisor pages.
//
// You MUST paste your Firebase web app config below.
// Firebase setup docs (CDN module): https://firebase.google.com/docs/web/alt-setup

import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  getAuth,
  signInAnonymously,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  addDoc,
  deleteDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

/** 1) PASTE YOUR FIREBASE CONFIG HERE */
const firebaseConfig = {
  apiKey: "PASTE_ME",
  authDomain: "PASTE_ME",
  projectId: "PASTE_ME",
  storageBucket: "PASTE_ME",
  messagingSenderId: "PASTE_ME",
  appId: "PASTE_ME",
};

let _app = null;
let _auth = null;
let _db = null;

/** Initialize Firebase app once */
export function initFirebase() {
  if (_app) return;
  if (getApps().length === 0) {
    _app = initializeApp(firebaseConfig);
  } else {
    _app = getApps()[0];
  }
  _auth = getAuth(_app);
  _db = getFirestore(_app);
}

/** Ensure anonymous auth is signed in. Returns { uid }. */
export async function ensureAnonAuth() {
  if (!_auth) throw new Error("Call initFirebase() first.");

  // If already signed in, return quickly
  if (_auth.currentUser) return { uid: _auth.currentUser.uid };

  // Wait for auth state; if none, sign in anonymously
  const uid = await new Promise(async (resolve, reject) => {
    const unsub = onAuthStateChanged(_auth, async (user) => {
      try {
        if (user) {
          unsub();
          resolve(user.uid);
          return;
        }
        // Not signed in yet -> sign in
        await signInAnonymously(_auth);
        // onAuthStateChanged will fire again with user
      } catch (e) {
        unsub();
        reject(e);
      }
    });
  });

  return { uid };
}

/** Create/update room doc (optional metadata). Safe to call anytime. */
async function ensureRoom(roomId) {
  if (!_db) throw new Error("Call initFirebase() first.");
  const roomRef = doc(_db, "rooms", roomId);
  // merge so it doesn't overwrite existing info
  await setDoc(
    roomRef,
    { createdAt: serverTimestamp() },
    { merge: true }
  );
}

/** Add a run to a room. data: {label,time_ms,time_display,deviceName} */
export async function addRunToRoom(roomId, data) {
  if (!_db || !_auth) throw new Error("Call initFirebase() first.");
  if (!_auth.currentUser) throw new Error("Not authenticated.");

  const cleanRoom = String(roomId || "").trim();
  if (!cleanRoom) throw new Error("roomId required");

  await ensureRoom(cleanRoom);

  const runsCol = collection(_db, "rooms", cleanRoom, "runs");
  const payload = {
    deviceId: _auth.currentUser.uid,
    deviceName: String(data.deviceName || "Timer").slice(0, 40),
    label: String(data.label || "").slice(0, 120),
    time_ms: Number(data.time_ms || 0),
    time_display: String(data.time_display || ""),
    created_at: serverTimestamp(),
  };

  await addDoc(runsCol, payload);
}

/**
 * Listen to room runs in realtime.
 * callback receives array of runs: [{id,label,time_ms,time_display,deviceName,deviceId,created_at}]
 */
export function listenRoomRuns(roomId, callback) {
  if (!_db) throw new Error("Call initFirebase() first.");

  const cleanRoom = String(roomId || "").trim();
  if (!cleanRoom) throw new Error("roomId required");

  const runsCol = collection(_db, "rooms", cleanRoom, "runs");
  const q = query(runsCol, orderBy("created_at", "desc"));

  const unsub = onSnapshot(q, (snap) => {
    const runs = [];
    snap.forEach((d) => {
      const v = d.data();
      runs.push({
        id: d.id,
        label: v.label || "",
        time_ms: v.time_ms ?? 0,
        time_display: v.time_display || "",
        deviceName: v.deviceName || "",
        deviceId: v.deviceId || "",
        // created_at is a Firestore Timestamp; convert to ISO if present
        created_at: v.created_at?.toDate ? v.created_at.toDate().toISOString() : "",
      });
    });
    callback(runs);
  });

  return unsub;
}

/** Delete one run by id */
export async function deleteRun(roomId, runId) {
  if (!_db) throw new Error("Call initFirebase() first.");
  const cleanRoom = String(roomId || "").trim();
  const cleanRun = String(runId || "").trim();
  if (!cleanRoom || !cleanRun) throw new Error("roomId and runId required");
  await deleteDoc(doc(_db, "rooms", cleanRoom, "runs", cleanRun));
}

/** Clear all runs in a room (supervisor button). */
export async function clearRoomRuns(roomId) {
  if (!_db) throw new Error("Call initFirebase() first.");
  const cleanRoom = String(roomId || "").trim();
  if (!cleanRoom) throw new Error("roomId required");

  const runsCol = collection(_db, "rooms", cleanRoom, "runs");
  const snap = await getDocs(runsCol);
  const deletions = [];
  snap.forEach((d) => deletions.push(deleteDoc(d.ref)));
  await Promise.all(deletions);
}

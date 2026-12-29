// Run "seed" before emulator export, then "verify" after a fresh emulator import.
import assert from "node:assert/strict";
import { deleteApp, initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import {
  connectFirestoreEmulator, doc, getDocFromServer, getFirestore, increment, serverTimestamp, writeBatch,
} from "firebase/firestore";

const mode = process.argv[2];
assert.ok(["seed", "verify"].includes(mode));
const app = initializeApp({ projectId: "demo-agronex", apiKey: "demo" });
const auth = getAuth(app);
const db = getFirestore(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099");
connectFirestoreEmulator(db, "127.0.0.1", 8080);
const login = mode === "seed" ? createUserWithEmailAndPassword : signInWithEmailAndPassword;
const account = name => login(auth, `${name}@example.test`, "EmulatorOnly-2026");
try {
  const { user: { uid } } = await account("owner");
  const user = doc(db, "users", uid);
  const settings = doc(user, "settings/app");
  const crop = doc(user, "cropRecords/rice");
  const thread = doc(user, "chatThreads/one");
  const message = doc(thread, "messages/one");
  const pending = doc(user, "chatThreads/pending");
  const post = doc(db, "communityPosts/recovery");
  const reply = doc(post, "replies/RecoveryTestReply001");
  if (mode === "seed") {
    const batch = writeBatch(db);
    batch.set(user, { username: "Recovery" });
    batch.set(settings, { privacy: { saveChatHistory: false } });
    batch.set(crop, { cropName: "Rice", area: 2 });
    batch.set(thread, { messageCount: 1, updatedAt: serverTimestamp() });
    batch.set(message, { role: "user", content: "Fixture", timestamp: serverTimestamp() });
    batch.set(pending, { deleting: true });
    batch.set(post, { authorId: uid, author: "Owner", timestamp: serverTimestamp(), category: "tip",
      likes: 0, likedBy: [], replies: 0, title: "Recovery", content: "Fixture" });
    await batch.commit();
    const replies = writeBatch(db);
    replies.set(reply, { authorId: uid, author: "Owner", content: "Response", timestamp: serverTimestamp() });
    replies.update(post, { replies: increment(1), lastReplyId: reply.id });
    await replies.commit();
  }
  const read = async ref => (await getDocFromServer(ref)).data();
  assert.equal((await read(user)).username, "Recovery");
  assert.equal((await read(settings)).privacy.saveChatHistory, false);
  assert.deepEqual(await read(crop), { cropName: "Rice", area: 2 });
  assert.equal((await read(thread)).messageCount, 1);
  assert.equal((await read(message)).content, "Fixture");
  assert.equal((await read(pending)).deleting, true);
  assert.equal((await read(post)).replies, 1);
  assert.equal((await read(post)).lastReplyId, reply.id);
  assert.equal((await read(reply)).authorId, uid);
  await account("visitor");
  assert.equal((await read(reply)).content, "Response");
  for (const ref of [user, settings, crop, thread, message, pending]) {
    await assert.rejects(read(ref), { code: "permission-denied" });
  }
  console.log(`PASS ${mode}: two emulator logins, eight documents, counters and access boundaries`);
} finally {
  await deleteApp(app);
}

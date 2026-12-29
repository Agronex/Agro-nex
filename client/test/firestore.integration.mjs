// Run with firebase emulators:exec and the private rules in this checkout.
import assert from "node:assert/strict";
import test from "node:test";
import { initializeApp, deleteApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInAnonymously } from "firebase/auth";
import {
  arrayUnion, collection, connectFirestoreEmulator, deleteDoc, doc, getDocFromServer,
  getFirestore, increment, serverTimestamp, setDoc, updateDoc, writeBatch,
} from "firebase/firestore";

function account(t, name) {
  const app = initializeApp({ projectId: "demo-agronex", apiKey: "demo" }, name);
  t.after(() => deleteApp(app));
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099");
  const db = getFirestore(app);
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  return { db, auth };
}

const denied = operation => assert.rejects(operation, { code: "permission-denied" });
test("owner isolation and community writes", { timeout: 40000 }, async t => {
  const owner = account(t, "owner");
  const visitor = account(t, "visitor");
  const uid = (await signInAnonymously(owner.auth)).user.uid;
  const post = doc(collection(owner.db, "communityPosts"));
  const otherPost = doc(visitor.db, post.path);
  await denied(getDocFromServer(otherPost));
  const otherUid = (await signInAnonymously(visitor.auth)).user.uid;
  for (const path of ["settings/app", "cropRecords/sample", "chatThreads/sample", "activities/sample"]) {
    const own = doc(owner.db, `users/${uid}/${path}`);
    await setDoc(own, { cropName: "Rice", area: 1 });
    await denied(getDocFromServer(doc(visitor.db, own.path)));
    await denied(deleteDoc(doc(visitor.db, own.path)));
  }
  await denied(setDoc(doc(owner.db, `users/${uid}/cropRecords/bad`), { cropName: "Rice", area: 0 }));
  const message = doc(owner.db, `users/${uid}/chatThreads/sample/messages/a`);
  await setDoc(message, { role: "user", content: "hello" });
  await denied(setDoc(message, { role: "system", content: "hello" }));
  await denied(getDocFromServer(doc(visitor.db, message.path)));
  await updateDoc(doc(owner.db, `users/${uid}/chatThreads/sample`), { deleting: true });
  await denied(setDoc(message, { role: "user", content: "late message" }));
  await deleteDoc(message);
  const data = { authorId: uid, author: "Farmer", title: "Test", content: "Rice", category: "tip",
    timestamp: serverTimestamp(), likes: 0, likedBy: [], replies: 0 };
  await denied(setDoc(otherPost, data));
  await denied(setDoc(post, { ...data, likes: 99 }));
  await setDoc(post, data);
  await denied(updateDoc(otherPost, { title: "Other" }));
  await denied(updateDoc(otherPost, { replies: increment(1) }));
  await denied(deleteDoc(otherPost));
  const like = { likes: increment(1), likedBy: arrayUnion(otherUid) };
  await updateDoc(otherPost, like);
  await denied(updateDoc(otherPost, like));
  const reply = doc(collection(otherPost, "replies"));
  const replyData = { author: "Visitor", authorId: otherUid, content: "Great", timestamp: serverTimestamp() };
  await denied(setDoc(reply, replyData));
  const batch = writeBatch(visitor.db);
  batch.set(reply, replyData);
  batch.update(otherPost, { replies: increment(1), lastReplyId: reply.id });
  await batch.commit();
  assert.equal((await getDocFromServer(post)).data().replies, 1);
  await denied(updateDoc(otherPost, { deleting: true }));
  await updateDoc(post, { deleting: true });
  const late = doc(collection(otherPost, "replies"));
  const concurrent = writeBatch(visitor.db);
  concurrent.set(late, replyData);
  concurrent.update(otherPost, { replies: increment(1), lastReplyId: late.id });
  await denied(concurrent.commit());
  await deleteDoc(doc(owner.db, reply.path));
  await deleteDoc(post);
});

import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getDocsFromServer,
  limit,
  limitToLast,
  increment,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { db } from "../firebase";
import { ChatMessage, ChatThread } from "../types";

const THREAD_LIMIT = 20;
const MESSAGE_LIMIT = 100;

function threadsCollection(uid: string) {
  return collection(db, "users", uid, "chatThreads");
}

function messagesCollection(uid: string, threadId: string) {
  return collection(db, "users", uid, "chatThreads", threadId, "messages");
}

function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === "string") return value;
  return new Date().toISOString();
}

function preview(text: string) {
  return text.replace(/\s+/g, " ").trim().slice(0, 120) || "New conversation";
}

export async function listChatThreads(uid: string, all = false): Promise<ChatThread[]> {
  const snapshot = all ? await getDocsFromServer(threadsCollection(uid)) :
    await getDocs(query(threadsCollection(uid), orderBy("updatedAt", "desc"), limit(THREAD_LIMIT)));
  return snapshot.docs.map((entry) => {
    const data = entry.data();
    return {
      id: entry.id,
      title: data.title || "New conversation",
      createdAt: toIso(data.createdAt),
      updatedAt: toIso(data.updatedAt),
      lastMessagePreview: data.lastMessagePreview || "",
      messageCount: data.messageCount || 0,
    };
  });
}

export async function createChatThread(uid: string, title = "New conversation"): Promise<ChatThread> {
  const threadRef = doc(collection(db, "users", uid, "chatThreads"));
  const now = serverTimestamp();
  await setDoc(threadRef, {
    title,
    createdAt: now,
    updatedAt: now,
    lastMessagePreview: "",
    messageCount: 0,
  });

  return {
    id: threadRef.id,
    title,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    lastMessagePreview: "",
    messageCount: 0,
  };
}

export async function loadChatMessages(uid: string, threadId: string, all = false): Promise<ChatMessage[]> {
  const ordered = query(messagesCollection(uid, threadId), orderBy("timestamp", "asc"));
  const snapshot = all ? await getDocsFromServer(messagesCollection(uid, threadId)) :
    await getDocs(query(ordered, limitToLast(MESSAGE_LIMIT)));
  const messages = snapshot.docs.map((entry) => {
    const data = entry.data();
    return {
      id: entry.id,
      role: data.role,
      content: data.content,
      timestamp: toIso(data.timestamp),
    };
  });
  // An ordered Firestore query would omit legacy records with no timestamp.
  return all ? messages.sort((a, b) => a.timestamp.localeCompare(b.timestamp)) : messages;
}

export async function appendChatMessage(uid: string, threadId: string, message: Omit<ChatMessage, "id" | "timestamp">) {
  const threadRef = doc(db, "users", uid, "chatThreads", threadId);
  const batch = writeBatch(db);
  const messageRef = doc(messagesCollection(uid, threadId));
  batch.set(messageRef, {
    role: message.role,
    content: message.content,
    timestamp: serverTimestamp(),
  });

  batch.update(
    threadRef,
    {
      updatedAt: serverTimestamp(),
      lastMessagePreview: preview(message.content),
      messageCount: increment(1),
    },
  );
  await batch.commit();

  return {
    id: messageRef.id,
    role: message.role,
    content: message.content,
    timestamp: new Date().toISOString(),
  };
}

export async function renameChatThread(uid: string, threadId: string, title: string) {
  await updateDoc(doc(db, "users", uid, "chatThreads", threadId), { title, updatedAt: serverTimestamp() });
}

export async function deleteChatThread(uid: string, threadId: string) {
  const threadRef = doc(db, "users", uid, "chatThreads", threadId);
  // A concurrent append must fail before the last empty-page check.
  await updateDoc(threadRef, { deleting: true });
  const page = query(messagesCollection(uid, threadId), limit(250));
  for (;;) {
    const messages = await getDocsFromServer(page);
    if (messages.empty) break;
    const batch = writeBatch(db);
    messages.forEach(entry => batch.delete(entry.ref));
    await batch.commit();
  }
  await deleteDoc(threadRef);
}

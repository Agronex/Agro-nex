import { getAdditionalUserInfo, signInWithPopup } from "firebase/auth";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { auth, db, googleProvider } from "../firebase";

export async function signInWithGoogle() {
  const result = await signInWithPopup(auth, googleProvider);
  if (!getAdditionalUserInfo(result)?.isNewUser) return;
  const { user } = result;
  await setDoc(doc(db, "users", user.uid), {
    username: user.displayName || "Farmer",
    email: user.email || "",
    createdAt: serverTimestamp(),
    profileImage: user.photoURL || "",
    bio: "",
  });
}

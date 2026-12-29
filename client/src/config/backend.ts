const local = import.meta.env.VITE_USE_EMULATORS === "true";
const fallback = import.meta.env.PROD && !local ? "https://agro-nex.onrender.com" : "http://localhost:5000";

export const BACKEND_URL = (import.meta.env.VITE_BACKEND_URL?.trim() || fallback).replace(/\/+$/, "");
if (local) {
  for (const endpoint of [BACKEND_URL, import.meta.env.VITE_DISEASE_API_URL?.trim()]) {
    if (endpoint && !["localhost", "127.0.0.1", "[::1]"].includes(new URL(endpoint).hostname)) {
      throw new Error("Emulator builds require loopback API and ML endpoints.");
    }
  }
}

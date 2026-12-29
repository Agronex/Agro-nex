import express from "express";
import multer from "multer";

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 0, parts: 1 },
}).single("image");
const ML_BASE = (process.env.ML_SERVICE_URL ||
  (process.env.NODE_ENV === "development" ? "http://localhost:8000" : "")).replace(/\/+$/, "");
const ML_TOKEN = process.env.ML_SERVICE_TOKEN;
if (ML_TOKEN && ML_BASE) {
  const target = new URL(ML_BASE);
  if (target.protocol !== "https:" && !["127.0.0.1", "localhost", "[::1]"].includes(target.hostname)) {
    throw new Error("ML_SERVICE_URL must use HTTPS outside loopback");
  }
}

// Bound in-memory files across all IPs, including while waiting for inference.
const MAX_ACTIVE_SCANS = 4;
// Absorb short bursts without buffering more files or retrying an inference.
const waiting = new Set();
let activeScans = 0;
async function readImage(req, res, next) {
  if (activeScans >= MAX_ACTIVE_SCANS) {
    if (waiting.size < 2) {
      const { promise, resolve } = Promise.withResolvers();
      waiting.add(resolve);
      const timer = setTimeout(resolve, 5000);
      res.once("close", resolve);
      await promise;
      clearTimeout(timer);
      waiting.delete(resolve);
      res.off("close", resolve);
      if (res.destroyed) return;
    }
    if (activeScans >= MAX_ACTIVE_SCANS) {
      return res.status(503).set("Retry-After", "5").json({ error: "Scanner busy. Try again shortly." });
    }
  }
  activeScans++;
  res.once("close", () => {
    activeScans--;
    const wake = waiting.values().next().value;
    if (wake) {
      waiting.delete(wake);
      wake();
    }
  });
  upload(req, res, (error) => {
    if (res.destroyed) return;
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: "Image exceeds 8 MB" });
    return res.status(400).json({ error: "Expected one multipart image" });
  });
}

router.post(["/", "/predict"], readImage, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No image file provided" });
  const { buffer, mimetype } = req.file;
  const jpeg = mimetype === "image/jpeg" && buffer.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"));
  const png = mimetype === "image/png" && buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  if (!jpeg && !png) return res.status(415).json({ error: "Expected a JPEG or PNG image" });
  if (!ML_BASE) return res.status(503).json({ error: "ML service unavailable" });

  const form = new FormData();
  form.append("image", new Blob([buffer], { type: mimetype }), jpeg ? "leaf.jpg" : "leaf.png");
  const disconnected = new AbortController();
  res.once("close", () => disconnected.abort());
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const upstream = await fetch(`${ML_BASE}/predict`, {
        method: "POST",
        headers: ML_TOKEN ? { "X-ML-Token": ML_TOKEN } : {},
        body: form,
        redirect: "error",
        signal: AbortSignal.any([disconnected.signal, AbortSignal.timeout(30000)]),
      });
      if (upstream.ok) return res.json(await upstream.json());
      await upstream.body?.cancel();
      if (upstream.status >= 500 && attempt === 0) continue;
      const invalidImage = [400, 413, 415, 422].includes(upstream.status);
      return res.status(invalidImage ? upstream.status : 502)
        .json({ error: invalidImage ? "Image rejected" : "ML service error" });
    } catch (error) {
      if (disconnected.signal.aborted) return;
      if (attempt === 0 && (error.name === "TimeoutError" || error.cause?.code === "ECONNRESET")) continue;
      return res.status(503).json({ error: "ML service unavailable" });
    }
  }
});

export default router;

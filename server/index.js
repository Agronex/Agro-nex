import "./config.js";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import rateLimit from "express-rate-limit";

import chatRoutes from "./routes/chatRoutes.js";
import weatherRoutes from "./routes/weatherRoutes.js";
import alertRoutes from "./routes/alertRoutes.js";
import diseaseRoutes from "./routes/diseaseRoutes.js";
import yieldRoutes from "./routes/yieldRoutes.js";
import marketRoutes from "./routes/marketRoutes.js";
import { requireUser } from "./services/firebaseAuth.js";

const app = express();
if (process.env.RENDER === "true" || process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);

// ── Security headers ─────────────────────────────────────────────────────────
app.use(helmet());

// ── Response compression ──────────────────────────────────────────────────────
app.use(
  compression({
    filter: (req, res) => {
      if (req.path.startsWith("/chat/stream")) return false;
      return compression.filter(req, res);
    },
  })
);

// Preview sites must be listed individually; Vercel project prefixes are not identities.
const ALLOWED_ORIGINS = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean)
  : ["https://agronex1.vercel.app", "https://agro-nex.vercel.app"];

function isAllowedOrigin(origin) {
  return !origin || ALLOWED_ORIGINS.includes(origin) ||
    (process.env.NODE_ENV !== "production" && origin === "http://localhost:5173");
}

export { isAllowedOrigin };

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (mobile apps, curl, Render health checks)
      if (isAllowedOrigin(origin)) return callback(null, true);
      const err = new Error("Origin not allowed");
      err.status = 403;
      callback(err);
    },
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

app.get("/health", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.status(200).json({ status: "ok", ts: Date.now() });
});

// ── Request timeout middleware ────────────────────────────────────────────────
app.use((req, res, next) => {
  const timeoutMs =
    /^\/yield(\/|$)/i.test(req.path)
      ? 95000
      : /^\/(chat|disease)(\/|$)/i.test(req.path)
        ? 70000
        : 30000;
  req.setTimeout(timeoutMs);
  res.setTimeout(timeoutMs);
  next();
});

// ── Global rate limiter — prevents DoS ──────────────────────────────────────
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please try again later." },
});
app.use(globalLimiter);

// ── Stricter limiter for expensive AI/ML routes ───────────────────────────────
const aiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10,
  message: { error: "Rate limit reached for AI endpoints. Please wait a moment." },
});

// ── Routes ───────────────────────────────────────────────────────────────────
app.use("/chat", aiLimiter, requireUser, express.json({ limit: "512kb" }), chatRoutes);
app.use("/weather", express.json({ limit: "4kb" }), weatherRoutes);
app.use("/alerts", alertRoutes);
app.use("/disease", aiLimiter, requireUser, diseaseRoutes);
app.use("/yield", aiLimiter, requireUser, express.json({ limit: "16kb" }), yieldRoutes);
app.use("/market-prices", marketRoutes);

// ── 404 handler ───────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ error: "Route not found" });
});

// ── Global error handler — never expose stack traces in prod ─────────────────
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || 500;
  if (status >= 500) console.error("[Server Error]", status, err.name);
  res.status(status).json({
    error: status === 413 ? "Request too large" : status < 500 ? "Invalid request" : "Internal server error",
  });
});

// ── Start ─────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;
const server =
  process.env.NODE_ENV === "test"
    ? null
    : app.listen(PORT, process.env.HOST || "0.0.0.0", () => {
        console.log(`✅ AgroNex server running on port ${PORT}`);
      });

export default app;

// ── Graceful shutdown ─────────────────────────────────────────────────────────
function gracefulShutdown(signal) {
  console.log(`\n🛑 ${signal} received — shutting down gracefully…`);
  server?.close(() => {
    console.log("✅ HTTP server closed.");
    process.exit(0);
  });
  // Allow an admitted scan (5s queue + two 30s attempts) or yield prediction
  // (two 40s attempts) to finish.
  setTimeout(() => {
    console.error("⚠️  Forced shutdown after timeout.");
    process.exit(1);
  }, 100000).unref();
}
if (server) {
  server.requestTimeout = 70000;
  server.headersTimeout = 15000;
  process.once("SIGTERM", () => gracefulShutdown("SIGTERM"));
  process.once("SIGINT", () => gracefulShutdown("SIGINT"));
}

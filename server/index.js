import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import rateLimit from "express-rate-limit";

import chatRoutes from "./routes/chatRoutes.js";
import weatherRoutes from "./routes/weatherRoutes.js";
import alertRoutes from "./routes/alertRoutes.js";
import diseaseRoutes from "./routes/diseaseRoutes.js";
import marketRoutes from "./routes/marketRoutes.js";

// ── Process-level error handlers — prevent silent crashes ─────────────────────
process.on("uncaughtException", (err) => {
  console.error("[UNCAUGHT EXCEPTION]", err.message, err.stack);
});
process.on("unhandledRejection", (reason) => {
  console.error("[UNHANDLED REJECTION]", reason);
});

const app = express();
app.set("trust proxy", 1);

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

// ── CORS — allow configured origins plus this project's Vercel deployments ───
const ALLOWED_ORIGINS = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean)
  : [];

// The deployed frontend is agronex1.vercel.app. The older agro-nex project
// name is kept for compatibility. Preview URLs follow <project>-<suffix>.
const VERCEL_PROJECT_ORIGIN =
  /^https:\/\/(?:agronex1|agro-nex)(?:-[a-z0-9-]+)?\.vercel\.app$/i;

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (origin === "http://localhost:5173") return true;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  return VERCEL_PROJECT_ORIGIN.test(origin);
}

export { isAllowedOrigin };

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (mobile apps, curl, Render health checks)
      if (isAllowedOrigin(origin)) return callback(null, true);
      const err = new Error(`CORS: origin ${origin} not allowed`);
      err.status = 403;
      callback(err);
    },
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

app.use(express.json({ limit: "512kb" }));

// ── Request timeout middleware ────────────────────────────────────────────────
app.use((req, res, next) => {
  const timeoutMs =
    req.path.startsWith("/chat/stream") || req.path.startsWith("/disease")
      ? 65000
      : 30000;
  req.setTimeout(timeoutMs);
  res.setTimeout(timeoutMs, () => {
    if (!res.headersSent) {
      res.status(408).json({ error: "Request timeout" });
    }
  });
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
app.use("/chat", aiLimiter, chatRoutes);
app.use("/weather", weatherRoutes);
app.use("/alerts", alertRoutes);
app.use("/disease", aiLimiter, diseaseRoutes);
app.use("/market-prices", marketRoutes);

// ── Health check ─────────────────────────────────────────────────────────────
app.get("/health", (req, res) => {
  res.set("Cache-Control", "public, max-age=10");
  res.status(200).json({ status: "ok", ts: Date.now() });
});

// ── 404 handler ───────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ error: "Route not found" });
});

// ── Global error handler — never expose stack traces in prod ─────────────────
app.use((err, req, res, _next) => {
  const isProd = process.env.NODE_ENV === "production";
  console.error("[Server Error]", err.message);
  res.status(err.status || 500).json({
    error: isProd ? "Internal server error" : err.message,
  });
});

// ── Start ─────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;
const server =
  process.env.NODE_ENV === "test"
    ? null
    : app.listen(PORT, "0.0.0.0", () => {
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
  // Force exit after 10s if connections won't drain
  setTimeout(() => {
    console.error("⚠️  Forced shutdown after timeout.");
    process.exit(1);
  }, 10000).unref();
}
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
import express from "express";
import { shareRequest } from "../services/lib-cache.js";

const router = express.Router();

const YIELD_BASE = (process.env.YIELD_SERVICE_URL || "").trim().replace(/\/+$/, "");
const YIELD_TOKEN = (process.env.YIELD_SERVICE_TOKEN || "").trim();

// Fail fast on an unsafe upstream. Plain HTTP is only for local loopback tests.
if (YIELD_BASE) {
  const target = new URL(YIELD_BASE);
  if (target.protocol !== "https:" && !["127.0.0.1", "localhost", "[::1]"].includes(target.hostname)) {
    throw new Error("YIELD_SERVICE_URL must use HTTPS outside loopback");
  }
}

// A cold prediction fetches NASA POWER weather (~10-30 s), so each attempt has
// a 40 s cap and the route middleware allows one full retry (2 x 40 s + slack).
const PREDICT_ATTEMPT_TIMEOUT_MS = 40000;
const OPTIONS_TIMEOUT_MS = 15000;
const OPTIONS_CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_ERROR_MESSAGE_LENGTH = 300;

// Only these fields are forwarded to the inference Space. Market price is
// deliberately never accepted from the browser: gross_revenue stays null until
// a verified server-side price flow supplies it.
const ALLOWED_FIELDS = [
  "mode",
  "crop",
  "season",
  "year",
  "state",
  "district",
  "latitude",
  "longitude",
  "area_ha",
];

let cachedOptions = null;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function upstreamHeaders(json) {
  const headers = { Accept: "application/json" };
  if (json) headers["Content-Type"] = "application/json";
  if (YIELD_TOKEN) headers["X-ML-Token"] = YIELD_TOKEN;
  return headers;
}

async function readUpstreamJson(response) {
  try {
    return await response.json();
  } catch {
    await response.body?.cancel().catch(() => {});
    return null;
  }
}

function errorCode(envelope) {
  return typeof envelope?.error?.code === "string" ? envelope.error.code : "";
}

function errorMessage(envelope) {
  const message = envelope?.error?.message;
  return typeof message === "string" && message.trim()
    ? message.trim().slice(0, MAX_ERROR_MESSAGE_LENGTH)
    : "";
}

function filterPredictRequest(body) {
  const payload = {};
  for (const key of ALLOWED_FIELDS) {
    if (Object.hasOwn(body, key) && body[key] !== undefined) payload[key] = body[key];
  }
  return payload;
}

function hasText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function hasValue(value) {
  return value !== undefined && value !== null && !(typeof value === "string" && value.trim() === "");
}

// Mirrors the Space's missing-location rule so incomplete requests fail here
// instead of spending an inference call. No default coordinates are assumed.
function hasExplicitLocation(payload) {
  return (hasText(payload.state) && hasText(payload.district))
    || (hasValue(payload.latitude) && hasValue(payload.longitude));
}

function validOptions(data) {
  if (!isPlainObject(data)) return false;
  const stringArray = (value) => Array.isArray(value) && value.every((item) => typeof item === "string");
  const stringArrayMap = (value) =>
    isPlainObject(value) && Object.values(value).every((items) => stringArray(items));
  return stringArray(data.crops)
    && stringArray(data.seasons)
    && stringArrayMap(data.crop_seasons)
    && stringArray(data.states)
    && stringArrayMap(data.districts)
    && Number.isFinite(data.min_year)
    && Number.isFinite(data.max_year);
}

async function fetchOptions() {
  const upstream = await fetch(`${YIELD_BASE}/options`, {
    method: "GET",
    headers: upstreamHeaders(false),
    redirect: "error",
    signal: AbortSignal.timeout(OPTIONS_TIMEOUT_MS),
  });
  if (!upstream.ok) {
    await upstream.body?.cancel().catch(() => {});
    throw new Error(`Yield options upstream status ${upstream.status}`);
  }
  const data = await readUpstreamJson(upstream);
  if (!validOptions(data)) throw new Error("Invalid yield options response");
  return data;
}

// GET /yield/options — cached for an hour; concurrent misses share one fetch.
router.get("/options", async (_req, res) => {
  if (!YIELD_BASE) return res.status(503).json({ error: "Yield service unavailable" });
  if (cachedOptions && cachedOptions.expiresAt > Date.now()) {
    res.set("Cache-Control", "private, max-age=300");
    return res.json(cachedOptions.data);
  }
  try {
    const data = await shareRequest("yield:options", fetchOptions);
    cachedOptions = { data, expiresAt: Date.now() + OPTIONS_CACHE_TTL_MS };
    res.set("Cache-Control", "private, max-age=300");
    return res.json(data);
  } catch {
    console.error("[Yield] options unavailable");
    return res.status(503).json({ error: "Yield options are temporarily unavailable" });
  }
});

// POST /yield/predict (and POST /yield) — proxies one explicit-location request.
router.post(["/", "/predict"], async (req, res) => {
  const body = req.body;
  if (!isPlainObject(body)) {
    return res.status(400).json({ error: "Request body must be a JSON object" });
  }
  const payload = filterPredictRequest(body);
  if (!hasExplicitLocation(payload)) {
    return res.status(400).json({ error: "State and district, or latitude and longitude, are required" });
  }
  if (!YIELD_BASE) return res.status(503).json({ error: "Yield service unavailable" });

  const disconnected = new AbortController();
  res.once("close", () => disconnected.abort());

  for (let attempt = 0; attempt < 2; attempt++) {
    let upstream;
    try {
      upstream = await fetch(`${YIELD_BASE}/predict`, {
        method: "POST",
        headers: upstreamHeaders(true),
        body: JSON.stringify(payload),
        redirect: "error",
        signal: AbortSignal.any([disconnected.signal, AbortSignal.timeout(PREDICT_ATTEMPT_TIMEOUT_MS)]),
      });
    } catch {
      if (disconnected.signal.aborted) return;
      if (attempt === 0) continue;
      console.error("[Yield] prediction request failed");
      return res.status(503).json({ error: "Yield service unavailable" });
    }

    if (upstream.ok) {
      const data = await readUpstreamJson(upstream);
      if (isPlainObject(data) && isPlainObject(data.prediction) && isPlainObject(data.resolved_request)) {
        return res.json(data);
      }
      if (attempt === 0) continue;
      return res.status(502).json({ error: "Yield service returned an invalid response" });
    }

    // Retry once on upstream server errors before reading the body.
    if (upstream.status >= 500 && attempt === 0) {
      await upstream.body?.cancel().catch(() => {});
      continue;
    }

    const envelope = await readUpstreamJson(upstream);
    const code = errorCode(envelope);

    // Actionable validation/location errors from the predictor are safe to relay.
    if (
      (upstream.status === 400 && code)
      || (upstream.status === 422 && code)
      || (upstream.status === 404 && code === "location_not_found")
    ) {
      return res.status(upstream.status).json({ error: errorMessage(envelope) || "Yield request rejected" });
    }

    if (upstream.status >= 500) {
      console.error("[Yield] prediction upstream status", upstream.status, code || "unknown");
      if (code === "weather_unavailable") {
        return res.status(503).json({ error: "Weather data is temporarily unavailable. Please retry shortly." });
      }
      if (code === "calibration_missing" || code === "artifacts_missing") {
        return res.status(503).json({ error: "Yield service is temporarily unavailable" });
      }
      return res.status(502).json({ error: "Yield service error" });
    }

    if (upstream.status === 429) {
      res.set("Retry-After", "10");
      return res.status(503).json({ error: "Yield service is busy. Please try again shortly." });
    }

    // Shared-token mismatches and unrecognised upstream errors are masked.
    console.error("[Yield] prediction upstream status", upstream.status, code || "unknown");
    return res.status(503).json({ error: "Yield service unavailable" });
  }

  return res.status(503).json({ error: "Yield service unavailable" });
});

export default router;

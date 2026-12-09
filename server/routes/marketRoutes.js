import express from "express";
import fetchWithRetry from "../services/lib-fetch.js";
import logger from "../services/lib-logger.js";
import { getCached, setCached } from "../services/redis-store.js";

const router = express.Router();

const RESOURCE_ID =
  process.env.DATA_GOV_RESOURCE_ID ||
  "9ef84268-d588-465a-a308-a864a43d0070";
const CACHE_TTL_MS = Number(process.env.MARKET_CACHE_MS) || 1000 * 60 * 60 * 6; // 6h
const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 50;
const MAX_FILTER_LENGTH = 50;
const MAX_STALE_ENTRIES = 50;

// Last successful payload per filter, used to serve data through upstream 429s.
const lastGood = new Map();

function cleanFilter(value) {
  if (value == null) return "";
  const text = String(value).trim();
  if (text.length > MAX_FILTER_LENGTH) return null;
  // Letters, digits, spaces and punctuation used in Indian state/commodity names.
  if (!/^[A-Za-z0-9 .&'()-]+$/.test(text)) return null;
  return text;
}

function buildUpstreamUrl(apiKey, { state, commodity, limit }) {
  const params = new URLSearchParams({
    "api-key": apiKey,
    format: "json",
    limit: String(limit),
  });
  if (state) params.set("filters[state]", state);
  if (commodity) params.set("filters[commodity]", commodity);
  return `https://api.data.gov.in/resource/${RESOURCE_ID}?${params.toString()}`;
}

function rememberLastGood(key, payload) {
  if (lastGood.size >= MAX_STALE_ENTRIES) {
    lastGood.delete(lastGood.keys().next().value);
  }
  lastGood.set(key, payload);
}

/**
 * GET /market-prices?state=Tamil%20Nadu&commodity=Onion&limit=50
 * Proxies data.gov.in so the API key stays server-side and responses are cached.
 */
router.get("/", async (req, res) => {
  const state = cleanFilter(req.query.state ?? "Tamil Nadu");
  const commodity = cleanFilter(req.query.commodity);
  const limit =
    req.query.limit == null ? DEFAULT_LIMIT : Number(req.query.limit);

  if (state === null || commodity === null) {
    return res.status(400).json({ error: "Invalid market filter" });
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    return res
      .status(400)
      .json({ error: `limit must be an integer between 1 and ${MAX_LIMIT}` });
  }

  const apiKey = process.env.DATA_GOV_API_KEY;
  if (!apiKey) {
    logger.warn("Market prices requested but DATA_GOV_API_KEY is not configured");
    return res
      .status(503)
      .json({ error: "Market data service is not configured" });
  }

  const cacheKey = `market_prices_v1:${state}:${commodity}:${limit}`;
  const cached = await getCached(cacheKey);
  if (cached) {
    res.set("Cache-Control", "public, max-age=300");
    res.set("X-Data-Cache", "hit");
    return res.json(cached);
  }

  try {
    const upstream = await fetchWithRetry(
      buildUpstreamUrl(apiKey, { state, commodity, limit }),
      { timeout: 8000, retries: 1 },
    );

    if (!upstream.ok) {
      logger.warn("Market API upstream error", { status: upstream.status });
      const stale = lastGood.get(cacheKey);
      if (stale) {
        res.set("Cache-Control", "public, max-age=60");
        res.set("X-Data-Cache", "stale");
        return res.json(stale);
      }
      return res
        .status(upstream.status === 429 ? 429 : 502)
        .json({ error: "Market data is temporarily unavailable" });
    }

    const payload = await upstream.json().catch(() => null);
    if (!payload || !Array.isArray(payload.records)) {
      logger.warn("Market API returned an invalid payload");
      const stale = lastGood.get(cacheKey);
      if (stale) {
        res.set("Cache-Control", "public, max-age=60");
        res.set("X-Data-Cache", "stale");
        return res.json(stale);
      }
      return res
        .status(502)
        .json({ error: "Market data response was invalid" });
    }

    await setCached(cacheKey, payload, CACHE_TTL_MS);
    rememberLastGood(cacheKey, payload);

    res.set("Cache-Control", "public, max-age=300");
    res.set("X-Data-Cache", "miss");
    return res.json(payload);
  } catch (err) {
    logger.warn("Market API request failed", { message: err.message });
    const stale = lastGood.get(cacheKey);
    if (stale) {
      res.set("Cache-Control", "public, max-age=60");
      res.set("X-Data-Cache", "stale");
      return res.json(stale);
    }
    return res
      .status(502)
      .json({ error: "Market data is temporarily unavailable" });
  }
});

export { buildUpstreamUrl, cleanFilter };
export default router;

/* Redis-backed store with in-process fallback
   - If REDIS_URL provided, uses Redis for cache and distributed lock
   - Exposes: getCached(key), setCached(key, data, ttlMs), acquireLock(lockKey, ttlMs), releaseLock(lockKey, token), waitForKey(key, timeoutMs)
   - Keys are strings and values stored as JSON
*/

import { randomUUID } from "node:crypto";
import Redis from "ioredis";
import logger from "./lib-logger.js";

const REDIS_URL = process.env.REDIS_URL;
let redis = null;
let usingRedis = false;

if (REDIS_URL) {
  try {
    redis = new Redis(REDIS_URL, {
      // Reconnect strategy: retry with exponential backoff, cap at 5s
      retryStrategy(times) {
        if (times > 20) return null; // stop after 20 attempts
        return Math.min(times * 200, 5000);
      },
      maxRetriesPerRequest: 1,
      commandTimeout: 1000,
      enableOfflineQueue: false,
      enableReadyCheck: true,
      lazyConnect: false,
    });
    redis.on("error", () => logger.warn("Redis connection error"));
    redis.on("close", () => {
      logger.warn("Redis connection closed — falling back to in-memory");
      usingRedis = false;
    });
    redis.on("ready", () => {
      logger.info("Redis ready");
      usingRedis = true;
    });
    const safeRedisHost = (() => {
      try {
        return new URL(REDIS_URL).host;
      } catch {
        return "configured";
      }
    })();
    logger.info("Redis: configured", { host: safeRedisHost });
  } catch (e) {
    logger.warn("Redis init failed, falling back to in-memory");
    redis = null;
    usingRedis = false;
  }
}

// In-memory fallback with LRU eviction
const MAX_MEMORY_CACHE_SIZE = 200;
const memCache = new Map();

/** Evict oldest entries when memCache exceeds MAX_MEMORY_CACHE_SIZE */
function evictIfNeeded() {
  while (memCache.size > MAX_MEMORY_CACHE_SIZE) {
    const oldestKey = memCache.keys().next().value;
    memCache.delete(oldestKey);
  }
}

/** Periodic cleanup of expired in-memory entries (runs every 5 min) */
function cleanupExpired() {
  const now = Date.now();
  for (const [key, entry] of memCache) {
    if (entry.ttlMs && now - entry.time > entry.ttlMs) {
      memCache.delete(key);
    }
  }
}
const _cleanupInterval = setInterval(cleanupExpired, 5 * 60 * 1000);
_cleanupInterval.unref(); // don't block process exit

export function isUsingRedis() {
  return usingRedis;
}

export async function getCached(key) {
  if (usingRedis) {
    try {
      const raw = await redis.get(key);
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch (e) {
        return null;
      }
    } catch (e) {
      logger.warn("Redis read failed, falling back to in-memory");
    }
  }

  const entry = memCache.get(key);
  if (!entry) return null;
  if (entry.ttlMs && Date.now() - entry.time > entry.ttlMs) {
    memCache.delete(key);
    return null;
  }
  // LRU: move accessed entry to the end (most recent)
  memCache.delete(key);
  memCache.set(key, entry);
  return entry.data;
}

export async function setCached(key, data, ttlMs) {
  if (usingRedis) {
    try {
      const seconds = Math.ceil((ttlMs || 600000) / 1000);
      await redis.set(key, JSON.stringify(data), "EX", seconds);
      return;
    } catch (e) {
      logger.warn("Redis write failed, falling back to in-memory");
    }
  }

  memCache.set(key, { data, time: Date.now(), ttlMs });
  evictIfNeeded();
}

export async function acquireLock(lockKey, ttlMs) {
  if (!usingRedis) return null;
  try {
    const token = randomUUID();
    const ok = await redis.set(lockKey, token, "NX", "PX", Math.max(1000, ttlMs || 10000));
    return ok ? token : null;
  } catch {
    logger.warn("Redis lock unavailable; using local deduplication");
    return null;
  }
}

export async function releaseLock(lockKey, token) {
  if (usingRedis) {
    try {
      // The lease may have expired and been acquired by another instance.
      await redis.eval(
        "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
        1, lockKey, token,
      );
    } catch {
      logger.warn("Failed to release Redis lock");
    }
  }
}

export async function waitForKey(key, timeoutMs = 10000, pollMs = 200) {
  const start = Date.now();
  while (usingRedis && Date.now() - start < timeoutMs) {
    const value = await getCached(key);
    if (value != null) return value;
    await new Promise((r) => setTimeout(r, pollMs));
  }
  return null;
}

export default {
  getCached,
  setCached,
  acquireLock,
  releaseLock,
  waitForKey,
  isUsingRedis,
};

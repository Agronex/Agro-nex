import { makeCacheKey, shareRequest } from "./lib-cache.js";
import fetchWithRetry from "./lib-fetch.js";
import * as store from "./redis-store.js";
import logger from "./lib-logger.js";

const TOMORROW_KEY = process.env.TOMORROW_KEY;
const OPEN_CACHE_MS = Number(process.env.OPEN_CACHE_MS) || 600000;
const TMR_CACHE_MS = Number(process.env.TMR_CACHE_MS) || 600000;

function cachedRequest(key, ttl, load) {
  return shareRequest(key, async () => {
    const cached = await store.getCached(key);
    if (cached) return { data: cached, fromCache: true };
    const lockKey = `lock:${key}`;
    let token;
    if (store.isUsingRedis()) {
      token = await store.acquireLock(lockKey, 16000);
      if (!token && store.isUsingRedis()) {
        const result = await store.waitForKey(key, 8000);
        if (result) return { data: result, fromCache: true };
      }
    }
    try {
      const data = await load();
      await store.setCached(key, data, ttl);
      return { data, fromCache: false };
    } finally {
      if (token) await store.releaseLock(lockKey, token);
    }
  });
}

export function getOpenMeteoRaw(lat, lon, { days = 5 } = {}) {
  const key = `open:${makeCacheKey(lat, lon)}:${days}`;
  return cachedRequest(key, OPEN_CACHE_MS, async () => {
    const params = new URLSearchParams({
      latitude: lat, longitude: lon, current_weather: "true",
      daily: "temperature_2m_max,temperature_2m_min,precipitation_sum,weathercode",
      hourly: "relative_humidity_2m", forecast_days: days, timezone: "auto",
    });
    const url = `https://api.open-meteo.com/v1/forecast?${params}`;
    const res = await fetchWithRetry(url, { timeout: 5000, retries: 1 });
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`Open-Meteo returned ${res.status}`);
    }
    const data = await res.json();
    const { daily, current_weather: current } = data ?? {};
    if (!Number.isFinite(current?.temperature) || !Number.isFinite(current.windspeed) || !Number.isFinite(current.weathercode) ||
        !Array.isArray(daily?.time) || daily.time.length < days ||
        !daily.time.every(day => typeof day === "string" && Number.isFinite(Date.parse(day))) ||
        !["temperature_2m_max", "temperature_2m_min", "precipitation_sum", "weathercode"]
          .every(field => Array.isArray(daily[field]) && daily[field].length === daily.time.length &&
            daily[field].every(Number.isFinite))) {
      throw new Error("Incomplete Open-Meteo response");
    }
    return data;
  });
}

export async function getUV(lat, lon) {
  if (!TOMORROW_KEY) return null;
  try {
    return await cachedRequest(`tmr:${makeCacheKey(lat, lon)}`, TMR_CACHE_MS, async () => {
      const params = new URLSearchParams({ location: `${lat},${lon}`, apikey: TOMORROW_KEY });
      const res = await fetchWithRetry(`https://api.tomorrow.io/v4/weather/realtime?${params}`, {
        timeout: 4000, retries: 1,
      });
      if (!res.ok) {
        await res.body?.cancel();
        throw new Error("UV service unavailable");
      }
      return res.json();
    });
  } catch {
    logger.warn("UV service unavailable");
    return null;
  }
}

export function getHumidity(raw) {
  const localNow = new Date(Date.now() + (raw.utc_offset_seconds || 0) * 1000);
  const hour = localNow.toISOString().slice(0, 13);
  const index = raw.hourly?.time?.findIndex(t => t.startsWith(hour));
  const humidity = raw.hourly?.relative_humidity_2m?.[index];
  return Number.isFinite(humidity) && humidity >= 0 && humidity <= 100 ? humidity : null;
}

function mapWeatherCode(code) {
  const codes = {
    0: "Clear", 1: "Mainly Clear", 2: "Partly Cloudy", 3: "Cloudy",
    45: "Foggy", 48: "Rime Fog", 51: "Light Drizzle", 61: "Light Rain",
    63: "Rain", 65: "Heavy Rain", 71: "Snow", 80: "Showers", 95: "Thunderstorm",
  };
  return codes[code] ?? "Unknown";
}

export async function getWeatherSummary(lat, lon, { includeUV = false } = {}) {
  const [{ data }, uv] = await Promise.all([
    getOpenMeteoRaw(lat, lon), includeUV ? getUV(lat, lon) : null,
  ]);
  const { current_weather: current, daily } = data;
  const values = uv?.data?.data?.values;
  const humidity = getHumidity(data) ?? values?.humidity;
  if (!Number.isFinite(humidity)) throw new Error("Missing current humidity");
  return {
    temperature: current.temperature,
    humidity,
    // Irrigation uses daily millimetres, not instantaneous millimetres per hour.
    rainfall: daily.precipitation_sum[0],
    windSpeed: current.windspeed,
    uvIndex: values?.uvIndex ?? 0,
    condition: mapWeatherCode(current.weathercode),
    forecast: daily.time.map((date, i) => ({
      date,
      temperature: { max: daily.temperature_2m_max[i], min: daily.temperature_2m_min[i] },
      condition: mapWeatherCode(daily.weathercode[i]),
      rainfall: daily.precipitation_sum[i],
    })),
  };
}

export default { getOpenMeteoRaw, getUV, getWeatherSummary };

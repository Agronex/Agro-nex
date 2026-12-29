import { getUserLocation } from '../utils/location';
import type { WeatherData } from '../types';
import { BACKEND_URL } from '../config/backend';

const CACHE_TTL = 10 * 60 * 1000; // 10 minutes (matches server cache)
const REQUEST_TIMEOUT = 25_000;
function validWeather(data: WeatherData): boolean {
  return typeof data?.condition === 'string' &&
    [data.temperature, data.humidity, data.rainfall, data.windSpeed].every(Number.isFinite) &&
    data.humidity >= 0 && data.humidity <= 100 && data.rainfall >= 0 && data.windSpeed >= 0 &&
    Array.isArray(data.forecast) && data.forecast.length >= 5 &&
    data.forecast.every(day => typeof day?.date === 'string' && Number.isFinite(Date.parse(day.date)) && typeof day.condition === 'string' &&
      [day.temperature?.max, day.temperature?.min, day.rainfall].every(Number.isFinite));
}

function mapWeatherCode(code: number) {
  const codes: Record<number, string> = {
    0: 'Clear',
    1: 'Mainly Clear',
    2: 'Partly Cloudy',
    3: 'Cloudy',
    45: 'Foggy',
    48: 'Rime Fog',
    51: 'Light Drizzle',
    61: 'Light Rain',
    63: 'Rain',
    65: 'Heavy Rain',
    71: 'Snow',
    80: 'Showers',
    95: 'Thunderstorm',
  };

  return codes[code] ?? 'Unknown';
}

function normalizeWeather(openRaw: any) {
  const localNow = new Date(Date.now() + (openRaw?.utc_offset_seconds || 0) * 1000);
  const currentHourISO = localNow.toISOString().slice(0, 13);
  const hourlyTimes = openRaw?.hourly?.time || [];
  const humidityData = openRaw?.hourly?.relative_humidity_2m || [];
  const currentHourIndex = hourlyTimes.findIndex((t: string) => t.startsWith(currentHourISO));
  const currentHumidity = humidityData[currentHourIndex];

  const current = openRaw?.current_weather || {};
  const daily = openRaw?.daily || {};

  const forecast = (daily.time || []).map((date: string, i: number) => ({
    date,
    temperature: {
      max: daily.temperature_2m_max?.[i],
      min: daily.temperature_2m_min?.[i],
    },
    condition: mapWeatherCode(daily.weathercode?.[i]),
    rainfall: daily.precipitation_sum?.[i],
  }));

  return {
    temperature: current.temperature,
    humidity: currentHumidity,
    rainfall: daily.precipitation_sum?.[0],
    windSpeed: current.windspeed,
    uvIndex: 0,
    condition: mapWeatherCode(current.weathercode),
    forecast,
  };
}

async function fetchDirectWeather(lat: number, lon: number) {
  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${encodeURIComponent(lat)}` +
    `&longitude=${encodeURIComponent(lon)}` +
    `&current_weather=true` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weathercode` +
    `&hourly=relative_humidity_2m` +
    `&forecast_days=5` +
    `&timezone=auto`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`Open-Meteo error: ${response.status}`);
    }
    const raw = await response.json();
    return normalizeWeather(raw);
  } finally {
    clearTimeout(timeout);
  }
}

export async function getWeatherData(
  uid: string,
  fallbackLat = 10.9601,
  fallbackLon = 79.3845,
): Promise<WeatherData> {
  const coords = await getUserLocation().catch(() => null);
  const lat = Number((coords?.lat ?? fallbackLat).toFixed(2));
  const lon = Number((coords?.lon ?? fallbackLon).toFixed(2));
  const fallbackLocation = coords ? undefined : `${lat}, ${lon}`;
  const key = `agronex_weather_v3_${uid}`;
  try {
    const raw = sessionStorage.getItem(key);
    if (raw) {
      const cached = JSON.parse(raw);
      if (cached.lat === lat && cached.lon === lon && Date.now() - cached.timestamp < CACHE_TTL &&
          validWeather(cached.data)) return { ...cached.data, fallbackLocation };
    }
  } catch { /* optional cache */ }

  let data: WeatherData;
  try {
    const response = await fetch(`${BACKEND_URL}/weather`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat, lon }),
      signal: AbortSignal.timeout(35000),
    });
    if (!response.ok) throw new Error('Weather unavailable');
    data = await response.json();
    if (!validWeather(data)) throw new Error('Invalid forecast');
  } catch (error) {
    if (import.meta.env.VITE_USE_EMULATORS === "true") throw error;
    data = await fetchDirectWeather(lat, lon);
    if (!validWeather(data)) throw new Error('Incomplete forecast');
  }
  try {
    sessionStorage.setItem(key, JSON.stringify({ lat, lon, data, timestamp: Date.now() }));
  } catch { /* optional cache */ }
  return { ...data, fallbackLocation };
}

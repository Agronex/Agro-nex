// Local service-level benchmark. Use the same fixture and distinct cold keys in each run.
import { registerHooks } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";

delete process.env.REDIS_URL;
delete process.env.TOMORROW_KEY;
let calls = 0;
globalThis.fetch = async () => {
  calls++;
  await delay(30);
  const values = Array(5).fill(20);
  return Response.json({
    current_weather: { temperature: 25, windspeed: 5, weathercode: 1 },
    daily: { time: values.map((_, i) => `2026-12-${21 + i}`), temperature_2m_max: values,
      temperature_2m_min: values, precipitation_sum: values, weathercode: values },
    hourly: { time: [new Date().toISOString().slice(0, 13) + ":00"], relative_humidity_2m: [60] },
  });
};
// Older releases imported node-fetch instead of using Node's global fetch.
registerHooks({ resolve(name, context, next) {
  return name === "node-fetch"
    ? { url: "data:text/javascript,export default globalThis.fetch", shortCircuit: true }
    : next(name, context);
} });
const { getOpenMeteoRaw } = await import("../services/weatherService.js");
const times = [];
for (let i = 0; i < 7; i++) {
  const start = performance.now();
  await Promise.all(Array.from({ length: 20 }, () => getOpenMeteoRaw(10 + i, 79)));
  times.push(Math.round(performance.now() - start));
}
console.log({ times, medianMs: times.toSorted((a, b) => a - b)[3], calls });
assert.equal(calls, 7);

// Run manually with the Python executable of the isolated CPU environment.
// Only the supplied checkpoint is real; provider and identity fixtures stay local.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const steady = process.argv.includes("--steady");
const http = globalThis.fetch;
const { bearer } = await import("./fixtures.js");
const keys = globalThis.fetch;
const image = new Blob([readFileSync(resolve(root, "client/src/images/farm2.jpg"))], { type: "image/jpeg" });
const token = crypto.randomUUID();
const start = performance.now();
const child = spawn(resolve(process.argv[2]), ["-B", resolve(root, "server/test/local_inference.py")], {
  cwd: resolve(root, "CropDiseaseDetection"), stdio: ["ignore", "pipe", "inherit"],
  env: { ...process.env, ML_SERVICE_TOKEN: token, NO_ALBUMENTATIONS_UPDATE: "1",
    HF_HUB_OFFLINE: "1", DEVICE: "cpu", TTA_STEPS: "3", MODEL_PATH: resolve(root, "CropDiseaseDetection/best_model.pth") },
});
let server;
const results = new Map();
const counts = {};
let calls = 0;
async function measure(name, url, options, validate) {
  const t = performance.now();
  const response = await http(url, { ...options, signal: AbortSignal.timeout(70000) });
  const body = await response.json();
  const elapsed = performance.now() - t;
  counts[response.status] = (counts[response.status] ?? 0) + 1;
  if (response.ok && validate(body)) {
    if (!results.has(name)) results.set(name, []);
    results.get(name).push(elapsed);
  } else {
    console.error("Failed request", name, response.status, "Retry-After", response.headers.get("Retry-After"));
    process.exitCode = 1;
  }
}
function form() {
  const data = new FormData();
  data.append("image", image, "leaf.jpg");
  return data;
}
const validScan = body => body.confidence === body.score && body.top5?.length === 5 &&
  body.label === body.top5[0].label && body.gradcam?.startsWith("iVBOR");
const mib = size => Math.round(Number(size) / 1048576);
try {
  const lines = createInterface({ input: child.stdout });
  const { value } = await lines[Symbol.asyncIterator]().next();
  assert.match(value ?? "", /^\d+$/, "ML worker failed to start");
  const ml = `http://127.0.0.1:${value}`;
  const health = await http(`${ml}/health`);
  assert.equal((await health.json()).status, "ok");
  console.log("ML ready ms", Math.round(performance.now() - start), "RSS MiB", mib(health.headers.get("X-Test-RSS")));
  process.env.ML_SERVICE_URL = ml;
  process.env.ML_SERVICE_TOKEN = token;
  process.env.DATA_GOV_API_KEY = "fixture";
  globalThis.fetch = async (url, init) => {
    const origin = new URL(url).origin;
    if (origin === ml) return http(url, init);
    if (origin === "https://api.data.gov.in") {
      await delay(250);
      return Response.json({ records: [{ commodity: "Rice" }] });
    }
    if (origin !== "https://api.open-meteo.com") return keys(url, init);
    calls++;
    await delay(180);
    const days = Array(5).fill(1);
    // A cached forecast may be reused on the other side of an hour boundary.
    const now = Date.now();
    const hours = [now, now + 3600000].map(t => new Date(t).toISOString().slice(0, 13) + ":00");
    return Response.json({
      current_weather: { temperature: 28, windspeed: 10, weathercode: 1 },
      hourly: { time: hours, relative_humidity_2m: [60, 61] },
      daily: { time: days.map((_, i) => `2026-12-0${i + 1}`), temperature_2m_max: days.map(() => 32),
        temperature_2m_min: days.map(() => 20), precipitation_sum: days, weathercode: days },
    });
  };
  const { default: app } = await import("../index.js");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  console.log("Node initial RSS MiB", mib(process.memoryUsage().rss));
  const began = performance.now();
  await Promise.all(Array.from({ length: 30 }, async (_, i) => {
    await delay(i * 100);
    const lat = 10 + (i % 10) / 100;
    const weather = () => measure("weather", `${base}/weather`, { method: "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lat, lon: 79 }) },
    body => body.forecast?.length === 5);
    const alerts = () => measure("alerts", `${base}/alerts?lat=${lat}&lon=79`, {}, Array.isArray);
    await Promise.all([weather(), alerts(), measure("health", `${base}/health`, {}, body => body.status === "ok")]);
    await delay(200);
    await measure("market", `${base}/market-prices`, {}, body => body.records?.length === 1);
    if (i < 4 || (i >= 20 && i < 24)) {
      if (steady) await delay((i < 4 ? i : i - 16) * 6000);
      else if (i >= 20) await delay(10000);
      const authorization = await bearer({ sub: `fixture-${i}` });
      await measure("scan", `${base}/disease`, { method: "POST", headers: { authorization }, body: form() }, validScan);
    }
    await delay(500);
    await Promise.all([weather(), alerts()]);
  }));
  console.log("Mixed workload ms", Math.round(performance.now() - began), "HTTP", { ...counts },
    "weather upstream calls", calls, "Node peak MiB", mib(process.resourceUsage().maxRSS * 1024));
  for (let i = 0; i < (steady ? 0 : 20); i++) {
    await measure("serial ML", `${ml}/predict`, { method: "POST", headers: { "X-ML-Token": token }, body: form() }, validScan);
  }
  for (const [name, samples] of results) {
    samples.sort((a, b) => a - b);
    const p = fraction => Math.round(samples[Math.ceil(samples.length * fraction) - 1]);
    console.log(name, samples.length, "p50/p95/max ms", p(0.5), p(0.95), p(1));
  }
  const final = await http(`${ml}/health`);
  console.log("ML final/peak MiB", mib(final.headers.get("X-Test-RSS")), mib(final.headers.get("X-Test-Peak")));
  assert.equal(counts[200], steady ? 188 : 208);
  assert.equal(calls, 10);
} finally {
  server?.close();
  server?.closeAllConnections();
  child.kill();
}

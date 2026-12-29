import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { bearer, mockProvider } from "./fixtures.js";
import { getHumidity } from "../services/weatherService.js";

process.env.ML_SERVICE_URL = "https://example.invalid";
process.env.ML_SERVICE_TOKEN = "test-only";
process.env.DATA_GOV_API_KEY = "fixture";
const { default: app } = await import("../index.js");
const auth = await bearer();
const post = path => request(app).post(path).set("Authorization", auth);
const image = Buffer.from("89504e470d0a1a0a0000", "hex");

test("upload limits and MIME/signature checks run before forwarding", async () => {
  await post("/disease").attach("image", Buffer.from("text"), "leaf.jpg").expect(415);
  await post("/disease").attach("image", Buffer.alloc(8 * 1024 * 1024 + 1), "large.png").expect(413);
  await post("/disease").field("extra", "no").attach("image", image, "leaf.png").expect(400);
  await post("/disease").attach("wrong", image, "leaf.png").expect(400);
});

test("ML retry sends a complete form and does not disclose upstream errors", async t => {
  const calls = [];
  mockProvider(t, async (url, options) => {
    const file = options.body.get("image");
    assert.deepEqual(options.headers, { "X-ML-Token": "test-only" });
    calls.push([url, file.name, file.size, options.redirect]);
    return calls.length === 2 ? Response.json({ crop: "rice" }) : new Response("private", { status: 500 });
  });
  await post("/disease/predict").attach("image", image, "private.png").expect(200, { crop: "rice" });
  assert.deepEqual(calls, Array(2).fill(["https://example.invalid/predict", "leaf.png", image.length, "error"]));
  await post("/disease").attach("image", image, "private.png").expect(502, { error: "ML service error" });
});

test("an image rejected by the provider is never retried", async t => {
  const fetch = mockProvider(t, async () => new Response("private", { status: 422 }));
  await post("/disease").attach("image", image, "test.png").expect(422, { error: "Image rejected" });
  assert.equal(fetch.mock.callCount(), 1);
});

test("cached forecasts use the next hourly value after an hour boundary", t => {
  const data = { hourly: { time: ["2026-12-28T14:00", "2026-12-28T15:00"], relative_humidity_2m: [60, 61] } };
  const now = t.mock.method(Date, "now", () => Date.parse("2026-12-28T14:59:59Z"));
  assert.equal(getHumidity(data), 60);
  now.mock.mockImplementation(() => Date.parse("2026-12-28T15:00:00Z"));
  assert.equal(getHumidity(data), 61);
  data.hourly.time.pop();
  assert.equal(getHumidity(data), null);
});

test("weather and alerts share a cold fetch, including zero coordinates and zero humidity", async t => {
  const values = Array(5).fill(0);
  const fetch = mockProvider(t, async () => {
    await new Promise(resolve => setTimeout(resolve, 30));
    return Response.json({
      current_weather: { temperature: 31, windspeed: 8, weathercode: 1 },
      daily: { time: values.map((_, i) => `2026-01-0${i + 1}`), temperature_2m_max: values,
        temperature_2m_min: values, weathercode: values, precipitation_sum: [0, 24, 0, 0, 0] },
      hourly: { time: [new Date().toISOString(), new Date(Date.now() + 3600000).toISOString()], relative_humidity_2m: [0, 0] },
    });
  });
  const [weather, alerts] = await Promise.all([
    request(app).post("/weather").send({ lat: 0, lon: 0 }).expect(200),
    request(app).get("/alerts?lat=0&lon=0").expect(200),
  ]);
  assert.equal(weather.body.forecast.length, 5);
  assert.equal(weather.body.humidity, 0);
  assert.equal(alerts.body[0].title, "Heavy Rain Alert");
  assert.equal(fetch.mock.callCount(), 1);
});

test("provider throttling never produces all-clear alerts or successful zero weather", async t => {
  mockProvider(t, async () => new Response(null, { status: 429, headers: { "Retry-After": "60" } }));
  await request(app).get("/alerts?lat=-90&lon=180").expect(503);
  await request(app).post("/weather").send({ lat: -90, lon: 180 }).expect(500);
});

test("concurrent market requests share one upstream response and cache it", async t => {
  const fetch = mockProvider(t, async () => {
    await new Promise(resolve => setTimeout(resolve, 30));
    return Response.json({ records: [] });
  });
  await Promise.all(Array.from({ length: 10 }, () => request(app).get("/market-prices").expect(200, { records: [] })));
  await request(app).get("/market-prices").expect("X-Data-Cache", "hit");
  assert.equal(fetch.mock.callCount(), 1);
});

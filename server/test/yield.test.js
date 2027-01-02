import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import request from "supertest";
import { bearer, mockProvider } from "./fixtures.js";

process.env.YIELD_SERVICE_URL = "https://yield.example.invalid/";
process.env.YIELD_SERVICE_TOKEN = "yield-test-only";
const { default: app } = await import("../index.js");
const { default: yieldRoutes } = await import("../routes/yieldRoutes.js");

// Router-only app: exercises proxy behavior without the shared AI rate limiter.
const routerApp = express();
routerApp.use(express.json({ limit: "16kb" }));
routerApp.use("/yield", yieldRoutes);

const auth = await bearer();
const VALID = {
  mode: "in_season",
  crop: "Rice",
  season: "Kharif",
  year: 2013,
  state: "Tamil Nadu",
  district: "THANJAVUR",
  area_ha: 100,
};
const prediction = {
  schema_version: "1.0",
  resolved_request: { mode: "in_season", crop: "Rice", season: "Kharif", year: 2013, state: "Tamil Nadu", district: "THANJAVUR" },
  prediction: { yield_q_ha: 29.147, interval_90_q_ha: [16.986, 50.015], harvest: null, gross_revenue: null },
  provenance: { warnings: [] },
};
const optionsPayload = {
  schema_version: "1.0",
  crops: ["Rice"],
  seasons: ["Kharif"],
  crop_seasons: { Rice: ["Kharif"] },
  states: ["Tamil Nadu"],
  districts: { "Tamil Nadu": ["THANJAVUR"] },
  min_year: 1998,
  max_year: 2100,
};

test("yield routes sit behind Firebase auth and validate body size and location", async (t) => {
  await request(app).post("/yield/predict").send(VALID).expect(401);
  await request(app).get("/yield/options").expect(401);

  const provider = mockProvider(t, async (url) => {
    assert.equal(String(url), "https://yield.example.invalid/predict");
    return Response.json(prediction);
  });

  await request(app).post("/yield/predict").set("Authorization", auth)
    .send({ mode: "in_season", crop: "Rice" }).expect(400);
  assert.equal(provider.mock.callCount(), 0);

  await request(app).post("/yield/predict").set("Authorization", auth).send(VALID).expect(200, prediction);
  assert.equal(provider.mock.callCount(), 1);

  await request(app).post("/yield/predict").set("Authorization", auth)
    .send({ ...VALID, state: "x".repeat(17 * 1024) }).expect(413, { error: "Request too large" });

  await request(app).post("/yield/predict").set("Authorization", auth)
    .type("json").send("{").expect(400, { error: "Invalid request" });
});

test("explicit location is required before contacting the Space", async (t) => {
  const provider = mockProvider(t, async () => Response.json(prediction));

  for (const body of [
    { mode: "in_season", crop: "Rice", season: "Kharif", year: 2013, state: "Tamil Nadu" },
    { ...VALID, state: "  ", district: " " },
    { ...VALID, district: "", latitude: 10.78 },
    { mode: "in_season", crop: "Rice", season: "Kharif", year: 2013, state: "Tamil Nadu", latitude: 10.78 },
  ]) {
    await request(routerApp).post("/yield/predict").send(body)
      .expect(400, { error: "State and district, or latitude and longitude, are required" });
  }
  assert.equal(provider.mock.callCount(), 0);

  await request(routerApp).post("/yield/predict")
    .send({ ...VALID, district: undefined, latitude: 10.78, longitude: 79.24 })
    .expect(200, prediction);
  assert.equal(provider.mock.callCount(), 1);
  assert.deepEqual(JSON.parse(provider.mock.calls[0].arguments[1].body), {
    mode: "in_season",
    crop: "Rice",
    season: "Kharif",
    year: 2013,
    state: "Tamil Nadu",
    latitude: 10.78,
    longitude: 79.24,
    area_ha: 100,
  });
});

test("prediction forwards only whitelisted fields and relays client errors", async (t) => {
  const seen = [];
  const provider = mockProvider(t, async (url, options) => {
    const body = JSON.parse(options.body);
    seen.push({ url: String(url), options, body });
    switch (body.district) {
      case "NOWHERE":
        return Response.json({
          error: {
            code: "location_not_found",
            message: "District 'NOWHERE' was not found for state 'Tamil Nadu' in the district crosswalk.",
          },
        }, { status: 404 });
      case "PADDY":
        return Response.json({
          error: {
            code: "unsupported_crop_alias",
            message: "Paddy is intentionally not merged with Rice in this model; use the Rice series or retrain for Paddy.",
          },
        }, { status: 422 });
      case "BADYEAR":
        return Response.json({
          error: { code: "invalid_year", message: "year must be between 1998 and 2100" },
        }, { status: 400 });
      case "PLAIN404":
        return new Response("<html>private upstream detail</html>", { status: 404 });
      case "AUTHFAIL":
        return Response.json({ error: { code: "unauthorized", message: "Unauthorized" } }, { status: 401 });
      default:
        return Response.json(prediction);
    }
  });

  // POST /yield is an alias for /yield/predict. Price and spoofed fields are dropped.
  await request(routerApp).post("/yield")
    .send({ ...VALID, market_price_inr_per_quintal: 2400, location_source: "spoofed", gross_revenue: true })
    .expect(200, prediction);
  await request(routerApp).post("/yield/predict").send(VALID).expect(200, prediction);

  assert.equal(seen.length, 2);
  for (const call of seen) {
    assert.equal(call.url, "https://yield.example.invalid/predict");
    assert.equal(call.options.method, "POST");
    assert.equal(call.options.redirect, "error");
    assert.equal(call.options.headers["X-ML-Token"], "yield-test-only");
    assert.deepEqual(call.body, VALID);
  }

  const cases = [
    ["NOWHERE", 404, "District 'NOWHERE' was not found for state 'Tamil Nadu' in the district crosswalk."],
    ["PADDY", 422, "Paddy is intentionally not merged with Rice in this model; use the Rice series or retrain for Paddy."],
    ["BADYEAR", 400, "year must be between 1998 and 2100"],
    ["PLAIN404", 503, "Yield service unavailable"],
    ["AUTHFAIL", 503, "Yield service unavailable"],
  ];
  for (const [district, status, error] of cases) {
    const res = await request(routerApp).post("/yield/predict").send({ ...VALID, district });
    assert.equal(res.status, status, district);
    assert.deepEqual(res.body, { error }, district);
  }
  // Client errors and masked upstream 4xx responses are never retried.
  assert.equal(seen.length, 2 + cases.length);
  assert.equal(provider.mock.callCount(), 2 + cases.length);
});

test("upstream 5xx and transient failures retry once, then return safe errors", async (t) => {
  let handler;
  const provider = mockProvider(t, (...args) => handler(...args));
  const send = async (next) => {
    handler = next;
    const before = provider.mock.callCount();
    const res = await request(routerApp).post("/yield/predict").send(VALID);
    return { res, used: provider.mock.callCount() - before };
  };
  const weatherFailure = async () => Response.json({
    error: {
      code: "weather_unavailable",
      message: "NASA POWER returned incomplete values: https://power.larc.nasa.gov/private",
    },
  }, { status: 503 });

  let { res, used } = await send(async () => new Response("private", { status: 500 }));
  assert.equal(res.status, 502);
  assert.deepEqual(res.body, { error: "Yield service error" });
  assert.equal(used, 2);

  ({ res, used } = await send(async () => Response.json(prediction)));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, prediction);
  assert.equal(used, 1);

  let calls = 0;
  ({ res, used } = await send(async () => (++calls === 1
    ? new Response("private", { status: 500 })
    : Response.json(prediction))));
  assert.equal(res.status, 200);
  assert.equal(used, 2);

  calls = 0;
  ({ res, used } = await send(async () => {
    if (++calls === 1) throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
    return Response.json(prediction);
  }));
  assert.equal(res.status, 200);
  assert.equal(used, 2);

  ({ res, used } = await send(weatherFailure));
  assert.equal(res.status, 503);
  assert.deepEqual(res.body, { error: "Weather data is temporarily unavailable. Please retry shortly." });
  assert.ok(!JSON.stringify(res.body).includes("power.larc"));
  assert.equal(used, 2);

  ({ res, used } = await send(async () => Response.json(
    { error: { code: "calibration_missing", message: "No uncertainty calibration is available" } },
    { status: 503 },
  )));
  assert.equal(res.status, 503);
  assert.deepEqual(res.body, { error: "Yield service is temporarily unavailable" });
  assert.equal(used, 2);

  ({ res, used } = await send(async () => { throw new TypeError("fetch failed"); }));
  assert.equal(res.status, 503);
  assert.deepEqual(res.body, { error: "Yield service unavailable" });
  assert.equal(used, 2);

  ({ res, used } = await send(async () => new Response("{not json", { status: 200 })));
  assert.equal(res.status, 502);
  assert.deepEqual(res.body, { error: "Yield service returned an invalid response" });
  assert.equal(used, 2);

  ({ res, used } = await send(async () => new Response("busy", { status: 429 })));
  assert.equal(res.status, 503);
  assert.equal(res.headers["retry-after"], "10");
  assert.deepEqual(res.body, { error: "Yield service is busy. Please try again shortly." });
  assert.equal(used, 1);
});

test("options fail without caching, coalesce concurrent misses, and cache for an hour", async (t) => {
  let phase = "fail";
  const provider = mockProvider(t, async (url, options) => {
    assert.equal(String(url), "https://yield.example.invalid/options");
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers["X-ML-Token"], "yield-test-only");
    if (phase === "fail") return new Response("private", { status: 503 });
    if (phase === "invalid") return Response.json({ crops: "Rice" });
    await new Promise((resolve) => setTimeout(resolve, 25));
    return Response.json(optionsPayload);
  });

  await request(routerApp).get("/yield/options").expect(503, { error: "Yield options are temporarily unavailable" });
  assert.equal(provider.mock.callCount(), 1);

  phase = "invalid";
  await request(routerApp).get("/yield/options").expect(503, { error: "Yield options are temporarily unavailable" });
  assert.equal(provider.mock.callCount(), 2);

  phase = "ok";
  const responses = await Promise.all(
    Array.from({ length: 4 }, () => request(routerApp).get("/yield/options").expect(200)),
  );
  assert.equal(provider.mock.callCount(), 3);
  for (const response of responses) {
    assert.deepEqual(response.body, optionsPayload);
    assert.equal(response.headers["cache-control"], "private, max-age=300");
  }

  // The cached copy is served even if the upstream would now fail.
  phase = "fail";
  await request(routerApp).get("/yield/options").expect(200, optionsPayload);
  assert.equal(provider.mock.callCount(), 3);
});

test("configuration fails fast on non-HTTPS upstreams and stays unavailable when unset", async () => {
  const originalUrl = process.env.YIELD_SERVICE_URL;
  const originalToken = process.env.YIELD_SERVICE_TOKEN;
  try {
    delete process.env.YIELD_SERVICE_URL;
    delete process.env.YIELD_SERVICE_TOKEN;
    const { default: unconfigured } = await import("../routes/yieldRoutes.js?unconfigured");
    const unconfiguredApp = express();
    unconfiguredApp.use(express.json());
    unconfiguredApp.use("/yield", unconfigured);
    await request(unconfiguredApp).post("/yield/predict").send(VALID).expect(503, { error: "Yield service unavailable" });
    await request(unconfiguredApp).get("/yield/options").expect(503, { error: "Yield service unavailable" });

    process.env.YIELD_SERVICE_URL = "http://example.invalid";
    await assert.rejects(import("../routes/yieldRoutes.js?insecure"), /must use HTTPS outside loopback/);

    process.env.YIELD_SERVICE_URL = "http://127.0.0.1:7860";
    process.env.YIELD_SERVICE_TOKEN = "local-only";
    const { default: loopback } = await import("../routes/yieldRoutes.js?loopback");
    assert.ok(loopback);
  } finally {
    process.env.YIELD_SERVICE_URL = originalUrl;
    process.env.YIELD_SERVICE_TOKEN = originalToken;
  }
});

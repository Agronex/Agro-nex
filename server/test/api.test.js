import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { bearer } from "./fixtures.js";
import { redactUrl, redactText } from "../services/lib-fetch.js";

process.env.NODE_ENV = "test";
const { default: app, isAllowedOrigin } = await import("../index.js");
const { buildUpstreamUrl, cleanFilter } = await import(
  "../routes/marketRoutes.js"
);

test("market prices URL carries the key server-side and encodes filters", () => {
  const url = buildUpstreamUrl("secret-key", {
    state: "Tamil Nadu",
    commodity: "Onion",
    limit: 25,
  });
  const parsed = new URL(url);
  assert.equal(parsed.origin, "https://api.data.gov.in");
  assert.equal(parsed.searchParams.get("api-key"), "secret-key");
  assert.equal(parsed.searchParams.get("format"), "json");
  assert.equal(parsed.searchParams.get("limit"), "25");
  assert.equal(parsed.searchParams.get("filters[state]"), "Tamil Nadu");
  assert.equal(parsed.searchParams.get("filters[commodity]"), "Onion");
});

test("market filters reject markup and over-long values", () => {
  assert.equal(cleanFilter("<script>alert(1)</script>"), null);
  assert.equal(cleanFilter("x".repeat(51)), null);
  assert.equal(cleanFilter("Tamil Nadu"), "Tamil Nadu");
});

test("GET /market-prices validates the limit", async () => {
  const response = await request(app).get("/market-prices?limit=500");
  assert.equal(response.status, 400);
});

test("CORS allows the deployed Vercel frontend and explicitly configured previews", () => {
  assert.equal(isAllowedOrigin("https://agronex1.vercel.app"), true);
  assert.equal(isAllowedOrigin("https://agro-nex.vercel.app"), true);
  assert.equal(isAllowedOrigin("https://agronex1-git-main-team.vercel.app"), true);
});

test("CORS rejects unrelated or look-alike origins", () => {
  assert.equal(isAllowedOrigin("https://example.com"), false);
  assert.equal(isAllowedOrigin("https://agronex1.example.com"), false);
  assert.equal(isAllowedOrigin("http://agronex1.vercel.app"), false);
  assert.equal(isAllowedOrigin("https://agronex1-other.vercel.app"), false);
});

test("redactUrl hides API keys and tokens", () => {
  const safe = redactUrl("https://example.com/x?apikey=abc123&token=def456&safe=1");
  assert.equal(safe, "https://example.com/x?apikey=REDACTED&token=REDACTED&safe=1");
});

test("redactText hides secrets embedded in error messages", () => {
  const safe = redactText("request to https://example.com/x?apikey=abc123&token=def456 failed");
  assert.ok(!safe.includes("abc123"));
  assert.ok(!safe.includes("def456"));
  assert.ok(safe.includes("apikey=REDACTED"));
});

test("GET /health returns a healthy response", async () => {
  const response = await request(app).get("/health");
  assert.equal(response.status, 200);
  assert.equal(response.body.status, "ok");
});

test("POST /weather validates coordinates", async () => {
  const response = await request(app).post("/weather").send({ lat: 120, lon: 0 });
  assert.equal(response.status, 400);
});

test("GET /alerts returns static alerts without coordinates", async () => {
  const response = await request(app).get("/alerts");
  assert.equal(response.status, 200);
  assert.ok(Array.isArray(response.body));
});

test("POST /chat rejects an empty conversation", async () => {
  await request(app).post("/chat").set("Authorization", await bearer()).send({}).expect(400);
});

test("POST /disease rejects missing multipart image", async () => {
  const response = await request(app).post("/disease").set("Authorization", await bearer());
  assert.equal(response.status, 400);
});

test("all AI routes require a Firebase token before processing the body", async () => {
  for (const path of ["/chat", "/chat/stream", "/disease", "/disease/predict"]) {
    await request(app).post(path).expect(401).expect("WWW-Authenticate", "Bearer");
  }
});

test("expired, wrong-project and malformed tokens are rejected", async () => {
  for (const auth of [await bearer({ exp: 1 }), await bearer({ aud: "other" }), "Bearer invalid"]) {
    await request(app).post("/chat").set("Authorization", auth).send({ message: "test" }).expect(401);
  }
});

test("missing model config is sanitized", async () => {
  const auth = await bearer();
  await request(app).post("/chat").set("Authorization", auth).send({ message: "test" })
    .expect(503, { error: "AI service is not configured." });
});

test("invalid coordinates, JSON and payloads fail before contacting providers", async () => {
  for (const lat of [true, [], {}, " ", "Infinity", -91]) {
    await request(app).post("/weather").send({ lat, lon: 0 }).expect(400);
  }
  for (const query of ["lat=2", "lat=&lon=1", "lat=90&lon=181", "lat=0&lat=1&lon=0"]) {
    await request(app).get(`/alerts?${query}`).expect(400);
  }
  await request(app).post("/weather").type("json").send("{").expect(400, { error: "Invalid request" });
  await request(app).post("/weather").send({ extra: "a".repeat(4096) }).expect(413);
  await request(app).get("/market-prices").expect(503);
});

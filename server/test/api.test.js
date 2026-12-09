import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { redactUrl, redactText } from "../services/lib-fetch.js";

process.env.NODE_ENV = "test";
const { default: app } = await import("../index.js");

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
  const response = await request(app).post("/chat").send({});
  assert.ok([400, 500].includes(response.status));
});

test("POST /disease rejects missing multipart image", async () => {
  const response = await request(app).post("/disease");
  assert.equal(response.status, 400);
});

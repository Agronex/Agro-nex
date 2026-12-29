import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { bearer } from "./fixtures.js";
import fetchWithRetry from "../services/lib-fetch.js";
import { shareRequest } from "../services/lib-cache.js";

const { default: app } = await import("../index.js");

test("AI requests share a quota; liveness stays available after both quotas", async () => {
  for (let i = 0; i < 10; i++) await request(app).post("/chat").expect(401);
  await request(app).post("/disease").set("Authorization", await bearer()).expect(429);
  for (let i = 0; i < 189; i++) await request(app).get("/alerts").expect(200);
  await request(app).get("/alerts").expect(429);
  await request(app).get("/health").expect(200).expect("Cache-Control", "no-store");
});

test("permanent errors and long backoff never trigger another provider call", async t => {
  for (const status of [400, 403, 429]) {
    const fetch = t.mock.method(globalThis, "fetch", async () =>
      new Response(null, { status, headers: { "retry-after": "120" } }));
    assert.equal((await fetchWithRetry("https://example.invalid")).status, status);
    assert.equal(fetch.mock.callCount(), 1);
    fetch.mock.restore();
  }
});

test("a stalled provider times out, retries once, and does not leak its URL", async t => {
  const fetch = t.mock.method(globalThis, "fetch", (url, { signal }) => new Promise((_, reject) => {
    const timer = setTimeout(() => reject(new Error("expected abort")), 2000);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new Error(url));
    });
  }));
  await assert.rejects(fetchWithRetry("https://example.invalid/?key=private", { timeout: 10 }),
    { message: "Upstream request failed" });
  assert.equal(fetch.mock.callCount(), 2);
  assert.ok(fetch.mock.calls.every(call => call.arguments[1].signal.aborted));
});

test("coalesced requests recover after an upstream failure", async () => {
  const first = shareRequest("test", () => { throw new Error("Unavailable"); });
  assert.equal(first, shareRequest("test", () => "unexpected"));
  await assert.rejects(first, /Unavailable/);
  assert.equal(await shareRequest("test", () => "recovered"), "recovered");
});

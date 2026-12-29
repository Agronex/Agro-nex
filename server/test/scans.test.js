import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { bearer, mockProvider } from "./fixtures.js";
import { requireUser } from "../services/firebaseAuth.js";

process.env.ML_SERVICE_URL = "https://example.invalid";
const { default: app } = await import("../index.js");

test("disconnect during token verification never enters scan admission", async () => {
  const auth = await bearer();
  const res = { destroyed: false, set() {} };
  let admitted = false;
  const verifying = requireUser({ get: () => auth }, res, () => { admitted = true; });
  res.destroyed = true;
  await verifying;
  assert.equal(admitted, false);
});

test("scan capacity bounds active and waiting requests and releases slots", { timeout: 20000 }, async t => {
  const auth = await bearer();
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  let calls = 0;
  mockProvider(t, async () => {
    if (++calls === 4) started.resolve();
    await release.promise;
    return Response.json({ crop: "rice" });
  });
  const scan = () => request(app).post("/disease").set("Authorization", auth)
    .attach("image", Buffer.from("ffd8ffe0", "hex"), "leaf.jpg");
  const running = Promise.all(Array.from({ length: 4 }, () => scan().expect(200)));
  let waiting;
  try {
    await Promise.race([started.promise, running]);
    const fifth = await scan().expect(503).expect("Retry-After", "5");
    assert.equal(fifth.body.error, "Scanner busy. Try again shortly.");
    assert.equal(calls, 4);
    const denied = Promise.withResolvers();
    waiting = Promise.all(Array.from({ length: 3 }, () => scan().then(response => {
      if (response.status === 503) denied.resolve();
      return response.status;
    })));
    await denied.promise;
    assert.equal(calls, 4);
  } finally {
    release.resolve();
    await running;
  }
  assert.deepEqual((await waiting).sort(), [200, 200, 503]);
  await scan().expect(200);
});

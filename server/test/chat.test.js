// Exercise the actual SDK transport against a loopback-only HTTPS provider.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:https";
import { once } from "node:events";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import request from "supertest";
import { bearer } from "./fixtures.js";

const skip = spawnSync("openssl", ["version"]).status === 0 ? false : "OpenSSL required for the test certificate";
test("chat fallback, sanitized errors and SSE completion through the SDK", { skip, timeout: 30000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), "agronex-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-keyout", "key.pem", "-out", "cert.pem", "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1"],
  { cwd: dir, stdio: "ignore" });
  const cert = readFileSync(join(dir, "cert.pem"), "utf8");
  const trusted = getCACertificates();
  setDefaultCACertificates([cert]);
  t.after(() => setDefaultCACertificates(trusted));
  let calls = 0;
  let activeStreams = 0;
  let peakStreams = 0;
  const provider = createServer({ cert, key: readFileSync(join(dir, "key.pem")) }, async (req, res) => {
    calls++;
    let payload = "";
    for await (const part of req) payload += part;
    const { messages, model, stream } = JSON.parse(payload);
    const prompt = messages.at(-1).content;
    assert.equal(messages[0].role, "system");
    if (prompt === "errors" || (prompt === "fallback" && model.endsWith("mini"))) {
      res.writeHead(400, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: { message: "private detail" } }));
    }
    if (!stream) {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ choices: [{ message: { content: "answer" } }] }));
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write('data: {"choices":[{"delta":{"content":"sample"}}]}\n\n');
    if (prompt === "concurrent") {
      peakStreams = Math.max(peakStreams, ++activeStreams);
      await new Promise(resolve => setTimeout(resolve, 250));
      activeStreams--;
    }
    res.end(prompt === "broken" ? "" : "data: [DONE]\n\n");
  });
  provider.listen(0, "127.0.0.1");
  await once(provider, "listening");
  t.after(() => { provider.close(); provider.closeAllConnections(); });
  process.env.GITHUB_TOKEN = "fixture";
  process.env.GITHUB_MODELS_ENDPOINT = `https://127.0.0.1:${provider.address().port}`;
  const { default: app } = await import("../index.js");
  const auth = await bearer();
  const call = (message, stream = false) => request(app).post(stream ? "/chat/stream" : "/chat")
    .set("Authorization", auth).send({ message });
  assert.equal((await call("normal")).body.reply, "answer");
  assert.equal((await call("fallback")).body.model, "openai/gpt-4o");
  const error = await call("errors").expect(502);
  assert.doesNotMatch(error.text, /private detail/);
  const stream = await call("normal", true).expect(200);
  assert.match(stream.text, /event: token/);
  assert.match(stream.text, /event: done/);
  const broken = await call("broken", true);
  assert.match(broken.text, /event: error/);
  assert.doesNotMatch(broken.text, /event: done/);
  const failed = await call("errors", true);
  assert.match(failed.text, /event: error/);
  assert.doesNotMatch(failed.text, /private detail/);
  assert.equal(calls, 9);
  const streams = await Promise.all(Array.from({ length: 4 }, () => call("concurrent", true).expect(200)));
  assert.ok(peakStreams > 1);
  for (const { text } of streams) {
    assert.match(text, /event: token/);
    assert.match(text, /event: done/);
    assert.doesNotMatch(text, /event: error/);
  }
  assert.equal(calls, 13);
});

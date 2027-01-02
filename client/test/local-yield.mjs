// Opt-in integration run. Production auth stays unchanged: only this test
// process supplies fixture signing keys and exchanges the emulator ID token.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { stripVTControlCharacters } from "node:util";
import assert from "node:assert/strict";

export async function startLocalYield(python) {
  const http = globalThis.fetch;
  const { bearer } = await import("../../server/test/fixtures.js");
  const fixtureKeys = globalThis.fetch;
  const token = crypto.randomUUID();
  const model = spawn(python, ["-B", "app.py"], {
    cwd: new URL("../../YieldPrediction/", import.meta.url),
    env: {
      ...process.env, GRADIO_SERVER_NAME: "127.0.0.1", GRADIO_SERVER_PORT: "0",
      GRADIO_ANALYTICS_ENABLED: "False", ML_SERVICE_TOKEN: token,
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let api;
  function close() {
    api?.close();
    api?.closeAllConnections();
    model.kill();
    globalThis.fetch = http;
  }
  try {
    await once(model, "spawn");
    // Let Uvicorn choose a free loopback port and announce it after startup.
    const logs = createInterface({ input: model.stderr, signal: AbortSignal.timeout(60000) });
    let origin;
    for await (const line of logs) {
      origin = /Uvicorn running on (http:\/\/127\.0\.0\.1:\d+)/.exec(stripVTControlCharacters(line))?.[1];
      if (origin) break;
    }
    model.stderr.resume();
    assert.ok(origin, "YieldPrediction/app.py failed to start. Check the Python environment and model files.");
    assert.ok((await http(`${origin}/health`)).ok, "Yield model is unavailable");
    process.env.YIELD_SERVICE_URL = origin;
    process.env.YIELD_SERVICE_TOKEN = token;
    process.env.ALLOWED_ORIGINS = "http://127.0.0.1:4173";
    globalThis.fetch = (url, init) => new URL(url.url ?? url).hostname === "127.0.0.1"
      ? http(url, init) : fixtureKeys(url);
    const { default: app } = await import("../../server/index.js");
    api = app.listen(5077, "127.0.0.1");
    await once(api, "listening");
    return {
      close,
      async forward(route) {
        const headers = route.request().headers();
        assert.ok(headers.authorization?.startsWith("Bearer ") && !headers["x-ml-token"]);
        return route.continue({ headers: { ...headers, authorization: await bearer() } });
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}

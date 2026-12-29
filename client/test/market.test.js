// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import handler from "../api/market-prices.js";

async function call(method = "GET", url = "/api/market-prices") {
  const res = {
    status: vi.fn().mockReturnThis(), setHeader: vi.fn(), json: vi.fn(), end: vi.fn(),
  };
  await handler({ method, url }, res);
  return res;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("rejects writes, redirects query strings, and fails closed without a key", async () => {
  vi.stubEnv("DATA_GOV_API_KEY", "");
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  expect((await call("POST")).status).toHaveBeenCalledWith(405);
  expect((await call("GET", "/api/market-prices?refresh=1")).status).toHaveBeenCalledWith(308);
  expect((await call()).status).toHaveBeenCalledWith(503);
  expect(fetch).not.toHaveBeenCalled();
});

it("bounds requests and permits CDN caching for valid market records", async () => {
  vi.stubEnv("DATA_GOV_API_KEY", "fixture");
  const fetch = vi.fn().mockResolvedValue(Response.json({ records: [] }));
  vi.stubGlobal("fetch", fetch);
  const res = await call();
  const [url, options] = fetch.mock.calls[0];
  expect(url.searchParams.get("api-key")).toBe("fixture");
  expect(options.redirect).toBe("error");
  expect(options.signal).toBeInstanceOf(AbortSignal);
  expect(res.status).toHaveBeenCalledWith(200);
  expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", expect.stringContaining("s-maxage=21600"));
  expect(res.json).toHaveBeenCalledWith({ records: [] });
});

it("does not cache or disclose upstream errors", async () => {
  vi.stubEnv("DATA_GOV_API_KEY", "fixture");
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new Error("fixture"))
    .mockResolvedValueOnce(Response.json({ records: null }))
    .mockResolvedValueOnce(new Response("fixture", { status: 500 })));
  for (let i = 0; i < 3; i++) {
    const res = await call();
    expect(res.status).toHaveBeenCalledWith(502);
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(JSON.stringify(res.json.mock.calls)).not.toContain("fixture");
  }
  expect(JSON.stringify(warn.mock.calls)).not.toContain("fixture");
});

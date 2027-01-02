import { afterEach, expect, it, vi } from "vitest";
import { yieldOptionsFixture, yieldRequestFixture, yieldResultFixture } from "../../test/yield-fixtures";
import { getAlerts, invalidateAlertCache } from "../services/alertService";
import { getWeatherData } from "../services/weatherService";
import { getCropPrices } from "../services/cropDataService";
import { addActivity, getRecentActivity } from "../utils/activityStore";
import { getDaysDifference } from "../utils/dateUtils";
import { getUserLocation } from "../utils/location";
import { getIrrigationAdvice } from "../utils/irrigationUtils";
import {
  getYieldOptions,
  invalidateYieldOptionsCache,
  latestYieldYear,
  parseYieldOptions,
  parseYieldResult,
  predictYield,
} from "../services/yieldService";

vi.mock("../utils/location", () => ({ getUserLocation: vi.fn() }));
const locate = vi.mocked(getUserLocation);
const forecast = Array.from({ length: 5 }, (_, day) => ({
  date: `2026-12-${10 + day}`, condition: "Clear", rainfall: 1, temperature: { min: 20, max: 30 },
}));
const weather = { temperature: 25, windSpeed: 5, humidity: 0, rainfall: 1, condition: "Clear", forecast };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  invalidateAlertCache("first");
  invalidateAlertCache("second");
  invalidateYieldOptionsCache();
});

it("keeps emulator weather failures local", async () => {
  vi.stubEnv("VITE_USE_EMULATORS", "true");
  locate.mockResolvedValue({ lat: 10, lon: 79 });
  const fetch = vi.fn(async () => new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", fetch);
  await expect(getWeatherData("first")).rejects.toThrow("Weather unavailable");
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("rejects hosted endpoints in emulator builds", async () => {
  vi.stubEnv("VITE_USE_EMULATORS", "true");
  vi.stubEnv("VITE_BACKEND_URL", "https://example.invalid");
  vi.resetModules();
  await expect(import("../config/backend")).rejects.toThrow("loopback");
  vi.stubEnv("VITE_BACKEND_URL", "http://127.0.0.1:5077");
  vi.stubEnv("VITE_DISEASE_API_URL", "https://example.invalid");
  vi.resetModules();
  await expect(import("../config/backend")).rejects.toThrow("loopback");
  vi.resetModules();
});

it("scopes cached weather by account and rounded location", async () => {
  locate.mockResolvedValue({ lat: 10.96321, lon: 79.38321 });
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => Response.json(weather));
  vi.stubGlobal("fetch", fetch);
  expect((await getWeatherData("first")).humidity).toBe(0);
  expect(fetch.mock.calls[0][1].body).toBe('{"lat":10.96,"lon":79.38}');
  await getWeatherData("first");
  await getWeatherData("second");
  locate.mockResolvedValue({ lat: 0, lon: 0 });
  await getWeatherData("second");
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("signals location fallback before offering irrigation advice", async () => {
  locate.mockRejectedValue(new Error("Permission denied"));
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(weather)));
  const data = await getWeatherData("first");
  expect(data.fallbackLocation).toBe("10.96, 79.38");
  expect(getIrrigationAdvice(data)).toContain("Check local conditions");
});

it("rejects incomplete forecasts after one direct fallback", async () => {
  locate.mockResolvedValue({ lat: 0, lon: 0 });
  const fetch = vi.fn(async () => Response.json({ forecast: [] }));
  vi.stubGlobal("fetch", fetch);
  await expect(getWeatherData("first")).rejects.toThrow("Incomplete forecast");
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(sessionStorage.length).toBe(0);
});

it("invalidates alerts on location changes and distinguishes outages from all-clear", async () => {
  locate.mockResolvedValue({ lat: 10, lon: 20 });
  const fetch = vi.fn().mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json([])).mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", fetch);
  await getAlerts("first");
  await getAlerts("first");
  await getAlerts("second");
  locate.mockResolvedValue({ lat: 11, lon: 20 });
  expect((await getAlerts("second"))[0].id).toBe("unavailable");
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("ignores untrusted and unscoped activity data", () => {
  localStorage.setItem("agronex_activity_first", "null");
  addActivity({ title: "Rice", detail: "Test", type: "logbook_add", color: "green" }, "first");
  expect(getRecentActivity("first")).toHaveLength(1);
  expect(getRecentActivity("second")).toEqual([]);
  expect(getRecentActivity()).toEqual([]);
});

it("counts local calendar days across midnight", () => {
  expect(getDaysDifference(new Date(2026, 2, 8, 23, 55), "2026-03-09")).toBe(1);
  expect(getDaysDifference(new Date(2026, 2, 9, 0, 1), "2026-03-09")).toBe(0);
});

it("filters corrupt price ranges without inventing a previous price", async () => {
  const item = { commodity: "Rice", market: "Farm", min_price: "10", max_price: "30", modal_price: "20" };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ records: [null, item, { ...item, modal_price: 40 }] })));
  const result = await getCropPrices();
  expect(result).toHaveLength(1);
  expect(result[0].currentPrice).toBe(20);
  expect(result[0]).not.toHaveProperty("previousPrice");
});

it("offers a target year only after the required observed weather window ends", () => {
  for (const [season, start, cutoff] of [
    ["Kharif", "06-01", "09-01"], ["Rabi", "10-01", "01-01"],
    ["Summer", "03-01", "05-01"], ["Autumn", "09-01", "11-01"],
    ["Winter", "11-01", "01-01"], ["Whole Year", "01-01", "07-01"],
  ]) {
    for (const mode of ["pre_sowing", "in_season"] as const) {
      const monthDay = mode === "pre_sowing" ? start : cutoff;
      const year = mode === "in_season" && monthDay === "01-01" ? 2027 : 2026;
      const boundary = new Date(`${year}-${monthDay}T00:00:00Z`);
      expect(latestYieldYear(mode, season, new Date(+boundary - 1))).toBe(2025);
      expect(latestYieldYear(mode, season, boundary)).toBe(2026);
    }
  }
});

it("loads yield options with auth, caches them, and refreshes on demand", async () => {
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
    async () => Response.json(yieldOptionsFixture),
  );
  vi.stubGlobal("fetch", fetch);
  await expect(getYieldOptions("  ")).rejects.toThrow("Sign in");

  const options = await getYieldOptions("token-1");
  expect(options.crops).toEqual(["Rice", "Wheat"]);
  expect(options.harvest_duration_days).toEqual({ Rice: [100, 160] });
  const [url, init] = fetch.mock.calls[0];
  expect(String(url)).toMatch(/\/yield\/options$/);
  expect(init.method).toBe("GET");
  expect(init.redirect).toBe("error");
  expect(init.headers).toMatchObject({ Authorization: "Bearer token-1" });

  await getYieldOptions("token-2");
  expect(fetch).toHaveBeenCalledTimes(1);

  await getYieldOptions("token-2", undefined, true);
  expect(fetch).toHaveBeenCalledTimes(2);

  fetch.mockResolvedValueOnce(new Response(null, { status: 401 }));
  await expect(getYieldOptions("token-2", undefined, true)).rejects.toThrow("Session expired");
  fetch.mockResolvedValueOnce(Response.json({ crops: "Rice" }));
  await expect(getYieldOptions("token-2", undefined, true)).rejects.toThrow("Invalid yield options response");
  fetch.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Yield options are temporarily unavailable" }), {
    status: 503,
    headers: { "Content-Type": "application/json" },
  }));
  await expect(getYieldOptions("token-2", undefined, true)).rejects.toThrow("Yield options are temporarily unavailable");
  // A failed cold load is not cached, so the next attempt retries.
  invalidateYieldOptionsCache();
  fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(getYieldOptions("token-2")).rejects.toThrow("Yield options are temporarily unavailable");
  fetch.mockResolvedValueOnce(Response.json(yieldOptionsFixture));
  await expect(getYieldOptions("token-2")).resolves.toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(7);
  expect(() => parseYieldOptions({ ...yieldOptionsFixture, min_year: 2101 })).toThrow("Invalid yield options response");
});

it("posts yield predictions and enforces the response contract", async () => {
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
    async () => Response.json(yieldResultFixture),
  );
  vi.stubGlobal("fetch", fetch);

  const result = await predictYield("token-1", yieldRequestFixture);
  expect(result.prediction.yield_q_ha).toBe(29.147);
  expect(result.prediction.interval_90_q_ha).toEqual([16.986, 50.015]);
  expect(result.prediction.harvest?.total_harvest_tonnes).toBe(291.47);
  expect(result.prediction.gross_revenue).toBeNull();
  const [url, init] = fetch.mock.calls[0];
  expect(String(url)).toMatch(/\/yield\/predict$/);
  expect(init.method).toBe("POST");
  expect(init.redirect).toBe("error");
  expect(init.headers).toMatchObject({
    Authorization: "Bearer token-1",
    "Content-Type": "application/json",
  });
  expect(JSON.parse(String(init.body))).toEqual(yieldRequestFixture);
  expect(JSON.parse(String(init.body))).not.toHaveProperty("market_price_inr_per_quintal");

  // Server errors: forwards 4xx/5xx messages when present, maps 401 and timeouts.
  fetch.mockResolvedValueOnce(Response.json(
    { error: "Paddy is intentionally not merged with Rice in this model; use the Rice series or retrain for Paddy." },
    { status: 422 },
  ));
  await expect(predictYield("token-1", { ...yieldRequestFixture, crop: "Paddy" }))
    .rejects.toThrow("Paddy is intentionally not merged with Rice");

  fetch.mockResolvedValueOnce(new Response(null, { status: 401 }));
  await expect(predictYield("token-1", yieldRequestFixture)).rejects.toThrow("Session expired");

  fetch.mockRejectedValueOnce(Object.assign(new Error("timed out"), { name: "TimeoutError" }));
  await expect(predictYield("token-1", yieldRequestFixture)).rejects.toThrow("Yield prediction timed out");

  fetch.mockRejectedValueOnce(new TypeError("fetch failed"));
  await expect(predictYield("token-1", yieldRequestFixture)).rejects.toThrow("Yield prediction is temporarily unavailable");

  // Responses that break the contract are rejected, including client-visible revenue.
  fetch.mockResolvedValueOnce(Response.json(yieldResultFixture));
  await expect(predictYield("token-1", yieldRequestFixture)).resolves.toBeTruthy();
  fetch.mockResolvedValueOnce(Response.json({
    ...yieldResultFixture,
    prediction: {
      ...yieldResultFixture.prediction,
      gross_revenue: { market_price_inr_per_quintal: 2400, gross_revenue_inr: 699534 },
    },
  }));
  await expect(predictYield("token-1", yieldRequestFixture)).rejects.toThrow("Invalid yield prediction response");
  fetch.mockResolvedValueOnce(Response.json({
    ...yieldResultFixture,
    prediction: { ...yieldResultFixture.prediction, interval_90_q_ha: [50, 16] },
  }));
  await expect(predictYield("token-1", yieldRequestFixture)).rejects.toThrow("Invalid yield prediction response");
  fetch.mockResolvedValueOnce(new Response("not json", { status: 200 }));
  await expect(predictYield("token-1", yieldRequestFixture)).rejects.toThrow("Invalid yield prediction response");

  expect(() => parseYieldResult({ ...yieldResultFixture, prediction: null })).toThrow("Invalid yield prediction response");
  expect(parseYieldResult(yieldResultFixture).provenance.history.latest_label_year_used).toBe(2012);
});

import { afterEach, expect, it, vi } from "vitest";
import { getAlerts, invalidateAlertCache } from "../services/alertService";
import { getWeatherData } from "../services/weatherService";
import { getCropPrices } from "../services/cropDataService";
import { addActivity, getRecentActivity } from "../utils/activityStore";
import { getDaysDifference } from "../utils/dateUtils";
import { getUserLocation } from "../utils/location";
import { getIrrigationAdvice } from "../utils/irrigationUtils";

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

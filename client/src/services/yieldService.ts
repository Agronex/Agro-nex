/**
 * Yield prediction service.
 * Calls the authenticated AgroNex server proxy, which forwards to the standalone
 * yield inference Space. No coordinates, prices or predictions are invented here.
 */
import { BACKEND_URL } from "../config/backend";
import type { YieldMode, YieldOptions, YieldRequest, YieldResult } from "../types";

const OPTIONS_TTL_MS = 60 * 60 * 1000;
const OPTIONS_TIMEOUT_MS = 20_000;
const PREDICT_TIMEOUT_MS = 100_000;

let optionsCache: { data: YieldOptions; expiresAt: number } | null = null;

// First month after each required weather window, zero-based. Mirrors
// season_window in the model export; NASA POWER publishes observations only.
const weatherCutoffs: Record<string, [number, number]> = {
  //         pre-sowing, in-season
  Kharif:     [5, 8],
  Rabi:       [9, 12],
  Summer:     [2, 4],
  Autumn:     [8, 10],
  Winter:     [10, 12],
  "Whole Year": [0, 6],
};

export function latestYieldYear(mode: YieldMode, season: string, now = new Date()): number {
  const cutoff = weatherCutoffs[season]?.[mode === "pre_sowing" ? 0 : 1];
  return now.getUTCFullYear() - (now.getUTCMonth() < cutoff ? 1 : 0);
}

/** Clears the in-memory options cache (used when retrying or in tests). */
export function invalidateYieldOptionsCache(): void {
  optionsCache = null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const isString = (value: unknown): value is string => typeof value === "string";
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isString);
const isStringArrayMap = (value: unknown): value is Record<string, string[]> =>
  isRecord(value) && Object.values(value).every(isStringArray);
const isNumberPair = (value: unknown): value is [number, number] =>
  Array.isArray(value) && value.length === 2 && value.every(isFiniteNumber);
const isNonNegativeInterval = (value: unknown): value is [number, number] =>
  isNumberPair(value) && value[0] >= 0 && value[0] <= value[1];
const isMode = (value: unknown): value is YieldMode => value === "pre_sowing" || value === "in_season";
const optionalString = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value : null;

function invalidOptions(): Error {
  return new Error("Invalid yield options response.");
}

function invalidResult(): Error {
  return new Error("Invalid yield prediction response. Please try again.");
}

export function parseYieldOptions(data: unknown): YieldOptions {
  if (
    !isRecord(data)
    || !isStringArray(data.crops)
    || !isStringArray(data.seasons)
    || !isStringArrayMap(data.crop_seasons)
    || !isStringArray(data.states)
    || !isStringArrayMap(data.districts)
    || !isFiniteNumber(data.min_year)
    || !isFiniteNumber(data.max_year)
    || data.min_year > data.max_year
  ) {
    throw invalidOptions();
  }

  const harvestDurations: Record<string, [number, number]> = {};
  if (isRecord(data.harvest_duration_days)) {
    for (const [crop, days] of Object.entries(data.harvest_duration_days)) {
      if (isNumberPair(days)) harvestDurations[crop] = days;
    }
  }

  return {
    schema_version: isString(data.schema_version) ? data.schema_version : "1.0",
    crops: data.crops,
    seasons: data.seasons,
    crop_seasons: data.crop_seasons,
    states: data.states,
    districts: data.districts,
    min_year: data.min_year,
    max_year: data.max_year,
    harvest_duration_days: harvestDurations,
    harvest_duration_note: optionalString(data.harvest_duration_note),
    stress_rule_flags: isStringArray(data.stress_rule_flags) ? data.stress_rule_flags : [],
    stress_rule_note: optionalString(data.stress_rule_note),
    caveat: optionalString(data.caveat),
  };
}

export function parseYieldResult(data: unknown): YieldResult {
  if (
    !isRecord(data)
    || !isRecord(data.model)
    || !isRecord(data.resolved_request)
    || !isRecord(data.prediction)
    || !isRecord(data.uncertainty)
    || !isRecord(data.provenance)
  ) {
    throw invalidResult();
  }

  const { model, resolved_request: resolved, prediction, uncertainty, provenance } = data;
  const location = provenance.location;
  const weather = provenance.weather;
  const history = provenance.history;
  const stress = prediction.rule_based_stress;
  const harvestWindow = prediction.indicative_harvest_window;
  const harvest = prediction.harvest;
  const risk = prediction.low_yield_risk;

  const harvestOk = harvest === null || (
    isRecord(harvest)
    && isFiniteNumber(harvest.area_ha) && harvest.area_ha > 0
    && isFiniteNumber(harvest.total_harvest_tonnes) && harvest.total_harvest_tonnes >= 0
    && isNonNegativeInterval(harvest.total_harvest_interval_90_tonnes)
  );
  const valid =
    isMode(resolved.mode)
    && isString(resolved.crop) && isString(resolved.season)
    && isFiniteNumber(resolved.year) && isString(resolved.state) && isString(resolved.district)
    && isFiniteNumber(prediction.yield_q_ha) && prediction.yield_q_ha >= 0
    && isNonNegativeInterval(prediction.interval_90_q_ha)
    && isFiniteNumber(prediction.historical_baseline_q_ha) && prediction.historical_baseline_q_ha >= 0
    && (prediction.vs_historical_baseline_pct === null || isFiniteNumber(prediction.vs_historical_baseline_pct))
    && isFiniteNumber(prediction.low_yield_threshold_q_ha)
    && (risk === null || (isFiniteNumber(risk) && risk >= 0 && risk <= 1))
    && harvestOk
    // Revenue is only valid when a verified server-side price flow supplies it.
    // This proxy never forwards a browser price, so the Space must return null.
    && prediction.gross_revenue === null
    && isRecord(stress) && isRecord(stress.flags)
    && Object.values(stress.flags).every((flag) => typeof flag === "boolean")
    && isStringArray(stress.active_flags)
    && isRecord(harvestWindow)
    && isString(harvestWindow.earliest) && isString(harvestWindow.latest)
    && isFiniteNumber(uncertainty.level) && isString(uncertainty.method)
    && isRecord(location) && isFiniteNumber(location.latitude) && isFiniteNumber(location.longitude)
    && isString(location.source) && isString(location.coordinate_confidence)
    && isRecord(weather) && isRecord(weather.requested_window)
    && isString(weather.requested_window.start) && isString(weather.requested_window.end)
    && isRecord(history) && isStringArray(provenance.warnings);

  if (!valid) throw invalidResult();

  const mode = resolved.mode as YieldMode;
  return {
    schema_version: isString(data.schema_version) ? data.schema_version : "1.0",
    model: {
      package_version: optionalString(model.package_version),
      mode,
      model_name: optionalString(model.model_name),
      model_file: optionalString(model.model_file),
      selection_metric: optionalString(model.selection_metric),
      validation_rmse_log: isFiniteNumber(model.validation_rmse_log) ? model.validation_rmse_log : null,
      training_label_years: optionalString(model.training_label_years),
      history_label_years: optionalString(model.history_label_years),
    },
    resolved_request: {
      mode,
      crop: resolved.crop as string,
      season: resolved.season as string,
      year: resolved.year as number,
      state: resolved.state as string,
      district: resolved.district as string,
    },
    prediction: {
      unit: optionalString(prediction.unit) ?? "quintals_per_hectare",
      yield_q_ha: prediction.yield_q_ha as number,
      interval_90_q_ha: prediction.interval_90_q_ha as [number, number],
      historical_baseline_q_ha: prediction.historical_baseline_q_ha as number,
      vs_historical_baseline_pct: prediction.vs_historical_baseline_pct as number | null,
      low_yield_definition: optionalString(prediction.low_yield_definition) ?? "",
      low_yield_threshold_q_ha: prediction.low_yield_threshold_q_ha as number,
      low_yield_risk: risk as number | null,
      low_yield_risk_note: optionalString(prediction.low_yield_risk_note) ?? "",
      harvest: harvest === null ? null : {
        area_ha: (harvest as Record<string, unknown>).area_ha as number,
        total_harvest_tonnes: (harvest as Record<string, unknown>).total_harvest_tonnes as number,
        total_harvest_interval_90_tonnes:
          (harvest as Record<string, unknown>).total_harvest_interval_90_tonnes as [number, number],
      },
      gross_revenue: null,
      rule_based_stress: {
        window_prefix: optionalString(stress.window_prefix) ?? "",
        window: optionalString(stress.window) ?? "",
        window_days: isFiniteNumber(stress.window_days) ? stress.window_days : 0,
        flags: stress.flags as Record<string, boolean>,
        active_flags: stress.active_flags as string[],
        note: optionalString(stress.note) ?? "",
      },
      indicative_harvest_window: {
        earliest: harvestWindow.earliest as string,
        latest: harvestWindow.latest as string,
        basis: optionalString(harvestWindow.basis) ?? "",
        learned_from_labels: harvestWindow.learned_from_labels === true,
      },
    },
    uncertainty: {
      level: uncertainty.level as number,
      method: uncertainty.method as string,
      q_log: isFiniteNumber(uncertainty.q_log) ? uncertainty.q_log : 0,
      n_calibration_residuals:
        isFiniteNumber(uncertainty.n_calibration_residuals) ? uncertainty.n_calibration_residuals : 0,
      calibration_source: optionalString(uncertainty.calibration_source),
      note: optionalString(uncertainty.note) ?? "",
    },
    provenance: {
      location: {
        source: location.source as string,
        coordinate_source: optionalString(location.coordinate_source) ?? "",
        coordinate_confidence: location.coordinate_confidence as string,
        latitude: location.latitude as number,
        longitude: location.longitude as number,
        district: optionalString(location.district) ?? "",
        note: optionalString(location.note) ?? "",
      },
      weather: {
        source: optionalString(weather.source) ?? "",
        requested_window: {
          start: (weather.requested_window as Record<string, unknown>).start as string,
          end: (weather.requested_window as Record<string, unknown>).end as string,
        },
        variables: isStringArray(weather.variables) ? weather.variables : [],
        note: optionalString(weather.note) ?? "",
      },
      history: {
        source: optionalString(history.source) ?? "",
        time_aware_history_function: optionalString(history.time_aware_history_function) ?? "",
        target_year_labels_excluded_before:
          isFiniteNumber(history.target_year_labels_excluded_before)
            ? history.target_year_labels_excluded_before
            : 0,
        latest_label_year_used:
          isFiniteNumber(history.latest_label_year_used) ? history.latest_label_year_used : null,
        baseline_source_code:
          isFiniteNumber(history.baseline_source_code) ? history.baseline_source_code : null,
      },
      warnings: provenance.warnings as string[],
    },
  };
}

function authHeaders(token: string): Record<string, string> {
  const trimmed = token.trim();
  if (!trimmed) throw new Error("Sign in to use yield prediction.");
  return { Authorization: `Bearer ${trimmed}` };
}

async function responseError(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  if (!isRecord(body)) return "";
  if (typeof body.error === "string" && body.error.trim()) return body.error.trim();
  if (typeof body.message === "string" && body.message.trim()) return body.message.trim();
  return "";
}

function isTimeout(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error
    && (error as { name?: unknown }).name === "TimeoutError";
}

export async function getYieldOptions(
  token: string,
  signal?: AbortSignal,
  forceRefresh = false,
): Promise<YieldOptions> {
  if (!forceRefresh && optionsCache && optionsCache.expiresAt > Date.now()) {
    return optionsCache.data;
  }
  const headers = { ...authHeaders(token), Accept: "application/json" };
  const timeout = AbortSignal.timeout(OPTIONS_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${BACKEND_URL}/yield/options`, {
      method: "GET",
      headers,
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error("Yield options are temporarily unavailable. Please try again.");
  }
  if (!response.ok) {
    if (response.status === 401) throw new Error("Session expired. Sign in again to load yield options.");
    if (response.status === 429) throw new Error("Too many requests. Please wait a moment and try again.");
    const message = await responseError(response);
    throw new Error(message || "Yield options are temporarily unavailable. Please try again.");
  }
  const data: unknown = await response.json().catch(() => null);
  const options = parseYieldOptions(data);
  optionsCache = { data: options, expiresAt: Date.now() + OPTIONS_TTL_MS };
  return options;
}

export async function predictYield(
  token: string,
  request: YieldRequest,
  signal?: AbortSignal,
): Promise<YieldResult> {
  const headers = {
    ...authHeaders(token),
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const timeout = AbortSignal.timeout(PREDICT_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${BACKEND_URL}/yield/predict`, {
      method: "POST",
      headers,
      body: JSON.stringify(request),
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (isTimeout(error)) throw new Error("Yield prediction timed out. Please try again.");
    throw new Error("Yield prediction is temporarily unavailable. Please try again.");
  }
  if (!response.ok) {
    if (response.status === 401) throw new Error("Session expired. Sign in again to run a prediction.");
    const message = await responseError(response);
    throw new Error(message || "Yield prediction is temporarily unavailable. Please try again.");
  }
  const data: unknown = await response.json().catch(() => null);
  return parseYieldResult(data);
}

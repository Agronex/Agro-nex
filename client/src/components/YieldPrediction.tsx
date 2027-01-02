import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CalendarRange,
  CloudSun,
  Info,
  RefreshCw,
  Sprout,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { getYieldOptions, latestYieldYear, predictYield } from '../services/yieldService';
import type { YieldMode, YieldOptions, YieldRequest, YieldResult } from '../types';
import LoadingSpinner from './LoadingSpinner';

// Minimal offline fallbacks so the form still renders if /yield/options fails.
// The server remains the single source of truth for validation and districts.
const FALLBACK_SEASONS = ['Kharif', 'Rabi', 'Summer', 'Autumn', 'Winter', 'Whole Year'];
const FALLBACK_CROPS = ['Rice', 'Wheat', 'Maize', 'Tomato', 'Onion', 'Potato', 'Cotton', 'Sugarcane'];
const FALLBACK_CROP_SEASONS: Record<string, string[]> = {
  Rice: FALLBACK_SEASONS,
  Wheat: ['Kharif', 'Rabi', 'Summer', 'Winter', 'Whole Year'],
  Maize: FALLBACK_SEASONS,
  Tomato: ['Kharif', 'Rabi', 'Whole Year'],
  Onion: FALLBACK_SEASONS,
  Potato: FALLBACK_SEASONS,
  Cotton: FALLBACK_SEASONS,
  Sugarcane: FALLBACK_SEASONS,
};
const FALLBACK_STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar',
  'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh',
  'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand',
  'West Bengal',
];
const FALLBACK_MIN_YEAR = 1998;
const FALLBACK_MAX_YEAR = 2100;
const FALLBACK_CAVEAT =
  'Model trained on 1998–2010 labels and backtested on 2012–2014; it is not trained on current-season labels. Retrain on newer verified data before operational use.';

const MODE_OPTIONS: Array<{ value: YieldMode; label: string }> = [
  { value: 'in_season', label: 'In-season' },
  { value: 'pre_sowing', label: 'Pre-sowing' },
];
const MODE_LABELS: Record<YieldMode, string> = {
  in_season: 'In-season',
  pre_sowing: 'Pre-sowing',
};
const MODE_HINTS: Record<YieldMode, string> = {
  in_season: 'Uses weather from the season start through the model’s in-season cutoff, plus prior-year yield history.',
  pre_sowing: 'Uses weather before the season starts and prior-year yield history only.',
};
const STRESS_LABELS: Record<string, string> = {
  heat_stress_watch: 'Heat stress watch',
  dry_spell_watch: 'Dry spell watch',
  heavy_rain_watch: 'Heavy rain watch',
  water_deficit_watch: 'Water deficit watch',
  low_surface_wetness_watch: 'Low surface wetness watch',
};

const formatNumber = (value: number, digits = 1) =>
  value.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const formatArea = (value: number) =>
  value.toLocaleString('en-IN', { maximumFractionDigits: 2 });

function signedPercent(value: number | null): string {
  if (value === null) return 'n/a';
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
}

function formatRisk(risk: number | null): string {
  if (risk === null) return 'Not available';
  if (risk > 0 && risk < 0.001) return '<0.1%';
  if (risk > 0.999 && risk < 1) return '>99.9%';
  return `${(risk * 100).toFixed(1)}%`;
}

function describeWarning(warning: string): string {
  const stale = /^history_features_stale_by_(\d+)_year\(s\): latest clean yield label year is (\d+)/.exec(warning);
  if (stale) {
    return `Historical yield features are ${stale[1]} year(s) behind the target year (latest clean yield label year: ${stale[2]}).`;
  }
  if (warning.startsWith('history_features_stale_by_')) return warning.replace(/_/g, ' ');
  if (warning === 'district_crop_not_historically_observed_history_uses_state_or_national_fallbacks') {
    return 'This crop has no historical district record here; history features fall back to state or national data.';
  }
  if (warning === 'crop_not_historically_observed_in_state') {
    return 'This crop has no historical record in this state; history features fall back to national data.';
  }
  if (warning === 'district_not_in_crosswalk_history_may_fall_back_to_state_or_national') {
    return 'The district is not in the historical crosswalk; history features may fall back to state or national data.';
  }
  return warning.replace(/_/g, ' ');
}

const YieldPrediction: React.FC = () => {
  const { user } = useAuth();
  const optionsAbort = useRef<AbortController | null>(null);
  const predictAbort = useRef<AbortController | null>(null);
  const optionsRef = useRef<YieldOptions | null>(null);

  const [options, setOptions] = useState<YieldOptions | null>(null);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState('');

  const [mode, setMode] = useState<YieldMode>('in_season');
  const [crop, setCrop] = useState('');
  const [season, setSeason] = useState('');
  const [yearInput, setYearInput] = useState('');
  const [stateName, setStateName] = useState('');
  const [locationMode, setLocationMode] = useState<'district' | 'coordinates'>('district');
  const [district, setDistrict] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [areaInput, setAreaInput] = useState('');

  const [formError, setFormError] = useState<{ field?: string; message: string } | null>(null);
  const [predicting, setPredicting] = useState(false);
  const [result, setResult] = useState<YieldResult | null>(null);
  const resultRef = useRef<HTMLElement>(null);

  useEffect(() => {
    // The landing page can leave smooth scrolling enabled on the document.
    // Keep keyboard focus and its on-screen position together.
    if (result) {
      resultRef.current?.focus({ preventScroll: true });
      resultRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    } else if (formError) {
      const target = document.getElementById(formError.field ? `yield-${formError.field}` : 'yield-error');
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
  }, [result, formError]);

  useEffect(() => () => {
    optionsAbort.current?.abort();
    predictAbort.current?.abort();
  }, []);

  const loadOptions = useCallback(async () => {
    if (!user) return;
    optionsAbort.current?.abort();
    const controller = new AbortController();
    optionsAbort.current = controller;
    setOptionsLoading(true);
    setOptionsError('');
    try {
      const token = await user.getIdToken();
      const loaded = await getYieldOptions(token, controller.signal);
      if (controller.signal.aborted) return;
      optionsRef.current = loaded;
      setOptions(loaded);
    } catch (error) {
      if (controller.signal.aborted) return;
      setOptionsError(error instanceof Error ? error.message : 'Location and crop options could not be loaded.');
      // District lookup needs the server's district list; coordinates still work.
      if (!optionsRef.current) setLocationMode('coordinates');
    } finally {
      if (optionsAbort.current === controller) setOptionsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadOptions();
  }, [loadOptions]);

  const crops = options?.crops ?? FALLBACK_CROPS;
  const cropSeasons = options?.crop_seasons ?? FALLBACK_CROP_SEASONS;
  const availableSeasons = crop ? (cropSeasons[crop] ?? []) : [];
  const states = options ? [...options.states].sort() : FALLBACK_STATES;
  const districts = stateName ? (options?.districts[stateName] ?? []) : [];
  const minYear = options?.min_year ?? FALLBACK_MIN_YEAR;
  const maxYear = Math.min(options?.max_year ?? FALLBACK_MAX_YEAR, latestYieldYear(mode, season));

  const fieldProps = (field: string) => ({
    id: `yield-${field}`,
    'aria-invalid': formError?.field === field || undefined,
    'aria-describedby': formError?.field === field ? 'yield-error' : undefined,
  });
  const fieldError = (field: string) => formError?.field === field && (
    <p id="yield-error" role="alert" className="text-sm text-red-600">{formError.message}</p>
  );

  const clearResult = () => {
    predictAbort.current?.abort();
    predictAbort.current = null;
    setPredicting(false);
    setResult(null);
    setFormError(null);
  };

  const handleCropChange = (value: string) => {
    setCrop(value);
    setSeason((current) => ((cropSeasons[value] ?? []).includes(current) ? current : ''));
    clearResult();
  };

  const handleStateChange = (value: string) => {
    setStateName(value);
    setDistrict('');
    clearResult();
  };

  const buildRequest = (): YieldRequest | { field: string; message: string } => {
    if (!crop) return { field: 'crop', message: 'Choose a crop.' };
    if (!season) return { field: 'season', message: 'Choose a season for this crop.' };

    const yearText = yearInput.trim();
    const year = Number(yearText);
    if (!/^\d+$/.test(yearText) || !Number.isInteger(year) || year < minYear || year > maxYear) {
      return { field: 'year', message: `Enter a year between ${minYear} and ${maxYear}. The model needs observed weather for the selected season and mode.` };
    }
    if (!stateName) return { field: 'state', message: 'Choose a state or union territory.' };

    const request: YieldRequest = { mode, crop, season, year, state: stateName };

    if (locationMode === 'district') {
      if (!district) return { field: 'district', message: 'Choose a district, or switch to coordinates.' };
      request.district = district;
    } else {
      const latText = latitude.trim();
      const lonText = longitude.trim();
      const lat = Number(latText);
      const lon = Number(lonText);
      if (!latText || !lonText || !Number.isFinite(lat) || !Number.isFinite(lon)) {
        return {
          field: !latText || !Number.isFinite(lat) ? 'latitude' : 'longitude',
          message: 'Enter both latitude and longitude.',
        };
      }
      if (lat < 6 || lat > 38 || lon < 67 || lon > 98) {
        return {
          field: lat < 6 || lat > 38 ? 'latitude' : 'longitude',
          message: 'Coordinates must be inside India: latitude 6–38, longitude 67–98.',
        };
      }
      request.latitude = lat;
      request.longitude = lon;
      if (district) request.district = district;
    }

    if (areaInput.trim()) {
      const area = Number(areaInput.trim());
      if (!Number.isFinite(area) || area <= 0) {
        return { field: 'area', message: 'Enter an area in hectares greater than 0, or leave it blank.' };
      }
      request.area_ha = area;
    }

    return request;
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user || predicting) return;
    const request = buildRequest();
    if ('field' in request) {
      setFormError(request);
      setResult(null);
      return;
    }
    setFormError(null);
    predictAbort.current?.abort();
    const controller = new AbortController();
    predictAbort.current = controller;
    setPredicting(true);
    setResult(null);
    try {
      const token = await user.getIdToken();
      if (controller.signal.aborted) return;
      const prediction = await predictYield(token, request, controller.signal);
      if (controller.signal.aborted) return;
      setResult(prediction);
    } catch (err) {
      if (controller.signal.aborted) return;
      setFormError({ message: err instanceof Error ? err.message : 'Yield prediction failed. Please try again.' });
    } finally {
      if (predictAbort.current === controller) setPredicting(false);
    }
  };

  const prediction = result ? result.prediction : null;
  const scaleMax = prediction
    ? Math.max(
        prediction.interval_90_q_ha[1],
        prediction.yield_q_ha,
        prediction.historical_baseline_q_ha,
        1,
      ) * 1.04
    : 1;
  const position = (value: number) => `${Math.min(100, Math.max(0, (value / scaleMax) * 100))}%`;

  return (
    <div className="surface yield-report p-4 sm:p-6">
      <header className="mb-6">
        <span className="eyeline">Crop model</span>
        <div className="flex items-center gap-3 mt-2 mb-2">
          <BarChart3 className="w-6 h-6 text-green-600" aria-hidden="true" />
          <h1 className="view-title">Yield Prediction</h1>
        </div>
        <p className="text-sm text-gray-600 max-w-3xl">
          Estimate yield from local crop records and NASA POWER weather. Choose a district or enter coordinates.
        </p>
      </header>

      {optionsError && (
        <div role="alert" className="yield-notice mb-5">
          <AlertTriangle className="w-4 h-4" aria-hidden="true" />
          <div>
            <p className="font-semibold text-gray-900">Full location list unavailable</p>
            <p className="text-sm text-gray-700">
              {optionsError} You can still predict with coordinates using the basic crop and state lists below.
            </p>
            <button
              type="button"
              onClick={() => void loadOptions()}
              disabled={optionsLoading}
              className="action-button action-secondary yield-retry inline-flex items-center justify-center gap-2 mt-2 disabled:opacity-50"
            >
              {optionsLoading ? <LoadingSpinner size="sm" /> : <RefreshCw className="w-4 h-4" aria-hidden="true" />}
              Retry location list
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="yield-form">
        <div>
          <span id="yield-mode-label" className="yield-label">Prediction mode</span>
          <div className="segments mt-2" role="group" aria-labelledby="yield-mode-label">
            {MODE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={mode === option.value}
                onClick={() => {
                  if (mode === option.value) return;
                  setMode(option.value);
                  clearResult();
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-sm text-gray-600">{MODE_HINTS[mode]}</p>
        </div>

        <div className="yield-grid">
          <div className="yield-field">
            <label htmlFor="yield-crop">Crop</label>
            <select {...fieldProps('crop')} value={crop} onChange={(event) => handleCropChange(event.target.value)}>
              <option value="">Select crop</option>
              {crops.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
            {fieldError('crop')}
          </div>

          <div className="yield-field">
            <label htmlFor="yield-season">Season</label>
            <select
              {...fieldProps('season')}
              value={season}
              disabled={!crop}
              onChange={(event) => { setSeason(event.target.value); clearResult(); }}
            >
              <option value="">{crop ? 'Select season' : 'Select crop first'}</option>
              {availableSeasons.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
            {fieldError('season')}
          </div>

          <div className="yield-field">
            <label htmlFor="yield-year">Target year</label>
            <input
              {...fieldProps('year')}
              type="number"
              inputMode="numeric"
              min={minYear}
              max={maxYear}
              step={1}
              value={yearInput}
              placeholder={season ? `${minYear}–${maxYear}` : 'Enter year'}
              onChange={(event) => { setYearInput(event.target.value); clearResult(); }}
            />
            {fieldError('year')}
            {season && formError?.field !== 'year' && (
              <small>{minYear}–{maxYear}, subject to weather availability. Yield records end in 2014.</small>
            )}
          </div>

          <div className="yield-field">
            <label htmlFor="yield-state">State / UT</label>
            <select {...fieldProps('state')} value={stateName} onChange={(event) => handleStateChange(event.target.value)}>
              <option value="">Select state</option>
              {states.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
            {fieldError('state')}
          </div>
        </div>

        <fieldset className="yield-location">
          <legend className="yield-label">Location</legend>
          <div className="segments mt-2" role="group" aria-label="Location input method">
            <button
              type="button"
              aria-pressed={locationMode === 'district'}
              disabled={!options}
              onClick={() => {
                if (locationMode === 'district') return;
                setLocationMode('district');
                clearResult();
              }}
            >
              District lookup
            </button>
            <button
              type="button"
              aria-pressed={locationMode === 'coordinates'}
              onClick={() => {
                if (locationMode === 'coordinates') return;
                setLocationMode('coordinates');
                clearResult();
              }}
            >
              Coordinates
            </button>
          </div>

          {optionsLoading && <p className="mt-2 text-sm text-gray-600" role="status">Loading districts…</p>}
          <div className="yield-grid mt-3">
            {locationMode === 'district' ? (
              <div className="yield-field">
                <label htmlFor="yield-district">District</label>
                <select
                  {...fieldProps('district')}
                  value={district}
                  disabled={!stateName || !options}
                  onChange={(event) => { setDistrict(event.target.value); clearResult(); }}
                >
                  <option value="">
                    {!stateName ? 'Select a state first' : optionsLoading ? 'Loading districts…' : 'Select district'}
                  </option>
                  {districts.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
                {fieldError('district')}
                {stateName && options && districts.length === 0 && (
                  <small>No crosswalk districts are listed for this state/UT. Switch to coordinates.</small>
                )}
              </div>
            ) : (
              <>
                <div className="yield-field">
                  <label htmlFor="yield-latitude">Latitude (°N)</label>
                  <input
                    {...fieldProps('latitude')}
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min={6}
                    max={38}
                    value={latitude}
                    placeholder="6 to 38"
                    onChange={(event) => { setLatitude(event.target.value); clearResult(); }}
                  />
                  {fieldError('latitude')}
                </div>
                <div className="yield-field">
                  <label htmlFor="yield-longitude">Longitude (°E)</label>
                  <input
                    {...fieldProps('longitude')}
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min={67}
                    max={98}
                    value={longitude}
                    placeholder="67 to 98"
                    onChange={(event) => { setLongitude(event.target.value); clearResult(); }}
                  />
                  {fieldError('longitude')}
                </div>
                <div className="yield-field">
                  <label htmlFor="yield-history-district">District for history (optional)</label>
                  <select
                    id="yield-history-district"
                    value={district}
                    disabled={!stateName || !options}
                    onChange={(event) => { setDistrict(event.target.value); clearResult(); }}
                  >
                    <option value="">
                      {!stateName ? 'Select a state first' : optionsLoading ? 'Loading districts…' : 'Use state / national history'}
                    </option>
                    {districts.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </div>
              </>
            )}
            <div className="yield-field">
              <label htmlFor="yield-area">Area in hectares (optional)</label>
              <input
                {...fieldProps('area')}
                type="number"
                inputMode="decimal"
                step="any"
                min={0}
                value={areaInput}
                placeholder="e.g. 100"
                onChange={(event) => { setAreaInput(event.target.value); clearResult(); }}
              />
              {fieldError('area')}
              <small>Enter area to see total harvest and its 90% range.</small>
            </div>
          </div>
          {locationMode === 'coordinates' && (
            <p className="text-xs text-gray-600 mt-2">
              Use coordinates in India. Your device location is never filled in automatically.
            </p>
          )}
        </fieldset>

        {formError && !formError.field && (
          <div id="yield-error" role="alert" tabIndex={-1} className="yield-notice yield-notice-error">
            <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            <p>{formError.message}</p>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:justify-between">
          <button
            type="submit"
            disabled={predicting || (locationMode === 'district' && !options)}
            className="action-button action-main yield-submit inline-flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {predicting ? (
              <>
                <LoadingSpinner size="sm" />
                Predicting…
              </>
            ) : (
              <>
                <Sprout className="w-4 h-4" aria-hidden="true" />
                Predict yield
              </>
            )}
          </button>
          <p className="text-xs text-gray-600">
            Fetching weather and calculating yield can take 10–30 seconds.
          </p>
        </div>
      </form>

      {predicting && (
        <div className="yield-notice mt-6" role="status" aria-live="polite">
          <LoadingSpinner size="sm" />
          <p>Fetching live NASA POWER weather and running the yield model…</p>
        </div>
      )}

      {result && prediction && (
        <section ref={resultRef} className="yield-result mt-8" tabIndex={-1} aria-labelledby="yield-result-title">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
            <div>
              <span className="eyeline">Prediction result</span>
              <h2 id="yield-result-title" className="text-xl sm:text-2xl font-bold text-gray-900 mt-1">
                {result.resolved_request.crop} · {result.resolved_request.season} {result.resolved_request.year}
              </h2>
              <p className="text-sm text-gray-600">
                {MODE_LABELS[result.resolved_request.mode]} model ·{' '}
                {result.provenance.location.coordinate_source === 'explicit_latitude_longitude'
                  ? `${result.resolved_request.state} · ${result.provenance.location.latitude.toFixed(2)}°N, ${result.provenance.location.longitude.toFixed(2)}°E`
                  : `${result.resolved_request.district}, ${result.resolved_request.state}`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <span className="yield-chip">{Math.round(result.uncertainty.level * 100)}% interval</span>
              <span className="yield-chip">{result.model.model_name ?? 'ML model'}</span>
            </div>
          </div>

          {result.provenance.warnings.length > 0 && (
            <div className="yield-notice yield-notice-warning mt-4">
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
              <div>
                <p className="font-semibold text-gray-900">Read before using this estimate</p>
                <ul className="mt-1 space-y-1 text-sm text-gray-700 list-disc pl-5">
                  {result.provenance.warnings.map((warning, index) => (
                    <li key={index}>{describeWarning(warning)}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          <div className="yield-hero mt-4">
            <div>
              <p className="yield-label">Estimated yield</p>
              <p className="yield-big">
                {formatNumber(prediction.yield_q_ha)} <span>q/ha</span>
              </p>
              <p className="text-sm text-gray-600">
                90% interval {formatNumber(prediction.interval_90_q_ha[0])}–{formatNumber(prediction.interval_90_q_ha[1])} q/ha
              </p>
            </div>
            <div className="min-w-0">
              <div
                className="yield-range"
                role="img"
                aria-label={`90% interval ${formatNumber(prediction.interval_90_q_ha[0])} to ${formatNumber(prediction.interval_90_q_ha[1])} quintals per hectare; estimate ${formatNumber(prediction.yield_q_ha)}; historical baseline ${formatNumber(prediction.historical_baseline_q_ha)}`}
              >
                <span
                  className="yield-range-bar"
                  style={{
                    left: position(prediction.interval_90_q_ha[0]),
                    width: `calc(${position(prediction.interval_90_q_ha[1])} - ${position(prediction.interval_90_q_ha[0])})`,
                  }}
                />
                <span className="yield-range-baseline" style={{ left: position(prediction.historical_baseline_q_ha) }} />
                <span className="yield-range-point" style={{ left: position(prediction.yield_q_ha) }} />
              </div>
              <div className="yield-legend">
                <span><i className="yield-swatch yield-swatch-interval" aria-hidden="true" /> 90% interval</span>
                <span><i className="yield-swatch yield-swatch-point" aria-hidden="true" /> Estimate</span>
                <span><i className="yield-swatch yield-swatch-baseline" aria-hidden="true" /> Historical baseline</span>
              </div>
            </div>
          </div>

          <div className="yield-result-grid mt-4">
            <div className="yield-tile">
              <p className="yield-label">Historical baseline</p>
              <p className="yield-tile-value">
                {formatNumber(prediction.historical_baseline_q_ha)} <span>q/ha</span>
              </p>
              <p className="text-xs text-gray-600">
                {prediction.vs_historical_baseline_pct === null
                  ? 'No baseline comparison available.'
                  : `${signedPercent(prediction.vs_historical_baseline_pct)} vs the prior-year history baseline.`}
                {result.provenance.history.latest_label_year_used !== null
                  && ` Latest label used: ${result.provenance.history.latest_label_year_used}.`}
              </p>
            </div>

            <div className="yield-tile">
              <p className="yield-label">Total harvest</p>
              {prediction.harvest ? (
                <>
                  <p className="yield-tile-value">
                    {formatNumber(prediction.harvest.total_harvest_tonnes)} <span>tonnes</span>
                  </p>
                  <p className="text-xs text-gray-600">
                    For {formatArea(prediction.harvest.area_ha)} ha · 90% range{' '}
                    {formatNumber(prediction.harvest.total_harvest_interval_90_tonnes[0])}–
                    {formatNumber(prediction.harvest.total_harvest_interval_90_tonnes[1])} t
                  </p>
                </>
              ) : (
                <>
                  <p className="yield-tile-value text-gray-500">—</p>
                  <p className="text-xs text-gray-600">Enter an area in hectares to estimate total harvest.</p>
                </>
              )}
            </div>

            <div className="yield-tile">
              <p className="yield-label">Low-yield risk (heuristic)</p>
              <p className="yield-tile-value">{formatRisk(prediction.low_yield_risk)}</p>
              <p className="text-xs text-gray-600">
                {prediction.low_yield_definition} (threshold {formatNumber(prediction.low_yield_threshold_q_ha)} q/ha).{' '}
                {prediction.low_yield_risk_note}.
              </p>
            </div>
          </div>

          <div className="yield-detail-grid mt-4">
            <div className="yield-tile">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <h3 className="flex items-center gap-2 font-semibold text-gray-900">
                  <CloudSun className="w-4 h-4 text-green-600" aria-hidden="true" />
                  Weather stress watch
                </h3>
                <span className="yield-chip ml-auto">Heuristic</span>
              </div>
              {prediction.rule_based_stress.active_flags.length > 0 ? (
                <ul className="flex flex-wrap gap-2 mb-2">
                  {prediction.rule_based_stress.active_flags.map((flag) => (
                    <li key={flag} className="yield-flag">
                      <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                      {STRESS_LABELS[flag] ?? flag.replace(/_/g, ' ')}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm font-medium text-gray-800 mb-2">No rule-based watch flags triggered</p>
              )}
              <p className="text-xs text-gray-600">
                Window: {prediction.rule_based_stress.window} ({prediction.rule_based_stress.window_days} days).{' '}
                {prediction.rule_based_stress.note}
              </p>
            </div>

            <div className="yield-tile">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <h3 className="flex items-center gap-2 font-semibold text-gray-900">
                  <CalendarRange className="w-4 h-4 text-green-600" aria-hidden="true" />
                  Indicative harvest window
                </h3>
                <span className="yield-chip ml-auto">Planning heuristic</span>
              </div>
              <p className="text-sm font-semibold text-gray-900 mb-1">
                {prediction.indicative_harvest_window.earliest} to {prediction.indicative_harvest_window.latest}
              </p>
              <p className="text-xs text-gray-600">{prediction.indicative_harvest_window.basis}.</p>
            </div>
          </div>

          <details className="yield-provenance mt-4">
            <summary className="cursor-pointer font-semibold text-gray-900">
              <Info className="w-4 h-4 text-green-600 inline mr-2 -mt-0.5" aria-hidden="true" />
              How this estimate was produced
            </summary>
            <dl className="mt-3 text-sm">
              <div>
                <dt className="font-semibold text-gray-800">Model</dt>
                <dd className="text-gray-600">
                  {result.model.model_name ?? 'Gradient boosting'} ({MODE_LABELS[result.resolved_request.mode]} mode,
                  {' '}package {result.model.package_version ?? '1.0.0'}).
                  {result.model.training_label_years && ` Trained on ${result.model.training_label_years}.`}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-gray-800">Location</dt>
                <dd className="text-gray-600">
                  {result.provenance.location.latitude.toFixed(4)}°N, {result.provenance.location.longitude.toFixed(4)}°E —{' '}
                  {result.provenance.location.source} (confidence: {result.provenance.location.coordinate_confidence}).{' '}
                  {result.provenance.location.note}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-gray-800">Weather</dt>
                <dd className="text-gray-600">
                  {result.provenance.weather.source}. Requested {result.provenance.weather.requested_window.start} to{' '}
                  {result.provenance.weather.requested_window.end}. {result.provenance.weather.note}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-gray-800">Historical yield features</dt>
                <dd className="text-gray-600">
                  {result.provenance.history.source}. Target-year labels excluded before{' '}
                  {result.provenance.history.target_year_labels_excluded_before}; latest label year used:{' '}
                  {result.provenance.history.latest_label_year_used ?? 'none'}.
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-gray-800">Uncertainty interval</dt>
                <dd className="text-gray-600">
                  {result.uncertainty.method}; calibration source: {result.uncertainty.calibration_source ?? 'not specified'}.{' '}
                  {result.uncertainty.note}
                </dd>
              </div>
            </dl>
          </details>
        </section>
      )}

      <div className="yield-footnote mt-8">
        <p>{options?.caveat ?? FALLBACK_CAVEAT}</p>
        <p>
          Intervals are crop-conditional empirical ranges, low-yield risk is a heuristic estimate, and weather
          stress flags and harvest windows are rule-based aids — not guarantees or field-validated probabilities.
        </p>
      </div>
    </div>
  );
};

export default YieldPrediction;

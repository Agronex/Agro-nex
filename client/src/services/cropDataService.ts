/**
 * cropDataService.ts
 * Handles real API calls for crop market prices and yield prediction estimates.
 * Note: Yield prediction uses curated estimates (no live data source exists for India).
 */
import { CropPrice, YieldPrediction } from '../types';

const PRICE_CACHE_KEY = 'agronex_crop_prices_v2';
const PRICE_CACHE_TTL = 15 * 60 * 1000; // 15 minutes

// ── Market Prices ─────────────────────────────────────────────────────────────
const PRIORITY_COMMODITIES = [
  'Wheat', 'Rice', 'Onion', 'Tomato', 'Potato',
  'Corn', 'Mustard', 'Sugarcane', 'Paddy', 'Maize',
];

export async function getCropPrices(forceRefresh = false): Promise<CropPrice[]> {
  // Check localStorage cache first
  try {
    const raw = localStorage.getItem(PRICE_CACHE_KEY);
    if (!forceRefresh && raw) {
      const { data, timestamp } = JSON.parse(raw);
      if (Date.now() - timestamp < PRICE_CACHE_TTL && Array.isArray(data) && data.length > 0) {
        return data;
      }
    }
  } catch {
    // Storage may be unavailable.
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await fetch('/api/market-prices', { signal: controller.signal });

    if (!response.ok) throw new Error(`Market API error: ${response.status}`);

    const result = await response.json();
    if (!Array.isArray(result.records)) throw new Error('Invalid market API response');

    const formatted: CropPrice[] = result.records.flatMap((item: Record<string, unknown>, index: number) => {
      if (typeof item?.commodity !== 'string' || typeof item.market !== 'string') return [];
      const [minPrice, modalPrice, maxPrice] = [item.min_price, item.modal_price, item.max_price].map(Number);
      if (![minPrice, modalPrice, maxPrice].every(n => Number.isFinite(n) && n > 0) ||
          minPrice > modalPrice || modalPrice > maxPrice) return [];

      return {
        id:             String(index),
        name:           item.commodity || 'Unknown',
        currentPrice: modalPrice,
        arrivalDate: typeof item.arrival_date === 'string' ? item.arrival_date : undefined,
        minPrice,
        modalPrice,
        maxPrice,
        unit:           '₹/quintal',
        market:         item.market || 'Market',
      };
    });

    // Sort priority commodities first
    const sorted = formatted.sort((a, b) => {
      const ap = PRIORITY_COMMODITIES.includes(a.name) ? 0 : 1;
      const bp = PRIORITY_COMMODITIES.includes(b.name) ? 0 : 1;
      return ap - bp;
    });

    // Cache the result
    try {
      localStorage.setItem(PRICE_CACHE_KEY, JSON.stringify({ data: sorted, timestamp: Date.now() }));
    } catch { /* storage full — not critical */ }

    return sorted;
  } catch (err) {
    console.error('[MarketPrices] Fetch failed:', err instanceof Error ? err.message : err);
    throw new Error('Market prices are temporarily unavailable. Please try again.');
  } finally {
    clearTimeout(timeout);
  }
}

// ── Yield Prediction (curated estimates) ──────────────────────────────────────
const YIELD_ESTIMATES: YieldPrediction[] = [
  { cropName: 'Wheat',     expectedYield: 45.2, confidence: 87, factors: { weather: 85, soil: 78, irrigation: 92, pestControl: 88 }, recommendations: ['Continue current irrigation schedule', 'Monitor for rust diseases', 'Consider nitrogen top-dressing at flowering', 'Plan harvest timing based on forecast'] },
  { cropName: 'Rice',      expectedYield: 52.1, confidence: 90, factors: { weather: 88, soil: 80, irrigation: 95, pestControl: 85 }, recommendations: ['Maintain water level at optimal height', 'Apply balanced fertilization', 'Monitor for leaf blast disease', 'Prepare for harvesting based on forecast'] },
  { cropName: 'Corn',      expectedYield: 38.7, confidence: 85, factors: { weather: 82, soil: 77, irrigation: 90, pestControl: 86 }, recommendations: ['Monitor for common rust and gray leaf spot', 'Maintain soil moisture', 'Apply fungicides if necessary', 'Ensure proper fertilization'] },
  { cropName: 'Tomato',    expectedYield: 24.5, confidence: 88, factors: { weather: 80, soil: 75, irrigation: 93, pestControl: 90 }, recommendations: ['Maintain drip irrigation schedule', 'Monitor for aphid infestation', 'Apply organic pesticides if needed', 'Harvest when fruits are mature'] },
  { cropName: 'Onion',     expectedYield: 30.2, confidence: 86, factors: { weather: 83, soil: 78, irrigation: 89, pestControl: 84 }, recommendations: ['Monitor for thrips', 'Maintain soil moisture', 'Apply balanced fertilization', 'Harvest according to bulb maturity'] },
  { cropName: 'Potato',    expectedYield: 42.8, confidence: 87, factors: { weather: 85, soil: 80, irrigation: 92, pestControl: 88 }, recommendations: ['Ensure proper hilling and spacing', 'Monitor for late blight', 'Apply fungicides early', 'Maintain soil moisture'] },
  { cropName: 'Cotton',    expectedYield: 35.6, confidence: 84, factors: { weather: 80, soil: 76, irrigation: 88, pestControl: 82 }, recommendations: ['Monitor for bollworm', 'Ensure proper irrigation', 'Apply balanced fertilization', 'Follow integrated pest management'] },
  { cropName: 'Sugarcane', expectedYield: 95.3, confidence: 89, factors: { weather: 87, soil: 81, irrigation: 94, pestControl: 86 }, recommendations: ['Maintain proper irrigation schedule', 'Monitor for pest infestation', 'Ensure balanced fertilization', 'Prepare for harvesting based on growth stage'] },
];

export function getYieldPrediction(cropName: string): Promise<YieldPrediction> {
  const prediction = YIELD_ESTIMATES.find(
    (p) => p.cropName.toLowerCase() === cropName.toLowerCase()
  );
  if (prediction) return Promise.resolve(prediction);
  return Promise.reject(new Error(`No yield data for crop: ${cropName}`));
}

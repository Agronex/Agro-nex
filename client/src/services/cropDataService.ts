/**
 * cropDataService.ts
 * Handles real API calls for crop market prices.
 */
import { CropPrice } from '../types';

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

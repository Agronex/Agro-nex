import type { Alert } from '../types';
import { BACKEND_URL } from '../config/backend';
import { getUserLocation } from '../utils/location';

let cache: { uid: string; query: string; data: Alert[]; expires: number } | undefined;

export async function getAlerts(uid: string): Promise<Alert[]> {
  const location = await getUserLocation().catch(() => null);
  // Match the server's cache precision; avoid sending precise GPS in URLs.
  const query = location ? `?lat=${location.lat.toFixed(2)}&lon=${location.lon.toFixed(2)}` : '';
  if (cache?.uid === uid && cache.query === query && Date.now() < cache.expires) return cache.data;
  try {
    const response = await fetch(`${BACKEND_URL}/alerts${query}`, { signal: AbortSignal.timeout(35000) });
    if (!response.ok) throw new Error('Unavailable');
    const data: Alert[] = await response.json();
    if (!Array.isArray(data) || !data.every(a => typeof a?.title === 'string' && typeof a.message === 'string' &&
        typeof a.id === 'string' && typeof a.timestamp === 'string' && typeof a.read === 'boolean' &&
        ['info', 'warning', 'critical'].includes(a.severity) && ['weather', 'irrigation', 'pest', 'disease'].includes(a.type))) {
      throw new Error('Invalid alerts');
    }
    cache = { uid, query, data, expires: Date.now() + 300000 };
    return data;
  } catch {
    return [{
      id: 'unavailable', type: 'weather', severity: 'info', title: 'Alert Service Unavailable',
      message: 'Weather-based alerts could not be loaded.', timestamp: new Date().toISOString(), read: false,
    }];
  }
}

export function invalidateAlertCache(uid: string) {
  if (cache?.uid === uid) cache = undefined;
}

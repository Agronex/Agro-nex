/**
 * Activity Store — persists recent farm activity events to localStorage.
 * Used by disease detection scans, logbook entries, etc.
 * Dashboard reads from this to show real recent activity.
 */

export interface ActivityEvent {
  id: string;
  type: 'disease_scan' | 'logbook_add' | 'logbook_edit' | 'logbook_delete' | 'weather_check';
  title: string;
  detail: string;
  timestamp: string; // ISO string
  color: 'green' | 'blue' | 'yellow' | 'red' | 'purple';
}

function getStorageKey(uid?: string | null) {
  return `agronex_activity_${uid || 'guest'}`;
}
const MAX_EVENTS = 20;

export function getRecentActivity(uid?: string | null): ActivityEvent[] {
  try {
    const raw = localStorage.getItem(getStorageKey(uid));
    if (!raw) return [];
    const events = JSON.parse(raw);
    return Array.isArray(events) ? events.filter(event => typeof event?.title === 'string' && typeof event.detail === 'string') : [];
  } catch {
    return [];
  }
}

export function addActivity(event: Omit<ActivityEvent, 'id' | 'timestamp'>, uid?: string | null): void {
  try {
    const events = getRecentActivity(uid);
    const newEvent: ActivityEvent = {
      ...event,
      id: Date.now().toString(),
      timestamp: new Date().toISOString(),
    };
    const updated = [newEvent, ...events].slice(0, MAX_EVENTS);
    localStorage.setItem(getStorageKey(uid), JSON.stringify(updated));
  } catch {
    // ignore storage errors
  }
}

export function clearActivity(uid?: string | null): void {
  localStorage.removeItem(getStorageKey(uid));
}

/** Helper to get a time-ago string from ISO timestamp */
export function timeAgo(isoString: string): string {
  const diff = Date.now() - new Date(isoString).getTime();
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} minute${minutes > 1 ? 's' : ''} ago`;
  if (hours < 24) return `${hours} hour${hours > 1 ? 's' : ''} ago`;
  return `${days} day${days > 1 ? 's' : ''} ago`;
}

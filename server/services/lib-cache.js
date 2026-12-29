const inFlightRequests = new Map();

// Reserve the key before the first asynchronous cache or lock operation.
export function shareRequest(key, load) {
  if (!inFlightRequests.has(key)) {
    const promise = Promise.resolve().then(load).finally(() => inFlightRequests.delete(key));
    inFlightRequests.set(key, promise);
  }
  return inFlightRequests.get(key);
}

export function makeCacheKey(lat, lon) {
  return `${Number(lat).toFixed(2)}_${Number(lon).toFixed(2)}`;
}

export function parseCoordinates(lat, lon) {
  const valid = (value, max) =>
    (typeof value === "number" || (typeof value === "string" && /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value.trim()))) &&
    Math.abs(Number(value)) <= max;
  return valid(lat, 90) && valid(lon, 180) ? [Number(lat), Number(lon)] : null;
}

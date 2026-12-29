/* fetchWithRetry
   - timeout via AbortController
   - retry once with exponential backoff for transient failures
   - logs via logger
*/

import logger from "./lib-logger.js";

// Never write credentials (Tomorrow.io apikey, tokens, etc.) to logs.
function redactUrl(raw) {
  try {
    const parsed = new URL(raw);
    for (const key of parsed.searchParams.keys()) {
      if (/^(apikey|api[_-]?key|key|token|access[_-]?token|secret|password)$/i.test(key)) {
        parsed.searchParams.set(key, "REDACTED");
      }
    }
    return parsed.toString();
  } catch {
    return "[invalid-url]";
  }
}

// Error messages from node-fetch embed the full URL; scrub secrets before logging/throwing.
function redactText(text) {
  return String(text ?? "").replace(
    /((?:apikey|api[_-]?key|key|token|access[_-]?token|secret|password)=)[^&\s"']+/gi,
    "$1REDACTED",
  );
}

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Add random jitter (0–50% extra) to prevent thundering herd on retries */
function jitter(baseMs) {
  return baseMs + Math.floor(Math.random() * baseMs * 0.5);
}

export default async function fetchWithRetry(url, { timeout = 5000, retries = 1, fetchOptions = {} } = {}) {
  for (let attempt = 0; ; attempt++) {
    let wait = jitter(150 * 2 ** attempt);
    try {
      // The signal remains active while callers read the response body.
      const deadline = AbortSignal.timeout(timeout);
      const res = await fetch(url, {
        ...fetchOptions, redirect: "error",
        signal: fetchOptions.signal ? AbortSignal.any([deadline, fetchOptions.signal]) : deadline,
      });
      if (attempt >= retries || (res.status !== 429 && res.status < 500)) return res;
      const retryAfter = res.headers.get("retry-after");
      if (retryAfter) {
        const ms = Number.isFinite(Number(retryAfter)) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
        if (ms > 4000) return res;
        if (ms > 0) wait = ms;
      }
      await res.body?.cancel();
      logger.warn("Retrying upstream request", { status: res.status, attempt });
    } catch (err) {
      if (attempt >= retries || fetchOptions.signal?.aborted) throw new Error("Upstream request failed");
      logger.warn("Retrying upstream request", { error: err.name, attempt });
    }
    await delay(wait);
  }
}

export { redactUrl, redactText };

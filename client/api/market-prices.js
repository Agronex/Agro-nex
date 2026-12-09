// Vercel Function pinned to Mumbai (bom1) in vercel.json.
// data.gov.in only accepts connections from Indian IPs, so the Render
// (Oregon) proxy gets ECONNREFUSED. Running here also makes the call
// same-origin for the browser, so no CORS is involved.

const RESOURCE_ID = "9ef84268-d588-465a-a308-a864a43d0070";
const UPSTREAM_TIMEOUT_MS = 7000;

function noStore(res) {
  res.setHeader("Cache-Control", "no-store");
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const requested = new URL(req.url || "/", "http://localhost");
  if (requested.search) {
    // Keep the CDN cache key canonical so query-string spam cannot force
    // unlimited upstream fetches.
    res.setHeader("Location", "/api/market-prices");
    return res.status(308).end();
  }

  const apiKey = process.env.DATA_GOV_API_KEY;
  if (!apiKey) {
    noStore(res);
    return res
      .status(503)
      .json({ error: "Market data service is not configured" });
  }

  const upstream = new URL(`https://api.data.gov.in/resource/${RESOURCE_ID}`);
  upstream.searchParams.set("api-key", apiKey);
  upstream.searchParams.set("format", "json");
  upstream.searchParams.set("limit", "50");
  upstream.searchParams.set("filters[state]", "Tamil Nadu");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const response = await fetch(upstream, { signal: controller.signal });
    clearTimeout(timer);

    if (!response.ok) {
      console.warn(`[market-prices] upstream status ${response.status}`);
      noStore(res);
      return res
        .status(502)
        .json({ error: "Market data is temporarily unavailable" });
    }

    const payload = await response.json();
    if (!payload || !Array.isArray(payload.records)) {
      noStore(res);
      return res.status(502).json({ error: "Market data response was invalid" });
    }

    // Vercel CDN caches successful responses for 6h and serves stale data
    // while revalidating, so data.gov.in is hit rarely.
    res.setHeader(
      "Cache-Control",
      "public, s-maxage=21600, stale-while-revalidate=86400",
    );
    return res.status(200).json(payload);
  } catch {
    clearTimeout(timer);
    console.warn("[market-prices] upstream request failed");
    noStore(res);
    return res
      .status(502)
      .json({ error: "Market data is temporarily unavailable" });
  }
}

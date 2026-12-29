import express from "express";
import logger from "../services/lib-logger.js";
import weatherService from "../services/weatherService.js";
import { parseCoordinates } from "../services/lib-cache.js";

const router = express.Router();

// POST / (body: { lat, lon })
router.post("/", async (req, res) => {
  try {
    const { lat, lon } = req.body || {};

    if (lat == null || lon == null) {
      return res.status(400).json({ error: "Missing lat/lon" });
    }
    const coordinates = parseCoordinates(lat, lon);
    if (!coordinates) {
      return res.status(400).json({ error: "Invalid latitude or longitude" });
    }

    // include UV only if TOMORROW_KEY is configured; service decides actual call
    const includeUV = Boolean(process.env.TOMORROW_KEY);

    const result = await weatherService.getWeatherSummary(...coordinates, { includeUV });

    return res.json(result);
  } catch {
    logger.warn("Weather unavailable");
    // Preserve previous API shape: return safe defaults rather than stack traces
    return res.status(500).json({
      temperature: 0,
      humidity: 0,
      rainfall: 0,
      windSpeed: 0,
      uvIndex: 0,
      condition: "Unknown",
      forecast: [],
      error: "Weather temporarily unavailable",
    });
  }
});

export default router;

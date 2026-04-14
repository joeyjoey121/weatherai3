import express from "express";
import fetch from "node-fetch";
import cron from "node-cron";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// ─── ENV VARS ───────────────────────────────────────────────────────────────
// ANTHROPIC_API_KEY  — your Claude API key
// WEATHER_API_KEY    — OpenWeatherMap free-tier key
// RENDER_URL         — your Render.com service URL (for keep-alive ping)
// DEFAULT_CITY       — default city for auto-reports (e.g. "New York")

const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;
const WEATHER_KEY = process.env.WEATHER_API_KEY;
const RENDER_URL = process.env.RENDER_URL || "";
const DEFAULT_CITY = process.env.DEFAULT_CITY || "New York";

// ─── WEATHER HELPER ─────────────────────────────────────────────────────────
async function fetchWeather(city) {
  if (!WEATHER_KEY) return null;
  const url = `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(city)}&appid=${WEATHER_KEY}&units=imperial`;
  const res = await fetch(url);
  if (!res.ok) return null;
  return res.json();
}

async function fetchForecast(city) {
  if (!WEATHER_KEY) return null;
  const url = `https://api.openweathermap.org/data/2.5/forecast?q=${encodeURIComponent(city)}&appid=${WEATHER_KEY}&units=imperial&cnt=8`;
  const res = await fetch(url);
  if (!res.ok) return null;
  return res.json();
}

function buildWeatherContext(current, forecast) {
  if (!current) return "";
  const f = forecast?.list || [];
  const forecastText = f
    .map((item) => {
      const time = new Date(item.dt * 1000).toLocaleString("en-US", {
        weekday: "short", hour: "numeric", hour12: true,
      });
      return `${time}: ${Math.round(item.main.temp)}°F, ${item.weather[0].description}`;
    })
    .join("\n");

  return `
CURRENT CONDITIONS for ${current.name}, ${current.sys.country}:
- Temperature: ${Math.round(current.main.temp)}°F (feels like ${Math.round(current.main.feels_like)}°F)
- Conditions: ${current.weather[0].description}
- Humidity: ${current.main.humidity}%
- Wind: ${Math.round(current.wind.speed)} mph
- Visibility: ${((current.visibility || 10000) / 1609).toFixed(1)} miles

UPCOMING FORECAST:
${forecastText || "No forecast data available."}
`.trim();
}

// ─── CHAT ENDPOINT ───────────────────────────────────────────────────────────
app.post("/api/chat", async (req, res) => {
  const { messages, city } = req.body;
  if (!messages || !ANTHROPIC_KEY) {
    return res.status(400).json({ error: "Missing messages or API key" });
  }

  const targetCity = city || DEFAULT_CITY;
  let weatherContext = "";
  try {
    const [current, forecast] = await Promise.all([
      fetchWeather(targetCity),
      fetchForecast(targetCity),
    ]);
    weatherContext = buildWeatherContext(current, forecast);
  } catch (e) {
    console.warn("Weather fetch failed:", e.message);
  }

  const systemPrompt = `You are WC Hub Weather AI — a sharp, knowledgeable weather assistant built for Weather Co Development. You provide accurate, conversational weather insights with meteorological depth.

${weatherContext ? `You have access to real-time weather data:\n\n${weatherContext}\n\nUse this data to inform your responses accurately.` : "Weather data is currently unavailable. Answer based on your general meteorological knowledge."}

Keep responses concise but informative. Use weather terminology naturally. If asked about locations you don't have data for, say so and offer general guidance.`;

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": ANTHROPIC_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        max_tokens: 1024,
        system: systemPrompt,
        messages,
      }),
    });

    const data = await response.json();
    if (!response.ok) return res.status(500).json({ error: data.error?.message || "API error" });

    const text = data.content?.find((b) => b.type === "text")?.text || "";
    res.json({ reply: text });
  } catch (err) {
    console.error("Chat error:", err);
    res.status(500).json({ error: "Chat failed" });
  }
});

// ─── WEATHER REPORT ENDPOINT ─────────────────────────────────────────────────
app.get("/api/report", async (req, res) => {
  const city = req.query.city || DEFAULT_CITY;
  try {
    const [current, forecast] = await Promise.all([
      fetchWeather(city),
      fetchForecast(city),
    ]);
    if (!current) return res.status(503).json({ error: "Weather data unavailable" });

    const weatherContext = buildWeatherContext(current, forecast);

    const aiRes = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": ANTHROPIC_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        max_tokens: 512,
        messages: [
          {
            role: "user",
            content: `Generate a concise, professional weather briefing for WC Hub based on this data:\n\n${weatherContext}\n\nFormat: 2-3 short paragraphs. Lead with current conditions, end with a practical tip.`,
          },
        ],
      }),
    });

    const aiData = await aiRes.json();
    const summary = aiData.content?.find((b) => b.type === "text")?.text || "No summary available.";

    res.json({
      city: current.name,
      country: current.sys.country,
      temp: Math.round(current.main.temp),
      feels_like: Math.round(current.main.feels_like),
      condition: current.weather[0].description,
      humidity: current.main.humidity,
      wind: Math.round(current.wind.speed),
      icon: current.weather[0].icon,
      summary,
      generated_at: new Date().toISOString(),
    });
  } catch (err) {
    console.error("Report error:", err);
    res.status(500).json({ error: "Report generation failed" });
  }
});

// ─── HEALTH / PING ────────────────────────────────────────────────────────────
app.get("/ping", (req, res) => res.json({ status: "alive", ts: new Date().toISOString() }));
app.get("/", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

// ─── KEEP-ALIVE CRON (every 14 min — Render sleeps after 15) ─────────────────
if (RENDER_URL) {
  cron.schedule("*/14 * * * *", async () => {
    try {
      const res = await fetch(`${RENDER_URL}/ping`);
      const data = await res.json();
      console.log(`[keep-alive] ping → ${data.status} @ ${data.ts}`);
    } catch (err) {
      console.warn("[keep-alive] ping failed:", err.message);
    }
  });
  console.log(`[keep-alive] Cron started → pinging ${RENDER_URL} every 14 min`);
}

app.listen(PORT, () => console.log(`WC Hub Weather AI running on port ${PORT}`));

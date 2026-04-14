# 🌦 WC Hub Weather AI

AI-powered weather assistant for Weather Co Development's WC Hub. Features a real-time chat interface backed by Claude + OpenWeatherMap, plus a one-click weather report generator. A built-in cron job pings your Render.com service every 14 minutes to prevent cold starts.

---

## Stack

- **Backend** — Node.js + Express
- **AI** — Claude (`claude-sonnet-4-20250514`) via Anthropic API
- **Weather data** — OpenWeatherMap free tier
- **Keep-alive** — `node-cron` (every 14 min → `/ping`)
- **Hosting** — Render.com

---

## Local Setup

```bash
git clone https://github.com/YOUR_USERNAME/wc-hub-weather-ai.git
cd wc-hub-weather-ai
npm install
cp .env.example .env   # then fill in your keys
npm run dev
```

Open `http://localhost:3000`

---

## Environment Variables

| Variable | Description |
|---|---|
| `ANTHROPIC_API_KEY` | Your Claude API key |
| `WEATHER_API_KEY` | OpenWeatherMap free-tier key |
| `RENDER_URL` | Your Render service URL (for keep-alive) |
| `DEFAULT_CITY` | Default city for reports (e.g. `New York`) |
| `PORT` | Auto-set by Render — leave blank locally |

---

## Deploy to Render.com

1. Push this repo to GitHub
2. Go to [render.com](https://render.com) → **New Web Service**
3. Connect your GitHub repo
4. Set:
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Environment**: Node
5. Add all env vars in the **Environment** tab
6. Set `RENDER_URL` to your service's `.onrender.com` URL after first deploy
7. Redeploy — keep-alive cron will start automatically

---

## API Endpoints

| Endpoint | Method | Description |
|---|---|---|
| `/` | GET | Chat UI |
| `/api/chat` | POST | AI chat with live weather context |
| `/api/report?city=NAME` | GET | Full AI weather briefing |
| `/ping` | GET | Health check (used by keep-alive cron) |

---

## Keep-Alive Cron

Render.com free tier services sleep after 15 minutes of inactivity. This app runs an internal `node-cron` job that pings `RENDER_URL/ping` every 14 minutes, keeping the server awake — no external cron service needed.

---

*Built for Weather Co Development — WC Hub*

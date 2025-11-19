# Puppeteer Capture Service

Chromium automation that auto-joins a live Kahoot via PIN, watches the player viewport for every question, and exposes the latest prompt/options through `GET /capture`. Drop it into the MCP-free workflow as the “Puppeteer Capture” node so the Answer agent always receives the exact on-screen text before picking an option.

## Features

- Launches a persistent Chromium profile so Kahoot cookies/dialogs stay acknowledged between runs
- Auto-enters the PIN + nickname (from CLI flags or `.env`) for each live session
- Polls the DOM for question text, timer, and visible answer cards
- Returns a normalized payload (`question`, `options[]`, metadata) consumable by n8n

## Quick Start

1. **Install dependencies**

```bash
cd puppeteer-capture-service
npm install
```

2. **Configure environment (optional but convenient)**

```
KAHOOT_URL=https://kahoot.it
KAHOOT_PIN=123456
PUPPETEER_NICKNAME=screen-bot
CAPTURE_SERVICE_PORT=4173
PUPPETEER_USER_DATA_DIR=./.chrome-profile
PUPPETEER_HEADLESS=false
CAPTURE_POLL_INTERVAL_MS=800
CAPTURE_NAVIGATION_TIMEOUT_MS=45000
```

3. **Run the service**

```bash
npm start -- --pin "$KAHOOT_PIN" --nickname "$PUPPETEER_NICKNAME" --headless=false
```

Chromium opens, navigates to `https://kahoot.it`, enters the PIN, submits the nickname, and stays synced with the quiz. Keep the window visible (headless=false) if you want to monitor or solve any join prompts manually.

4. **Call it from n8n**

Configure an HTTP Request node to `GET http://host.docker.internal:4173/capture`. Typical response:

```json
{
  "status": "ok",
  "capturedAt": "2025-11-16T19:22:12.110Z",
  "data": {
    "question": "What planet is known as the Red Planet?",
    "questionIndex": 3,
    "totalQuestions": 10,
    "timer": "12",
    "options": [
      { "index": 0, "text": "Mars", "color": "red" },
      { "index": 1, "text": "Earth", "color": "blue" }
    ]
  }
}
```

Feed this into the Answer Search Agent before the Build Response node to mirror the MCP-less workflow (`Webhook ➝ Puppeteer Capture ➝ Answer ➝ Build Response`).

## Troubleshooting

- **HTTP 202 / “collecting”** – The host might still be in the lobby or between questions. Capture turns to `status=ok` once answer cards render.
- **Nickname rejected** – Kahoot enforces unique nicknames. Update `PUPPETEER_NICKNAME` (or pass `--nickname`) and restart.
- **PIN expired** – Provide the latest PIN via `--pin` or `KAHOOT_PIN` and relaunch.
- **Nothing happens after join** – Make sure the host has started the quiz; the DOM contains no question text until round one begins.

## License

MIT

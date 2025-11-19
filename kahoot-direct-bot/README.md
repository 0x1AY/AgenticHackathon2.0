# Kahoot Direct Bot

A lightweight Node.js helper that joins a live Kahoot game directly over the realtime websocket, forwards questions to n8n, and submits the returned answer. This removes the need for browser automation, monitor agents, or MCP clickers.

## Prerequisites

- Node.js 18+
- An n8n webhook that accepts a POST payload describing the current Kahoot question and responds with JSON containing either `answerIndex` (0-based) or `answerText`
- Game PIN, nickname, and webhook URL

## Install

```bash
cd kahoot-direct-bot
npm install
```

## Configure

Create a `.env` file (see `.env.example`) or pass CLI flags:

```
KAHOOT_PIN=123456
KAHOOT_NICKNAME=auto-wiz
KAHOOT_WEBHOOK_URL=https://your-n8n-host/webhook/kahoot-bot
KAHOOT_WEBHOOK_TIMEOUT=6000
KAHOOT_DRY_RUN=false
```

## Run

```bash
npm start -- --pin 123456 --nickname auto-wiz --webhook https://your-n8n-host/webhook/kahoot-bot
```

Flags:

| Flag         | Env Equivalent           | Description                               |
| ------------ | ------------------------ | ----------------------------------------- |
| `--pin`      | `KAHOOT_PIN`             | Kahoot game PIN                           |
| `--nickname` | `KAHOOT_NICKNAME`        | Nickname used when joining                |
| `--webhook`  | `KAHOOT_WEBHOOK_URL`     | n8n webhook that returns the answer       |
| `--timeout`  | `KAHOOT_WEBHOOK_TIMEOUT` | Milliseconds to wait for webhook response |
| `--dryRun`   | `KAHOOT_DRY_RUN`         | Log answers without submitting to Kahoot  |

When a question starts, the bot POSTs:

```json
{
  "question": "Which planet is known as the Red Planet?",
  "questionIndex": 3,
  "totalQuestions": 10,
  "type": "quiz",
  "timeRemaining": 19000,
  "choices": [
    { "index": 0, "text": "Earth" },
    { "index": 1, "text": "Mars" },
    { "index": 2, "text": "Jupiter" },
    { "index": 3, "text": "Venus" }
  ]
}
```

Your n8n workflow should respond with:

```json
{
  "answerIndex": 1,
  "answerText": "Mars"
}
```

If only `answerText` is provided, the bot will try to match it against the choice list.

## Workflow pairing

Import `kahoot-direct-workflow.json` into n8n. It exposes a webhook (`/kahoot-direct`) that:

1. Receives the question payload
2. Runs the Answer Search Agent (LLM + Tavily)
3. Returns `answerText` and `answerIndex`

Point `--webhook` (or `KAHOOT_WEBHOOK_URL`) to that endpoint, deploy both, and start dominating Kahoot without browser automation.

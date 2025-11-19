# Kahoot Answer Bot – Websocket-Only Setup

**Simpler, more reliable**: joins via websocket (no browser automation), enriches questions from Kahoot API, and posts to n8n for AI-powered answers.

---

## Architecture

```
kahoot-direct-bot (Node.js)
  ↓ websocket connect
Kahoot Live Game
  ↓ QuestionStart event
n8n Webhook
  ↓ Answer Search Agent (OpenRouter + Tavily)
  ↓ Build Response (match answer index)
kahoot-direct-bot
  ↓ submit answer
Kahoot Live Game
```

**No Puppeteer**, no selectors, no Chrome tabs—just pure websocket magic.

---

## Quick Start

### 1. Install dependencies

```bash
cd kahoot-direct-bot
npm install
```

### 2. Configure environment

Create `kahoot-direct-bot/.env`:

```env
KAHOOT_PIN=1234567
KAHOOT_NICKNAME=n8n-bot
KAHOOT_WEBHOOK_URL=http://localhost:5678/webhook/kahoot-answer
KAHOOT_WEBHOOK_TIMEOUT=6000
KAHOOT_DRY_RUN=false
```

### 3. Import n8n workflow

1. Open n8n (http://localhost:5678)
2. Create new workflow
3. Click **Import from File** → select `kahoot-websocket-workflow.json`
4. Configure credentials:
   - **OpenRouter API** (for GPT-4o)
   - **Tavily API** (for web search)
5. Activate the workflow
6. Copy the webhook URL and update `.env`

### 4. Run the bot

```bash
cd kahoot-direct-bot
npm start
```

Or with CLI args:

```bash
npm start -- --pin 7880977 --nickname Rocky --webhook http://localhost:5678/webhook/kahoot-answer
```

---

## How It Works

### Question Enrichment

The bot fetches the **full quiz definition** from `https://kahoot.it/rest/kahoots/{quizId}` so questions include complete text (not truncated websocket previews).

### Answer Flow

1. **QuestionStart** event → bot builds payload with enriched question + choices
2. POST to n8n webhook
3. n8n AI Agent searches web + returns best answer
4. Bot matches answer text to choice index
5. `question.answer(index)` submits to Kahoot

### Dry Run Mode

Set `KAHOOT_DRY_RUN=true` to log answers without submitting (useful for testing).

---

## Troubleshooting

**Bot disconnects immediately**  
→ PIN might be invalid or game hasn't started. Check console for Kahoot errors.

**Webhook times out**  
→ Increase `KAHOOT_WEBHOOK_TIMEOUT` or check n8n is running and reachable.

**Questions show "null"**  
→ Quiz definition fetch failed. Bot will still send websocket question text (may be truncated).

**Answer index mismatch**  
→ Check the "Build Response" node logic in n8n; ensure fuzzy matching is enabled.

---

## Files

- `kahoot-direct-bot/src/bot.js` – Main websocket client
- `kahoot-websocket-workflow.json` – n8n workflow (webhook → AI → response)
- `.env.example` – Sample configuration

---

## Optional: Puppeteer Capture Service

If you still want visual verification (screenshots, iframe scraping), the `puppeteer-capture-service` can run alongside the websocket bot. The new `kahoot-websocket-workflow.json` doesn't require it—questions come directly from the API.

To use Puppeteer capture anyway:

1. Import `kahoot-puppeteer-workflow.json` instead
2. Start `puppeteer-capture-service` on port 4173
3. Workflow will merge both data sources

---

## License

MIT

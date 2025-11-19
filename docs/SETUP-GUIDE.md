# Kahoot Answer Bot – Complete Guide

**Simple websocket-based bot** that joins Kahoot games, enriches questions from the Kahoot API, and uses AI to answer correctly.

## Why This Works

The `kahoot.js-latest` library gives us:

- ✅ Answer choices (from websocket)
- ✅ **Question text** (from `https://kahoot.it/rest/kahoots/{quizId}` API)
- ✅ No browser automation needed
- ✅ No selector maintenance

The bot automatically fetches the quiz definition when the game starts and enriches every question payload before sending to n8n.

---

## Quick Setup

### 1. Install the bot

```bash
cd kahoot-direct-bot
npm install
```

### 2. Configure the bot

Edit `kahoot-direct-bot/.env`:

```env
KAHOOT_PIN=1234567
KAHOOT_NICKNAME=Rocky
KAHOOT_WEBHOOK_URL=http://localhost:5678/webhook/kahoot-direct
KAHOOT_WEBHOOK_TIMEOUT=6000
KAHOOT_DRY_RUN=false
```

### 3. Import the n8n workflow

1. Open n8n at http://localhost:5678
2. Click **Import from File**
3. Select `kahoot-websocket-workflow.json`
4. Activate the workflow

### 4. Run the bot

```bash
cd kahoot-direct-bot
npm start
```

Or override settings:

```bash
npm start -- --pin 1234567 --nickname Rocky --webhook http://localhost:5678/webhook/kahoot-direct
```

---

## How It Works

```
1. Bot joins game via websocket (no browser!)
   └─> kahoot.js-latest connects to Kahoot servers

2. On QuizStart event:
   └─> Bot fetches full quiz from https://kahoot.it/rest/kahoots/{quizId}
   └─> Caches all question texts

3. On QuestionStart event:
   └─> Bot enriches payload with question text
   └─> POST to n8n webhook with:
       {
         "question": "What is the capital of France?",
         "questionIndex": 0,
         "totalQuestions": 10,
         "type": "quiz",
         "timeRemaining": 20000,
         "choices": [
           { "index": 0, "text": "London", "correct": null },
           { "index": 1, "text": "Paris", "correct": null },
           { "index": 2, "text": "Berlin", "correct": null },
           { "index": 3, "text": "Madrid", "correct": null }
         ]
       }

4. n8n workflow:
   └─> OpenRouter GPT-4 + Tavily search finds answer
   └─> Returns { "answerText": "Paris", "answerIndex": 1 }

5. Bot submits answer and logs result
```

---

## What You'll See

### Terminal Output

```
[kahoot-direct-bot] joining 1234567 as Rocky
[kahoot-direct-bot] Joined game 1234567
[kahoot-direct-bot] Quiz started: Geography Quiz
[kahoot-direct-bot] Cached quiz definition for Geography Quiz (10 questions)
[kahoot-direct-bot] Q1: What is the capital of France?
[kahoot-direct-bot] Webhook response { answerText: 'Paris', answerIndex: 1 }
[kahoot-direct-bot] Submitted answer index 1
```

### n8n Execution Log

```json
{
  "question": "What is the capital of France?",
  "choices": [
    { "index": 0, "text": "London" },
    { "index": 1, "text": "Paris" },
    { "index": 2, "text": "Berlin" },
    { "index": 3, "text": "Madrid" }
  ]
}
```

---

## Troubleshooting

### "Unable to fetch quiz definition"

Some Kahoot hosts make their quizzes private. The bot will still work but question text may be missing. The AI will try to answer based on choices alone.

### Webhook timeout

If the n8n workflow takes too long:

- Increase `KAHOOT_WEBHOOK_TIMEOUT` in `.env`
- Use a faster model (e.g., `gpt-4o-mini`)
- Disable Tavily search if questions are simple

### Wrong answers

- Check n8n logs to see what the AI returned
- The matching logic is fuzzy—if the AI says "Paris, France" it will still match "Paris"
- Try adjusting the prompt in the Answer Search Agent node

---

## No Puppeteer Needed!

The original exploration of Puppeteer was unnecessary. The websocket bot already:

- Joins the game cleanly (no Chrome tabs)
- Gets question text from the Kahoot API
- Handles all the timing automatically

Just run `npm start` and let it answer questions!

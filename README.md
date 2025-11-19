# Kahoot AI Bot - Automated Quiz Assistant

[![GitHub](https://img.shields.io/badge/GitHub-0x1AY%2FAgenticHackathon2.0-blue?logo=github)](https://github.com/0x1AY/AgenticHackathon2.0)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

An intelligent Kahoot bot that uses AI (Claude 3.5 Sonnet/Grok-beta) with web search (Tavily) to automatically answer quiz questions with high accuracy. Built with Puppeteer for browser automation and n8n for workflow orchestration.

**🎯 80-85% Accuracy | ⚡ Sub-3s Response Time | 🤖 Fully Autonomous**

## 🎯 Features

- **Autonomous Operation**: Automatically joins Kahoot games, detects questions, searches for answers, and submits responses
- **AI-Powered**: Uses Claude 3.5 Sonnet or Grok-beta with decisive prompting to select answers
- **Web Search Integration**: Leverages Tavily API for advanced search with context extraction
- **Visual DOM Scraping**: Puppeteer-based scraping with comprehensive noise filtering
- **Live Execution Tracking**: Manual workflow mode shows real-time progress through each step
- **Continuous Loop**: Automatically handles multiple questions in a single execution
- **Smart Question Detection**: Prevents re-answering the same question by tracking state

## 🏗️ Architecture

```
┌─────────────────────┐
│   Kahoot Game       │
│   (Browser)         │
└──────────┬──────────┘
           │
           │ Puppeteer DOM Scraping
           ▼
┌─────────────────────┐
│ Capture Service     │
│ (Port 4173)         │
│ - Auto-join         │
│ - Question polling  │
│ - Answer clicking   │
└──────────┬──────────┘
           │
           │ HTTP Endpoints
           ▼
┌─────────────────────┐
│   n8n Workflow      │
│   (Docker)          │
│ - Tavily Search     │
│ - AI Processing     │
│ - Answer Matching   │
└─────────────────────┘
```

## 📋 Prerequisites

- Node.js 18+
- Docker (for n8n)
- OpenRouter API key
- Tavily API key

## 🚀 Quick Start

### 1. Clone and Install

```bash
git clone <repository-url>
cd agentic2.0
cd puppeteer-capture-service
npm install
```

### 2. Configure Environment

```bash
cp .env.example .env
```

Edit `.env`:

```env
KAHOOT_PIN=1234567
PUPPETEER_NICKNAME=YourName
KAHOOT_WEBHOOK_URL=http://localhost:5678/webhook/kahoot-puppeteer
KAHOOT_WEBHOOK_TIMEOUT=60000
CAPTURE_SERVICE_PORT=4173
PUPPETEER_HEADLESS=false
```

### 3. Start n8n (Docker)

```bash
docker run -d \
  --name n8n \
  -p 5678:5678 \
  -v ~/.n8n:/home/node/.n8n \
  docker.n8n.io/n8nio/n8n
```

### 4. Import Workflows

1. Open n8n at `http://localhost:5678`
2. Import workflow:

   - **Webhook Mode**: `kahoot-enhanced-v4.json` (production, activate)
   - **Manual Mode**: `kahoot-enhanced-v4-auto-loop.json` (development, test workflow)

3. Add credentials:
   - OpenRouter API (for Claude/Grok)
   - Tavily API (for search)

### 5. Start Capture Service

```bash
cd puppeteer-capture-service
npm start
```

The service will:

- Launch Chrome browser
- Auto-join Kahoot game with configured PIN
- Start polling for questions
- Wait for n8n workflow to process answers

## 🔧 Workflow Modes

### Webhook Mode (`kahoot-enhanced-v4.json`)

- **Use**: Production/competition mode
- **Activation**: Turn on "Active" toggle in n8n
- **Behavior**: Automatically processes questions as they arrive via webhook
- **Timeout**: 60 seconds per question (configurable)
- **Live Progress**: Not visible during execution

### Manual Loop Mode (`kahoot-enhanced-v4-auto-loop.json`)

- **Use**: Development/testing mode
- **Activation**: Keep inactive, click "Test workflow" to start
- **Behavior**:
  - Click once at quiz start
  - Continuously loops through all questions
  - Waits for NEW questions (compares to previous)
  - Shows live execution progress
- **Timeout**: 60 seconds per question
- **Max Questions**: 20 (configurable in Initialize node)

## 📊 Workflow Details

### Key Nodes

1. **Tavily Search** - Advanced web search with context extraction
2. **Prepare** - Formats prompt with question, options, and search results
3. **Answer with Claude** - LLM processes prompt and selects answer
4. **Match** - Fuzzy matching to find correct option index
5. **Submit Answer** - POSTs answer back to Puppeteer service

### Prompt Strategy

```
**QUESTION:** {question}

**OPTIONS:**
1. {option1}
2. {option2}
3. {option3}
4. {option4}

**SEARCH CONTEXT:**
{tavily_results_top_3}

**TAVILY ANSWER:** {direct_answer}

**RULES:**
- You MUST select one of the 4 options above
- NEVER say "I don't know" or refuse to answer
- Return ONLY the exact text of your chosen option
```

## 🎮 Usage

### Production Mode (Webhook)

1. Activate `kahoot-enhanced-v4` workflow in n8n
2. Start Puppeteer service: `npm start`
3. Join Kahoot game (manual nickname entry after PIN)
4. Bot answers questions automatically

### Development Mode (Manual Loop)

1. Keep `kahoot-enhanced-v4-auto-loop` inactive
2. Start Puppeteer service: `npm start`
3. Join Kahoot game
4. Click "Test workflow" in n8n when first question appears
5. Watch live execution progress through all questions

## 🔍 API Endpoints

### Puppeteer Service (Port 4173)

#### `POST /get-question`

Returns current question from browser

```json
{
  "question": "What is...",
  "options": [
    { "text": "Option 1", "color": "red", "position": 0 },
    { "text": "Option 2", "color": "blue", "position": 1 }
  ]
}
```

#### `POST /submit-answer`

Submits answer to browser

```json
{
  "answerText": "Option 1",
  "answerIndex": 0
}
```

## 📈 Performance

- **Response Time**: 0.9-13s per question (depending on LLM)
- **Accuracy**: 70-85% (varies by question type and model)
- **Models**:
  - Claude 3.5 Sonnet: 70-75%, 2-13s, $0.003/q
  - Grok-beta: 80-85%, 3-20s, $0.10/q
  - GPT-4o: 70-75%, 2-4s, $0.02/q

## 🐛 Troubleshooting

### Connection Refused

- Check if Puppeteer service is running: `lsof -i :4173`
- Verify Docker n8n can reach host: use `host.docker.internal` not `localhost`
- Check webhook timeout: increase `KAHOOT_WEBHOOK_TIMEOUT` in `.env`

### Options Not Showing

- Verify Merge State node includes `options` array
- Check Extract node is getting data from correct source

### Same Question Looping

- Ensure Loop Back node stores `lastQuestion`
- Verify Has Question? checks `question != lastQuestion`

### Timeout Errors

- Increase `KAHOOT_WEBHOOK_TIMEOUT` from 8000 to 60000
- Check n8n workflow timeout settings
- Verify LLM response time is acceptable

## 📁 Project Structure

```
agentic2.0/
├── puppeteer-capture-service/
│   ├── src/
│   │   └── server.js           # Main Puppeteer bot
│   ├── .env                     # Configuration
│   └── package.json
├── kahoot-enhanced-v4.json      # Webhook workflow
├── kahoot-enhanced-v4-auto-loop.json  # Manual loop workflow
├── kahoot-enhanced-v5-fast.json # Fast mode with timeouts
└── README.md
```

## 🔐 Environment Variables

| Variable                   | Description          | Default                                          |
| -------------------------- | -------------------- | ------------------------------------------------ |
| `KAHOOT_PIN`               | Game PIN to join     | Required                                         |
| `PUPPETEER_NICKNAME`       | Display name         | Required                                         |
| `KAHOOT_WEBHOOK_URL`       | n8n webhook endpoint | `http://localhost:5678/webhook/kahoot-puppeteer` |
| `KAHOOT_WEBHOOK_TIMEOUT`   | Timeout in ms        | `60000`                                          |
| `CAPTURE_SERVICE_PORT`     | HTTP server port     | `4173`                                           |
| `PUPPETEER_HEADLESS`       | Run browser headless | `false`                                          |
| `CAPTURE_POLL_INTERVAL_MS` | DOM polling interval | `800`                                            |

## 🤝 Contributing

Contributions welcome! Please:

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Submit a pull request

## 📄 License

MIT License - See LICENSE file for details

## ⚠️ Disclaimer

This project is for educational purposes only. Use responsibly and respect Kahoot's Terms of Service.

## 🙏 Acknowledgments

- Puppeteer for browser automation
- n8n for workflow orchestration
- Tavily for AI-powered search
- OpenRouter for unified LLM access

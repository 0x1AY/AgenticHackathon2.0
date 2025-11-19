import express from "express";
import puppeteer from "puppeteer";
import dotenv from "dotenv";
import yargs from "yargs/yargs";
import { hideBin } from "yargs/helpers";
import crypto from "node:crypto";
import fetch from "node-fetch";

dotenv.config();

const argv = yargs(hideBin(process.argv))
  .option("kahootUrl", {
    alias: "u",
    type: "string",
    describe: "Kahoot player URL used to join the live game",
    default: process.env.KAHOOT_URL || "https://kahoot.it",
  })
  .option("pin", {
    alias: "n",
    type: "number",
    describe: "Live Kahoot PIN to join automatically",
    default: Number(process.env.KAHOOT_PIN) || undefined,
  })
  .option("nickname", {
    alias: "k",
    type: "string",
    describe: "Nickname used when joining the game",
    default: process.env.PUPPETEER_NICKNAME,
  })
  .option("port", {
    alias: "p",
    type: "number",
    default: Number(process.env.CAPTURE_SERVICE_PORT) || 4173,
    describe: "HTTP port for the capture service",
  })
  .option("userDataDir", {
    type: "string",
    default: process.env.PUPPETEER_USER_DATA_DIR || "./.chrome-profile",
    describe: "Persistent Chromium profile to keep Teams login cookies",
  })
  .option("headless", {
    type: "boolean",
    default: process.env.PUPPETEER_HEADLESS === "true",
    describe: "Run Chromium in headless mode (not recommended for Teams)",
  })
  .option("pollInterval", {
    type: "number",
    default: Number(process.env.CAPTURE_POLL_INTERVAL_MS) || 800,
    describe: "Milliseconds between DOM capture polls",
  })
  .option("timeout", {
    type: "number",
    default: Number(process.env.CAPTURE_NAVIGATION_TIMEOUT_MS) || 45000,
    describe: "Navigation timeout for Teams loading",
  })
  .option("webhook", {
    alias: "w",
    type: "string",
    describe: "n8n webhook URL that returns the answer",
    default: process.env.KAHOOT_WEBHOOK_URL,
  })
  .option("webhookTimeout", {
    type: "number",
    default: Number(process.env.KAHOOT_WEBHOOK_TIMEOUT) || 60000,
    describe: "Webhook request timeout in milliseconds",
  })
  .help()
  .parse();

if (!argv.pin) {
  throw new Error("Kahoot PIN is required (pass --pin or set KAHOOT_PIN)");
}

if (!argv.webhook) {
  throw new Error(
    "Webhook URL is required (pass --webhook or set KAHOOT_WEBHOOK_URL)"
  );
}

const SELECTORS = {
  question: [
    // Prioritize exact Kahoot question selectors
    '[data-functional-selector="block-title"]',
    'span[data-functional-selector="block-title"]',
    '[data-functional-selector="question-text"]',
    '[data-functional-selector="question-title"]',
    'span[role="heading"][data-functional-selector="block-title"]',
    // Legacy fallbacks
    ".question-text",
    ".QuestionDisplay__questionText",
    ".questionTitleContainer h1",
    'h1[data-qa="question-text"]',
    ".tKAHOOT__questionText",
    ".question-card h1",
  ],
  answers: [
    // Prioritize exact Kahoot answer selectors
    '[data-functional-selector^="answer-"]',
    'button[data-functional-selector^="answer-"]',
    'div[data-functional-selector^="answer-"]',
    '[data-functional-selector="choice-card"]',
    '[data-functional-selector="question-choice"]',
    // Legacy fallbacks
    ".answer-button",
    ".answer-button__text",
    ".answer-option",
    ".option-card",
    'button[data-functional-selector="answer-text"]',
    ".pollOption",
    'button[role="button"]',
  ],
  timer: [
    '[data-functional-selector="timer"]',
    ".question-timer",
    ".Timer__text",
    '[class*="timer"]',
    '[class*="Timer"]',
  ],
  questionIndex: [
    '[data-functional-selector="question-progress"]',
    ".question-progress",
    ".QuestionProgress__label",
    '[class*="progress"]',
  ],
};

const JOIN_SELECTORS = {
  pinInput: [
    'input[name="gameId"]',
    'input[data-functional-selector="game-pin-input"]',
    'input[data-functional-selector="enter-pin-input"]',
    'input[data-testid="game-pin-input"]',
    "#gameId",
  ],
  pinSubmit: [
    'button[data-functional-selector="join-button"]',
    'button[data-functional-selector="enter-pin-submit"]',
    'button[type="submit"]',
    'button[data-testid="game-pin-submit"]',
  ],
  nicknameInput: [
    'input[name="nickname"]',
    'input[data-functional-selector="nickname"]',
    'input[data-functional-selector="player-name-input"]',
    'input[data-testid="nickname-input"]',
    'input[data-functional-selector="nickname-input"]',
    'input[data-functional-selector="friendly-name-input"]',
    'input[name="playerNickname"]',
    "#nickname",
  ],
  nicknameSubmit: [
    'button[data-functional-selector="player-submit"]',
    'button[data-functional-selector="nickname-button"]',
    'button[type="submit"]',
    'button[data-testid="nickname-submit"]',
    'button[data-functional-selector="friendly-name-accept"]',
  ],
  readyMarkers: [
    '[data-functional-selector="question-text"]',
    '[data-functional-selector="answer-card"]',
    ".question-text",
    ".answer-button",
  ],
  friendlySpin: [
    'button[data-functional-selector="player-name-generator"]',
    'button[data-functional-selector="friendly-name-spin"]',
    'button[data-testid="friendlyNicknameSpin"]',
    'button[data-testid="random-name-button"]',
  ],
  friendlyAccept: [
    'button[data-functional-selector="player-name-accept"]',
    'button[data-functional-selector="friendly-name-accept"]',
    'button[data-testid="friendlyNicknameAccept"]',
    'button[data-testid="start-button"]',
  ],
};

const LOBBY_SELECTORS = [
  '[data-functional-selector="player-card"]',
  '[data-functional-selector="lobby-container"]',
  '[data-functional-selector="player-list"]',
  '[data-functional-selector="nickname-display"]',
  ".PlayerNickname",
  ".player-card",
  ".player-list__item",
  ".nickname-wrapper",
  ".LobbyView",
  ".playerRoster",
];

const FALLBACK_NICKNAME_SELECTORS = [
  'input[placeholder*="nickname" i]',
  'input[placeholder*="name" i]',
  'input[name*="nick" i]',
  'input[name*="name" i]',
  'input[data-testid*="nick" i]',
  'input[type="text"]',
  "input:not([type])",
];

const captureNickname =
  (argv.nickname && argv.nickname.trim()) ||
  process.env.PUPPETEER_NICKNAME ||
  `capture-bot-${Math.random().toString(36).slice(2, 7)}`;

const state = {
  browser: null,
  page: null,
  ready: false,
  latestSnapshot: null,
  latestHash: null,
  lastUpdated: null,
};

const app = express();
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({
    status: state.ready ? "ready" : "warming",
    lastUpdated: state.lastUpdated,
    browserConnected: Boolean(state.browser),
  });
});

app.get("/capture", (_req, res) => {
  if (!state.ready || !state.latestSnapshot) {
    return res.status(202).json({
      status: "collecting",
      message: "No question detected yet",
    });
  }

  res.json({
    status: "ok",
    capturedAt: state.lastUpdated,
    data: state.latestSnapshot,
  });
});

// Manual workflow endpoints
let pendingAnswer = null;

app.post("/get-question", (_req, res) => {
  if (!state.ready || !state.latestSnapshot) {
    return res.status(202).json({
      status: "collecting",
      message: "No question detected yet",
    });
  }

  res.json(state.latestSnapshot);
});

app.post("/submit-answer", async (req, res) => {
  const { answerText, answerIndex } = req.body;

  if (!state.latestSnapshot || !state.latestSnapshot.options) {
    return res.status(400).json({ error: "No active question" });
  }

  console.log(`[capture-service] Manual answer received:`, {
    answerText,
    answerIndex,
  });

  try {
    await clickAnswer(
      { answerText, answerIndex },
      state.latestSnapshot.options
    );
    res.json({ success: true, clicked: answerIndex });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

async function bootstrap() {
  state.browser = await puppeteer.launch({
    headless: argv.headless ? "shell" : false,
    userDataDir: argv.userDataDir,
    defaultViewport: {
      width: 1600,
      height: 900,
    },
    args: [
      "--use-fake-ui-for-media-stream",
      "--disable-notifications",
      "--disable-infobars",
    ],
  });

  state.page = await state.browser.newPage();
  state.page.setDefaultNavigationTimeout(argv.timeout);

  console.log(
    `[capture-service] Joining Kahoot PIN ${argv.pin} as ${captureNickname}`
  );
  await joinKahootGame();
  schedulePollingLoop();
  state.ready = true;
  console.log(
    `[capture-service] Ready. Query http://localhost:${argv.port}/capture from n8n.`
  );
}

function schedulePollingLoop() {
  let pollCount = 0;
  let debugDone = false;

  const poll = async () => {
    if (!state.page) {
      return;
    }

    try {
      const snapshot = await state.page.evaluate(scrapeDom, SELECTORS);

      // Debug logging every 10 polls
      if (pollCount % 10 === 0) {
        console.log(
          `[capture-service] Poll ${pollCount}: questionFound=${
            snapshot?.questionFound
          }, question="${snapshot?.question?.substring(0, 50)}"${
            snapshot?.matchedQuestionSelector
              ? `, selector="${snapshot.matchedQuestionSelector}"`
              : ""
          }, options=${snapshot?.options?.length || 0}`
        );

        // Show debug answer attempts if we found question but no options
        if (
          snapshot?.question &&
          snapshot?.options?.length === 0 &&
          snapshot?.debugAnswerAttempts
        ) {
          console.log(
            "[capture-service] Answer scraping debug:",
            JSON.stringify(snapshot.debugAnswerAttempts, null, 2)
          );
        }

        // Deep debug at poll 30
        if (pollCount === 30 && !debugDone) {
          debugDone = true;
          const debug = await state.page.evaluate(() => {
            const frames = Array.from(
              document.querySelectorAll("iframe")
            ).length;
            const hasQuestion = !!document.querySelector(
              '[data-functional-selector="question-text"]'
            );
            const hasAnswers = document.querySelectorAll(
              '[data-functional-selector="answer-card"]'
            ).length;
            const bodyText = document.body.innerText.substring(0, 200);
            return { frames, hasQuestion, hasAnswers, bodyText };
          });
          console.log(
            "[capture-service] DOM DEBUG:",
            JSON.stringify(debug, null, 2)
          );
        }
      }
      pollCount++;

      processSnapshot(snapshot);
    } catch (error) {
      console.warn(`[capture-service] Polling error`, error.message || error);
    } finally {
      setTimeout(poll, argv.pollInterval);
    }
  };

  poll();
}

async function joinKahootGame() {
  await state.page.goto(argv.kahootUrl, { waitUntil: "domcontentloaded" });
  await submitGamePin();

  // Skip nickname submission entirely - just wait a bit for auto-join
  console.log(`[capture-service] Waiting for game to auto-join...`);
  await delay(3000);

  // Don't wait for player ready markers - polling loop will handle detection
  console.log(`[capture-service] Proceeding to polling phase`);
}

async function submitGamePin() {
  const pinHandle = await waitForSelectorHandle(JOIN_SELECTORS.pinInput, {
    timeout: argv.timeout,
  });
  await pinHandle.click({ clickCount: 3 });
  await pinHandle.type(String(argv.pin), { delay: 50 });
  await pinHandle.dispose();

  const clicked = await clickFirstAvailable(JOIN_SELECTORS.pinSubmit);
  if (!clicked) {
    await state.page.keyboard.press("Enter");
  }
  console.log(`[capture-service] Submitted PIN ${argv.pin}`);
}

async function submitNickname() {
  // Try to find and submit nickname, but don't fail if we can't
  // (modern Kahoot might auto-join or use different flows)
  try {
    const nicknameHandle = await findNicknameInputHandle();

    if (nicknameHandle) {
      await nicknameHandle.click({ clickCount: 3 });
      await nicknameHandle.type(captureNickname, { delay: 50 });
      await nicknameHandle.dispose();

      const clicked = await clickFirstAvailable(JOIN_SELECTORS.nicknameSubmit);
      if (!clicked) {
        await state.page.keyboard.press("Enter");
      }

      console.log(`[capture-service] Joined game as ${captureNickname}`);
      return;
    }

    const friendlyNickname = await tryFriendlyNicknameFlow();
    if (friendlyNickname) {
      const label =
        typeof friendlyNickname === "string"
          ? friendlyNickname
          : "(auto-generated)";
      console.log(
        `[capture-service] Friendly nickname accepted ${
          label ? `(${label})` : ""
        }`
      );
      return;
    }

    if (await detectLobbyState()) {
      console.warn(
        `[capture-service] Nickname input missing, but lobby view is visible. Assuming we are already joined.`
      );
      return;
    }

    // If we get here, we couldn't find nickname UI but also no lobby markers
    // Log warning but proceed anyway - the polling loop will detect questions when they appear
    console.warn(
      `[capture-service] Could not locate nickname entry UI. Proceeding anyway - will detect questions once game starts.`
    );
  } catch (error) {
    console.warn(
      `[capture-service] Nickname submission encountered an error: ${error.message}. Continuing to polling phase.`
    );
  }
}

async function waitForPlayerReady() {
  try {
    await waitForSelectorHandle(JOIN_SELECTORS.readyMarkers, {
      timeout: argv.timeout,
    });
    console.log(
      `[capture-service] Player viewport detected; ready to capture.`
    );
  } catch (error) {
    console.warn(
      `[capture-service] Player viewport not detected yet (${error.message}). Polling will continue once questions appear.`
    );
  }
}

async function findNicknameInputHandle() {
  const directTimeout = Math.max(4000, Math.floor(argv.timeout * 0.6));
  try {
    return await waitForSelectorHandle(JOIN_SELECTORS.nicknameInput, {
      timeout: directTimeout,
    });
  } catch (error) {
    console.warn(
      `[capture-service] Preferred nickname selectors not found (${error.message}). Trying fallback heuristics...`
    );
  }

  const fallbackHandle = await waitForFallbackNicknameInput(
    Math.max(4000, argv.timeout - Math.floor(argv.timeout * 0.6))
  );
  if (fallbackHandle) {
    console.log(`[capture-service] Fallback nickname input detected.`);
  }
  return fallbackHandle;
}

async function waitForFallbackNicknameInput(timeout) {
  const deadline = Date.now() + (timeout || 0);
  const pollInterval = 250;

  while (Date.now() < deadline) {
    for (const selector of FALLBACK_NICKNAME_SELECTORS) {
      const handle = await querySelectorInFrames(selector);
      if (!handle) {
        continue;
      }

      const isNicknameField = await handle.evaluate((element) => {
        const valueOf = (attr) =>
          (element.getAttribute(attr) || "").toLowerCase();
        const name = valueOf("name");
        const placeholder = valueOf("placeholder");
        const aria = valueOf("aria-label");
        const type = valueOf("type");

        if (type === "hidden" || element.disabled) {
          return false;
        }

        const looksLikePin = (text) =>
          text.includes("pin") || text.includes("code");
        if (
          looksLikePin(name) ||
          looksLikePin(placeholder) ||
          looksLikePin(aria)
        ) {
          return false;
        }

        const looksLikeNickname = (text) =>
          text.includes("nick") ||
          text.includes("name") ||
          text.includes("player");

        return (
          looksLikeNickname(name) ||
          looksLikeNickname(placeholder) ||
          looksLikeNickname(aria)
        );
      });

      if (isNicknameField) {
        return handle;
      }

      await handle.dispose();
    }

    await delay(pollInterval);
  }

  return null;
}

async function tryFriendlyNicknameFlow() {
  const spinClicked = await clickFirstAvailable(JOIN_SELECTORS.friendlySpin);
  if (spinClicked) {
    await delay(300);
  }

  const acceptClicked = await clickFirstAvailable(
    JOIN_SELECTORS.friendlyAccept
  );
  if (!acceptClicked) {
    return false;
  }

  const nickname = await extractFriendlyNickname();
  return nickname || true;
}

async function extractFriendlyNickname() {
  try {
    return await state.page.evaluate(() => {
      const selectors = [
        '[data-functional-selector="player-name-display"]',
        '[data-functional-selector="friendly-name-display"]',
        '[data-testid="friendlyNicknameValue"]',
        '[data-testid="assigned-name"]',
      ];

      for (const selector of selectors) {
        const element = document.querySelector(selector);
        if (element && element.innerText) {
          return element.innerText.replace(/\s+/g, " ").trim();
        }
      }

      return null;
    });
  } catch (error) {
    console.warn(
      `[capture-service] Unable to read friendly nickname (${error.message})`
    );
    return null;
  }
}

async function waitForSelectorHandle(selectors, options = {}) {
  const filtered = (selectors || []).filter(Boolean);
  if (!filtered.length) {
    throw new Error("No selectors provided");
  }

  const timeout = options.timeout ?? argv.timeout;
  const pollInterval = options.pollInterval ?? 250;
  const deadline = Date.now() + timeout;

  while (Date.now() < deadline) {
    for (const selector of filtered) {
      const handle = await querySelectorInFrames(selector);
      if (handle) {
        return handle;
      }
    }

    await delay(pollInterval);
  }

  const query = selectorsToQuery(filtered);
  throw new Error(
    `Waiting for selector ${query} failed: ${timeout}ms exceeded`
  );
}

async function clickFirstAvailable(selectors = []) {
  for (const selector of selectors) {
    const handle = await querySelectorInFrames(selector);
    if (!handle) {
      continue;
    }

    await handle.click();
    await handle.dispose();
    return true;
  }

  return false;
}

async function querySelectorInFrames(selector) {
  if (!state.page) {
    return null;
  }

  for (const frame of state.page.frames()) {
    try {
      const handle = await frame.$(selector);
      if (handle) {
        return handle;
      }
    } catch (_) {
      // Ignore cross-origin frames
    }
  }

  return null;
}

async function detectLobbyState() {
  const candidates = [
    ...(JOIN_SELECTORS.readyMarkers || []),
    ...LOBBY_SELECTORS,
  ];

  for (const selector of candidates) {
    const handle = await querySelectorInFrames(selector);
    if (handle) {
      await handle.dispose();
      return true;
    }
  }

  return false;
}

function delay(durationMs) {
  return new Promise((resolve) => setTimeout(resolve, durationMs));
}

function selectorsToQuery(selectors) {
  const filtered = (selectors || []).filter(Boolean);
  if (!filtered.length) {
    throw new Error("No selectors provided");
  }
  return filtered.join(", ");
}

function processSnapshot(snapshot) {
  if (!snapshot || !snapshot.questionFound) {
    return;
  }

  const normalized = normalizeSnapshot(snapshot);
  const hash = hashSnapshot(normalized);

  if (hash === state.latestHash) {
    return;
  }

  state.latestHash = hash;
  state.latestSnapshot = normalized;
  state.lastUpdated = new Date().toISOString();
  console.log(
    `[capture-service] Captured new question (#${
      normalized.questionIndex ?? "?"
    }): ${normalized.question}`
  );

  // POST to webhook and submit answer
  submitAnswerToKahoot(normalized).catch((error) => {
    console.error(`[capture-service] Failed to submit answer:`, error.message);
  });
}

function normalizeSnapshot(snapshot) {
  const question = sanitize(snapshot.question);
  const answers = Array.isArray(snapshot.options)
    ? snapshot.options
        .map((option, idx) => ({
          index: idx,
          text: sanitize(option.text),
          color: option.color || null,
          position: option.position || null,
        }))
        .filter((option) => option.text.length)
    : [];

  return {
    question,
    questionIndex: snapshot.questionIndex ?? null,
    totalQuestions: snapshot.totalQuestions ?? null,
    timer: snapshot.timer || null,
    options: answers,
    raw: {
      question: snapshot.rawQuestion || null,
      options: snapshot.rawOptions || null,
    },
  };
}

function sanitize(value) {
  if (!value || typeof value !== "string") {
    return "";
  }

  return value
    .replace(/\s+/g, " ")
    .replace(/\u00a0/g, " ")
    .trim();
}

function hashSnapshot(snapshot) {
  const hash = crypto.createHash("sha1");
  hash.update(snapshot.question || "");
  hash.update(JSON.stringify(snapshot.options || []));
  return hash.digest("hex");
}

function scrapeDom(selectors) {
  const collectDocuments = () => {
    const docs = [];
    const queue = [document];

    while (queue.length) {
      const doc = queue.shift();
      if (!doc || docs.includes(doc)) {
        continue;
      }
      docs.push(doc);

      const frames = Array.from(doc.querySelectorAll("iframe"));
      for (const frame of frames) {
        try {
          const childDoc =
            frame.contentDocument || frame.contentWindow?.document;
          if (childDoc && !docs.includes(childDoc)) {
            queue.push(childDoc);
          }
        } catch (_) {
          // Cross-origin frame; ignore
        }
      }
    }

    return docs;
  };

  const guessColor = (className = "") => {
    const normalized = className.toLowerCase();
    if (normalized.includes("red")) return "red";
    if (normalized.includes("blue")) return "blue";
    if (normalized.includes("yellow")) return "yellow";
    if (normalized.includes("green")) return "green";
    return null;
  };

  const parseQuestionIndex = (progressText = "") => {
    if (!progressText) {
      return null;
    }

    const fractional = progressText.match(/(\d+)\s*\/\s*(\d+)/);
    if (fractional) {
      return Number(fractional[1]);
    }

    const standalone = progressText.match(/Question\s+(\d+)/i);
    return standalone ? Number(standalone[1]) : null;
  };

  const parseTotalQuestions = (progressText = "") => {
    const fractional = progressText.match(/(\d+)\s*\/\s*(\d+)/);
    return fractional ? Number(fractional[2]) : null;
  };

  const documents = collectDocuments();

  const collectText = (element) => {
    if (!element) return "";
    const text = element.innerText || element.textContent || "";
    return text.replace(/\s+/g, " ").trim();
  };

  const findFirstText = (selectorList, debugName = "") => {
    for (const doc of documents) {
      for (const selector of selectorList || []) {
        const el = doc.querySelector(selector);
        const text = collectText(el);

        // Filter out common noise patterns and result screens
        if (
          text &&
          text.length > 10 &&
          // Skip privacy/cookie banners
          !text.toLowerCase().includes("privacy") &&
          !text.toLowerCase().includes("cookie") &&
          // Skip result screens
          !text.toLowerCase().includes("incorrect") &&
          !text.toLowerCase().includes("correct") &&
          !text.toLowerCase().includes("that was quick") &&
          !text.toLowerCase().includes("done in a flash") &&
          !text.toLowerCase().includes("easy does it") &&
          // Skip common UI elements
          !text.toLowerCase().includes("loading") &&
          !text.toLowerCase().includes("waiting")
        ) {
          return { text, rawHtml: el?.outerHTML, matchedSelector: selector };
        }
      }
    }
    return { text: "", rawHtml: null, matchedSelector: null };
  };
  const questionResult = findFirstText(selectors.question || [], "question");
  const timerResult = findFirstText(selectors.timer || [], "timer");
  const progressResult = findFirstText(
    selectors.questionIndex || [],
    "progress"
  );

  const options = [];
  const rawOptions = [];
  const seen = new Set();

  const optionSelectors = selectors.answers || [];

  // Debug: track what we're finding
  let debugAnswerAttempts = [];

  for (const doc of documents) {
    for (const selector of optionSelectors) {
      const nodes = Array.from(doc.querySelectorAll(selector));

      if (nodes.length > 0) {
        debugAnswerAttempts.push({
          selector,
          foundCount: nodes.length,
          samples: nodes.slice(0, 2).map((n) => ({
            text: collectText(n).substring(0, 50),
            html: n.outerHTML.substring(0, 100),
          })),
        });
      }

      for (const node of nodes) {
        const text = collectText(node);
        if (!text || seen.has(text) || text.length < 1) {
          continue;
        }
        seen.add(text);

        const color =
          node.getAttribute("data-color") || guessColor(node.className);
        const position = node.getAttribute("data-functional-selector") || null;

        options.push({
          text,
          color,
          position,
        });
        rawOptions.push(node.outerHTML);
      }
      if (options.length >= 2) {
        break;
      }
    }
    if (options.length >= 2) {
      break;
    }
  }

  const questionText = questionResult.text;

  return {
    questionFound: Boolean(questionText && options.length >= 2),
    question: questionText,
    rawQuestion: questionResult.rawHtml,
    matchedQuestionSelector: questionResult.matchedSelector,
    options,
    rawOptions,
    debugAnswerAttempts:
      debugAnswerAttempts.length > 0 ? debugAnswerAttempts : undefined,
    timer: timerResult.text || null,
    questionIndex: parseQuestionIndex(progressResult.text || ""),
    totalQuestions: parseTotalQuestions(progressResult.text || ""),
  };
}

async function submitAnswerToKahoot(questionData) {
  const payload = {
    question: questionData.question,
    questionIndex: questionData.questionIndex,
    totalQuestions: questionData.totalQuestions,
    options: questionData.options,
  };

  console.log(`[capture-service] Requesting answer from webhook...`);
  console.log(
    `[capture-service] Payload: Q="${payload.question}", options=[${
      payload.options && payload.options.length > 0
        ? payload.options.map((o) => `"${o.text}"`).join(", ")
        : "NONE"
    }]`
  );

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), argv.webhookTimeout);

    const response = await fetch(argv.webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    clearTimeout(timeout);

    if (!response.ok) {
      throw new Error(`Webhook returned status ${response.status}`);
    }

    const answer = await response.json();
    console.log(`[capture-service] Webhook response:`, answer);

    // Click the answer
    await clickAnswer(answer, questionData.options);
  } catch (error) {
    console.error(`[capture-service] Webhook error:`, error.message);
  }
}

async function clickAnswer(answer, options) {
  let targetIndex = -1;

  // Try to match by index
  if (typeof answer.answerIndex === "number" && answer.answerIndex >= 0) {
    targetIndex = answer.answerIndex;
  } else if (answer.answerText) {
    // Try to match by text
    const normalized = answer.answerText.toLowerCase().trim();
    targetIndex = options.findIndex(
      (opt) => opt.text.toLowerCase().trim() === normalized
    );
  }

  if (targetIndex === -1) {
    console.warn(
      `[capture-service] Could not resolve answer, clicking option 0`
    );
    targetIndex = 0;
  }

  const targetOption = options[targetIndex];
  console.log(
    `[capture-service] Clicking answer ${targetIndex}: ${targetOption?.text}`
  );

  // Try clicking by position/color attribute first
  if (targetOption?.position) {
    const clicked = await clickBySelector(
      `[data-functional-selector="${targetOption.position}"]`
    );
    if (clicked) return;
  }

  if (targetOption?.color) {
    const clicked = await clickBySelector(
      `[data-color="${targetOption.color}"]`
    );
    if (clicked) return;
  }

  // Fallback: click by index using common selectors
  const answerSelectors = SELECTORS.answers || [];
  for (const selector of answerSelectors) {
    const buttons = await state.page.$$(selector);
    if (buttons[targetIndex]) {
      await buttons[targetIndex].click();
      console.log(
        `[capture-service] Answer submitted via selector: ${selector}`
      );
      return;
    }
  }

  console.warn(`[capture-service] Could not click answer button`);
}

async function clickBySelector(selector) {
  try {
    const handle = await querySelectorInFrames(selector);
    if (handle) {
      await handle.click();
      console.log(
        `[capture-service] Answer submitted via selector: ${selector}`
      );
      await handle.dispose();
      return true;
    }
  } catch (error) {
    console.warn(
      `[capture-service] Failed to click ${selector}:`,
      error.message
    );
  }
  return false;
}

process.on("SIGINT", async () => {
  console.log("\n[capture-service] Shutting down...");
  if (state.browser) {
    await state.browser.close();
  }
  process.exit(0);
});

bootstrap().catch((error) => {
  console.error(`[capture-service] Failed to launch`, error);
  process.exit(1);
});

const server = app.listen(argv.port, () => {
  console.log(`[capture-service] HTTP server listening on ${argv.port}`);
});

process.on("SIGTERM", async () => {
  await new Promise((resolve) => server.close(resolve));
  if (state.browser) {
    await state.browser.close();
  }
  process.exit(0);
});

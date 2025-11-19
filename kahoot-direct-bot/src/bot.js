import Kahoot from "kahoot.js-latest";
import fetch from "node-fetch";
import yargs from "yargs/yargs";
import { hideBin } from "yargs/helpers";
import dotenv from "dotenv";

dotenv.config();

const QUIZ_DETAILS_BASE_URL = "https://kahoot.it/rest/kahoots";
let gameSettings = null;
let quizMetadata = null;
let quizDefinition = null;
let quizDefinitionPromise = null;

const argv = yargs(hideBin(process.argv))
  .option("pin", {
    alias: "p",
    type: "number",
    describe: "Live Kahoot game PIN",
  })
  .option("nickname", {
    alias: "n",
    type: "string",
    describe: "Nickname that will appear inside the game",
  })
  .option("webhook", {
    alias: "w",
    type: "string",
    describe: "n8n webhook that returns the best answer (POST)",
  })
  .option("timeout", {
    alias: "t",
    type: "number",
    default: 6000,
    describe: "Milliseconds to wait for the webhook to respond",
  })
  .option("dryRun", {
    type: "boolean",
    default: false,
    describe: "If true, log the answer instead of submitting it to Kahoot",
  })
  .help()
  .parse();

const pin = argv.pin || Number(process.env.KAHOOT_PIN);
const nickname =
  argv.nickname ||
  process.env.KAHOOT_NICKNAME ||
  `n8n-bot-${Math.random().toString(36).slice(2, 8)}`;
const webhookUrl = argv.webhook || process.env.KAHOOT_WEBHOOK_URL;
const webhookTimeout =
  argv.timeout || Number(process.env.KAHOOT_WEBHOOK_TIMEOUT) || 6000;
const dryRun = argv.dryRun || process.env.KAHOOT_DRY_RUN === "true";

if (!pin || Number.isNaN(pin)) {
  throw new Error("Kahoot PIN is required. Pass --pin or set KAHOOT_PIN.");
}

if (!webhookUrl) {
  throw new Error(
    "Webhook URL is required. Pass --webhook or set KAHOOT_WEBHOOK_URL."
  );
}

const client = new Kahoot();
console.log(`[kahoot-direct-bot] joining ${pin} as ${nickname}`);
client.join(pin, nickname).catch((error) => {
  console.error(`[kahoot-direct-bot] Failed to join game`, error);
  process.exitCode = 1;
});

client.on("Joined", (settings) => {
  gameSettings = settings || null;
  console.log(`[kahoot-direct-bot] Joined game ${pin}`);
});

client.on("QuizStart", (quiz) => {
  quizMetadata = quiz || null;
  const quizName = quiz?.quizTitle || quiz?.name || quiz?.quizName || "unknown";
  console.log(`[kahoot-direct-bot] Quiz started: ${quizName}`);
  ensureQuizDefinition(quiz).catch((error) => {
    console.warn(
      `[kahoot-direct-bot] Unable to fetch quiz definition`,
      error.message || error
    );
  });
});

client.on("Disconnect", (reason) => {
  console.warn(`[kahoot-direct-bot] Disconnected: ${reason}`);
});

client.on("QuizEnd", () => {
  console.log(`[kahoot-direct-bot] Quiz finished`);
});

client.on("QuestionStart", async (question) => {
  if (!quizDefinition) {
    try {
      await ensureQuizDefinition(quizMetadata || question?.quiz || null);
    } catch (error) {
      console.warn(
        `[kahoot-direct-bot] Proceeding without cached quiz definition`,
        error.message || error
      );
    }
  }
  const questionPayload = buildQuestionPayload(question);
  console.log(
    `[kahoot-direct-bot] Q${questionPayload.questionIndex + 1}: ${
      questionPayload.question
    }`
  );

  let answerIndex = -1;

  try {
    const recommendation = await requestAnswerFromWebhook(questionPayload);
    answerIndex = resolveAnswerIndex(recommendation, question);
  } catch (error) {
    console.error(
      `[kahoot-direct-bot] Failed to get answer from webhook`,
      error
    );
  }

  if (answerIndex === -1) {
    console.warn(
      `[kahoot-direct-bot] No confident answer, defaulting to option 0`
    );
    answerIndex = 0;
  }

  if (dryRun) {
    console.log(
      `[kahoot-direct-bot] DRY RUN -> would answer option ${answerIndex}`
    );
    return;
  }

  try {
    question.answer(answerIndex);
    console.log(`[kahoot-direct-bot] Submitted answer index ${answerIndex}`);
  } catch (error) {
    console.error(`[kahoot-direct-bot] Failed to submit answer`, error);
  }
});

function buildQuestionPayload(question) {
  const enrichedQuestionText = resolveQuestionText(question.questionIndex);
  return {
    question: enrichedQuestionText || question.question || null,
    questionIndex: question.questionIndex ?? question.index ?? 0,
    totalQuestions:
      question.totalQuestions ?? question.quizQuestionAnswers?.length ?? null,
    type: question.type,
    timeRemaining: question.timeRemaining,
    choices: question.choices.map((choice, index) => ({
      index,
      text: choice.answer,
      correct: choice.correct ?? null,
    })),
  };
}

function resolveQuestionText(questionIndex) {
  if (!quizDefinition?.questions?.length || typeof questionIndex !== "number") {
    return null;
  }
  return quizDefinition.questions[questionIndex]?.question || null;
}

async function requestAnswerFromWebhook(payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), webhookTimeout);

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Webhook responded with status ${response.status}`);
    }

    const data = await response.json();
    console.log(`[kahoot-direct-bot] Webhook response`, data);
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

function resolveAnswerIndex(recommendation, question) {
  if (!recommendation || !question?.choices?.length) {
    return -1;
  }

  if (typeof recommendation.answerIndex === "number") {
    if (
      recommendation.answerIndex >= 0 &&
      recommendation.answerIndex < question.choices.length
    ) {
      return recommendation.answerIndex;
    }
  }

  const answerText =
    recommendation.answerText ||
    recommendation.answer ||
    recommendation.correctAnswer;

  if (!answerText) {
    return -1;
  }

  const normalized = answerText.trim().toLowerCase();
  const match = question.choices.findIndex((choice) => {
    return (choice.answer || "").trim().toLowerCase() === normalized;
  });

  if (match !== -1) {
    return match;
  }

  const fuzzyMatch = question.choices.findIndex((choice) => {
    return (choice.answer || "").toLowerCase().includes(normalized);
  });

  return fuzzyMatch;
}

async function ensureQuizDefinition(source) {
  if (quizDefinition) {
    return quizDefinition;
  }

  if (quizDefinitionPromise) {
    return quizDefinitionPromise;
  }

  const quizId = extractQuizId(source) || extractQuizId(gameSettings);

  if (!quizId) {
    console.warn(
      `[kahoot-direct-bot] Quiz identifier unavailable; will retry next question`
    );
    return null;
  }

  quizDefinitionPromise = downloadQuizDefinition(quizId)
    .then((definition) => {
      quizDefinition = definition;
      if (definition) {
        const quizTitle = definition.title || quizId;
        console.log(
          `[kahoot-direct-bot] Cached quiz definition for ${quizTitle} (${definition.questions.length} questions)`
        );
      }
      return definition;
    })
    .catch((error) => {
      console.warn(
        `[kahoot-direct-bot] Failed to download quiz definition`,
        error.message || error
      );
      return null;
    })
    .finally(() => {
      quizDefinitionPromise = null;
    });

  return quizDefinitionPromise;
}

async function downloadQuizDefinition(quizId) {
  const url = `${QUIZ_DETAILS_BASE_URL}/${encodeURIComponent(quizId)}`;
  const response = await fetch(url, {
    headers: {
      accept: "application/json",
      "user-agent": "kahoot-direct-bot/1.0",
      "x-kahoot-client": "kahoot-direct-bot",
    },
  });

  if (!response.ok) {
    throw new Error(`Quiz definition request failed (${response.status})`);
  }

  const raw = await response.json();
  const questions = Array.isArray(raw.questions)
    ? raw.questions.map((question, index) =>
        normalizeQuizQuestion(question, index)
      )
    : [];

  return {
    id: raw.uuid || raw.id || quizId,
    title: raw.title || raw.quizTitle || raw.quizName || null,
    questions,
  };
}

function normalizeQuizQuestion(question, index) {
  const questionText =
    question?.question ||
    question?.title ||
    (typeof question?.text === "string" ? question.text : null);

  const choices = Array.isArray(question?.choices)
    ? question.choices.map((choice, choiceIndex) =>
        normalizeQuizChoice(choice, choiceIndex)
      )
    : [];

  return {
    index,
    question: questionText || null,
    choices,
  };
}

function normalizeQuizChoice(choice, index) {
  return {
    index,
    text: choice?.answer || choice?.choice || null,
    correct: Boolean(choice?.correct),
  };
}

function extractQuizId(source) {
  if (!source) {
    return null;
  }

  const candidates = [
    source.quizUuid,
    source.quizId,
    source.kahootUuid,
    source.kahootId,
    source.uuid,
    source.id,
    source.cid,
    source?.kahoot?.uuid,
    source?.kahoot?.id,
  ];

  return (
    candidates.find((value) => typeof value === "string" && value.length) ||
    null
  );
}

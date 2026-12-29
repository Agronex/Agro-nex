import express from "express";
import ModelClient, { isUnexpected } from "@azure-rest/ai-inference";
import { AzureKeyCredential } from "@azure/core-auth";
import { createSseStream } from "@azure/core-sse";

const router = express.Router();

const endpoint = process.env.GITHUB_MODELS_ENDPOINT || "https://models.github.ai/inference";
const token = process.env.GITHUB_TOKEN;

const client = token
  ? ModelClient(endpoint, new AzureKeyCredential(token))
  : null;

const MODEL_CHAIN = ["openai/gpt-4o-mini", "openai/gpt-4o"];
const MAX_HISTORY = 40;
const MAX_MESSAGE_LENGTH = 2000;
const DEFAULT_MAX_TOKENS = 512;
const DEFAULT_TEMPERATURE = 0.55;
const API_TIMEOUT_MS = 25000;

const SYSTEM_PROMPT =
  "You are AgroNex AI, a professional farming assistant. " +
  "Help with crops, disease prevention, irrigation, fertilizers, weather decisions, and farm operations. " +
  "Reply in clean GitHub-flavored Markdown with short sections and useful bullets when helpful. " +
  "Keep responses practical and action-oriented. " +
  "If the user asks outside agriculture, politely redirect to farming-focused help.";

function clamp(value, min, max, fallback) {
  if (typeof value !== "number" || Number.isNaN(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function normalizeRole(raw) {
  if (raw === "user") return "user";
  if (raw === "assistant") return "assistant";
  if (raw === "bot") return "assistant";
  return null;
}

function parseConversation(body) {
  const { message, messages } = body ?? {};
  const conversation = [];

  if (Array.isArray(messages)) {
    for (const msg of messages) {
      const role = normalizeRole(msg?.role ?? msg?.type);
      const content = typeof msg?.content === "string" ? msg.content.trim() : "";
      if (!role || !content) continue;
      const limit = role === "assistant" ? 8000 : MAX_MESSAGE_LENGTH;
      if (content.length > limit) {
        throw new Error(`Each ${role} message must be at most ${limit} characters.`);
      }
      conversation.push({ role, content });
    }
  } else if (typeof message === "string") {
    const content = message.trim();
    if (!content || content.length > MAX_MESSAGE_LENGTH) {
      throw new Error(`Message must be between 1 and ${MAX_MESSAGE_LENGTH} characters.`);
    }
    conversation.push({ role: "user", content });
  }

  if (conversation.length === 0) {
    throw new Error("Provide a non-empty 'messages' array or 'message' string.");
  }

  if (conversation.length > MAX_HISTORY) {
    return conversation.slice(-MAX_HISTORY);
  }

  return conversation;
}

function buildRequestBody(conversation, options, model, stream = false) {
  const temperature = clamp(options?.temperature, 0, 1.2, DEFAULT_TEMPERATURE);
  const max_tokens = Math.round(clamp(options?.maxTokens, 128, 1200, DEFAULT_MAX_TOKENS));

  const tone = ["professional", "friendly", "coach"].includes(options?.tone)
    ? options.tone
    : "professional";
  const responseLength = ["short", "balanced", "detailed"].includes(options?.responseLength)
    ? options.responseLength
    : "balanced";
  const practicalBias = typeof options?.practicalBias === "boolean" ? options.practicalBias : true;
  const preferenceInstruction =
    `User preferences: use a ${tone} tone, keep responses ${responseLength}, and ` +
    `${practicalBias ? "prioritize practical farm actions." : "balance practical actions with explanation."}`;

  return {
    model,
    stream,
    temperature,
    max_tokens,
    messages: [{ role: "system", content: `${SYSTEM_PROMPT} ${preferenceInstruction}` }, ...conversation],
  };
}

async function getCompletionWithFallback(conversation, options, signal) {
  for (const model of MODEL_CHAIN) {
    signal.throwIfAborted();
    try {
      const response = await client.path("/chat/completions").post({
        body: buildRequestBody(conversation, options, model, false),
        abortSignal: AbortSignal.any([signal, AbortSignal.timeout(API_TIMEOUT_MS)]),
      });

      if (isUnexpected(response)) throw new Error("Model request failed");

      const reply = response.body?.choices?.[0]?.message?.content?.trim();
      if (!reply) {
        throw new Error("The model returned an empty response.");
      }

      return { reply, model };
    } catch {
      if (!signal.aborted) console.warn("[Chat] Model unavailable", model);
    }
  }

  throw new Error("AI service temporarily unavailable");
}

async function streamCompletionWithFallback(res, conversation, options, signal) {
  for (const model of MODEL_CHAIN) {
    if (signal.aborted) return;
    let emittedToken = false;
    let completed = false;
    let body;
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(API_TIMEOUT_MS)]);
    const stop = () => body?.destroy();

    try {
      const response = await client
        .path("/chat/completions")
        .post({
          body: buildRequestBody(conversation, options, model, true),
          abortSignal: deadline,
        })
        .asNodeStream();
      body = response.body;
      deadline.throwIfAborted();
      if (Number(response.status) !== 200 || !body) throw new Error("Model request failed");
      deadline.addEventListener("abort", stop, { once: true });

      res.write(`event: model\ndata: ${JSON.stringify({ model })}\n\n`);

      const events = createSseStream(body);
      for await (const event of events.values({ preventCancel: true })) {
        if (!event?.data) continue;
        if (event.data === "[DONE]") {
          completed = true;
          break;
        }
        const payload = JSON.parse(event.data);
        if (payload?.error) throw new Error("Stream error");
        const choices = Array.isArray(payload?.choices) ? payload.choices : [];

        for (const choice of choices) {
          const delta = choice?.delta?.content;
          if (!delta) continue;
          emittedToken = true;
          res.write(`event: token\ndata: ${JSON.stringify({ content: delta })}\n\n`);
        }
      }

      if (!completed || !emittedToken) throw new Error("Incomplete stream");
      res.write("event: done\ndata: {}\n\n");
      res.end();
      return;
    } catch {
      if (signal.aborted) return;
      console.warn("[Chat] Stream unavailable", model);
      if (emittedToken) {
        res.write(`event: error\ndata: ${JSON.stringify({ message: "Stream interrupted." })}\n\n`);
        res.end();
        return;
      }
    } finally {
      deadline.removeEventListener("abort", stop);
      stop();
    }
  }

  res.write(
    `event: error\ndata: ${JSON.stringify({ message: "AI service temporarily unavailable." })}\n\n`,
  );
  res.end();
}

router.post(["/", "/stream"], async (req, res) => {
  let conversation;
  try {
    conversation = parseConversation(req.body);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }

  if (!client) {
    return res.status(503).json({ error: "AI service is not configured." });
  }

  const clientAbort = new AbortController();
  res.once("close", () => clientAbort.abort());
  if (req.path === "/") {
    try {
      const result = await getCompletionWithFallback(conversation, req.body?.options, clientAbort.signal);
      if (!res.destroyed) res.json(result);
    } catch {
      if (!res.destroyed) res.status(502).json({ error: "AI service temporarily unavailable." });
    }
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-store, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  await streamCompletionWithFallback(res, conversation, req.body?.options, clientAbort.signal);
});

export default router;

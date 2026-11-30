// The hybrid "brain" of Agent Builder.
// Decides, per agent privacy level and per task, which Firebase AI Logic
// model instance (inference mode) runs, guards Private agents, and reports
// where every reply actually ran (response.inferenceSource).
import {
  isConfigured,
  chatModels,
  questionModels,
  writerModels,
  initFirebase,
  ON_DEVICE_CREATE_OPTIONS,
} from "./firebase.js";
import { cloudModels } from "./config.js";

export const PRIVACY = {
  private: {
    label: "Private",
    icon: "🔒",
    mode: "ONLY_ON_DEVICE",
    short: "Runs only on this device. Nothing you type leaves your computer.",
  },
  hybrid: {
    label: "Hybrid",
    icon: "⚡",
    mode: "PREFER_ON_DEVICE",
    short: "On this device when it can (fast, free, private), cloud when it can't.",
  },
  cloud: {
    label: "Cloud-smart",
    icon: "☁️",
    mode: "PREFER_IN_CLOUD",
    short: "Cloud first for longer, more detailed answers. Falls back to this device when offline.",
  },
};

// ---------------- on-device model status ----------------
// Values come straight from Chrome's Prompt API: "available" | "downloadable"
// | "downloading" | "unavailable". We add "no-api" when the API is missing.
export async function deviceStatus() {
  if (typeof self.LanguageModel === "undefined") return "no-api";
  try {
    return await self.LanguageModel.availability(ON_DEVICE_CREATE_OPTIONS);
  } catch {
    return "unavailable";
  }
}

// Must be called from a click (Chrome's user-activation rule).
// Uses the SDK's initializeDeviceModel(), which starts the download and
// reports progress 0..1. Resolves when Chrome says the model is available.
export async function startDeviceDownload(onProgress) {
  const m = chatModels.hybrid();
  await m.initializeDeviceModel((p) => onProgress && onProgress(p));
  for (let i = 0; i < 1800; i++) {
    const s = await deviceStatus();
    if (s === "available") return s;
    if (s === "unavailable" || s === "no-api") throw new Error("This device can't run the on-device model.");
    await new Promise((r) => setTimeout(r, 2000));
  }
  return deviceStatus();
}

const online = () => navigator.onLine;

export class BlockedError extends Error {
  constructor(message, kind) {
    super(message);
    this.kind = kind;
  }
  // Worth a "Retry" button: the same request may well work a moment later.
  get retryable() {
    return ["timeout", "busy", "quota", "network", "empty", "error"].includes(this.kind);
  }
}

// ---------------- time limit for every AI call ----------------
// No AI call may leave the user staring at "…": if nothing arrives within
// AI_TIMEOUT_MS we stop waiting, abort the network request and show a
// friendly error with Retry. For streamed replies the clock restarts on every
// chunk, so a long answer that keeps flowing is never cut off.
export const AI_TIMEOUT_MS = 45_000;

function deadline(ms = AI_TIMEOUT_MS) {
  const controller = new AbortController();
  let timer;
  let fail;
  const expired = new Promise((_, reject) => (fail = reject));
  expired.catch(() => {});
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      // An AbortError passes straight through the SDK (no silent fallback).
      controller.abort(new DOMException("Timed out", "AbortError"));
      fail(new BlockedError(`No answer after ${Math.round(ms / 1000)} seconds. The AI model may be busy right now. Tap Retry to try again.`, "timeout"));
    }, ms);
  };
  arm();
  return {
    signal: controller.signal,
    arm,
    race: (p) => Promise.race([p, expired]),
    done: () => clearTimeout(timer),
  };
}

// Pick the model instance for a job. Never sends a Private agent's data to
// the cloud: the SDK silently uses the cloud when `LanguageModel` doesn't
// exist in the browser, so we check the device ourselves first.
async function route(privacy, job) {
  const status = await deviceStatus();
  const nano = status === "available";
  const pick = job === "chat" ? chatModels : job === "questions" ? questionModels : writerModels;

  if (privacy === "private") {
    if (!nano) {
      if (status === "downloadable" || status === "downloading")
        throw new BlockedError(
          "This agent is Private, so it only runs on this device, and the on-device model isn't downloaded yet. Tap “Get on-device AI” at the top, then try again.",
          "need-download",
        );
      throw new BlockedError(
        "This agent is Private, so it only runs on this device, and this browser can't run on-device AI. Use desktop Chrome with on-device AI turned on (see “How to turn it on”), or change this agent's privacy.",
        "no-device",
      );
    }
    return { model: pick.private(), nano, why: "Private agent: on this device only" };
  }

  if (!online()) {
    if (nano)
      // Offline: go straight to the on-device instance instead of waiting for
      // a network error. Same data never leaves the device.
      return { model: pick.private(), nano, why: "You're offline, so this ran on your device" };
    throw new BlockedError(
      "You're offline and this computer doesn't have on-device AI yet, so there's no way to answer right now. Reconnect to the internet, or set up on-device AI in Chrome to keep working offline next time.",
      "no-path",
    );
  }

  if (job === "chat") {
    return privacy === "cloud" ? { model: chatModels.cloud(), nano } : { model: chatModels.hybrid(), nano };
  }
  if (job === "questions") return { model: questionModels.shared(), nano };
  return { model: writerModels.shared(), nano };
}

function friendlyError(e, r) {
  const msg = String((e && e.message) || e);
  if (e instanceof BlockedError) return e;
  const err = cloudError(e, msg);
  // A PREFER_IN_CLOUD call that failed in the cloud only falls back to the
  // device when the on-device model is "available" (see firebase.js). Say so,
  // so a cloud failure is never mistaken for a hang.
  const st = r && r.model && r.model.lastFallbackStatus;
  if (st && st !== "available" && !["not-configured", "no-device"].includes(err.kind))
    err.message += ` (On-device AI isn't ready on this computer, so there was no on-device backup for this answer.)`;
  return err;
}

function cloudError(e, msg) {
  if (!isConfigured())
    return new BlockedError("This copy of Agent Builder isn't connected to a Firebase project yet, so cloud AI can't run. (Developer: paste your config into src/config.js.)", "not-configured");
  if (/app.?check|PERMISSION_DENIED|\[403\b/i.test(msg))
    return new BlockedError("The cloud refused the request because this app couldn't prove it's genuine (App Check). If you're the developer, register your App Check debug token or reCAPTCHA key. Details: " + msg, "app-check");
  if (/429|quota|RESOURCE_EXHAUSTED/i.test(msg))
    return new BlockedError("The free cloud quota is used up for now. Try again in a minute, or switch this agent to Hybrid/Private to use on-device AI.", "quota");
  if (/\[(500|502|503|504)\b|high demand|overloaded/i.test(msg) || /\bUNAVAILABLE\b|\bINTERNAL\b/.test(msg))
    return new BlockedError("The cloud AI model is busy right now (high demand). Tap Retry in a moment.", "busy");
  if (e && e.name === "AbortError")
    return new BlockedError(`No answer after ${Math.round(AI_TIMEOUT_MS / 1000)} seconds. The AI model may be busy right now. Tap Retry to try again.`, "timeout");
  if (/Failed to fetch|NetworkError|network error|ERR_[A-Z_]+|Load failed/i.test(msg) || (e && e.code === "fetch-error" && !/\[\d{3} /.test(msg)))
    return new BlockedError("Couldn't reach the cloud. Check your connection. If on-device AI is set up, Hybrid and Private agents keep working offline.", "network");
  if (/ONLY_ON_DEVICE|on-device model is not available|LanguageModel/i.test(msg))
    return new BlockedError("On-device AI isn't ready on this computer. Tap “Get on-device AI” at the top.", "no-device");
  return new BlockedError("Something went wrong: " + msg, "error");
}

const where = (src) => (src === "on_device" ? "device" : "cloud");

// Plain-words reason shown next to the badge, based on where it really ran.
function explain(privacy, job, src, r) {
  if (r.why) return r.why;
  const dev = src === "on_device";
  if (job === "chat" && privacy === "cloud") return dev ? "Cloud wasn't reachable, so your device answered" : "Cloud-smart agent: cloud first";
  if (job === "chat") return dev ? "Hybrid agent: on-device first" : "Hybrid agent: on-device AI not ready, so cloud";
  if (job === "questions") return dev ? "Quick job: on-device first" : "Quick job: on-device AI not ready, so cloud";
  return dev ? "Cloud wasn't reachable, so your device wrote it" : "Writing instructions is a heavier job: cloud first";
}

// Per the docs, call initializeDeviceModel() after a user interaction and
// before prompting. We only call it when the model is already on the device,
// so a big download never starts without the user tapping "Get on-device AI".
async function ready(r) {
  r.model.lastFallbackStatus = undefined; // set again by firebase.js if the SDK considers a fallback
  if (r.nano) await r.model.initializeDeviceModel().catch(() => {});
}

// ---------------- chat ----------------
export async function chat({ prompt, privacy, onText }) {
  initFirebase();
  const r = await route(privacy, "chat");
  const t0 = performance.now();
  const d = deadline();
  try {
    await d.race(ready(r));
    const result = await d.race(r.model.generateContentStream(prompt, { signal: d.signal }));
    let text = "";
    let source;
    const it = result.stream[Symbol.asyncIterator]();
    for (;;) {
      const { value: chunk, done } = await d.race(it.next());
      if (done) break;
      d.arm(); // still flowing: restart the clock
      source = chunk.inferenceSource || source;
      const piece = safeText(chunk);
      if (piece) {
        text += piece;
        onText && onText(text);
      }
    }
    const final = await d.race(result.response);
    source = final.inferenceSource || source;
    if (!text) text = safeText(final);
    if (!text.trim()) throw emptyAnswer(final);
    // Belt and braces: a Private reply must have run on the device.
    if (privacy === "private" && source !== "on_device") throw new BlockedError("Blocked a non-local answer for a Private agent.", "guard");
    return {
      text,
      where: where(source),
      ms: Math.round(performance.now() - t0),
      model: source === "on_device" ? "Gemini Nano" : privacy === "cloud" ? cloudModels.heavy : cloudModels.chat,
      why: explain(privacy, "chat", source, r),
    };
  } catch (e) {
    throw friendlyError(e, r);
  } finally {
    d.done();
  }
}

function emptyAnswer(resp) {
  const reason = resp && resp.candidates && resp.candidates[0] && resp.candidates[0].finishReason;
  return new BlockedError(`The AI finished without writing an answer${reason ? ` (${reason})` : ""}. Tap Retry to try again.`, "empty");
}

function safeText(resp) {
  try {
    return resp.text();
  } catch {
    return "";
  }
}

// ---------------- builder ----------------
export async function askQuestions({ description, privacy }) {
  initFirebase();
  const r = await route(privacy, "questions");
  const prompt = `Someone who is not technical wants to make a personal AI helper.
Their one-line description: "${description}"
Ask 2 or 3 short, friendly questions (max 15 words each) that would most help you write this helper's instructions: who it is for, the tone they like, and what it must never do. Plain everyday words, no jargon.
Return JSON: {"questions": ["...", "..."]}`;
  const d = deadline();
  try {
    await d.race(ready(r));
    const res = await d.race(r.model.generateContent(prompt, { signal: d.signal }));
    const data = parseJSON(safeText(res.response));
    let qs = Array.isArray(data && data.questions) ? data.questions.filter((q) => typeof q === "string" && q.trim()) : [];
    if (qs.length < 2) qs = DEFAULT_QUESTIONS;
    return { questions: qs.slice(0, 3), where: where(res.response.inferenceSource), why: explain(privacy, "questions", res.response.inferenceSource, r) };
  } catch (e) {
    throw friendlyError(e, r);
  } finally {
    d.done();
  }
}

export const DEFAULT_QUESTIONS = [
  "Who will use this helper, and how should it talk to them?",
  "What should it always do, and what should it never do?",
  "Anything it should know about you or your situation?",
];

export async function writeAgent({ description, answers, privacy }) {
  initFirebase();
  const r = await route(privacy, "writer");
  const qa = answers.map((a) => `Q: ${a.q}\nA: ${a.a || "(no answer)"}`).join("\n");
  const prompt = `You design personal AI helpers for everyday people.
Description: "${description}"
Their answers:
${qa}

Write the helper. Return JSON with:
- "name": 2-4 words, friendly
- "emoji": one emoji
- "instructions": 120-220 words, second person ("You are…"), covering role, tone, what to do step by step, what to avoid, and safety limits (e.g. not a doctor/lawyer; suggest a professional when needed). Plain text, no markdown headings.
- "starters": 3 short example messages the user might send first.`;
  const dl = deadline();
  try {
    await dl.race(ready(r));
    const res = await dl.race(r.model.generateContent(prompt, { signal: dl.signal }));
    const d = parseJSON(safeText(res.response)) || {};
    if (!d.instructions) throw new BlockedError("The AI didn't return any instructions this time. Tap Retry to try again.", "empty");
    return {
      name: String(d.name || "My helper").slice(0, 40),
      emoji: firstEmoji(d.emoji) || "🤖",
      instructions: String(d.instructions).trim(),
      starters: (Array.isArray(d.starters) ? d.starters : []).map(String).slice(0, 3),
      where: where(res.response.inferenceSource),
      why: explain(privacy, "writer", res.response.inferenceSource, r),
    };
  } catch (e) {
    throw friendlyError(e, r);
  } finally {
    dl.done();
  }
}

export function parseJSON(text) {
  if (!text) return null;
  const s = String(text).replace(/^```(json)?/i, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(s);
  } catch {
    const m = s.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        return JSON.parse(m[0]);
      } catch {
        return null;
      }
    }
    return null;
  }
}

function firstEmoji(s) {
  if (!s) return "";
  const m = String(s).match(/\p{Extended_Pictographic}(\u200d\p{Extended_Pictographic}|\ufe0f)*/u);
  return m ? m[0] : "";
}

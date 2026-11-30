// =====================================================================
//  DEMO-ONLY MOCK ENGINE. NOT AI. OFF BY DEFAULT.
//  Used only when DEMO_MOCK_MODE = true in config.js, or ?mock=1 on the
//  local dev server. It imitates the routing rules of ai.js with canned
//  text so the interface can be checked without a Firebase project.
//  Nothing here calls Firebase AI Logic or any model.
// =====================================================================
import { PRIVACY, BlockedError, DEFAULT_QUESTIONS } from "./ai.js";

export { PRIVACY, BlockedError };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const getNano = () => localStorage.getItem("ab.mock.nano") || "available";

export async function deviceStatus() {
  return getNano();
}

export async function startDeviceDownload(onProgress) {
  for (let i = 1; i <= 20; i++) {
    await sleep(120);
    onProgress && onProgress(i / 20);
  }
  localStorage.setItem("ab.mock.nano", "available");
  return "available";
}

function decide(privacy, heavy) {
  const nano = getNano() === "available";
  const on = navigator.onLine;
  if (privacy === "private") {
    if (!nano) throw new BlockedError("[MOCK] This agent is Private, so it only runs on this device, and on-device AI isn't ready.", "no-device");
    return { where: "device", why: "Private agent: on this device only" };
  }
  if (!on) {
    if (nano) return { where: "device", why: "You're offline, so this ran on your device" };
    throw new BlockedError("[MOCK] You're offline and this computer doesn't have on-device AI yet, so there's no way to answer right now.", "no-path");
  }
  if (privacy === "cloud" || heavy) return { where: "cloud", why: heavy ? "Writing instructions is a heavier job: cloud first" : "Cloud-smart agent: cloud first" };
  return nano ? { where: "device", why: "Hybrid agent: on-device first" } : { where: "cloud", why: "Hybrid agent: no on-device model, so cloud" };
}

export async function chat({ privacy, onText, prompt }) {
  const d = decide(privacy, false);
  const last = (prompt.match(/User: ([^\n]*)\n(?:[\s\S](?!User: ))*$/) || [])[1] || "your message";
  const reply = `[DEMO MOCK — not a real AI reply] You said “${last.slice(0, 80)}”. In the real app, this answer comes from ${d.where === "device" ? "Gemini Nano on this device" : "Gemini in the cloud"} through Firebase AI Logic.`;
  const t0 = performance.now();
  let out = "";
  for (const w of reply.split(" ")) {
    await sleep(d.where === "device" ? 18 : 35);
    out += (out ? " " : "") + w;
    onText && onText(out);
  }
  return { text: out, where: d.where, ms: Math.round(performance.now() - t0), model: d.where === "device" ? "Gemini Nano (mock)" : "cloud (mock)", why: d.why };
}

export async function askQuestions({ privacy }) {
  const d = decide(privacy, false);
  await sleep(500);
  return { questions: DEFAULT_QUESTIONS, where: d.where, why: d.why };
}

export async function writeAgent({ description, answers, privacy }) {
  const d = privacy === "private" ? decide("private", false) : decide(privacy, true);
  await sleep(900);
  const who = (answers[0] && answers[0].a) || "the user";
  return {
    name: "Mock Helper",
    emoji: "🧪",
    instructions: `[DEMO MOCK — instructions not written by AI]\nYou are a friendly helper for: ${description}. You help ${who}. Keep answers short and kind, ask one question at a time, and suggest a professional for medical, legal or money decisions.`,
    starters: ["Help me get started", "What can you do?", "Give me one tip for today"],
    where: d.where,
    why: d.why,
  };
}

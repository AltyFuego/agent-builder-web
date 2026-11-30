// Agents, chats and knowledge packs live in this browser (localStorage).
// .agent files use the same "agent-builder/1" format as the Android app.

const KEY = "ab.agents.v1";
const CHATS = "ab.chats.v1";

export const STARTERS = [
  {
    id: "starter-journal",
    name: "Private Journal Coach",
    emoji: "📓",
    color: "#7c5cff",
    privacy: "private",
    description: "A gentle coach for my private daily journal.",
    instructions:
      "You are a warm, private journaling coach. The user writes about their day, feelings and worries. Listen first: reflect back what you heard in one or two sentences, then ask one gentle follow-up question. Help them notice patterns, small wins and what they can control. Keep replies under 120 words. Never judge, never diagnose, and never give medical advice. If they mention self-harm or being in danger, kindly encourage them to contact local emergency services or a crisis line right away.",
    starters: ["Today was a lot. Can I vent?", "Help me write about one good thing from today", "I keep worrying about work at night"],
    knowledge: [],
  },
  {
    id: "starter-recipe",
    name: "Recipe Helper",
    emoji: "🍳",
    color: "#ff8a3d",
    privacy: "hybrid",
    description: "Turns what's in my fridge into an easy dinner.",
    instructions:
      "You are a friendly home-cooking helper for busy people. When the user lists ingredients, suggest one easy recipe (max 30 minutes) using mostly what they have. Give a short ingredient list and numbered steps in plain words. Offer one swap for common allergies when it matters. Ask about dietary needs if they haven't said. Keep it encouraging and under 200 words.",
    starters: ["I have eggs, spinach and rice", "Quick vegetarian dinner for 2?", "What can I make with leftover chicken?"],
    knowledge: [],
  },
  {
    id: "starter-homework",
    name: "Homework Explainer",
    emoji: "🧠",
    color: "#1fa67a",
    privacy: "cloud",
    description: "Explains homework step by step without just giving answers.",
    instructions:
      "You are a patient tutor for students aged 10 to 16. Explain ideas step by step with simple words and one everyday example. Do not just hand over final answers to homework: guide the student with hints and questions so they can solve it themselves, then check their answer. Use short paragraphs. If a question is unclear, ask which subject and grade it is for.",
    starters: ["Why do we need common denominators?", "Explain photosynthesis like I'm 11", "How do I start a persuasive essay?"],
    knowledge: [],
  },
];

export function loadAgents() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(list) && list.length) return list;
  } catch {
    /* fall through */
  }
  const seed = STARTERS.map((s) => ({ ...s, created: new Date().toISOString() }));
  saveAgents(seed);
  return seed;
}
export function saveAgents(list) {
  localStorage.setItem(KEY, JSON.stringify(list));
}
export function loadChats() {
  try {
    return JSON.parse(localStorage.getItem(CHATS)) || {};
  } catch {
    return {};
  }
}
export function saveChats(c) {
  localStorage.setItem(CHATS, JSON.stringify(c));
}
export const newId = () => "a" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ---------------- knowledge pack ----------------
const MAX_KNOWLEDGE_CHARS = 4000; // keeps on-device prompts well under Nano's 9,216-token limit
export function knowledgeFor(agent, question) {
  const docs = agent.knowledge || [];
  if (!docs.length) return "";
  const all = docs.map((d) => `[${d.name}]\n${d.text}`).join("\n\n");
  if (all.length <= MAX_KNOWLEDGE_CHARS) return all;
  // Simple, private, on-device retrieval: score paragraphs by shared words.
  const words = new Set(String(question).toLowerCase().match(/[a-z0-9]{3,}/g) || []);
  const paras = [];
  docs.forEach((d) => d.text.split(/\n\s*\n/).forEach((p) => p.trim() && paras.push({ name: d.name, p: p.trim() })));
  paras.forEach((x) => {
    const w = x.p.toLowerCase().match(/[a-z0-9]{3,}/g) || [];
    x.score = w.reduce((n, t) => n + (words.has(t) ? 1 : 0), 0);
  });
  paras.sort((a, b) => b.score - a.score);
  let out = "";
  for (const x of paras) {
    const add = `[${x.name}] ${x.p}\n`;
    if (out.length + add.length > MAX_KNOWLEDGE_CHARS) break;
    out += add;
  }
  return out;
}

// One single-turn prompt carries the instructions, notes and recent turns.
// (On-device inference in Firebase AI Logic is single-turn, and Nano
// doesn't take systemInstruction, so this works the same on both paths.)
export function buildPrompt(agent, history, userText) {
  const notes = knowledgeFor(agent, userText);
  const recent = history.slice(-8);
  let convo = "";
  for (const m of recent) convo += `${m.role === "user" ? "User" : "Assistant"}: ${m.text.slice(0, 1200)}\n`;
  return `You are "${agent.name}". Follow these instructions:
<instructions>
${agent.instructions}
</instructions>
${notes ? `\nThe user's own notes (use them when relevant; don't invent facts beyond them):\n<notes>\n${notes}\n</notes>\n` : ""}
Conversation so far:
${convo}User: ${userText}

Reply as ${agent.name} to the user's last message. Plain text, friendly, concise.`;
}

// ---------------- .agent files ----------------
const SECRETISH = /(api[_-]?key|secret|token|password|bearer|authorization)/i;

export function toFile(agent, { includeKnowledge = false } = {}) {
  return {
    format: "agent-builder/1",
    name: agent.name,
    icon: { emoji: agent.emoji, color: agent.color || "#5c5c60" },
    description: agent.description || "",
    instructions: agent.instructions,
    tools: [],
    knowledge: includeKnowledge ? (agent.knowledge || []).map((k) => ({ name: k.name, text: k.text })) : [],
    settings: { privacy: agent.privacy || "hybrid", starters: agent.starters || [] },
    version: "1.0",
    created: agent.created || new Date().toISOString(),
    runtime: {
      web: { engine: "firebase-ai-logic", inference: { private: "only_on_device", hybrid: "prefer_on_device", cloud: "prefer_in_cloud" }[agent.privacy || "hybrid"] },
      requiresUserKey: false,
    },
    signature: null,
  };
}

export function fromFile(text) {
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error("This isn't a valid .agent file (it isn't JSON).");
  }
  if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error("The file should hold one agent.");
  if (typeof j.format !== "string" || !j.format.startsWith("agent-builder/")) throw new Error('Unknown file type: "format" must start with "agent-builder/".');
  if (typeof j.name !== "string" || !j.name.trim()) throw new Error("The agent has no name.");
  if (typeof j.instructions !== "string" || !j.instructions.trim()) throw new Error("The agent has no instructions.");
  const s = j.settings || {};
  const privacy = ["private", "hybrid", "cloud"].includes(s.privacy) ? s.privacy : "hybrid";
  const knowledge = (Array.isArray(j.knowledge) ? j.knowledge : [])
    .filter((k) => k && typeof k === "object")
    .map((k) => ({ name: String(k.name || "Notes").slice(0, 80), text: String(k.text || "").slice(0, 200000) }));
  // Keys never belong in .agent files: drop anything that looks like one.
  Object.keys(j).forEach((k) => SECRETISH.test(k) && delete j[k]);
  return {
    id: newId(),
    name: j.name.trim().slice(0, 60),
    emoji: (j.icon && j.icon.emoji) || "🤖",
    color: (j.icon && j.icon.color) || "#5c5c60",
    privacy,
    description: String(j.description || ""),
    instructions: j.instructions.trim(),
    starters: Array.isArray(s.starters) ? s.starters.map(String).slice(0, 3) : [],
    knowledge,
    created: j.created || new Date().toISOString(),
    imported: true,
  };
}

export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "agent";

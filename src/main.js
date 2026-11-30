import "./style.css";
import { DEMO_MOCK_MODE } from "./config.js";
import { isConfigured, appCheckMode } from "./firebase.js";
import * as real from "./ai.js";
import * as mock from "./mock.js";
import { PRIVACY } from "./ai.js";
import { loadAgents, saveAgents, loadChats, saveChats, newId, buildPrompt, toFile, fromFile, slug } from "./agents.js";

// ---------- engine ----------
const MOCK = DEMO_MOCK_MODE || (import.meta.env.DEV && new URLSearchParams(location.search).get("mock") === "1");
const AI = MOCK ? mock : real;

// ---------- state ----------
const S = {
  agents: loadAgents(),
  chats: loadChats(),
  device: "checking",
  progress: null,
  draft: null,
  busy: false,
};
const $ = (q, el = document) => el.querySelector(q);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const getAgent = (id) => S.agents.find((a) => a.id === id);
const persist = () => saveAgents(S.agents);

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove("on"), 2600);
}

// ---------- on-device model status ----------
const DEVICE_TEXT = {
  checking: ["⏳", "Checking on-device AI…"],
  available: ["📱", "On-device AI ready"],
  downloadable: ["⬇️", "On-device AI: download"],
  downloading: ["⬇️", "On-device AI downloading"],
  unavailable: ["⛔", "No on-device AI"],
  "no-api": ["⛔", "No on-device AI"],
};

async function refreshDevice() {
  S.device = await AI.deviceStatus();
  renderChrome();
}

function renderChrome() {
  const online = navigator.onLine;
  const net = $("#netPill");
  net.className = "pill " + (online ? "ok" : "warn");
  net.textContent = online ? "🌐 Online" : "✈️ Offline";

  const [ic, label] = DEVICE_TEXT[S.device] || DEVICE_TEXT.unavailable;
  const dp = $("#devPill");
  dp.className = "pill pill-btn " + (S.device === "available" ? "ok" : S.device === "checking" ? "" : "warn");
  dp.textContent = `${ic} ${label}${S.progress != null && S.device !== "available" ? ` ${Math.round(S.progress * 100)}%` : ""}`;

  const ob = $("#offlineBanner");
  ob.hidden = online;
  if (!online)
    ob.innerHTML =
      S.device === "available"
        ? "✈️ <b>You're offline.</b> No problem: your agents keep answering with on-device AI. Replies will show <span class='badge device'>📱 On this device</span>."
        : "✈️ <b>You're offline</b> and this computer doesn't have on-device AI yet, so agents can't answer until you reconnect.";
  renderDevicePanel();
}

function renderDevicePanel() {
  const p = $("#devicePanel");
  const s = S.device;
  const canDownload = s === "downloadable" || s === "downloading";
  // Show the panel automatically when there's something to do.
  if (canDownload && p.dataset.auto !== "done") {
    p.hidden = false;
    p.dataset.auto = "done";
  }
  $("#devPill").setAttribute("aria-expanded", String(!p.hidden));
  const status = {
    checking: "Checking whether this computer can run AI on its own…",
    available: "Gemini Nano is ready on this computer. Private agents work, Hybrid agents answer instantly at no cost, and everything keeps working offline.",
    downloadable: "This computer can run AI on its own. Download the model once (it can take several minutes) so Private agents work and you can keep going offline.",
    downloading: "Downloading the on-device model. You can keep using the app; agents use the cloud until it's ready.",
    unavailable: "This browser or computer can't run on-device AI right now. Hybrid and Cloud-smart agents still work online; Private agents need on-device AI.",
    "no-api": "This browser doesn't have Chrome's built-in AI turned on. Hybrid and Cloud-smart agents still work online; Private agents need on-device AI.",
  }[s];
  const pct = S.progress != null ? Math.round(S.progress * 100) : null;
  p.innerHTML = `
    <div class="device-head"><h2>On-device AI</h2><button class="x" data-act="closeDevice" aria-label="Close">✕</button></div>
    <p>${esc(status)}</p>
    ${canDownload ? `<button class="btn" data-act="download" ${S.progress != null ? "disabled" : ""}>${S.progress != null ? "Downloading…" : "⬇️ Get on-device AI"}</button>` : ""}
    ${pct != null && s !== "available" ? `<div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div><small>${pct}% downloaded</small>` : ""}
    <details ${s === "no-api" || s === "unavailable" ? "open" : ""}>
      <summary>How to turn it on (desktop Chrome)</summary>
      <ol>
        <li>Use <b>Google Chrome on a computer</b> (Windows, Mac, Linux or ChromeOS), version 139 or newer. Update at <code>chrome://settings/help</code>.</li>
        <li>Open <code>chrome://flags</code>, search for <b>“Gemma 4 for Built-in AI”</b> and set it to <b>Enabled</b>. If you also see <code>#prompt-api-for-gemini-nano-multimodal-input</code>, enable it too.</li>
        <li>Click <b>Relaunch</b>.</li>
        <li>Come back here and tap <b>Get on-device AI</b>. The model downloads once and needs some free disk space.</li>
      </ol>
      <p class="muted">Status from Chrome's Prompt API: <code>${esc(s)}</code></p>
    </details>`;
}

async function doDownload() {
  S.progress = 0;
  S.device = "downloading";
  renderChrome();
  try {
    S.device = await AI.startDeviceDownload((v) => {
      S.progress = v;
      renderChrome();
    });
    toast("On-device AI is ready 🎉");
  } catch (e) {
    toast(e.message || "Download didn't finish.");
    await refreshDevice();
  }
  S.progress = null;
  renderChrome();
  render();
}

// ---------- router ----------
function go(hash) {
  location.hash = hash;
}
window.addEventListener("hashchange", render);

function render() {
  const h = location.hash.replace(/^#\/?/, "");
  const [view, id] = h.split("/");
  const main = $("#view");
  if (view === "chat" && getAgent(id)) main.innerHTML = chatView(getAgent(id));
  else if (view === "build" && S.draft) main.innerHTML = buildView();
  else main.innerHTML = homeView();
  if (view === "chat") scrollChat();
}

// ---------- views ----------
function privacyPicker(name, value, compact = false) {
  return `<div class="seg ${compact ? "compact" : ""}" role="radiogroup" aria-label="Privacy">
    ${Object.entries(PRIVACY)
      .map(
        ([k, p]) => `<label class="seg-opt ${value === k ? "on" : ""} p-${k}">
        <input type="radio" name="${name}" value="${k}" ${value === k ? "checked" : ""} data-act="privacy" />
        <span class="seg-title">${p.icon} ${p.label}</span>${compact ? "" : `<span class="seg-sub">${esc(p.short)}</span>`}
      </label>`,
      )
      .join("")}
  </div>`;
}

function homeView() {
  const cards = S.agents
    .map(
      (a) => `<article class="agent card" style="--c:${esc(a.color || "#4f46e5")}">
      <button class="agent-open" data-act="open" data-id="${a.id}" aria-label="Open ${esc(a.name)}">
        <span class="emoji">${esc(a.emoji)}</span>
        <span class="agent-txt"><b>${esc(a.name)}</b><small>${esc(a.description || a.instructions.slice(0, 80))}</small></span>
      </button>
      <span class="ppill p-${a.privacy}">${PRIVACY[a.privacy].icon} ${PRIVACY[a.privacy].label}</span>
    </article>`,
    )
    .join("");
  return `
  <section class="hero card">
    <h1>Make your own AI helper in one line.</h1>
    <p class="lead">Describe it, answer two or three quick questions, and it's ready to chat. Sensitive helpers stay <b>on your computer</b>; others use the cloud only when it helps.</p>
    <form class="oneline" data-form="start">
      <label class="sr" for="desc">Describe your helper</label>
      <input id="desc" name="desc" required maxlength="200" placeholder="e.g. A coach that helps me stick to my budget" autocomplete="off" />
      <button class="btn big" type="submit">Build it ✨</button>
    </form>
    <p class="label">Where should it run?</p>
    ${privacyPicker("newPrivacy", S.newPrivacy || "hybrid")}
  </section>

  <section>
    <div class="row-head"><h2>My agents</h2>
      <label class="btn ghost small">📥 Import .agent<input type="file" accept=".agent,.json,application/json" data-act="import" hidden /></label>
    </div>
    <div class="grid">${cards || "<p class='muted'>No agents yet.</p>"}</div>
  </section>

  <section class="how card">
    <h2>How Agent Builder decides where AI runs</h2>
    <table>
      <thead><tr><th>What</th><th>Where</th><th>Why</th></tr></thead>
      <tbody>
        <tr><td>🔒 Private agents (journal, health notes)</td><td>Only on this device</td><td>Privacy: your words and notes never leave your computer.</td></tr>
        <tr><td>⚡ Hybrid agents (everyday helpers)</td><td>Device first, cloud if needed</td><td>Instant, free and offline-ready, but still works on any computer.</td></tr>
        <tr><td>☁️ Cloud-smart agents (homework, detail)</td><td>Cloud first, device when offline</td><td>Cloud first for longer, more detailed answers; never stuck without internet.</td></tr>
        <tr><td>✍️ Writing an agent's instructions</td><td>Cloud first (device for Private)</td><td>One-time, heavier job where quality matters most.</td></tr>
        <tr><td>❓ The quick setup questions</td><td>Device first</td><td>Short job; no need to wait for the network.</td></tr>
      </tbody>
    </table>
    <p class="muted">Every reply shows a badge: <span class="badge device">📱 On this device</span> or <span class="badge cloud">☁️ Cloud</span>.</p>
  </section>`;
}

function buildView() {
  const d = S.draft;
  const steps = ["Describe", "Questions", "Review"];
  const bar = `<ol class="steps">${steps.map((s, i) => `<li class="${i + 1 === d.step ? "on" : i + 1 < d.step ? "done" : ""}">${i + 1}. ${s}</li>`).join("")}</ol>`;
  const whereNote = (w, why) => (w ? `<p class="where">${badge(w)} <span class="muted">${esc(why || "")}</span></p>` : "");
  if (d.step === 2) {
    return `<section class="card build">${bar}
      <button class="link" data-act="home">← Back</button>
      <h1>${esc(d.description)}</h1>
      ${whereNote(d.qWhere, d.qWhy)}
      ${
        d.loading
          ? `<div class="thinking">Thinking of a few questions…</div>`
          : `<form data-form="answers">
        ${d.questions.map((q, i) => `<label class="q"><span>${esc(q)}</span><textarea name="a${i}" rows="2" placeholder="Your answer (optional)">${esc(d.answers?.[i] || "")}</textarea></label>`).join("")}
        <p class="label">Privacy</p>${privacyPicker("draftPrivacy", d.privacy, true)}
        <p class="muted small">${d.privacy === "private" ? "🔒 Private: your answers and the instructions are written on this device." : "✍️ The instructions are written by a cloud model for best quality (or on this device if you're offline)."}</p>
        <button class="btn big" type="submit">Write my agent ✍️</button>
      </form>`
      }
      ${d.error ? errorBox(d.error, d.retryable && "retryQuestions") : ""}
    </section>`;
  }
  // step 3: review
  return `<section class="card build">${bar}
    ${
      d.loading
        ? `<div class="thinking">Writing your agent's instructions…</div>`
        : `${whereNote(d.wWhere, d.wWhy)}
    <form data-form="save">
      <div class="two"><label>Emoji<input name="emoji" value="${esc(d.emoji)}" maxlength="4" class="emoji-in" /></label>
      <label class="grow">Name<input name="name" value="${esc(d.name)}" maxlength="40" required /></label></div>
      <label>Instructions <small class="muted">(edit anything)</small><textarea name="instructions" rows="10" required>${esc(d.instructions)}</textarea></label>
      <label>Example first messages <small class="muted">(one per line)</small><textarea name="starters" rows="3">${esc((d.starters || []).join("\n"))}</textarea></label>
      <p class="label">Privacy</p>${privacyPicker("draftPrivacy", d.privacy, true)}
      <div class="row"><button class="btn ghost" type="button" data-act="rewrite">↻ Write again</button><button class="btn big" type="submit">Save & test 💬</button></div>
    </form>`
    }
    ${d.error ? errorBox(d.error, d.retryable && "rewrite") : ""}
  </section>`;
}

function badge(where, extra = "") {
  return where === "device"
    ? `<span class="badge device" title="Ran on Gemini Nano in this browser">📱 On this device${extra}</span>`
    : `<span class="badge cloud" title="Ran on Gemini in the cloud via Firebase AI Logic">☁️ Cloud${extra}</span>`;
}

function errorBox(msg, retryAct) {
  return `<div class="err" role="alert">${esc(msg)}${retryAct ? ` <button class="btn small" data-act="${retryAct}">↻ Retry</button>` : ""}</div>`;
}

function chatView(a) {
  const msgs = S.chats[a.id] || [];
  const dev = msgs.filter((m) => m.where === "device").length;
  const cl = msgs.filter((m) => m.where === "cloud").length;
  const items = msgs
    .map((m, i) =>
      m.role === "user"
        ? `<div class="msg user"><p>${esc(m.text)}</p></div>`
        : m.role === "error"
          ? `<div class="msg sys">${esc(m.text)}${m.retry ? ` <button class="btn small" data-act="retry" data-i="${i}">↻ Retry</button>` : ""}${m.kind === "need-download" ? ` <button class="btn small" data-act="download">⬇️ Get on-device AI</button>` : ""}${m.kind === "no-device" || m.kind === "no-path" ? ` <button class="btn ghost small" data-act="showDevice">How to turn on on-device AI</button>` : ""}</div>`
          : `<div class="msg bot" data-i="${i}"><p>${esc(m.text) || "<span class='dots'>…</span>"}</p>${m.where ? `<div class="meta">${badge(m.where)}<span class="muted">${esc(m.model || "")}${m.ms ? ` · ${(m.ms / 1000).toFixed(1)}s` : ""}${m.why ? ` · ${esc(m.why)}` : ""}</span></div>` : ""}</div>`,
    )
    .join("");
  const empty = !msgs.length
    ? `<div class="empty"><span class="emoji big">${esc(a.emoji)}</span><p>${esc(a.description || "Say hello!")}</p>
      <div class="chips">${(a.starters || []).map((s) => `<button class="chip" data-act="starter" data-text="${esc(s)}">${esc(s)}</button>`).join("")}</div></div>`
    : "";
  const kn = (a.knowledge || []).length;
  return `<section class="chat card" data-agent="${a.id}">
    <div class="chat-top">
      <button class="link" data-act="home" aria-label="Back to my agents">←</button>
      <span class="emoji">${esc(a.emoji)}</span>
      <div class="grow"><h1>${esc(a.name)}</h1><small class="muted">${esc(PRIVACY[a.privacy].short)}</small></div>
    </div>
    ${privacyPicker("agentPrivacy", a.privacy, true)}
    <div class="tools">
      <button class="btn ghost small" data-act="notes">📎 Notes${kn ? ` (${kn})` : ""}</button>
      <button class="btn ghost small" data-act="edit">✏️ Edit</button>
      <button class="btn ghost small" data-act="export">📤 Export .agent</button>
      <button class="btn ghost small" data-act="clear">🧹 Clear chat</button>
      <span class="stats muted">${msgs.length ? `This chat: <b>${dev}</b> on device · <b>${cl}</b> cloud` : ""}</span>
    </div>
    <div class="msgs" id="msgs" aria-live="polite">${empty}${items}</div>
    <form class="composer" data-form="send">
      <label class="sr" for="msgIn">Message</label>
      <textarea id="msgIn" name="text" rows="1" placeholder="Type a message…" required></textarea>
      <button class="btn" type="submit" ${S.busy ? "disabled" : ""}>Send</button>
    </form>
  </section>`;
}

function scrollChat() {
  const m = $("#msgs");
  if (m) m.scrollTop = m.scrollHeight;
}

// ---------- modals ----------
function openModal(html) {
  const m = $("#modal");
  m.innerHTML = `<div class="sheet card">${html}</div>`;
  m.hidden = false;
  const f = m.querySelector("input,textarea,button");
  f && f.focus();
}
function closeModal() {
  $("#modal").hidden = true;
  $("#modal").innerHTML = "";
}

function notesModal(a) {
  const docs = a.knowledge || [];
  const note =
    a.privacy === "private"
      ? "🔒 This agent is Private: your notes are used on this device only and never leave your computer."
      : a.privacy === "hybrid"
        ? "⚡ Hybrid: notes are used on this device when on-device AI is ready. If it isn't, the relevant parts are sent with your question to the cloud model. Switch to Private to keep them local."
        : "☁️ Cloud-smart: the relevant parts of your notes are sent with your question to the cloud model.";
  openModal(`<h2>📎 Knowledge pack</h2>
    <p class="muted">Paste notes or load .txt files. ${esc(a.name)} will use them when they're relevant.</p>
    <p class="privnote p-${a.privacy}">${note}</p>
    <ul class="docs">${docs.map((d, i) => `<li><b>${esc(d.name)}</b> <small class="muted">${d.text.length.toLocaleString("en-US")} chars</small><button class="link" data-act="rmdoc" data-i="${i}">Remove</button></li>`).join("") || "<li class='muted'>No notes yet.</li>"}</ul>
    <form data-form="addnote">
      <label>Name<input name="name" placeholder="e.g. My allergies" maxlength="60" /></label>
      <label>Notes<textarea name="text" rows="5" placeholder="Paste text here"></textarea></label>
      <div class="row"><label class="btn ghost small">📄 Load .txt<input type="file" accept=".txt,text/plain" multiple data-act="loadtxt" hidden /></label>
      <button class="btn" type="submit">Add notes</button></div>
    </form>
    <div class="row end"><button class="btn ghost" data-act="closeModal">Done</button></div>`);
}

function exportModal(a) {
  const hasNotes = (a.knowledge || []).length > 0;
  openModal(`<h2>📤 Export ${esc(a.name)}</h2>
    <p class="muted">Saves a <code>.agent</code> file you can share or open in Agent Builder on Android or the web. No keys or passwords are ever put in it.</p>
    ${hasNotes ? `<label class="check"><input type="checkbox" id="inclNotes" /> Include my notes ${a.privacy === "private" ? "<b>(this is a Private agent, so think twice)</b>" : ""}</label>` : ""}
    <div class="row end"><button class="btn ghost" data-act="closeModal">Cancel</button><button class="btn" data-act="doExport" data-id="${a.id}">⬇️ Download</button></div>`);
}

function editModal(a) {
  openModal(`<h2>✏️ Edit ${esc(a.name)}</h2>
    <form data-form="editagent" data-id="${a.id}">
      <div class="two"><label>Emoji<input name="emoji" value="${esc(a.emoji)}" maxlength="4" class="emoji-in" /></label>
      <label class="grow">Name<input name="name" value="${esc(a.name)}" maxlength="40" required /></label></div>
      <label>Instructions<textarea name="instructions" rows="9" required>${esc(a.instructions)}</textarea></label>
      <div class="row"><button class="btn danger ghost" type="button" data-act="delete" data-id="${a.id}">Delete agent</button><span class="grow"></span>
      <button class="btn ghost" type="button" data-act="closeModal">Cancel</button><button class="btn" type="submit">Save</button></div>
    </form>`);
}

// ---------- actions ----------
async function startBuild(description, privacy) {
  S.draft = { step: 2, description, privacy: privacy || S.newPrivacy || "hybrid", loading: true, questions: [] };
  go("#/build");
  render();
  try {
    const r = await AI.askQuestions({ description, privacy: S.draft.privacy });
    Object.assign(S.draft, { questions: r.questions, qWhere: r.where, qWhy: r.why, loading: false, error: null });
  } catch (e) {
    Object.assign(S.draft, { questions: real.DEFAULT_QUESTIONS, loading: false, error: e.message + " You can still answer these questions.", retryable: !!e.retryable });
  }
  render();
}

async function writeDraft() {
  const d = S.draft;
  d.step = 3;
  d.loading = true;
  d.error = null;
  render();
  try {
    const r = await AI.writeAgent({ description: d.description, answers: d.questions.map((q, i) => ({ q, a: d.answers?.[i] || "" })), privacy: d.privacy });
    Object.assign(d, { name: r.name, emoji: r.emoji, instructions: r.instructions, starters: r.starters, wWhere: r.where, wWhy: r.why, loading: false });
  } catch (e) {
    Object.assign(d, { loading: false, error: e.message, retryable: !!e.retryable, name: d.name || "My helper", emoji: d.emoji || "🤖", instructions: d.instructions || "" });
  }
  render();
}

async function send(a, text) {
  if (S.busy || !text.trim()) return;
  const msgs = (S.chats[a.id] = S.chats[a.id] || []);
  const history = msgs.filter((m) => m.role === "user" || (m.role === "bot" && m.text));
  msgs.push({ role: "user", text });
  const bot = { role: "bot", text: "" };
  msgs.push(bot);
  S.busy = true;
  render();
  try {
    const prompt = buildPrompt(a, history, text);
    const r = await AI.chat({
      prompt,
      privacy: a.privacy,
      onText: (t) => {
        bot.text = t;
        const el = $(`.msg.bot[data-i="${msgs.indexOf(bot)}"] p`);
        if (el) el.textContent = t;
        scrollChat();
      },
    });
    Object.assign(bot, { text: r.text, where: r.where, model: r.model, ms: r.ms, why: r.why });
  } catch (e) {
    // Never leave the "…" placeholder behind: swap it for the error, with a
    // Retry button when trying again could help (busy, timeout, quota…).
    msgs.splice(msgs.indexOf(bot), 1, { role: "error", text: e.message, kind: e.kind, retry: e.retryable ? text : null });
  }
  S.busy = false;
  saveChats(S.chats);
  render();
  $("#msgIn")?.focus();
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const l = document.createElement("a");
  l.href = url;
  l.download = name;
  document.body.appendChild(l);
  l.click();
  l.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- events ----------
document.addEventListener("click", (ev) => {
  const t = ev.target.closest("[data-act]");
  if (!t || t.tagName === "INPUT") return;
  const act = t.dataset.act;
  const chatEl = $(".chat");
  const a = chatEl && getAgent(chatEl.dataset.agent);
  switch (act) {
    case "closeDevice":
      $("#devicePanel").hidden = true;
      renderChrome();
      break;
    case "download":
      doDownload();
      break;
    case "showDevice":
      $("#devicePanel").hidden = false;
      renderChrome();
      $("#devicePanel details")?.setAttribute("open", "");
      $("#devicePanel").scrollIntoView({ behavior: "smooth" });
      break;
    case "home":
      go("#/");
      break;
    case "open":
      go("#/chat/" + t.dataset.id);
      break;
    case "starter":
      if (a) send(a, t.dataset.text);
      break;
    case "notes":
      notesModal(a);
      break;
    case "export":
      exportModal(a);
      break;
    case "edit":
      editModal(a);
      break;
    case "clear":
      if (a && confirm("Clear this chat?")) {
        delete S.chats[a.id];
        saveChats(S.chats);
        render();
      }
      break;
    case "rmdoc": {
      a.knowledge.splice(Number(t.dataset.i), 1);
      persist();
      notesModal(a);
      render();
      break;
    }
    case "closeModal":
      closeModal();
      break;
    case "doExport": {
      const ag = getAgent(t.dataset.id);
      const incl = !!$("#inclNotes")?.checked;
      download(slug(ag.name) + ".agent", JSON.stringify(toFile(ag, { includeKnowledge: incl }), null, 2));
      closeModal();
      toast("Saved " + slug(ag.name) + ".agent");
      break;
    }
    case "delete": {
      if (!confirm("Delete this agent and its chat?")) break;
      S.agents = S.agents.filter((x) => x.id !== t.dataset.id);
      delete S.chats[t.dataset.id];
      persist();
      saveChats(S.chats);
      closeModal();
      go("#/");
      break;
    }
    case "rewrite":
      writeDraft();
      break;
    case "retryQuestions":
      if (S.draft) startBuild(S.draft.description, S.draft.privacy);
      break;
    case "retry": {
      // Re-send the message whose answer failed: drop the failed pair first.
      const msgs = a && S.chats[a.id];
      const i = Number(t.dataset.i);
      const m = msgs && msgs[i];
      if (!m || !m.retry || S.busy) break;
      msgs.splice(msgs[i - 1] && msgs[i - 1].role === "user" ? i - 1 : i, msgs[i - 1] && msgs[i - 1].role === "user" ? 2 : 1);
      send(a, m.retry);
      break;
    }
  }
});

$("#devPill").addEventListener("click", () => {
  const p = $("#devicePanel");
  p.hidden = !p.hidden;
  renderChrome();
});
$("#modal").addEventListener("click", (e) => {
  if (e.target.id === "modal") closeModal();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("#modal").hidden) closeModal();
  if (e.key === "Enter" && !e.shiftKey && e.target.id === "msgIn") {
    e.preventDefault();
    e.target.form.requestSubmit();
  }
});

document.addEventListener("change", async (ev) => {
  const t = ev.target;
  if (t.dataset.act === "privacy") {
    const v = t.value;
    if (t.name === "newPrivacy") S.newPrivacy = v;
    if (t.name === "draftPrivacy" && S.draft) {
      // keep typed answers / edits before re-render
      captureDraftForm();
      S.draft.privacy = v;
    }
    if (t.name === "agentPrivacy") {
      const a = getAgent($(".chat").dataset.agent);
      a.privacy = v;
      persist();
      toast(`${PRIVACY[v].icon} ${a.name} is now ${PRIVACY[v].label}`);
    }
    render();
  }
  if (t.dataset.act === "import" && t.files[0]) {
    try {
      const ag = fromFile(await t.files[0].text());
      S.agents.unshift(ag);
      persist();
      toast(`Imported ${ag.name}`);
      go("#/chat/" + ag.id);
    } catch (e) {
      toast(e.message);
    }
    t.value = "";
  }
  if (t.dataset.act === "loadtxt") {
    const a = getAgent($(".chat").dataset.agent);
    for (const f of t.files) {
      if (f.size > 2_000_000) {
        toast(f.name + " is too big (2 MB max).");
        continue;
      }
      (a.knowledge = a.knowledge || []).push({ name: f.name.replace(/\.txt$/i, ""), text: await f.text() });
    }
    persist();
    notesModal(a);
    render();
  }
});

function captureDraftForm() {
  const f = $("form[data-form=answers]") || $("form[data-form=save]");
  if (!f || !S.draft) return;
  const fd = new FormData(f);
  if (f.dataset.form === "answers") S.draft.answers = S.draft.questions.map((_, i) => fd.get("a" + i) || "");
  else ["name", "emoji", "instructions"].forEach((k) => (S.draft[k] = fd.get(k)));
  if (f.dataset.form === "save") S.draft.starters = String(fd.get("starters") || "").split("\n").map((s) => s.trim()).filter(Boolean);
}

document.addEventListener("submit", (ev) => {
  const f = ev.target;
  ev.preventDefault();
  const fd = new FormData(f);
  switch (f.dataset.form) {
    case "start":
      startBuild(String(fd.get("desc")).trim());
      break;
    case "answers":
      captureDraftForm();
      writeDraft();
      break;
    case "save": {
      captureDraftForm();
      const d = S.draft;
      const ag = {
        id: newId(),
        name: d.name.trim(),
        emoji: d.emoji || "🤖",
        color: "#4f46e5",
        privacy: d.privacy,
        description: d.description,
        instructions: d.instructions.trim(),
        starters: d.starters || [],
        knowledge: [],
        created: new Date().toISOString(),
      };
      S.agents.unshift(ag);
      persist();
      S.draft = null;
      toast(`${ag.emoji} ${ag.name} is ready`);
      go("#/chat/" + ag.id);
      break;
    }
    case "send": {
      const a = getAgent($(".chat").dataset.agent);
      send(a, String(fd.get("text")));
      break;
    }
    case "addnote": {
      const a = getAgent($(".chat").dataset.agent);
      const text = String(fd.get("text") || "").trim();
      if (!text) return toast("Paste some notes first.");
      (a.knowledge = a.knowledge || []).push({ name: String(fd.get("name") || "").trim() || "Notes", text });
      persist();
      notesModal(a);
      render();
      break;
    }
    case "editagent": {
      const a = getAgent(f.dataset.id);
      a.name = String(fd.get("name")).trim();
      a.emoji = String(fd.get("emoji")).trim() || a.emoji;
      a.instructions = String(fd.get("instructions")).trim();
      persist();
      closeModal();
      render();
      break;
    }
  }
});

window.addEventListener("online", renderChrome);
window.addEventListener("offline", renderChrome);

// ---------- boot ----------
if (MOCK) $("#mockBanner").hidden = false;
else if (!isConfigured()) {
  const n = $("#setupNotice");
  n.hidden = false;
  n.innerHTML = "⚙️ <b>Developer setup needed:</b> this copy isn't connected to a Firebase project yet. Paste your Firebase web config and reCAPTCHA site key into <code>src/config.js</code> (see README).";
}
renderChrome();
render();
refreshDevice();
// Chrome may finish a background download while the app is open.
setInterval(() => {
  if (S.device !== "available" && S.progress == null) refreshDevice();
}, 15000);
if (import.meta.env.DEV) console.info("[Agent Builder] engine:", MOCK ? "DEMO MOCK (no AI)" : "Firebase AI Logic", "| App Check:", appCheckMode);

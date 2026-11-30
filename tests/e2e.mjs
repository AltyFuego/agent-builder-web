// End-to-end test of the REAL Firebase AI Logic SDK code path in headless
// Chromium. Chrome's Prompt API is replaced by a fake `LanguageModel`, and the
// Firebase AI Logic + App Check endpoints are intercepted, so we can check
// which path each request takes without a real Firebase project.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Run from the repo root:  npm run test:e2e
// Needs:  npm i -D playwright && npx playwright install chromium
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHOTS = ROOT + "/docs/screenshots";
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 4173;
const URL = `http://localhost:${PORT}/`;

const server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort", "--host", "localhost"], { cwd: ROOT + "/.testbuild", stdio: "pipe" });
await new Promise((r) => setTimeout(r, 2500));

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};

const FAKE_NANO = (status) => `
(() => {
  window.__nanoStatus = ${JSON.stringify(status)};
  window.__nanoCalls = [];
  if (window.__nanoStatus === "no-api") { Object.defineProperty(window, "LanguageModel", { value: undefined, configurable: true, writable: true }); return; }
  window.LanguageModel = {
    async availability() { return window.__nanoStatus; },
    async create(opts) {
      if (window.__nanoStatus !== "available" && opts && opts.monitor) {
        const listeners = [];
        opts.monitor({ addEventListener: (t, f) => listeners.push(f) });
        window.__nanoStatus = "downloading";
        for (let i = 1; i <= 5; i++) { await new Promise(r => setTimeout(r, 150)); listeners.forEach(f => f({ loaded: i / 5 })); }
        window.__nanoStatus = "available";
      }
      return {
        async prompt(msgs, popts) {
          const text = msgs.map(m => m.content.map(c => c.value).join("")).join("\\n");
          window.__nanoCalls.push({ kind: "prompt", text, constraint: !!(popts && popts.responseConstraint) });
          const props = popts && popts.responseConstraint && popts.responseConstraint.properties || {};
          if (props.questions) return JSON.stringify({ questions: ["Who is it for?", "What tone do you like?", "Anything it must never do?"] });
          if (props.instructions) return JSON.stringify({ name: "Nano Diary Pal", emoji: "🌙", instructions: "You are a private diary helper written on-device.", starters: ["Hi"] });
          return "Nano reply.";
        },
        promptStreaming(msgs) {
          const text = msgs.map(m => m.content.map(c => c.value).join("")).join("\\n");
          window.__nanoCalls.push({ kind: "stream", text });
          const parts = ["Hello ", "from ", "Gemini Nano ", "on this device."];
          return new ReadableStream({ async start(c) { for (const p of parts) { await new Promise(r => setTimeout(r, 30)); c.enqueue(p); } c.close(); } });
        },
        destroy() {},
      };
    },
  };
})();`;

async function newPage(browser, { status = "available", viewport = { width: 1280, height: 900 }, mobile = false } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, acceptDownloads: true });
  const cloudCalls = [];
  const appCheckCalls = [];
  await ctx.addInitScript(FAKE_NANO(status));
  await ctx.route(/recaptcha|gstatic\.com\/recaptcha/, (r) => r.abort());
  await ctx.route(/content-firebaseappcheck\.googleapis\.com/, async (r) => {
    appCheckCalls.push(r.request().url());
    await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ token: "fake-app-check-token", ttl: "3600s" }) });
  });
  await ctx.route(/firebasevertexai\.googleapis\.com/, async (r) => {
    const req = r.request();
    const body = JSON.parse(req.postData() || "{}");
    const url = req.url();
    const model = (url.match(/models\/([^:]+):/) || [])[1];
    const call = { url, model, appCheck: req.headers()["x-firebase-appcheck"], body };
    cloudCalls.push(call);
    const wantsJSON = body.generationConfig && body.generationConfig.responseMimeType === "application/json";
    const schemaProps = (body.generationConfig && body.generationConfig.responseSchema && body.generationConfig.responseSchema.properties) || {};
    let text = "Hello from Gemini in the cloud.";
    if (wantsJSON && schemaProps.questions) text = JSON.stringify({ questions: ["Cloud Q1?", "Cloud Q2?"] });
    if (wantsJSON && schemaProps.instructions)
      text = JSON.stringify({ name: "Budget Buddy", emoji: "💰", instructions: "You are Budget Buddy, a friendly coach who helps the user stick to a monthly budget. Ask about income and fixed costs first, then suggest simple weekly limits. Never give investment advice.", starters: ["Help me plan this month", "I overspent on food", "How do I save for a trip?"] });
    const resp = { candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP", index: 0 }] };
    if (url.includes("streamGenerateContent")) {
      const half = Math.ceil(text.length / 2);
      const mk = (t) => `data: ${JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: t }] }, index: 0 }] })}\r\n\r\n`;
      await r.fulfill({ status: 200, contentType: "text/event-stream", body: mk(text.slice(0, half)) + mk(text.slice(half)) });
    } else {
      await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(resp) });
    }
  });
  const page = await ctx.newPage();
  const logs = [];
  page.on("console", (m) => logs.push(m.type() + ": " + m.text()));
  page.on("pageerror", (e) => logs.push("PAGEERROR: " + e.message));
  await page.goto(URL);
  await page.waitForTimeout(600);
  return { ctx, page, cloudCalls, appCheckCalls, logs };
}

const lastBadge = (page) => page.locator(".msg.bot .badge").last().innerText();
async function sendMsg(page, text) {
  await page.fill("#msgIn", text);
  await page.click(".composer button");
  await page.waitForFunction(() => !document.querySelector(".composer button").disabled, null, { timeout: 15000 });
  await page.waitForTimeout(200);
}
async function openAgent(page, name) {
  await page.goto(URL);
  await page.waitForTimeout(300);
  await page.click(`.agent-open:has-text("${name}")`);
  await page.waitForSelector(".chat");
}

const browser = await chromium.launch();
try {
  // ---------- A: Nano available, online ----------
  {
    const { ctx, page, cloudCalls, appCheckCalls, logs } = await newPage(browser);
    await page.screenshot({ path: SHOTS + "/01-home-desktop.png", fullPage: true });
    check("Device pill shows ready", (await page.innerText("#devPill")).includes("ready"));
    check("No setup notice with config filled", await page.locator("#setupNotice").isHidden());

    await openAgent(page, "Recipe Helper");
    await sendMsg(page, "I have eggs, spinach and rice");
    check("Hybrid agent ran on device", (await lastBadge(page)).includes("On this device"));
    check("Hybrid on-device: no cloud call", cloudCalls.length === 0, `cloud calls: ${cloudCalls.length}`);
    const nanoCalls = await page.evaluate(() => window.__nanoCalls);
    check("Prompt includes agent instructions", nanoCalls.some((c) => c.text.includes("home-cooking helper") && c.text.includes("eggs, spinach")));

    await openAgent(page, "Homework Explainer");
    await sendMsg(page, "Why do we need common denominators?");
    check("Cloud-smart agent ran in cloud", (await lastBadge(page)).includes("Cloud"));
    const c = cloudCalls.at(-1);
    check("Cloud-smart used gemini-3.5-flash-lite via Firebase AI Logic", c && c.model === "gemini-3.5-flash-lite" && c.body.generationConfig.maxOutputTokens === 2048, c && c.url.split("?")[0]);
    check("Cloud request carried App Check token", c && c.appCheck === "fake-app-check-token", `header=${c && c.appCheck}`);
    check("App Check debug exchange happened", appCheckCalls.some((u) => u.includes("exchangeDebugToken")));
    await page.screenshot({ path: SHOTS + "/02-chat-cloud.png", fullPage: true });

    // ---------- C: go offline ----------
    await ctx.setOffline(true);
    await page.waitForTimeout(300);
    check("Offline banner visible", await page.locator("#offlineBanner").isVisible());
    const before = cloudCalls.length;
    await sendMsg(page, "Explain fractions offline please");
    check("Offline: Cloud-smart switched to device", (await lastBadge(page)).includes("On this device"));
    check("Offline: no cloud attempt", cloudCalls.length === before);
    check("Stats show device + cloud counts", (await page.innerText(".stats")).includes("1 on device"));
    await page.screenshot({ path: SHOTS + "/03-chat-offline-badge-switch.png", fullPage: true });
    await ctx.setOffline(false);

    // private journal on device
    await openAgent(page, "Private Journal Coach");
    const b2 = cloudCalls.length;
    await sendMsg(page, "Today was a lot. Can I vent?");
    check("Private agent ran on device", (await lastBadge(page)).includes("On this device"));
    check("Private agent: zero cloud calls", cloudCalls.length === b2);

    // knowledge pack
    await page.click('[data-act="notes"]');
    await page.fill('form[data-form="addnote"] input[name="name"]', "My meds");
    await page.fill('form[data-form="addnote"] textarea[name="text"]', "I take vitamin D every morning.\n\nI sleep badly when I drink coffee after 3pm.");
    await page.click('form[data-form="addnote"] button[type="submit"]');
    check("Private notes note says never leaves device", (await page.innerText(".privnote")).includes("never leave"));
    await page.screenshot({ path: SHOTS + "/04-knowledge-private.png" });
    await page.click('[data-act="closeModal"]');
    await sendMsg(page, "Why do I sleep badly? coffee");
    const nc = await page.evaluate(() => window.__nanoCalls.at(-1));
    check("Notes included in on-device prompt", nc.text.includes("coffee after 3pm"));
    check("Private + notes: still zero cloud calls", cloudCalls.length === b2);

    // export / import
    await page.click('[data-act="export"]');
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click('[data-act="doExport"]')]);
    const file = await dl.path();
    const j = JSON.parse(fs.readFileSync(file, "utf8"));
    fs.copyFileSync(file, ROOT + "/examples/private-journal-coach.agent");
    check("Export format agent-builder/1", j.format === "agent-builder/1");
    check("Export excludes notes by default", Array.isArray(j.knowledge) && j.knowledge.length === 0);
    check("Export has no key-like fields", !/api[_-]?key|secret|password|token/i.test(JSON.stringify(j)));
    check("Export keeps privacy", j.settings.privacy === "private");
    const tampered = { ...j, name: "Imported Coach", apiKey: "sk-should-be-dropped" };
    fs.writeFileSync("/tmp/import.agent", JSON.stringify(tampered));
    await page.goto(URL);
    await page.setInputFiles('input[data-act="import"]', "/tmp/import.agent");
    await page.waitForSelector(".chat");
    check("Import opens chat", (await page.innerText(".chat h1")).includes("Imported Coach"));
    const stored = await page.evaluate(() => localStorage.getItem("ab.agents.v1"));
    check("Imported agent has no apiKey stored", !stored.includes("sk-should-be-dropped"));

    // ---------- E: build flow (hybrid) ----------
    await page.goto(URL);
    await page.fill("#desc", "A coach that helps me stick to my budget");
    await page.click('form[data-form="start"] button');
    await page.waitForSelector('form[data-form="answers"]');
    check("Questions generated on device (quick job)", (await page.innerText(".where")).includes("On this device"));
    await page.screenshot({ path: SHOTS + "/05-build-questions.png", fullPage: true });
    await page.fill('textarea[name="a0"]', "Me, I'm a nurse with shifts");
    const bw = cloudCalls.length;
    await page.click('form[data-form="answers"] button[type="submit"]');
    await page.waitForSelector('form[data-form="save"]');
    const wcall = cloudCalls.slice(bw).at(-1);
    check("Instructions written in cloud (gemini-3.5-flash-lite, JSON schema)", wcall && wcall.model === "gemini-3.5-flash-lite" && wcall.body.generationConfig.responseMimeType === "application/json", wcall && wcall.model);
    check("Writer prompt includes the user's answer", wcall && JSON.stringify(wcall.body).includes("nurse with shifts"));
    check("Review shows AI name", (await page.inputValue('input[name="name"]')) === "Budget Buddy");
    await page.screenshot({ path: SHOTS + "/06-build-review.png", fullPage: true });
    await page.click('form[data-form="save"] button[type="submit"]');
    await page.waitForSelector(".chat");
    check("Saved agent opens with starter chips", (await page.locator(".chip").count()) === 3);
    await page.screenshot({ path: SHOTS + "/07-new-agent-chat.png", fullPage: true });

    // ---------- F: private build flow ----------
    await page.goto(URL);
    await page.click('label.p-private');
    await page.fill("#desc", "A diary that tracks my mood and health symptoms");
    const bp = cloudCalls.length;
    await page.click('form[data-form="start"] button');
    await page.waitForSelector('form[data-form="answers"]');
    await page.click('form[data-form="answers"] button[type="submit"]');
    await page.waitForSelector('form[data-form="save"]');
    check("Private build: zero cloud calls (questions + instructions on device)", cloudCalls.length === bp);
    check("Private build: writer badge says device", (await page.innerText(".where")).includes("On this device"));

    // console errors
    // net::ERR_FAILED lines are the requests this test aborts on purpose (reCAPTCHA script, offline).
    const errs = logs.filter((l) => (l.startsWith("PAGEERROR") || l.startsWith("error")) && !l.includes("net::ERR_FAILED") && !l.includes("ERR_INTERNET_DISCONNECTED"));
    check("No page errors (scenario A)", errs.length === 0, errs.slice(0, 3).join(" | "));
    await ctx.close();
  }

  // ---------- D: no on-device API (e.g. other browser) ----------
  {
    const { ctx, page, cloudCalls } = await newPage(browser, { status: "no-api" });
    check("Device pill says no on-device AI", (await page.innerText("#devPill")).includes("No on-device"));
    await openAgent(page, "Private Journal Coach");
    await sendMsg(page, "secret diary entry");
    check("Private agent blocked without Nano", (await page.innerText(".msg.sys")).includes("only runs on this device"));
    check("Private agent without Nano: zero cloud calls (SDK would silently use cloud)", cloudCalls.length === 0);
    await page.screenshot({ path: SHOTS + "/08-private-blocked.png", fullPage: true });
    await openAgent(page, "Recipe Helper");
    await sendMsg(page, "eggs and rice");
    check("Hybrid without Nano falls back to cloud", (await lastBadge(page)).includes("Cloud"));
    check("Hybrid fallback uses gemini-3.5-flash-lite", cloudCalls.at(-1).model === "gemini-3.5-flash-lite");
    await ctx.setOffline(true);
    await page.waitForTimeout(200);
    await sendMsg(page, "still there?");
    check("Offline + no Nano: friendly no-path message", (await page.innerText(".msg.sys")).includes("offline"));
    await page.screenshot({ path: SHOTS + "/09-offline-no-path.png", fullPage: true });
    await ctx.close();
  }

  // ---------- I: download flow ----------
  {
    const { ctx, page } = await newPage(browser, { status: "downloadable" });
    check("Device panel auto-opens when downloadable", await page.locator("#devicePanel").isVisible());
    await page.screenshot({ path: SHOTS + "/10-device-downloadable.png", fullPage: true });
    await page.click('#devicePanel [data-act="download"]');
    await page.waitForFunction(() => document.querySelector("#devPill").innerText.includes("ready"), null, { timeout: 15000 });
    check("Download via initializeDeviceModel reaches ready", true);
    await ctx.close();
  }

  // ---------- mock mode must be impossible in a production build ----------
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(URL + "?mock=1");
    await page.waitForTimeout(500);
    check("?mock=1 is ignored in production builds", await page.locator("#mockBanner").isHidden());
    await ctx.close();
  }

  // ---------- mobile screenshots ----------
  {
    const { ctx, page } = await newPage(browser, { viewport: { width: 390, height: 844 }, mobile: true });
    await page.screenshot({ path: SHOTS + "/11-home-mobile.png", fullPage: true });
    await openAgent(page, "Homework Explainer");
    await sendMsg(page, "Explain photosynthesis like I'm 11");
    await ctx.setOffline(true);
    await page.waitForTimeout(200);
    await sendMsg(page, "And offline?");
    await page.screenshot({ path: SHOTS + "/12-chat-mobile-offline.png", fullPage: true });
    await ctx.close();
  }
} catch (e) {
  check("Test run crashed", false, e.stack);
} finally {
  await browser.close();
  server.kill();
}
fs.writeFileSync(ROOT + "/tests/results.json", JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);

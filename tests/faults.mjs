// Fault-injection test: what the user sees when the CLOUD side misbehaves.
// Runs the real Firebase AI Logic SDK against intercepted endpoints (no real
// Firebase project), with a fake Chrome `LanguageModel`.
//   npm run test:faults   (builds .testbuild first, like test:e2e)
// Checks: a stalled cloud call ends in a visible timeout + Retry (no endless
// "…"); a 500 "high demand" error is shown with Retry and Retry works; a
// cloud error never falls back to an on-device model that is only
// "downloadable" (and never starts a download); a real fallback still happens
// when Nano IS available; an empty cloud answer is reported, not left as "…".
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 4174;
const URL = `http://localhost:${PORT}/`;
const server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort", "--host", "localhost"], { cwd: ROOT + "/.testbuild", stdio: "pipe" });
await new Promise((r) => setTimeout(r, 2500));

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};

const FAKE_NANO = (status) => `
(() => {
  window.__nanoStatus = ${JSON.stringify(status)};
  window.__creates = 0;
  window.LanguageModel = {
    async availability() { return window.__nanoStatus; },
    async create() {
      window.__creates++;
      if (window.__nanoStatus !== "available") return new Promise(() => {}); // a download that never finishes
      return {
        async prompt() { return JSON.stringify({ name: "Nano Pal", emoji: "🌙", instructions: "You are on-device.", starters: [] }); },
        promptStreaming() {
          return new ReadableStream({ start(c) { c.enqueue("Answer from Gemini Nano."); c.close(); } });
        },
        destroy() {},
      };
    },
  };
})();`;

// plan: array of behaviours for successive cloud calls: "hang" | "busy" | "empty" | "ok"
async function newPage(browser, status, plan) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(FAKE_NANO(status));
  await ctx.route(/recaptcha|gstatic\.com\/recaptcha/, (r) => r.abort());
  await ctx.route(/content-firebaseappcheck\.googleapis\.com/, (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ token: "fake", ttl: "3600s" }) }),
  );
  const calls = [];
  await ctx.route(/firebasevertexai\.googleapis\.com/, async (r) => {
    const url = r.request().url();
    const how = plan[calls.length] || "ok";
    calls.push({ how, model: (url.match(/models\/([^:]+):/) || [])[1] });
    if (how === "hang") return; // never answer
    if (how === "busy")
      return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: 500, message: "This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.", status: "INTERNAL" } }) });
    const body = JSON.parse(r.request().postData() || "{}");
    const props = body.generationConfig?.responseSchema?.properties || {};
    let text = how === "empty" ? "" : "Hello from Gemini in the cloud.";
    if (how !== "empty" && props.questions) text = JSON.stringify({ questions: ["Cloud Q1?", "Cloud Q2?"] });
    if (how !== "empty" && props.instructions) text = JSON.stringify({ name: "Cloud Pal", emoji: "☁️", instructions: "You are written in the cloud.", starters: ["Hi"] });
    const cand = { content: { role: "model", parts: text ? [{ text }] : [] }, finishReason: how === "empty" ? "MAX_TOKENS" : "STOP", index: 0 };
    if (url.includes("streamGenerateContent")) return r.fulfill({ status: 200, contentType: "text/event-stream", body: `data: ${JSON.stringify({ candidates: [cand] })}\r\n\r\n` });
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ candidates: [cand] }) });
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(URL);
  await page.waitForTimeout(500);
  return { ctx, page, calls, errs };
}
async function openAgent(page, name) {
  await page.goto(URL);
  await page.waitForTimeout(300);
  await page.click(`.agent-open:has-text("${name}")`);
  await page.waitForSelector(".chat");
}
async function sendMsg(page, text, timeout = 15000) {
  await page.fill("#msgIn", text);
  await page.click(".composer button");
  await page.waitForFunction(() => !document.querySelector(".composer button").disabled, null, { timeout });
  await page.waitForTimeout(200);
}
const lastSys = (page) => page.locator(".msg.sys").last().innerText().catch(() => "");
const lastBadge = (page) => page.locator(".msg.bot .badge").last().innerText().catch(() => "");
const dots = (page) => page.locator(".msg.bot .dots").count();

const browser = await chromium.launch();
try {
  // 1. Cloud stalls, Nano only downloadable -> visible timeout + Retry, no download started
  {
    const { ctx, page, calls, errs } = await newPage(browser, "downloadable", ["hang", "ok"]);
    await openAgent(page, "Homework Explainer");
    const t0 = Date.now();
    await sendMsg(page, "Why do we need common denominators?", 60000);
    const secs = (Date.now() - t0) / 1000;
    check("Stalled cloud call ends with a timeout message", /No answer after 45 seconds/.test(await lastSys(page)), `${secs.toFixed(1)}s`);
    check("No endless … placeholder after timeout", (await dots(page)) === 0);
    check("Timeout shows a Retry button", await page.locator('.msg.sys [data-act="retry"]').isVisible());
    check("No on-device download started by the fallback", (await page.evaluate(() => window.__creates)) === 0);
    await page.click('.msg.sys [data-act="retry"]');
    await page.waitForFunction(() => !document.querySelector(".composer button").disabled, null, { timeout: 15000 });
    await page.waitForTimeout(200);
    check("Retry gets a cloud answer", (await lastBadge(page)).includes("Cloud"), `calls=${calls.length}`);
    check("Retry removed the failed attempt", (await page.locator(".msg.sys").count()) === 0 && (await page.locator(".msg.user").count()) === 1);
    check("No page errors (1)", errs.length === 0, errs.join(" | "));
    await ctx.close();
  }
  // 2. 500 high demand, Nano downloadable -> busy error surfaced (no hang, no fallback)
  {
    const { ctx, page, errs } = await newPage(browser, "downloadable", ["busy"]);
    await openAgent(page, "Homework Explainer");
    const t0 = Date.now();
    await sendMsg(page, "Explain photosynthesis", 15000);
    const msg = await lastSys(page);
    check("500 high demand is surfaced quickly", /busy right now/.test(msg) && Date.now() - t0 < 10000, msg.slice(0, 120));
    check("Says there was no on-device backup", /no on-device backup/.test(msg));
    check("Busy error has Retry", await page.locator('.msg.sys [data-act="retry"]').isVisible());
    check("No download started (2)", (await page.evaluate(() => window.__creates)) === 0);
    check("No page errors (2)", errs.length === 0, errs.join(" | "));
    await ctx.close();
  }
  // 3. 500 with Nano AVAILABLE -> PREFER_IN_CLOUD falls back to the device (hybrid still works)
  {
    const { ctx, page, errs } = await newPage(browser, "available", ["busy"]);
    await openAgent(page, "Homework Explainer");
    await sendMsg(page, "Explain photosynthesis", 15000);
    check("Cloud error + Nano available -> device answered", (await lastBadge(page)).includes("On this device"));
    check("No page errors (3)", errs.length === 0, errs.join(" | "));
    await ctx.close();
  }
  // 4. Empty cloud answer -> reported, not left as …
  {
    const { ctx, page } = await newPage(browser, "downloadable", ["empty"]);
    await openAgent(page, "Homework Explainer");
    await sendMsg(page, "Hi", 15000);
    check("Empty answer reported with reason", /without writing an answer \(MAX_TOKENS\)/.test(await lastSys(page)));
    check("No … left behind (empty)", (await dots(page)) === 0);
    await ctx.close();
  }
  // 5. Builder: writer call busy -> error + Retry -> Retry succeeds in cloud
  {
    const { ctx, page, calls } = await newPage(browser, "downloadable", ["ok", "busy", "ok"]);
    await page.fill("#desc", "A coach that helps me stick to my budget");
    await page.click('form[data-form="start"] button');
    await page.waitForSelector('form[data-form="answers"]');
    await page.click('form[data-form="answers"] button[type="submit"]');
    await page.waitForSelector('.err [data-act="rewrite"]', { timeout: 15000 });
    check("Builder writer error shows Retry", true);
    await page.click('.err [data-act="rewrite"]');
    await page.waitForFunction(() => document.querySelector('input[name="name"]')?.value === "Cloud Pal", null, { timeout: 15000 });
    check("Builder Retry wrote the agent in the cloud", (await page.innerText(".where")).includes("Cloud"), calls.map((c) => c.model).join(","));
    await ctx.close();
  }
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);

# Agent Builder for the web ✦

**Make your own AI helper in one line, private when it matters.**

Agent Builder lets everyday people (not developers) create a personal AI helper: describe it in one line, answer two or three quick questions, and it writes the helper's instructions for you. Then you chat with it, give it your own notes, and share it as a small `.agent` file.

This web version runs AI in two places, through **Firebase AI Logic**:

- **On your computer** with Gemini Nano (Chrome's built-in Prompt API), for privacy, speed, zero cost and offline use.
- **In the cloud** with Gemini (Gemini Developer API, free tier), when a longer, more detailed answer helps or the device can't run AI.

Every reply shows where it ran: <kbd>📱 On this device</kbd> or <kbd>☁️ Cloud</kbd>.

Built for the **#BuildHybridAI 2026** hackathon (Web / Chrome).

![Home](docs/screenshots/01-home-desktop.png)

---

## Who it's for

People who'd benefit from a personal AI helper but won't write prompts or manage API keys: a parent who wants a homework explainer for their kid, someone keeping a private journal or health notes, a busy cook. The mission (shared with the Android app) is to **make AI easy for everyday people**, and to make privacy a simple, visible choice instead of fine print.

## What it does

1. **Describe** a helper in one line ("A coach that helps me stick to my budget").
2. **Answer 2–3 questions** the app asks (who it's for, tone, what it must never do).
3. **Review** the instructions the AI wrote; edit anything.
4. **Chat** to test it. Starter chips get you going.
5. **Knowledge pack** (optional): paste notes or load `.txt` files. For Private agents, notes never leave the device.
6. **Export / import** a `.agent` file (same `agent-builder/1` format as the Android app). No keys are ever put in it, and imports strip anything that looks like one.

Three ready-made starter agents show the three privacy levels: **📓 Private Journal Coach** (Private), **🍳 Recipe Helper** (Hybrid), **🧠 Homework Explainer** (Cloud-smart).

## The hybrid design (why each thing runs where it does)

Each agent has a **Privacy** setting the user can change at any time. Each setting maps to a Firebase AI Logic **inference mode**, and every AI job in the app has its own model instance (as the docs recommend: one instance per configuration).

| Job | Private agent | Hybrid agent (default) | Cloud-smart agent | Why |
|---|---|---|---|---|
| Chat replies | `ONLY_ON_DEVICE` (Gemini Nano) | `PREFER_ON_DEVICE` → cloud `gemini-3.5-flash-lite` | `PREFER_IN_CLOUD` (`gemini-3.5-flash-lite`, up to 2,048 output tokens) → Nano when offline | **Privacy** for sensitive notes; **latency/cost** (on-device is instant and free) for everyday chat; **quality** for detailed explanations |
| Setup questions (2–3) | `ONLY_ON_DEVICE` | `PREFER_ON_DEVICE` → `gemini-3.5-flash-lite` | same as Hybrid | Short structured job: no reason to wait on the network |
| Writing the agent's instructions | `ONLY_ON_DEVICE` | `PREFER_IN_CLOUD` (`gemini-3.5-flash-lite`) → Nano | same | One-time, heavier job where quality matters most. Private agents' descriptions are sensitive, so they stay local |
| Knowledge pack (notes) | Used on-device only | On-device when Nano is ready; relevant parts go to the cloud only on fallback (the UI says so) | Relevant parts sent with the question | Simple keyword retrieval runs in the browser, so only the relevant paragraphs are ever sent |
| Offline | Works (Nano) | Works (Nano) | Works (Nano) | **Offline**: when offline the app goes straight to the on-device instance instead of waiting for a network error |

Other details:

- **Startup check** of the on-device model (`available` / `downloadable` / `downloading` / `unavailable`) with a **Get on-device AI** button. It calls the SDK's `initializeDeviceModel()` from the click (Chrome's user-activation rule) and shows download progress.
- **Offline banner**, and a friendly message when neither path is available (offline + no on-device model).
- **No silent fallback to a model that isn't there**: `PREFER_IN_CLOUD` falls back to Gemini Nano only when Chrome reports it `available`. If the model is only `downloadable`/`downloading`, the cloud error is shown instead of waiting on a download.
- **Every AI call has a 45-second limit** (for streamed replies, 45 seconds without new text). If the cloud is slow, busy (500 "high demand"), over quota (429) or returns an empty answer, the user sees a plain-language message with a **Retry** button, never an endless "…".
- **Badges** come from the SDK's `response.inferenceSource` (`on_device` / `in_cloud`), not from a guess. The chat also counts "x on device · y cloud".
- **Private guard.** In SDK 13.4.0, if the browser has no `LanguageModel` global at all, the SDK creates no on-device adapter and sends even an `ONLY_ON_DEVICE` request to the cloud. Agent Builder checks Chrome's Prompt API itself before every Private request and refuses to run instead, then double-checks that the reply's `inferenceSource` is `on_device`.
- On-device inference is single-turn and Nano doesn't take a `systemInstruction`, so each turn sends one prompt that carries the agent's instructions, the relevant notes and the last few messages. It works the same on both paths and stays under Nano's 9,216-token limit.
- On-device sessions are configured as **text-only English** (`expectedInputs/Outputs: [{ type: "text", languages: ["en"] }]`), so the multimodal model isn't required.
- The structured jobs (questions, agent writing) use **structured output** on both paths: `responseConstraint` on-device and `responseMimeType` + `responseSchema` in the cloud.

Code map: `src/firebase.js` (Firebase, App Check, every model instance), `src/ai.js` (routing, guard, badges), `src/agents.js` (starter agents, prompt, `.agent` files, notes), `src/main.js` (UI).

## Setup (about 15 minutes)

You need: a Google account, Node.js 20+, and **desktop Chrome 139+** for on-device AI.

### 1. Create a Firebase project and turn on AI Logic
1. Go to the [Firebase console](https://console.firebase.google.com/) → **Create a project** (Google Analytics isn't needed).
2. Open **AI Services → AI Logic** → **Get started**.
3. When asked for a Gemini API provider, choose **Gemini Developer API** (no billing needed). Finish the workflow; it enables the required APIs.
   The model this app uses in the cloud (`gemini-3.5-flash-lite`) is marked "billing not required" on the [models page](https://firebase.google.com/docs/ai-logic/models). It is used for every cloud job because its free tier allows about 500 requests a day per project; `gemini-3.8-flash` and `gemini-4-hydrogen` allow only 20 a day, which a public demo uses up in minutes. To use another model, change `cloudModels` in `src/config.js`.

### 2. Register the web app
1. **Project settings → General → Your apps → Add app → Web**. Give it a name. (Tick "Also set up Firebase Hosting" if you'll deploy there.)
2. Copy the `firebaseConfig` values into **`src/config.js`** (the only file you edit).

### 3. App Check (required)
Firebase enforces App Check for AI Logic in all projects (since Nov 2, 2026).
1. Make sure it's enforced: **Security → App Check → APIs** tab → *Firebase AI Logic* should say **Enforced**.
2. **For production** (your hosted site): create a **score-based reCAPTCHA Enterprise key** for websites (no checkbox) in the Google Cloud console ([guide](https://firebase.google.com/docs/app-check/recaptcha-keys)). Add your domains (e.g. `your-project.web.app`, `your-project.firebaseapp.com`). **Do not add `localhost`.** Then **Security → App Check → Apps** → register the web app with reCAPTCHA Enterprise and that key. Paste the **site key** into `appCheckConfig.siteKey` in `src/config.js`. (reCAPTCHA Enterprise includes 10,000 free assessments a month without billing. To use reCAPTCHA v3 instead, set `provider: "v3"`.)
3. **For local development**: the app automatically uses the App Check **debug provider** on `localhost`. Run the app (step 5), open DevTools → Console, copy the line `App Check debug token: …`, then **Security → App Check → Apps → ⋮ → Manage debug tokens → Add**. Never commit that token. If you want a fixed one, put it in `.env.local` as `VITE_APPCHECK_DEBUG_TOKEN=…` (git-ignored, used only by the dev server).

### 4. Turn on on-device AI in Chrome
1. Desktop Chrome 139 or newer (`chrome://settings/help`).
2. `chrome://flags` → search **"Gemma 4 for Built-in AI"** → **Enabled**. The Firebase docs also name `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`; enable it too if you see it.
3. Relaunch Chrome. In the app, tap **Get on-device AI** to download the model (several minutes, needs free disk space).

### 5. Run locally
```bash
npm install
npm run dev          # http://localhost:5173
```

### 6. Deploy to Firebase Hosting
```bash
npm install -g firebase-tools
firebase login
firebase use --add            # pick your project (writes .firebaserc, git-ignored)
npm run deploy                # = vite build + firebase deploy --only hosting
```
The site is plain static files in `dist/`, so GitHub Pages works too (`vite.config.js` uses relative paths). Add that domain to your reCAPTCHA key.

## Checking the UI without Firebase (demo-only mock mode)

`DEMO_MOCK_MODE` in `src/config.js` is **`false` by default** and must stay false for real use. When on (or with `?mock=1` on the **dev server only**; production builds ignore it), no AI runs at all: replies are canned text and a red banner says so. It exists only to check the screens.

## Tests

```bash
npm run lint
npm run build
npx playwright install chromium   # first time only
npm run test:e2e    # 41 checks
npm run test:mock   # mock-mode + "not configured" screens
npm run test:faults # cloud stalls, 500s, empty answers: timeout + Retry, no silent fallback
```

`test:e2e` builds a copy with **fake** Firebase values and drives the **real Firebase AI Logic SDK** in headless Chromium. Chrome's Prompt API is replaced by a fake `LanguageModel`, and the Firebase AI Logic and App Check endpoints are intercepted. It checks, among other things: Hybrid agents run on-device with no network call; Cloud-smart calls `gemini-3.5-flash-lite` (cloud first, 2,048 output tokens) with an App Check token; going offline switches the badge to on-device; Private agents never make a cloud request, even when the browser has no on-device AI; notes reach the on-device prompt; exports contain no keys; the build flow writes instructions in the cloud for Hybrid and on-device for Private; the download button reaches "ready". Screenshots land in `docs/screenshots/`.

## Privacy

- Agents, chats and notes are stored only in this browser (`localStorage`). There is no app server and no account.
- Private agents never send anything to the cloud.
- Cloud requests go through Firebase AI Logic to the Gemini Developer API, protected by App Check.
- `.agent` exports never contain keys; notes are included only if you tick the box.

## Project history and disclosure

Agent Builder started as an **Android app** (built before this hackathon, before Nov 11, 2026) where users bring their own API key. **This web version is new, built during the #BuildHybridAI submission period** (Nov 11–30, 2026): the Firebase AI Logic hybrid engine, per-agent privacy levels mapped to inference modes, the Private guard, the on-device model setup flow, offline handling, badges, the knowledge pack and the web UI. It reuses only the idea, the starter-agent concept and the `agent-builder/1` file format, so agents move between the Android app and the web. No Android code is included in this repo.

## License

Apache License 2.0. See [LICENSE](LICENSE).

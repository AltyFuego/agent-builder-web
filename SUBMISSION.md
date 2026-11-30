# Agent Builder: your own AI helper, private when it matters

*Devpost description for #BuildHybridAI 2026 · Platform: Web (Chrome) · Built with Firebase AI Logic (Gemini Nano on-device + Gemini Developer API in the cloud)*

## Inspiration

I make Agent Builder, an Android app whose mission is to make AI easy for everyday people. People kept asking for two things I couldn't give them on the web: "I don't want to get an API key," and "I don't want my journal going to a server." Most AI apps force one answer for everything: all cloud, or all local. Real people need both. A diary helper should never leave the computer, while a homework explainer benefits from longer, more detailed cloud answers. Firebase AI Logic's hybrid inference let me turn that into one simple choice per helper.

## What it does

Agent Builder for the web turns one sentence into a working AI helper:

1. **Describe it in one line.** "A coach that helps me stick to my budget."
2. **Answer 2–3 friendly questions** the app asks (who it's for, tone, what it must never do).
3. **The app writes the helper's instructions**, which you can edit.
4. **Chat to test it**, with starter suggestions.
5. **Add a knowledge pack** (paste notes or load `.txt` files).
6. **Share it** as a `.agent` file that also opens in the Android app. No keys are ever inside.

Every helper has a **Privacy** setting in plain words:

- 🔒 **Private**: runs only on your computer (Gemini Nano). For journals, health notes, anything sensitive.
- ⚡ **Hybrid** (default): on your computer when it can (instant, free), cloud when it can't.
- ☁️ **Cloud-smart**: cloud first for longer, more detailed answers, falling back to your computer when you're offline.

Every reply carries a badge, **📱 On this device** or **☁️ Cloud**, plus the model, time taken and a one-line reason ("You're offline, so this ran on your device"). The chat keeps a running count of on-device vs cloud replies. An offline banner appears when the connection drops, and helpers keep working with Gemini Nano. If neither path is available, the app says so in plain language and shows how to fix it.

It ships with three starter helpers that show the three levels: **Private Journal Coach**, **Recipe Helper** and **Homework Explainer**.

## How Firebase AI Logic powers it

All AI runs through the Firebase AI Logic Web SDK (`firebase/ai`, v13.4.0) with the **Gemini Developer API** backend on the free tier, protected by **Firebase App Check** (reCAPTCHA Enterprise in production, debug provider on localhost).

Each AI job has its own `GenerativeModel` instance with its own `InferenceMode`, so the rationale is explicit in code:

| Job | Mode | Why |
|---|---|---|
| Private agent chat, questions, instructions | `ONLY_ON_DEVICE` | Privacy: sensitive text never leaves the device |
| Hybrid agent chat | `PREFER_ON_DEVICE` → `gemini-3.5-flash-lite` | Latency and cost: Nano is instant and free; cloud keeps it working on any computer |
| Cloud-smart agent chat | `PREFER_IN_CLOUD` (`gemini-3.5-flash-lite`, up to 2,048 output tokens) → Nano | Quality for detailed explanations; never stuck offline |
| Setup questions | `PREFER_ON_DEVICE` with structured output | Small job; no need to wait for the network |
| Writing an agent's instructions | `PREFER_IN_CLOUD` with structured output | One-time heavier job where quality matters |

Details that make the hybrid design real rather than cosmetic:

- **Badges come from `response.inferenceSource`**, so users see where the model actually ran.
- **Startup model check and download**: the app reads the on-device model's status and offers a **Get on-device AI** button that calls `initializeDeviceModel()` from the click, with a progress bar. It never starts the large download without the user asking.
- **Offline-first routing**: when the browser is offline, the app goes straight to the on-device instance instead of waiting for a network error.
- **No silent fallback to a model that isn't there**: `PREFER_IN_CLOUD` falls back to Nano only when Chrome reports it `available`; otherwise the cloud error is shown, with a **Retry** button. Every AI call has a 45-second limit, so a slow or busy cloud never leaves an endless "…".
- **Private guard**: if Chrome's Prompt API is missing entirely, the SDK falls back to the cloud even in `ONLY_ON_DEVICE` mode. Agent Builder checks the Prompt API itself before every Private request, refuses to send anything, and verifies `inferenceSource === "on_device"` afterwards.
- **Structured output on both paths**: `responseConstraint` on-device and `responseSchema` in the cloud, so the builder parses the same JSON either way.
- **One prompt format for both paths**: on-device inference is single-turn and Nano doesn't take a system instruction, so each turn carries the instructions, the relevant notes (picked by in-browser keyword retrieval) and recent messages, kept under Nano's 9,216-token limit.

## Challenges we ran into

- **Keeping "Private" truly private.** Reading the SDK source showed that `ONLY_ON_DEVICE` silently uses the cloud when the browser has no `LanguageModel` at all. We added our own device check and a post-check on `inferenceSource`, and wrote a test that fails if a Private agent makes any network call.
- **Multi-turn chat on a single-turn on-device API.** We designed one compact prompt format that behaves the same on Nano and in the cloud.
- **Testing without the real hardware.** We built an end-to-end test that drives the real Firebase AI Logic SDK in headless Chromium with a fake Prompt API and intercepted Firebase endpoints: 41 checks covering routing, offline, App Check headers, the Private guard, notes, the build flow and `.agent` export/import.
- **Free-tier limits.** Our first cloud model for heavier jobs, `gemini-3.8-flash`, allows only 20 requests a day per project on the free tier, and under load it sometimes answered "high demand" or sent nothing for over a minute, which looked like a frozen reply. We moved every cloud job to `gemini-3.5-flash-lite` (about 500 a day), added a 45-second limit with Retry to every AI call, and made sure a cloud failure never waits on an on-device model that hasn't been downloaded.
- **Explaining it to non-technical people.** "Inference mode" became "Where should it run?", with one sentence per choice and a badge on every reply.

## Accomplishments we're proud of

- Privacy is a visible, per-helper choice instead of a policy page.
- The app keeps working offline, and the user can watch the badge switch.
- Helpers move between the Android app and the web through the same `.agent` file.

## What we learned

On-device and cloud models aren't competitors; they're two tools. The interesting design work is deciding, job by job, which one serves the person best and then being honest about it in the UI.

## What's next

- Bring the same Firebase AI Logic hybrid engine to the **Android** app with Gemini Nano 4, so a helper keeps its privacy level on every device.
- Optional sync of helpers (not notes) with Firebase Auth + Firestore.
- Image input for helpers (Nano supports JPEG/PNG on-device).
- A shared gallery of community `.agent` helpers.

## What was built during the submission period (Nov 11–30, 2026)

The Android Agent Builder app existed before the hackathon (bring-your-own-key, no Firebase). **Everything in this web repo is new and was built during the submission period:** the web app and UI, the Firebase AI Logic integration and App Check setup, per-agent privacy levels mapped to inference modes, separate model instances per job, the Private guard, on-device model status, download and offline handling, inference badges and counters, the guided builder (questions + instruction writing with structured output), the knowledge pack with in-browser retrieval, `.agent` import/export compatible with the Android format, the three starter agents, and the automated tests. No Android code is included.

## Built with

Firebase AI Logic · Gemini Nano (Chrome Prompt API) · Gemini Developer API (`gemini-3.5-flash-lite`) · Firebase App Check (reCAPTCHA Enterprise) · Firebase Hosting · JavaScript · Vite · Playwright (tests)

## Try it

- Live demo: `https://YOUR-PROJECT.web.app` *(replace after deploying)*
- Code: `https://github.com/YOUR-USER/agent-builder-web` (Apache-2.0)
- For on-device AI: desktop Chrome 139+, `chrome://flags` → "Gemma 4 for Built-in AI" → Enabled → Relaunch, then tap **Get on-device AI** in the app. Without it, Hybrid and Cloud-smart helpers still work through the cloud.

## Testing instructions for judges

No login needed. Open the live demo in desktop Chrome. Try **Recipe Helper** (Hybrid) and **Homework Explainer** (Cloud-smart) and watch the badges. Then turn off Wi-Fi (or DevTools → Network → Offline) and send another message: the offline banner appears and the badge switches to **On this device** (requires on-device AI enabled as above). **Private Journal Coach** only answers when on-device AI is available.

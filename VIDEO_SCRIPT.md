# Demo video script: Agent Builder for the web (target 2:45, hard limit 3:00)

**Setup before recording**
- Desktop Chrome with "Gemma 4 for Built-in AI" enabled and the on-device model already downloaded (pill says **On-device AI ready**).
- The deployed site (or `npm run dev` with a registered App Check debug token). **Mock mode OFF**: no red banner on screen.
- Clear site data once so the three starter agents show. Zoom the browser to 125% so text reads on YouTube.
- Have DevTools ready on the Network tab (Offline toggle), or be ready to switch off Wi-Fi.
- English voice-over; add English captions on YouTube.

---

### 0:00–0:30 · Who it's for, the problem, how Firebase AI Logic makes it work
**Screen:** Home page. Slowly hover the three privacy cards, then the "How Agent Builder decides where AI runs" table.

**Voice-over:**
> "This is Agent Builder, for everyday people who want their own AI helper without prompts or API keys: a parent, a student, someone keeping a private journal.
> The problem: most AI apps send everything to the cloud, or only work on powerful devices. Real life needs both.
> With Firebase AI Logic, every helper picks where it runs. Private helpers use Gemini Nano right here in Chrome, so nothing leaves the computer. Everyday helpers use the device first and the cloud when needed. And every reply tells you where it ran."

### 0:30–1:05 · Build a helper in one line
**Screen:** Type *"A coach that helps me stick to my budget"*, keep **Hybrid**, click **Build it**.
Questions appear with the **📱 On this device** badge. Answer one: *"Me, I'm a nurse with shift work."* Click **Write my agent**.
Review screen shows the **☁️ Cloud** badge with "Writing instructions is a heavier job: cloud first". Scroll the instructions, click **Save & test**.

**Voice-over:**
> "One line, and the quick questions come straight from the on-device model, no waiting on the network. Writing the full instructions is a one-time, heavier job, so it goes to Gemini in the cloud for quality. Each job is its own Firebase AI Logic model instance with its own inference mode."

### 1:05–1:30 · Chat and the badge
**Screen:** Tap a starter chip. Reply streams in with **📱 On this device**, "Gemini Nano · 0.8s". Open **Homework Explainer** (Cloud-smart), ask *"Why do we need common denominators?"* Reply shows **☁️ Cloud · gemini-3.5-flash-lite**.

**Voice-over:**
> "Hybrid helpers answer on the device: instant, free and private. Homework Explainer is Cloud-smart, so it goes to the cloud first for longer, more detailed answers. The badge comes straight from the SDK's inference source, so it's never a guess."

### 1:30–2:05 · Go offline: the badge switches
**Screen:** Turn on DevTools Network → **Offline** (or switch off Wi-Fi). The **✈️ Offline** pill and banner appear. In Homework Explainer ask *"Explain fractions with pizza."* The reply shows **📱 On this device** with "You're offline, so this ran on your device". Point at "This chat: 1 on device · 1 cloud".

**Voice-over:**
> "Now I go offline. Same helper, same chat: it keeps working, and the badge switches to On this device. Agent Builder checks the on-device model at startup and offers the download, so it's ready before you lose your connection."

### 2:05–2:35 · Private with a knowledge pack
**Screen:** Still offline is fine. Open **Private Journal Coach**. Click **📎 Notes**, show the purple line "never leave your computer", paste *"I sleep badly when I drink coffee after 3pm."*, Done. Ask *"Why did I sleep badly last night? I had a latte at 5."* Reply with **📱 On this device**. Briefly show the Network panel: no requests.

**Voice-over:**
> "Private helpers run only on the device. Your notes stay in the browser, and Agent Builder even guards against the SDK falling back to the cloud, so Private really means private. No network requests at all."

### 2:35–2:50 · Share and close
**Screen:** Back online. Click **📤 Export .agent**, download. Flash the JSON: `"format": "agent-builder/1"`, `"privacy": "private"`, no keys. End on the home page.

**Voice-over:**
> "Helpers export as a small .agent file with no keys inside, and open in the Agent Builder Android app too. Agent Builder: your own AI helper, private when it matters. Built with Firebase AI Logic."

---

**Checklist:** under 3:00 · hybrid shown in the first 60 s · badge switch while offline clearly visible · no third-party logos or music you don't own · no API keys, debug tokens or console with tokens on screen (close the Console tab before recording) · upload as Public on YouTube early (processing can take hours).

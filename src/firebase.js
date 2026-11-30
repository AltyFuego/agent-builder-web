// Firebase app + App Check + Firebase AI Logic (hybrid) setup.
// Follows https://firebase.google.com/docs/ai-logic/hybrid/web/get-started
// and https://firebase.google.com/docs/ai-logic/app-check
import { initializeApp } from "firebase/app";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  ReCaptchaV3Provider,
} from "firebase/app-check";
import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
  Schema,
} from "firebase/ai";
import { firebaseConfig, appCheckConfig, cloudModels } from "./config.js";

export { InferenceMode };

export function isConfigured() {
  return !Object.values(firebaseConfig).some((v) => String(v).includes("PASTE_YOUR"));
}

const isLocalhost = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);

let ai = null;
export let appCheckMode = "none"; // "debug" | "recaptcha-enterprise" | "recaptcha-v3"

export function initFirebase() {
  if (ai) return ai;
  const app = initializeApp(firebaseConfig);

  // --- App Check (required: Firebase enforces it for AI Logic) ---
  if (appCheckConfig.debugOnLocalhost && isLocalhost) {
    // Debug provider for local development only. `true` makes the SDK print
    // a token in the console. A fixed token can come from .env.local, but
    // only on the dev server, so it is never baked into a production build.
    const fixed = import.meta.env.DEV ? import.meta.env.VITE_APPCHECK_DEBUG_TOKEN : undefined;
    self.FIREBASE_APPCHECK_DEBUG_TOKEN = fixed || true;
    appCheckMode = "debug";
  }
  const siteKey = appCheckConfig.siteKey.includes("PASTE_YOUR") ? "unset-site-key" : appCheckConfig.siteKey;
  const provider =
    appCheckConfig.provider === "v3"
      ? new ReCaptchaV3Provider(siteKey)
      : new ReCaptchaEnterpriseProvider(siteKey);
  if (appCheckMode !== "debug") appCheckMode = appCheckConfig.provider === "v3" ? "recaptcha-v3" : "recaptcha-enterprise";
  initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true });

  // --- Firebase AI Logic with the Gemini Developer API (free tier) ---
  ai = getAI(app, {
    backend: new GoogleAIBackend(),
    useLimitedUseAppCheckTokens: !!appCheckConfig.useLimitedUseTokens,
  });
  return ai;
}

// Text-only, English on-device sessions. The SDK's default also asks for
// image input, which needs the multimodal flag; text-only is all we need.
const TEXT_EN = [{ type: "text", languages: ["en"] }];
const onDeviceText = (extra = {}) => ({
  createOptions: { expectedInputs: TEXT_EN, expectedOutputs: TEXT_EN },
  ...extra,
});

// The docs: "create a separate model instance for each configuration".
// Every AI feature in the app gets its own named instance.
const cache = new Map();
function model(key, params) {
  if (!cache.has(key)) {
    const m = getGenerativeModel(initFirebase(), params);
    if (params.mode === InferenceMode.PREFER_IN_CLOUD) guardCloudFallback(m);
    cache.set(key, m);
  }
  return cache.get(key);
}

// PREFER_IN_CLOUD falls back to the on-device model when the cloud call
// fails. We only allow that fallback when Chrome says the model is already
// "available" on this device. A "downloadable"/"downloading" model must never
// be used as a fallback: the request would sit waiting on a multi-GB download
// and the user would see nothing. Instead the cloud error is surfaced
// (ai.js shows it with a Retry button). The decision is recorded on the
// instance so ai.js can explain why there was no fallback.
function guardCloudFallback(m) {
  const adapter = m.chromeAdapter;
  if (!adapter || typeof adapter.isAvailable !== "function") return;
  const sdkCheck = adapter.isAvailable.bind(adapter);
  adapter.isAvailable = async (request) => {
    let status = "no-api";
    if (typeof self.LanguageModel !== "undefined") {
      try {
        status = await self.LanguageModel.availability(ON_DEVICE_CREATE_OPTIONS);
      } catch {
        status = "unavailable";
      }
    }
    m.lastFallbackStatus = status;
    if (status !== "available") return false;
    return sdkCheck(request);
  };
}

// ---- Chat (one instance per privacy level) ----
export const chatModels = {
  // Private: never leaves the device. Throws if Nano isn't usable.
  private: () => model("chat-private", { mode: InferenceMode.ONLY_ON_DEVICE, onDeviceParams: onDeviceText() }),
  // Hybrid (default): Nano first, cloud fallback.
  hybrid: () =>
    model("chat-hybrid", {
      mode: InferenceMode.PREFER_ON_DEVICE,
      onDeviceParams: onDeviceText(),
      inCloudParams: { model: cloudModels.chat, generationConfig: { maxOutputTokens: 1024 } },
    }),
  // Cloud-smart: cloud first with room for longer answers, Nano when offline.
  cloud: () =>
    model("chat-cloud", {
      mode: InferenceMode.PREFER_IN_CLOUD,
      onDeviceParams: onDeviceText(),
      inCloudParams: { model: cloudModels.heavy, generationConfig: { maxOutputTokens: 2048 } },
    }),
};

// ---- Builder step 1: 2–3 clarifying questions (small structured job) ----
const questionsSchema = Schema.object({
  properties: { questions: Schema.array({ items: Schema.string() }) },
});
export const questionModels = {
  private: () =>
    model("q-private", {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: onDeviceText({ promptOptions: { responseConstraint: questionsSchema } }),
    }),
  shared: () =>
    model("q-hybrid", {
      mode: InferenceMode.PREFER_ON_DEVICE,
      onDeviceParams: onDeviceText({ promptOptions: { responseConstraint: questionsSchema } }),
      inCloudParams: {
        model: cloudModels.chat,
        generationConfig: { responseMimeType: "application/json", responseSchema: questionsSchema },
      },
    }),
};

// ---- Builder step 2: write the agent (heavier, quality matters) ----
const agentSchema = Schema.object({
  properties: {
    name: Schema.string(),
    emoji: Schema.string(),
    instructions: Schema.string(),
    starters: Schema.array({ items: Schema.string() }),
  },
});
export const writerModels = {
  private: () =>
    model("w-private", {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: onDeviceText({ promptOptions: { responseConstraint: agentSchema } }),
    }),
  shared: () =>
    model("w-cloud", {
      mode: InferenceMode.PREFER_IN_CLOUD,
      onDeviceParams: onDeviceText({ promptOptions: { responseConstraint: agentSchema } }),
      inCloudParams: {
        model: cloudModels.heavy,
        generationConfig: { responseMimeType: "application/json", responseSchema: agentSchema },
      },
    }),
};

export const ON_DEVICE_CREATE_OPTIONS = { expectedInputs: TEXT_EN, expectedOutputs: TEXT_EN };

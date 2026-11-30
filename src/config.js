// =====================================================================
//  AGENT BUILDER WEB — YOUR FIREBASE SETTINGS (the only file to edit)
// =====================================================================
//
//  1. Firebase console → Project settings → General → "Your apps" → Web app
//     → copy the `firebaseConfig` object and paste the values below.
//     (A Firebase web config identifies your project; it is not a secret.
//      What protects your Gemini quota is App Check, set up below.)
//
//  2. Firebase console → Security → App Check → Apps → register this web
//     app with reCAPTCHA Enterprise (recommended) or reCAPTCHA v3, then
//     paste the SITE key below. Never paste a reCAPTCHA SECRET key here.
//
//  3. For localhost development, the App Check DEBUG provider is used
//     automatically (see README). Never paste a debug token into this file.
//     If you want a fixed token, put it in `.env.local` (git-ignored):
//         VITE_APPCHECK_DEBUG_TOKEN=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
// =====================================================================

export const firebaseConfig = {
  apiKey: "AIzaSyAgoj7k305ZZBsULNx2zF-LZ27lXcIGKh4",
  authDomain: "agent-builder-web.firebaseapp.com",
  projectId: "agent-builder-web",
  storageBucket: "agent-builder-web.firebasestorage.app",
  messagingSenderId: "1066865739038",
  appId: "1:1066865739038:web:78eb38f8c4d4c86fa6350f",
};

export const appCheckConfig = {
  // "enterprise" = reCAPTCHA Enterprise (what the AI Logic docs list for web)
  // "v3"         = reCAPTCHA v3
  provider: "enterprise",
  siteKey: "6LeoRjYuAAAAAHGIYyHNjCnQTljzd4Tdi1aAfHKq",
  // On localhost / 127.0.0.1 use the App Check debug provider instead of
  // reCAPTCHA. The debug token is printed in the browser console; register
  // it in Firebase console → App Check → Apps → ⋮ → Manage debug tokens.
  debugOnLocalhost: true,
  // Turn on only if you enforce App Check *replay protection* in the console.
  useLimitedUseTokens: false,
};

// Cloud models, all marked "billing not required" on
// https://firebase.google.com/docs/ai-logic/models (checked 2026-11-25).
// Free-tier quota is per project, per model: gemini-3.5-flash-lite allows
// about 500 requests/day, while gemini-3.8-flash and gemini-4-hydrogen allow
// only 20/day (seen as a 429 "GenerateRequestsPerDayPerProjectPerModel-
// FreeTier, quotaValue 20" on 2026-11-27). 20 a day runs out within minutes
// of a public demo, so every cloud job uses Flash-Lite. Cloud-smart agents
// still go cloud-first and get longer answers (see firebase.js).
export const cloudModels = {
  // Fallback for everyday chat in Hybrid agents (also the SDK default).
  chat: "gemini-3.5-flash-lite",
  // Heavier jobs: writing an agent's instructions, Cloud-smart chat.
  // Was "gemini-3.8-flash" until 2026-11-27 (free tier: 20 requests/day).
  heavy: "gemini-3.5-flash-lite",
};

// ---------------------------------------------------------------------
//  DEMO-ONLY MOCK MODE — keep this `false` for real use and for judging.
//  When true, NO AI is called at all: replies are canned text so the UI
//  can be checked without a Firebase project. A red banner says so.
//  It can also be switched on for one visit with ?mock=1, but only on the
//  local dev server (`npm run dev`), never in a production build.
// ---------------------------------------------------------------------
export const DEMO_MOCK_MODE = false;

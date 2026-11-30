// Copies the app into .testbuild/ with FAKE Firebase values (for tests only)
// and builds it. Nothing here touches your real src/config.js.
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const T = path.join(ROOT, ".testbuild");
fs.rmSync(T, { recursive: true, force: true });
fs.mkdirSync(T);
for (const f of ["index.html", "src", "public", "vite.config.js", "package.json"]) fs.cpSync(path.join(ROOT, f), path.join(T, f), { recursive: true });
fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(T, "node_modules"), "junction");
const cfg = path.join(T, "src/config.js");
fs.writeFileSync(
  cfg,
  fs
    .readFileSync(cfg, "utf8")
    .replace("PASTE_YOUR_API_KEY", "FAKE-API-KEY-FOR-TESTS-ONLY")
    .replaceAll("PASTE_YOUR_PROJECT_ID", "ab-test-project")
    .replace("PASTE_YOUR_SENDER_ID", "1234567890")
    .replace("PASTE_YOUR_APP_ID", "1:1234567890:web:abcdef123456")
    .replace("PASTE_YOUR_RECAPTCHA_SITE_KEY", "6LfakeSiteKeyForTest"),
);
execSync("npx vite build", { cwd: T, stdio: "ignore" });
console.log("test build ready in .testbuild/dist");

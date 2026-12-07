// SC-006 live timing for 010 opportunity matching: 10 cold opens of /app/matches against the RUNNING app.
// NOT part of the e2e suite or CI (it is outside frontend/e2e and playwright.config.ts never sees it). Real OpenRouter
// calls: one billable reason run per cold student. Run by the main session only, with the owner's consent.
//
//   cd frontend && node e2e-live/matching-sc006.mjs [--base http://localhost:5173] [--out <dir>] [--limit 60]
//
// Needs: backend on 8000 (ENVIRONMENT=development, OPENROUTER_API_KEY set), frontend dev server on 5173, and the seeds
//   uv run python -m src.scripts.matching_seed --live-set
//   uv run python -m src.scripts.matching_seed --cold
// Each cold student can be used once (the first open starts its reason run): to repeat, delete the cold users and seed again.
//
// Per run: sign in as cold-student-NN, open /app/matches headless, and record, for each of the ten row ids, the moment
// (seconds after navigation) the `GET /api/student/matches` response first carries reason_source "ai" for it. A run
// passes when all ten ids are AI within --limit seconds (default 60); a timeout, or an id never AI, fails the run.
// Overall pass: at least 9 of 10 runs pass. Exit code 0 on pass, 1 on fail, 2 on a setup problem.
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
};
const base = opt("base", "http://localhost:5173").replace(/\/$/, "");
const out = opt("out", null);
const limitS = Number(opt("limit", "60"));
const PASSWORD = "matching-seed-pass"; // SEED_PASSWORD in src/scripts/matching_seed.py
const EMAIL = (n) => `cold-student-${String(n).padStart(2, "0")}@fictional.example`;
const WANTED = 10;
const COLD_COUNT = 10;
const MIN_PASSING = 9;

const browser = await chromium.launch({ channel: "chrome", headless: true });
const runs = [];
try {
  for (let n = 1; n <= COLD_COUNT; n++) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const run = { student: n, email: EMAIL(n), ids: [], aiAtS: {}, passed: false, note: null };
    try {
      const login = await context.request.post(`${base}/api/auth/token`, {
        form: { username: EMAIL(n), password: PASSWORD }, headers: { Origin: base },
      });
      if (!login.ok()) throw new Error(`sign-in failed (${login.status()}): is the cold set seeded?`);

      let start = 0;
      let lastState = null;
      page.on("response", async (response) => {
        const url = new URL(response.url());
        if (url.pathname !== "/api/student/matches" || response.request().method() !== "GET") return;
        let body;
        try { body = await response.json(); } catch { return; }
        const at = (performance.now() - start) / 1000;
        lastState = body.state;
        for (const item of body.items ?? []) {
          const id = String(item.id);
          if (!run.ids.includes(id)) run.ids.push(id);
          if (item.reason_source === "ai" && !(id in run.aiAtS)) run.aiAtS[id] = Number(at.toFixed(2));
        }
      });

      start = performance.now();
      await page.goto(`${base}/app/matches`, { waitUntil: "domcontentloaded" });
      const deadline = start + limitS * 1000;
      while (performance.now() < deadline) {
        if (run.ids.length >= WANTED && Object.keys(run.aiAtS).length >= run.ids.length) break;
        await page.waitForTimeout(500);
      }
      const seen = run.ids.length;
      const ai = Object.keys(run.aiAtS).length;
      run.passed = seen === WANTED && ai === WANTED && Math.max(...Object.values(run.aiAtS)) <= limitS;
      if (!run.passed) run.note = `${seen} rows seen (state ${lastState}), ${ai} AI within ${limitS} s`;
      if (run.passed) {
        // Cross-check the page itself: selecting each row in turn shows data-source="ai" in the pane.
        const rows = page.getByTestId("match-row");
        const dom = [];
        for (let i = 0; i < (await rows.count()); i++) {
          await rows.nth(i).click();
          dom.push(await page.getByTestId("match-reason").first().getAttribute("data-source"));
        }
        if (dom.some((source) => source !== "ai")) { run.passed = false; run.note = `DOM shows ${dom.join(",")}`; }
      }
    } catch (error) {
      run.note = String(error.message ?? error).split("\n")[0];
    } finally {
      await context.close();
    }
    run.maxAiS = Object.values(run.aiAtS).length ? Math.max(...Object.values(run.aiAtS)) : null;
    runs.push(run);
    console.log(`run ${String(n).padStart(2)}: ${run.passed ? "PASS" : "FAIL"} ids=${run.ids.length} ai=${Object.keys(run.aiAtS).length} ` +
      `all-AI at ${run.maxAiS ?? "-"} s${run.note ? ` (${run.note})` : ""}`);
  }
} finally {
  await browser.close();
}

const passing = runs.filter((r) => r.passed).length;
const summary = { limit_s: limitS, passing, runs: runs.length, passed: passing >= MIN_PASSING, runs_detail: runs };
console.log(`SC-006: ${passing}/${runs.length} runs had all ten sentences as AI within ${limitS} s (need ${MIN_PASSING}): ${summary.passed ? "PASS" : "FAIL"}`);
if (out) {
  mkdirSync(out, { recursive: true });
  writeFileSync(`${out}/sc006.json`, JSON.stringify(summary, null, 2) + "\n");
}
process.exit(summary.passed ? 0 : 1);

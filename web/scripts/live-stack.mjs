/**
 * The live pass after a stack bump (playbook §10.5 and §15). Costs a few
 * Quick-mode model calls, so it isn't part of `make check`; the agent, web and
 * bridge servers must be running.
 *
 *  1. A subagent writes a stamp into the conversation's sandbox; the next turn
 *     reads it back (same sandbox).
 *  2. Regenerate the last reply: the rewind starts, finishes, and leaves one
 *     branch.
 *  3. Leave for the data room and come back: the same messages, and no loop of
 *     requests (a broken fork-point lookup keeps asking for history).
 *  4. The map canvas and its attribution render.
 *  5. A message sent while a code approval waits is held (a "Queued" pill),
 *     then sent once the approved run ends, and answered.
 *  6. A generative UI card over the markdown transport renders and stays
 *     through the next turn.
 *  7. A background region scan wakes the lead, and `check_async_task` reads
 *     its status (an async subagent on its own thread, trusted scripts in the
 *     sandbox).
 *
 * With a conversation URL, only the read-back runs, on that conversation: use
 * it after restarting `mda dev` to check the thread kept its sandbox.
 *
 *   LIVE_EMAIL=… LIVE_PASSWORD=… node scripts/live-stack.mjs [conversationUrl]
 */

import fs from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.LIVE_BASE ?? "http://localhost:3000";
const { LIVE_EMAIL: email, LIVE_PASSWORD: password } = process.env;
if (!email || !password) {
  console.error("Set LIVE_EMAIL and LIVE_PASSWORD to a local account's sign-in.");
  process.exit(2);
}
const OUT = new URL("../../.verify/live/", import.meta.url);
fs.mkdirSync(OUT, { recursive: true });
const reopen = process.argv[2];
const stamp = `probe-${Date.now().toString(36)}`;

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.setDefaultTimeout(90000);
const problems = [];
let requests = 0;
page.on("pageerror", (e) => problems.push(`pageerror: ${String(e).slice(0, 200)}`));
page.on("request", (r) => {
  if (r.url().includes("/api/copilotkit/")) requests++;
});
page.on("response", (r) => {
  if (r.url().includes("/api/copilotkit/") && r.status() >= 400)
    problems.push(`${r.status()} ${new URL(r.url()).pathname}`);
});

// Every wait is bounded: a run that never ends would hold `finished()` forever.
const finish = (r) =>
  Promise.race([
    r.finished(),
    new Promise((_, reject) => setTimeout(() => reject(new Error("run did not finish in 240 s")), 240000)),
  ]);
const isRun = (r) => /\/api\/copilotkit\/.*\/run$/.test(new URL(r.url()).pathname);
const rows = () =>
  page.evaluate(() =>
    [...document.querySelectorAll("[data-message-id]")]
      .filter((e) => e.checkVisibility())
      .map((e) => e.innerText.replace(/\s+/g, " ").trim().slice(0, 300)),
  );
// A server render error (a Next prerender rule, say) leaves the page working; only the dev overlay counts it.
const overlayIssues = async (where) => {
  const count = await page.evaluate(
    () => document.querySelector("nextjs-portal")?.shadowRoot?.querySelector("[data-issues-count]")?.textContent,
  );
  if (count) problems.push(`${count} Next dev overlay issue(s) on ${where}`);
};

await page.goto(`${BASE}/login`);
await page.fill("#email", email);
await page.fill("#password", password);
await page.click('button[type="submit"]');
await page.waitForURL((u) => !u.pathname.startsWith("/login"));
await page.goto(reopen ?? `${BASE}/explore`);
if (!reopen) await page.getByText("Quick", { exact: true }).first().click();
const input = page.getByPlaceholder("Ask where to focus outreach…");
await input.waitFor({ timeout: 60000 });
// Right after a `next dev` restart the first submit can be swallowed while routes compile.
await page.waitForTimeout(6000);
await overlayIssues("the first load");

async function ask(text) {
  await input.fill(text);
  const response = page.waitForResponse(isRun, { timeout: 60000 });
  await input.press("Enter");
  await finish(await response);
  await page.waitForTimeout(3000);
}

const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
const PROMPT = "Test, keep it short, no approvals needed: delegate one task to the data-steward subagent.";

const map = await page.evaluate(() => ({
  canvas: !!document.querySelector(".maplibregl-canvas"),
  attribution: document.querySelector(".maplibregl-ctrl-attrib")?.textContent?.trim() ?? "",
}));
check("map renders with its attribution", map.canvas && map.attribution, map.attribution.slice(0, 60));

// On a reopened conversation the stamp is whatever an earlier pass wrote.
const written = reopen ? null : stamp;
if (!reopen) {
  await ask(
    `${PROMPT} It writes the single line "${stamp}" to /workspace/out/probe.txt with write_file and replies with what it wrote. Use no other tools.`,
  );
  check("subagent writes the stamp", (await rows()).at(-1)?.includes(stamp), stamp);
}
await ask(
  `${PROMPT} It reads /workspace/out/probe.txt with read_file and replies with the file's exact contents. Use no other tools.`,
);
const thread = page.url();
const readBack = (await rows()).at(-1) ?? "";
check(
  "the next turn reads it back",
  written ? readBack.includes(written) : /probe-/.test(readBack),
  readBack.slice(0, 120),
);

if (!reopen) {
  const before = await rows();
  await page.locator("[data-message-id]").last().hover();
  const response = page.waitForResponse(isRun, { timeout: 60000 });
  await page.locator('[data-testid="copilot-regenerate-button"]').last().click({ force: true });
  await finish(await response);
  await page.waitForTimeout(4000);
  const after = await rows();
  check(
    "regenerate replaces the reply on one branch",
    after.length === before.length &&
      after.filter((t) => t.startsWith(PROMPT)).length === 2 &&
      after.at(-1)?.includes(stamp),
    `${before.length} → ${after.length} rows`,
  );

  await page.goto(`${BASE}/data`);
  await page.waitForTimeout(3000);
  requests = 0;
  await page.goto(thread);
  await input.waitFor({ timeout: 60000 });
  await page.waitForTimeout(15000);
  const back = await rows();
  check(
    "leave and return: same messages, no request loop",
    back.length === after.length && requests <= 6 && (await input.isEnabled()),
    `${back.length} rows, ${requests} requests in 15 s`,
  );

  const word = `held-${Date.now().toString(36)}`;
  await input.fill(
    "Test, keep it short: have the outcomes-analyst write /workspace/scripts/probe.py containing print('probe ok') and run it with one execute call. Then reply with its output in one line.",
  );
  await input.press("Enter");
  const approve = page.getByRole("button", { name: "Approve", exact: true });
  await approve.waitFor({ timeout: 240000 });
  await input.fill(`Test: reply with the single word ${word}.`);
  await input.press("Enter");
  await page.waitForTimeout(1500);
  const queued = await page.getByText(/^Queued:/).count();
  await approve.click();
  let answered = false;
  for (let i = 0; i < 80 && !answered; i++) {
    await page.waitForTimeout(3000);
    const now = await rows();
    answered = !!(now.at(-2)?.includes(word) && now.at(-1)?.includes(word));
  }
  check("a message sent while an approval waits goes out after it", queued === 1 && answered, `${queued} queued`);

  const surfaces = () => page.evaluate(() => document.querySelectorAll("[data-a2ui-markdown-surface]").length);
  const cardsBefore = await surfaces();
  await ask(
    "Test, no tools: reply with one small generative UI card (an a2ui fence from your catalog) titled 'Probe card' with two stat rows of made-up numbers, and one line of text.",
  );
  const cardsAfter = await surfaces();
  await ask("Test, no tools: reply with the single word 'ok'.");
  check(
    "a generative UI card renders and stays through the next turn",
    cardsAfter > cardsBefore && (await surfaces()) === cardsAfter && /\bok\b/i.test((await rows()).at(-1) ?? ""),
    `${cardsBefore} → ${cardsAfter} surfaces`,
  );

  await ask(
    "Test, keep it short, no approvals needed: scan Florida in the background with one region-scanner job (no home-state driver model to match). Reply in one line once it's started.",
  );
  const started = (await rows()).length;
  const t0 = Date.now();
  let woke = 0;
  // The wake-up is a new reply with no user message.
  for (let i = 0; i < 48 && !woke; i++) {
    await page.waitForTimeout(5000);
    if ((await rows()).length > started) woke = Math.round((Date.now() - t0) / 1000);
  }
  await page.waitForTimeout(5000);
  await ask(
    "Test: call check_async_task on the Florida scan and reply with the status it returns, in one line. Use no other tools.",
  );
  const status = (await rows()).at(-1) ?? "";
  check(
    "a background scan wakes the lead and check_async_task reads it",
    woke > 0 && /success/i.test(status),
    `${woke ? `woke after ${woke} s` : "no wake-up in 4 min"}; ${status.slice(0, 80)}`,
  );
}
await overlayIssues("the last page");
await page.screenshot({ path: new URL("live-stack.png", OUT).pathname });
check("no page errors, failed requests or dev overlay issues", problems.length === 0, problems.join("; "));
await browser.close();

for (const c of checks) console.log(`${c.ok ? "PASS" : "FAIL"} — ${c.name}${c.detail ? ` (${c.detail})` : ""}`);
console.log(`conversation: ${thread}`);
process.exit(checks.every((c) => c.ok) ? 0 : 1);

import "server-only";

import { randomUUID } from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { type Browser, type BrowserContext, chromium, type Page } from "playwright-core";
import { recordAudit } from "./audit";

/**
 * The access inspector's browser: a headless Chrome (the installed one) per
 * conversation, driven by the agent's browser tools through the internal API.
 * Each step leaves a screenshot, and the whole session is recorded; both are
 * kept under data/browser/<user>/<session>/ and served owner-checked.
 *
 * It stands in for MDA's hosted browser, whose sandbox can't reach the web for
 * this org (docs/STACK-NOTES.md): same job, run on this machine. It only goes
 * to public websites — never localhost or a private network. For a sign-in
 * the agent hands the page to the user: a visible Chrome window opens here,
 * with the session's cookies, and when the user continues, its cookies come
 * back to the headless session. What the user does in that window is not
 * recorded.
 */

const ROOT = process.env.RESONANCE_BROWSER ?? path.resolve(process.cwd(), "..", "data", "browser");
const VIEWPORT = { width: 1280, height: 800 };
const IDLE_MS = 10 * 60 * 1000;
const MAX_TEXT = 3500;
const NAV_TIMEOUT = 30_000;

export interface BrowserStep {
  n: number;
  action: string;
  detail: string;
  url: string;
  title: string;
  at: number;
}

export interface BrowserSessionInfo {
  id: string;
  threadId: string;
  userId: string;
  startedAt: number;
  endedAt: number | null;
  steps: BrowserStep[];
  recording: boolean;
  handoffs: { at: number; url: string; outcome: "continued" | "skipped" | "closed" | null }[];
}

export interface PageView {
  session: string;
  step: number;
  url: string;
  title: string;
  /** The page's main text (or the lines around `find`), cut to a few thousand characters. */
  text: string;
  links: { text: string; href: string }[];
  fields: { label: string; type: string; value?: string; options?: string[] }[];
  buttons: string[];
  /** A note on what happened (a blocked address, a field not found…). */
  note?: string;
}

export class BrowserError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

interface Handoff {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  /** The window's cookies as of its last navigation (the user may close it). */
  state: Awaited<ReturnType<BrowserContext["storageState"]>> | null;
}

interface Session {
  info: BrowserSessionInfo;
  browser: Browser;
  context: BrowserContext;
  page: Page;
  dir: string;
  lastAt: number;
  queue: Promise<unknown>;
  handoff: Handoff | null;
}

// One per conversation, kept across dev reloads.
const holder = globalThis as { __rsBrowsers?: Map<string, Session>; __rsBrowserSweep?: ReturnType<typeof setInterval> };
holder.__rsBrowsers ??= new Map();
const sessions = holder.__rsBrowsers;
holder.__rsBrowserSweep ??= setInterval(() => {
  const now = Date.now();
  for (const s of sessions.values()) if (now - s.lastAt > IDLE_MS && !s.handoff) void close(s);
}, 60_000);

// ---------------------------------------------------------------- where it may go

/** Loopback, private, link-local and carrier-grade NAT addresses. */
export function privateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) return privateAddress(v.slice(7));
    return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
  }
  return true;
}

const verdicts = new Map<string, boolean>();

/** Whether the browser may load `url`: http(s) to a host that resolves to public addresses only. */
export async function publicUrl(url: string): Promise<boolean> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || /\.(localhost|local|internal|lan|home)$/.test(host)) return false;
  if (net.isIP(host)) return !privateAddress(host);
  const known = verdicts.get(host);
  if (known !== undefined) return known;
  let ok = false;
  try {
    const addresses = await dns.lookup(host, { all: true });
    ok = addresses.length > 0 && addresses.every((a) => !privateAddress(a.address));
  } catch {
    ok = false;
  }
  verdicts.set(host, ok);
  return ok;
}

// ---------------------------------------------------------------- sessions

function sessionDir(userId: string, id: string) {
  return path.join(/*turbopackIgnore: true*/ ROOT, userId, id);
}

async function persist(s: Session) {
  await fs.writeFile(
    /*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ s.dir, "session.json"),
    JSON.stringify(s.info, null, 1),
  );
}

async function guard(context: BrowserContext) {
  await context.route("**/*", async (route) => {
    const url = route.request().url();
    if (!/^https?:/.test(url) || (await publicUrl(url))) return route.continue();
    return route.abort("blockedbyclient");
  });
}

async function start(threadId: string, userId: string): Promise<Session> {
  const id = `brw_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const dir = sessionDir(userId, id);
  await fs.mkdir(/*turbopackIgnore: true*/ dir, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({
    viewport: VIEWPORT,
    recordVideo: { dir, size: VIEWPORT },
    locale: "en-US",
  });
  await guard(context);
  const page = await context.newPage();
  const s: Session = {
    info: {
      id,
      threadId,
      userId,
      startedAt: Date.now(),
      endedAt: null,
      steps: [],
      recording: false,
      handoffs: [],
    },
    browser,
    context,
    page,
    dir,
    lastAt: Date.now(),
    queue: Promise.resolve(),
    handoff: null,
  };
  sessions.set(threadId, s);
  await persist(s);
  recordAudit({ userId, action: "browser.session", target: id, detail: { threadId, event: "start" } });
  return s;
}

async function close(s: Session): Promise<BrowserSessionInfo> {
  sessions.delete(s.info.threadId);
  await s.handoff?.browser.close().catch(() => {});
  const video = s.page.video();
  await s.context.close().catch(() => {});
  await s.browser.close().catch(() => {});
  try {
    const recorded = await video?.path();
    if (recorded) {
      await fs.rename(
        /*turbopackIgnore: true*/ recorded,
        /*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ s.dir, "recording.webm"),
      );
      s.info.recording = true;
    }
  } catch {
    // No video (nothing was opened): the screenshots remain.
  }
  s.info.endedAt = Date.now();
  await persist(s);
  recordAudit({
    userId: s.info.userId,
    action: "browser.session",
    target: s.info.id,
    detail: { threadId: s.info.threadId, event: "end", steps: s.info.steps.length },
  });
  return s.info;
}

/** Runs `fn` on the conversation's session (started on first use), one step at a time. */
async function withSession<T>(threadId: string, userId: string, fn: (s: Session) => Promise<T>): Promise<T> {
  let s = sessions.get(threadId);
  if (s && s.info.userId !== userId) throw new BrowserError(404, "Not found");
  s ??= await start(threadId, userId);
  const session = s;
  const run = session.queue.then(() => fn(session));
  session.queue = run.catch(() => {});
  session.lastAt = Date.now();
  return run;
}

// ---------------------------------------------------------------- what the agent sees

type PageRead = Pick<PageView, "text" | "links" | "fields" | "buttons">;

/**
 * What the page shows, read in the page. A plain script, not a function:
 * a bundler's helpers (esbuild's `__name`) would ride along into a function's
 * source and fail in the page.
 */
const READ_PAGE = `(() => {
  const root = document.querySelector("main") || document.body;
  const visible = (el) => el.offsetParent !== null;
  const label = (el) =>
    ((el.labels && el.labels[0] && el.labels[0].innerText) || el.getAttribute("aria-label") || el.placeholder || el.name || "").trim();
  return {
    text: root.innerText.replace(/\\n{3,}/g, "\\n\\n").trim(),
    links: [...root.querySelectorAll("a[href]")]
      .map((a) => ({ text: a.innerText.trim().replace(/\\s+/g, " ").slice(0, 80), href: a.href }))
      .filter((l) => l.text && /^https?:/.test(l.href))
      .slice(0, 40),
    fields: [...document.querySelectorAll("input:not([type=hidden]),select,textarea")]
      .filter(visible)
      .map((el) => {
        const select = el.tagName === "SELECT";
        const field = { label: label(el), type: select ? "select" : el.type || "text" };
        if (el.type !== "password" && el.value) field.value = String(el.value).slice(0, 80);
        if (select) field.options = [...el.options].map((o) => o.text.trim()).slice(0, 15);
        return field;
      })
      .filter((f) => f.label && f.type !== "submit")
      .slice(0, 25),
    buttons: [...document.querySelectorAll("button, input[type=submit]")]
      .filter(visible)
      .map((b) => (b.innerText || b.value || "").trim())
      .filter(Boolean)
      .slice(0, 20),
  };
})()`;

async function view(s: Session, action: string, detail: string, find?: string, note?: string): Promise<PageView> {
  const page = s.page;
  await page.waitForLoadState("domcontentloaded", { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(500);
  const read = await page.evaluate<PageRead>(READ_PAGE).catch((e): PageRead => {
    console.error("[browser] read failed", e);
    return { text: "", links: [], fields: [], buttons: [] };
  });
  const n = s.info.steps.length + 1;
  const title = await page.title().catch(() => "");
  await page
    .screenshot({
      type: "jpeg",
      quality: 70,
      path: /*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ s.dir, `${n}.jpg`),
    })
    .catch(() => {});
  s.info.steps.push({ n, action, detail: detail.slice(0, 200), url: page.url(), title, at: Date.now() });
  await persist(s);
  let text = read.text;
  if (find) {
    const lines = text.split("\n");
    const hits = lines.flatMap((line, i) =>
      line.toLowerCase().includes(find.toLowerCase()) ? [lines.slice(Math.max(0, i - 1), i + 3).join("\n")] : [],
    );
    text = hits.length ? hits.join("\n…\n") : `"${find}" is not on this page.`;
  }
  return {
    session: s.info.id,
    step: n,
    url: page.url(),
    title,
    text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n… (cut; use find to search the page)` : text,
    links: read.links,
    fields: read.fields,
    buttons: read.buttons,
    ...(note ? { note } : {}),
  };
}

async function goto(s: Session, url: string): Promise<string | undefined> {
  if (!(await publicUrl(url))) return `Not opened: ${url} is not a public web address.`;
  try {
    const response = await s.page.goto(url, { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT });
    if (response && response.status() >= 400) return `The site answered ${response.status()}.`;
  } catch (error) {
    return `Couldn't open it: ${(error as Error).message.split("\n")[0]}`;
  }
  return undefined;
}

/** A link or button by its visible text (exact first, then partial). */
async function click(s: Session, target: string): Promise<string | undefined> {
  const page = s.page;
  const candidates = [
    page.getByRole("button", { name: target, exact: true }),
    page.getByRole("link", { name: target, exact: true }),
    page.getByRole("button", { name: target }),
    page.getByRole("link", { name: target }),
    page.getByText(target, { exact: true }),
    page.getByText(target),
  ];
  for (const locator of candidates) {
    const first = locator.first();
    if ((await first.count()) && (await first.isVisible().catch(() => false))) {
      await Promise.all([
        page.waitForLoadState("domcontentloaded", { timeout: NAV_TIMEOUT }).catch(() => {}),
        first.click({ timeout: 10_000 }),
      ]).catch(() => {});
      await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
      return undefined;
    }
  }
  return `Nothing to click called "${target}".`;
}

/** Types into (or picks from, or ticks) a field found by its label or placeholder; Enter submits. */
async function fill(s: Session, field: string, value: string, submit: boolean): Promise<string | undefined> {
  const page = s.page;
  for (const locator of [
    page.getByLabel(field, { exact: true }),
    page.getByPlaceholder(field, { exact: true }),
    page.getByLabel(field),
    page.getByPlaceholder(field),
  ]) {
    const el = locator.first();
    if (!(await el.count()) || !(await el.isVisible().catch(() => false))) continue;
    const kind = await el.evaluate((node) =>
      node.tagName === "SELECT" ? "select" : (node as HTMLInputElement).type || "text",
    );
    if (kind === "password") return "Passwords are for the user: hand the page off instead.";
    if (kind === "select") await el.selectOption({ label: value }).catch(() => el.selectOption(value));
    else if (kind === "checkbox" || kind === "radio")
      await (/^(no|false|off)$/i.test(value) ? el.uncheck() : el.check());
    else await el.fill(value);
    if (submit) {
      await Promise.all([
        page.waitForLoadState("domcontentloaded", { timeout: NAV_TIMEOUT }).catch(() => {}),
        el.press("Enter"),
      ]).catch(() => {});
      await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
    }
    return undefined;
  }
  return `No field called "${field}".`;
}

// ---------------------------------------------------------------- the API

export type BrowserAction =
  | { action: "open"; url: string }
  | { action: "click"; target: string }
  | { action: "fill"; field: string; value: string; submit?: boolean }
  | { action: "read"; find?: string }
  | { action: "handoff"; message: string }
  | { action: "take_back"; outcome: "continued" | "skipped" }
  | { action: "close" };

export async function act(
  threadId: string,
  userId: string,
  input: BrowserAction,
): Promise<PageView | BrowserSessionInfo | { session: string; url: string; opened: boolean }> {
  if (input.action === "close") {
    const s = sessions.get(threadId);
    if (!s || s.info.userId !== userId) throw new BrowserError(404, "No browser session in this conversation");
    await s.queue;
    return close(s);
  }
  return withSession(threadId, userId, async (s) => {
    switch (input.action) {
      case "open":
        return view(s, "open", input.url, undefined, await goto(s, input.url));
      case "click":
        return view(s, "click", input.target, undefined, await click(s, input.target));
      case "fill":
        return view(
          s,
          "fill",
          `${input.field}: ${input.value}`,
          undefined,
          await fill(s, input.field, input.value, !!input.submit),
        );
      case "read":
        return view(s, "read", input.find ?? "", input.find);
      case "handoff":
        return handOff(s, input.message);
      case "take_back":
        return takeBack(s, input.outcome);
    }
  });
}

/** Opens the page in a visible Chrome window for the user (again if it's already open). */
async function handOff(s: Session, message: string) {
  const url = s.page.url();
  if (s.handoff?.browser.isConnected()) {
    await s.handoff.page.bringToFront().catch(() => {});
    return { session: s.info.id, url: s.handoff.page.url(), opened: false };
  }
  // Scripted checks open it headless (RESONANCE_HANDOFF_HEADLESS=1), not on the screen.
  const headless = process.env.RESONANCE_HANDOFF_HEADLESS === "1";
  const browser = await chromium.launch({ channel: "chrome", headless });
  const context = await browser.newContext({ storageState: await s.context.storageState(), viewport: null });
  await guard(context);
  const page = await context.newPage();
  const handoff: Handoff = { browser, context, page, state: null };
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame())
      void context
        .storageState()
        .then((state) => {
          handoff.state = state;
        })
        .catch(() => {});
  });
  if (url.startsWith("http"))
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT }).catch(() => {});
  await page.bringToFront().catch(() => {});
  s.handoff = handoff;
  s.info.handoffs.push({ at: Date.now(), url, outcome: null });
  await persist(s);
  recordAudit({ userId: s.info.userId, action: "browser.handoff", target: s.info.id, detail: { url, message } });
  return { session: s.info.id, url, opened: true };
}

/** The user is done: their cookies (a sign-in) come back to the agent's page, at their window's address. */
async function takeBack(s: Session, outcome: "continued" | "skipped"): Promise<PageView> {
  const handoff = s.handoff;
  s.handoff = null;
  let note: string | undefined;
  let url: string | undefined;
  if (handoff) {
    const open = handoff.browser.isConnected();
    const state = open ? await handoff.context.storageState().catch(() => handoff.state) : handoff.state;
    url = open ? handoff.page.url() : undefined;
    await handoff.browser.close().catch(() => {});
    if (outcome === "continued" && state?.cookies.length) await s.context.addCookies(state.cookies).catch(() => {});
    if (!open) note = "The user closed the window before continuing.";
  }
  const last = s.info.handoffs.at(-1);
  if (last && !last.outcome) last.outcome = outcome === "continued" && note ? "closed" : outcome;
  if (outcome === "skipped") note = "The user skipped this step.";
  else if (url?.startsWith("http")) note ??= await goto(s, url);
  return view(s, "take_back", outcome, undefined, note);
}

// ---------------------------------------------------------------- serving

/** A session's record, if it's the user's. */
export async function sessionInfo(id: string, userId: string): Promise<BrowserSessionInfo | null> {
  if (!/^brw_[a-f0-9]{16}$/.test(id)) return null;
  try {
    const raw = await fs.readFile(
      /*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ sessionDir(userId, id), "session.json"),
      "utf8",
    );
    const info = JSON.parse(raw) as BrowserSessionInfo;
    return info.userId === userId ? info : null;
  } catch {
    return null;
  }
}

/** A step's screenshot or the recording, if the session is the user's. */
export async function sessionFile(
  id: string,
  userId: string,
  file: { step: number } | "recording",
): Promise<{ bytes: Buffer; type: string } | null> {
  const info = await sessionInfo(id, userId);
  if (!info) return null;
  const name = file === "recording" ? "recording.webm" : `${file.step}.jpg`;
  if (file !== "recording" && !info.steps.some((st) => st.n === file.step)) return null;
  try {
    const bytes = await fs.readFile(
      /*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ sessionDir(userId, id), name),
    );
    return { bytes, type: file === "recording" ? "video/webm" : "image/jpeg" };
  } catch {
    return null;
  }
}

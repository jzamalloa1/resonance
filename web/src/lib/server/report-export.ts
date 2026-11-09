import "server-only";

import { type Browser, chromium } from "playwright-core";
import { buildDeck, type FigureImage, slideCount } from "@/lib/reports/deck";
import { DISCLAIMER, slug } from "@/lib/reports/types";
import { recordAudit } from "./audit";
import { type ExportSummary, saveExport } from "./exports";
import { printToken } from "./print-token";
import { getReport, ReportError } from "./reports";

/**
 * A report's PDF and deck, made here: headless Chrome (the installed one)
 * opens the print page with a five-minute pass, waits until every figure has
 * drawn (the page sets `window.__reportReady`), pictures each figure for the
 * deck, then prints the PDF. One export at a time: they queue.
 */

export const FORMATS = ["pdf", "pptx"] as const;
export type Format = (typeof FORMATS)[number];

const READY_TIMEOUT = 45_000;
let queue: Promise<unknown> = Promise.resolve();

function base(): string {
  return (process.env.APP_INTERNAL_URL || `http://127.0.0.1:${process.env.PORT || 3000}`).replace(/\/$/, "");
}

function footer(title: string): string {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<div style="width:100%;font-family:Arial,sans-serif;font-size:7.5px;color:#6b7280;padding:0 0.55in;display:flex;justify-content:space-between">
<span>${esc(title)} · ${esc(DISCLAIMER)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;
}

async function render(
  url: string,
  title: string,
  formats: Format[],
): Promise<{ pdf?: Buffer; images: Map<string, FigureImage>; warnings: string[] }> {
  let browser: Browser | null = null;
  const warnings: string[] = [];
  try {
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const context = await browser.newContext({
      viewport: { width: 1000, height: 1300 },
      deviceScaleFactor: 2,
      colorScheme: "light",
    });
    await context.addCookies([{ name: "rs-theme", value: "light", url: base() }]);
    const page = await context.newPage();
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") problems.push(m.text());
    });
    page.on("response", (r) => {
      if (r.status() >= 400) problems.push(`${r.status()} ${new URL(r.url()).pathname}`);
    });
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
    try {
      await page.waitForFunction(() => (window as { __reportReady?: boolean }).__reportReady === true, null, {
        timeout: READY_TIMEOUT,
      });
    } catch {
      const pending = await page.evaluate(() => (window as { __reportPending?: string[] }).__reportPending ?? null);
      warnings.push(
        `Some figures took too long to draw and may be missing (${pending?.join(", ") || "none pending"}).`,
      );
      console.error("[report-export] not ready", { pending, problems: problems.slice(0, 8) });
    }
    const images = new Map<string, FigureImage>();
    if (formats.includes("pptx")) {
      for (const handle of await page.$$("[data-figure-picture]")) {
        const id = await handle.getAttribute("data-figure-picture");
        const box = await handle.boundingBox();
        if (!id || !box || box.width < 10 || box.height < 10) continue;
        const data = await handle.screenshot({ type: "png" });
        images.set(id, { data, width: box.width, height: box.height });
      }
    }
    let pdf: Buffer | undefined;
    if (formats.includes("pdf")) {
      await page.emulateMedia({ media: "print" });
      pdf = await page.pdf({
        format: "Letter",
        printBackground: true,
        margin: { top: "0.6in", bottom: "0.7in", left: "0.55in", right: "0.55in" },
        displayHeaderFooter: true,
        headerTemplate: "<span></span>",
        footerTemplate: footer(title),
      });
    }
    return { pdf, images, warnings };
  } finally {
    await browser?.close().catch(() => {});
  }
}

function pageCount(pdf: Buffer): number {
  return (pdf.toString("latin1").match(/\/Type\s*\/Page(?!s)/g) ?? []).length;
}

/** Makes the requested files of the report's current version and stores them as exports. */
export function exportReport(
  userId: string,
  reportId: string,
  formats: Format[],
  options: { mask?: boolean } = {},
): Promise<ExportSummary[]> {
  const job = queue.then(async () => {
    const report = getReport(reportId, userId);
    if (!report) throw new ReportError(404, "no such report");
    const wanted = FORMATS.filter((f) => formats.includes(f));
    if (!wanted.length) throw new ReportError(400, `formats must be some of ${FORMATS.join(", ")}`);
    const started = Date.now();
    const query = new URLSearchParams({ token: printToken(report.id, userId), ...(options.mask ? { mask: "1" } : {}) });
    const { pdf, images, warnings } = await render(
      `${base()}/reports/${report.id}/print?${query}`,
      report.title,
      wanted,
    );
    const name = slug(report.title);
    const meta = { report: report.id, version: report.version, mask: !!options.mask, warnings };
    const out: ExportSummary[] = [];
    if (pdf) {
      const pages = pageCount(pdf);
      out.push(
        await saveExport(userId, {
          kind: "report_pdf",
          title: report.title,
          filename: `${name}-v${report.version}.pdf`,
          threadId: report.threadId,
          meta: { ...meta, pages, detail: `${pages} pages` },
          content: pdf,
        }),
      );
    }
    if (wanted.includes("pptx")) {
      const deck = await buildDeck(report, images);
      const slides = slideCount(report, images);
      out.push(
        await saveExport(userId, {
          kind: "report_pptx",
          title: report.title,
          filename: `${name}-v${report.version}.pptx`,
          threadId: report.threadId,
          meta: { ...meta, slides, detail: `${slides} slides` },
          content: deck,
        }),
      );
    }
    recordAudit({
      userId,
      action: "report.export",
      target: report.id,
      detail: { version: report.version, formats: wanted, seconds: Math.round((Date.now() - started) / 100) / 10 },
    });
    return out;
  });
  queue = job.catch(() => {});
  return job;
}

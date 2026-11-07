import JSZip from "jszip";
import PptxGenJS from "pptxgenjs";
import { type Block, type Inline, parseBlocks, plainInline } from "./markdown";
import {
  DISCLAIMER,
  type Figure,
  figureNumbers,
  type Report,
  type ReportStat,
  referenceNumbers,
  type Section,
} from "./types";

/**
 * The report as a PowerPoint deck for the brand team (16:9). Text, stats and
 * the focus-area table are native, so they stay editable; maps and charts are
 * pictures of the print page's figures (the export browser captures them).
 * A dark cover in the app's colors, light content slides, a references slide.
 * Pure: the export pipeline hands it the report and the pictures.
 */

export interface FigureImage {
  /** PNG bytes. */
  data: Buffer;
  width: number;
  height: number;
}

const W = 13.333;
const H = 7.5;
const M = 0.6;
const FONT = "Arial";
const C = {
  night: "07080D",
  panel: "12131A",
  line: "2A2C38",
  ink: "111827",
  muted: "4B5563",
  subtle: "6B7280",
  rule: "E5E7EB",
  soft: "F5F3FF",
  violet: "8B5CF6",
  cyan: "22D3EE",
  white: "FFFFFF",
  mist: "A1A6B8",
};

type Run = PptxGenJS.TextProps;

/** The aurora, violet to cyan, as thin strips (shapes take solid fills only). */
function aurora(slide: PptxGenJS.Slide, y: number, h: number, x = 0, w = W) {
  const steps = 40;
  const hex = (a: string, b: string, t: number) =>
    [0, 2, 4]
      .map((i) =>
        Math.round(Number.parseInt(a.slice(i, i + 2), 16) * (1 - t) + Number.parseInt(b.slice(i, i + 2), 16) * t)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
      .toUpperCase();
  for (let i = 0; i < steps; i++) {
    slide.addShape("rect", {
      x: x + (w * i) / steps,
      y,
      w: w / steps + 0.01,
      h,
      fill: { color: hex(C.violet, C.cyan, i / (steps - 1)) },
      line: { type: "none" },
    });
  }
}

function runs(inlines: Inline[], numbers: Map<string, number>, base: Run["options"] = {}): Run[] {
  const out: Run[] = [];
  for (const i of inlines) {
    if (i.kind === "cite") {
      const n = i.ids.map((id) => numbers.get(id)).filter((x): x is number => !!x);
      if (n.length) out.push({ text: n.join(","), options: { ...base, superscript: true, color: C.violet } });
    } else if (i.text) {
      out.push({ text: i.text, options: { ...base, bold: i.bold || base.bold, italic: i.italic } });
    }
  }
  return out.length ? out : [{ text: "", options: base }];
}

/** Paragraph runs for a text box: each block a paragraph, list items bulleted. */
function paragraphs(blocks: Block[], numbers: Map<string, number>, size: number): Run[] {
  const out: Run[] = [];
  const para = (rs: Run[], extra: Run["options"]) => {
    rs[0].options = { ...rs[0].options, ...extra };
    rs[rs.length - 1].options = { ...rs[rs.length - 1].options, breakLine: true };
    out.push(...rs);
  };
  for (const b of blocks) {
    const base = { fontSize: size, color: C.ink, fontFace: FONT };
    if (b.kind === "ul" || b.kind === "ol") {
      for (const item of b.items) {
        para(runs(item, numbers, base), {
          bullet: b.kind === "ol" ? { type: "number" } : { code: "2022" },
          paraSpaceAfter: 4,
          indentLevel: 0,
        });
      }
    } else if (b.kind === "h") {
      para(runs(b.inlines, numbers, { ...base, bold: true, fontSize: size + 1 }), { paraSpaceAfter: 3 });
    } else if (b.kind === "quote") {
      para(runs(b.inlines, numbers, { ...base, italic: true, color: C.muted }), { paraSpaceAfter: 6 });
    } else {
      para(runs(b.inlines, numbers, base), { paraSpaceAfter: 8 });
    }
  }
  return out;
}

/** How many characters fit a box at a font size (Arial, roughly), with some air. */
function capacity(w: number, h: number, size: number): number {
  const perLine = Math.floor((w * 72) / (size * 0.52));
  const lines = Math.floor((h * 72) / (size * 1.38));
  return Math.floor(perLine * lines * 0.82);
}

function textLength(blocks: Block[]): number {
  let n = 0;
  for (const b of blocks) {
    if (b.kind === "ul" || b.kind === "ol") for (const item of b.items) n += plainInline(item).length + 30;
    else n += plainInline(b.inlines).length + 40;
  }
  return n;
}

/** Blocks cut to `max` characters at a sentence, with a pointer to the full text. */
function cut(blocks: Block[], max: number): Block[] {
  const out: Block[] = [];
  let used = 0;
  for (const b of blocks) {
    const len = textLength([b]);
    if (used + len <= max) {
      out.push(b);
      used += len;
      continue;
    }
    if (b.kind === "p") {
      const text = plainInline(b.inlines);
      const room = Math.max(0, max - used - 40);
      const sentences = text.match(/[^.!?]+[.!?]+\s*/g) ?? [text];
      let kept = "";
      for (const s of sentences) {
        if ((kept + s).length > room) break;
        kept += s;
      }
      if (kept) out.push({ kind: "p", inlines: [{ kind: "text", text: kept.trim() }] });
    }
    out.push({ kind: "p", inlines: [{ kind: "text", text: "Continued in the PDF.", italic: true }] });
    break;
  }
  return out;
}

/** A text box that fits: 15pt, else 13pt, else 12pt and cut. */
function addBody(
  slide: PptxGenJS.Slide,
  markdown: string,
  numbers: Map<string, number>,
  box: { x: number; y: number; w: number; h: number },
) {
  let blocks = parseBlocks(markdown);
  if (!blocks.length) return;
  let size = 15;
  for (const s of [15, 13, 12]) {
    size = s;
    if (textLength(blocks) <= capacity(box.w, box.h, s)) break;
  }
  if (textLength(blocks) > capacity(box.w, box.h, size)) blocks = cut(blocks, capacity(box.w, box.h, size));
  slide.addText(paragraphs(blocks, numbers, size), { ...box, valign: "top", margin: 0, fontFace: FONT });
}

function statText(s: ReportStat): string {
  const v = typeof s.value === "number" ? compactNumber(s.value, s.unit) : String(s.value);
  return v;
}

function compactNumber(value: number, unit?: string): string {
  if (unit === "$") {
    if (Math.abs(value) >= 1e6) return `$${(value / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
    if (Math.abs(value) >= 1e3) return `$${Math.round(value / 1e3)}k`;
    return `$${Math.round(value)}`;
  }
  if (unit === "share") return `${Math.round(value * 100)}%`;
  const n =
    Math.abs(value) >= 1e6
      ? `${(value / 1e6).toFixed(1).replace(/\.0$/, "")}M`
      : Math.abs(value) >= 1e4
        ? `${Math.round(value / 1e3)}k`
        : Math.abs(value) >= 100
          ? Math.round(value).toLocaleString("en-US")
          : String(Math.round(value * 10) / 10);
  return unit === "%" ? `${n}%` : n;
}

function stats(
  slide: PptxGenJS.Slide,
  list: ReportStat[],
  box: { x: number; y: number; w: number; h: number },
  dark: boolean,
): number {
  const n = list.length;
  if (!n) return box.y;
  const gap = 0.2;
  const cols = n <= 2 ? n : n === 3 ? 3 : box.w > 8 ? 4 : 2;
  const rows = Math.ceil(n / cols);
  const w = (box.w - gap * (cols - 1)) / cols;
  const h = Math.min(1.5, (box.h - gap * (rows - 1)) / rows);
  list.forEach((s, i) => {
    const x = box.x + (i % cols) * (w + gap);
    const y = box.y + Math.floor(i / cols) * (h + gap);
    slide.addShape("roundRect", {
      x,
      y,
      w,
      h,
      rectRadius: 0.08,
      fill: { color: dark ? C.panel : C.soft },
      line: { color: dark ? C.line : "DDD6FE", width: 0.75 },
    });
    slide.addText(
      [
        // Its own unit ("NBRx/yr") small beside the number; "$", "%" and shares are in it.
        {
          text: statText(s),
          options: { fontSize: h > 1.2 ? 30 : 24, bold: true, color: dark ? C.white : C.ink },
        },
        {
          text: s.unit && !["$", "%", "share", "index"].includes(s.unit) ? ` ${s.unit}` : "",
          options: { fontSize: 12, color: dark ? C.mist : C.muted, breakLine: true },
        },
        { text: s.label ?? "", options: { fontSize: 11, color: dark ? C.mist : C.muted } },
      ],
      { x: x + 0.18, y: y + 0.12, w: w - 0.36, h: h - 0.24, valign: "middle", fontFace: FONT, margin: 0 },
    );
  });
  /** Where the boxes end. */
  return box.y + rows * h + (rows - 1) * gap;
}

function placeImage(slide: PptxGenJS.Slide, image: FigureImage, box: { x: number; y: number; w: number; h: number }) {
  const ratio = image.width / image.height;
  let w = box.w;
  let h = w / ratio;
  if (h > box.h) {
    h = box.h;
    w = h * ratio;
  }
  slide.addImage({
    data: `data:image/png;base64,${image.data.toString("base64")}`,
    x: box.x + (box.w - w) / 2,
    y: box.y + (box.h - h) / 2,
    w,
    h,
  });
}

function caption(slide: PptxGenJS.Slide, text: string, box: { x: number; y: number; w: number }) {
  slide.addText(text, { ...box, h: 0.4, fontSize: 10.5, color: C.subtle, fontFace: FONT, margin: 0, valign: "top" });
}

function figureCaption(f: Figure, number: number | undefined, refs: Map<string, number>): string {
  const sources = (f.sources ?? []).map((s) => refs.get(s)).filter((x): x is number => !!x);
  const end = (t: string) => (/[.!?]$/.test(t) ? t : `${t}.`);
  return [
    `Figure${number ? ` ${number}` : ""}.`,
    f.caption ? end(f.caption.trim()) : "",
    sources.length ? `Sources: ${sources.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function areasTable(
  slide: PptxGenJS.Slide,
  f: Extract<Figure, { kind: "areas" }>,
  box: { x: number; y: number; w: number },
  rows: number,
) {
  const head = (text: string) => ({
    text,
    options: { bold: true, color: C.white, fill: { color: C.violet }, fontSize: 11 },
  });
  const cell = (text: string, opts: Record<string, unknown> = {}) => ({
    text,
    options: { fontSize: 10.5, color: C.ink, ...opts },
  });
  const body = f.areas
    .slice(0, rows)
    .map((a) => [cell(a.zcta, { bold: true }), cell(a.name ?? ""), cell((a.why ?? "").slice(0, 220))]);
  slide.addTable([[head("ZIP"), head("Area"), head("Why here")], ...body], {
    x: box.x,
    y: box.y,
    w: box.w,
    colW: [0.9, 2.4, box.w - 3.3],
    fontFace: FONT,
    border: { type: "solid", color: C.rule, pt: 0.75 },
    margin: 0.06,
    autoPage: false,
  });
}

interface Ctx {
  pptx: PptxGenJS;
  report: Report;
  refs: Map<string, number>;
  figs: Map<string, number>;
  images: Map<string, FigureImage>;
  footer: string;
}

function lightSlide(ctx: Ctx, heading: string, kicker?: string): PptxGenJS.Slide {
  const slide = ctx.pptx.addSlide();
  slide.background = { color: C.white };
  aurora(slide, 0, 0.08);
  if (kicker) {
    slide.addText(kicker, {
      x: M,
      y: 0.38,
      w: W - 2 * M,
      h: 0.3,
      fontSize: 11,
      bold: true,
      color: C.violet,
      charSpacing: 2,
      fontFace: FONT,
      margin: 0,
    });
  }
  slide.addText(heading, {
    x: M,
    y: kicker ? 0.66 : 0.45,
    w: W - 2 * M,
    h: 0.7,
    fontSize: 26,
    bold: true,
    color: C.ink,
    fontFace: FONT,
    margin: 0,
    valign: "top",
  });
  slide.addShape("line", { x: M, y: H - 0.5, w: W - 2 * M, h: 0, line: { color: C.rule, width: 0.75 } });
  slide.addText(ctx.footer, {
    x: M,
    y: H - 0.45,
    w: W - 2 * M - 1,
    h: 0.3,
    fontSize: 9,
    color: C.subtle,
    fontFace: FONT,
    margin: 0,
  });
  slide.slideNumber = {
    x: W - M - 0.6,
    y: H - 0.45,
    w: 0.6,
    h: 0.3,
    fontSize: 9,
    color: C.subtle,
    fontFace: FONT,
    align: "right",
  };
  return slide;
}

function coverSlide(ctx: Ctx) {
  const { report } = ctx;
  const slide = ctx.pptx.addSlide();
  slide.background = { color: C.night };
  aurora(slide, 0, 0.12);
  slide.addText("OUTREACH FOCUS PLAN", {
    x: M,
    y: 0.9,
    w: W - 2 * M,
    h: 0.35,
    fontSize: 12,
    bold: true,
    color: C.cyan,
    charSpacing: 3,
    fontFace: FONT,
    margin: 0,
  });
  slide.addText(report.title, {
    x: M,
    y: 1.3,
    w: W - 2 * M,
    h: 1.5,
    fontSize: 40,
    bold: true,
    color: C.white,
    fontFace: FONT,
    margin: 0,
    valign: "top",
    fit: "shrink",
  });
  if (report.doc.subtitle) {
    slide.addText(report.doc.subtitle, {
      x: M,
      y: 2.85,
      w: W - 2 * M,
      h: 0.5,
      fontSize: 18,
      color: C.mist,
      fontFace: FONT,
      margin: 0,
    });
  }
  stats(slide, report.doc.highlights ?? [], { x: M, y: 3.75, w: W - 2 * M, h: 1.6 }, true);
  const date = new Date(report.updatedAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  slide.addText(`Prepared by Resonance · ${date} · Version ${report.version}`, {
    x: M,
    y: H - 1.05,
    w: W - 2 * M,
    h: 0.3,
    fontSize: 11,
    color: C.mist,
    fontFace: FONT,
    margin: 0,
  });
  slide.addText(DISCLAIMER, {
    x: M,
    y: H - 0.7,
    w: W - 2 * M,
    h: 0.3,
    fontSize: 9,
    color: C.subtle,
    fontFace: FONT,
    margin: 0,
  });
}

function sectionSlides(ctx: Ctx, section: Section, index: number) {
  const kicker = String(index + 1).padStart(2, "0");
  const [first, ...rest] = section.figures;
  const top = 1.55;
  const bottom = H - 0.7;
  const slide = lightSlide(ctx, section.heading, kicker);
  const visual = first && (first.kind === "stats" || first.kind === "areas" || ctx.images.has(first.id));
  if (!visual) {
    addBody(slide, section.body, ctx.refs, { x: M, y: top, w: W - 2 * M, h: bottom - top });
  } else {
    const textW = 5.3;
    addBody(slide, section.body, ctx.refs, { x: M, y: top, w: textW, h: bottom - top });
    const box = { x: M + textW + 0.4, y: top, w: W - 2 * M - textW - 0.4, h: bottom - top - 0.5 };
    figure(ctx, slide, first, box);
  }
  for (const f of visual ? rest : section.figures) {
    if (f.kind !== "stats" && f.kind !== "areas" && !ctx.images.has(f.id)) continue;
    const s = lightSlide(ctx, section.heading, `${kicker} · ${f.kind === "areas" ? "FOCUS AREAS" : "FIGURE"}`);
    figure(ctx, s, f, { x: M, y: top, w: W - 2 * M, h: bottom - top - 0.5 });
  }
}

function figure(ctx: Ctx, slide: PptxGenJS.Slide, f: Figure, box: { x: number; y: number; w: number; h: number }) {
  const text = figureCaption(f, ctx.figs.get(f.id), ctx.refs);
  if (f.kind === "stats") {
    const bottom = stats(slide, f.stats, { x: box.x, y: box.y, w: box.w, h: Math.min(box.h, 3.4) }, false);
    caption(slide, text, { x: box.x, y: bottom + 0.12, w: box.w });
    return;
  }
  if (f.kind === "areas") {
    const rows = Math.max(3, Math.floor((box.h - 0.4) / 0.48));
    areasTable(slide, f, box, rows);
    const more = f.areas.length - rows;
    caption(slide, more > 0 ? `${text} ${more} more in the PDF.` : text, {
      x: box.x,
      y: box.y + box.h + 0.05,
      w: box.w,
    });
    return;
  }
  const image = ctx.images.get(f.id);
  if (!image) return;
  placeImage(slide, image, box);
  caption(slide, text, { x: box.x, y: box.y + box.h + 0.05, w: box.w });
}

function referencesSlide(ctx: Ctx) {
  const sources = ctx.report.doc.sources ?? [];
  if (!sources.length) return;
  const slide = lightSlide(ctx, "References", "SOURCES AND METHODS");
  const lines: Run[] = sources.map((s, i) => ({
    text: `${i + 1}. ${[s.publisher, s.name].filter(Boolean).join(", ")}${s.vintage ? ` (${s.vintage})` : ""}${
      s.url ? `. ${s.url}` : ""
    }`,
    options: { breakLine: true, paraSpaceAfter: 4 },
  }));
  const half = Math.ceil(lines.length / 2);
  const two = lines.length > 9;
  const colW = two ? (W - 2 * M - 0.4) / 2 : W - 2 * M;
  const size = lines.length > 18 ? 9 : 10.5;
  const opts = {
    y: 1.55,
    h: H - 2.35,
    w: colW,
    fontSize: size,
    color: C.ink,
    fontFace: FONT,
    valign: "top" as const,
    margin: 0,
  };
  slide.addText(two ? lines.slice(0, half) : lines, { ...opts, x: M });
  if (two) slide.addText(lines.slice(half), { ...opts, x: M + colW + 0.4 });
}

/**
 * pptxgenjs writes a paragraph-properties block before every run of a
 * paragraph; OOXML allows one, first. PowerPoint reads the first (the bullet),
 * LibreOffice the last (none). Keep each paragraph's first.
 */
export async function tidy(deck: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(deck);
  const PPR = /<a:pPr\b[^>]*\/>|<a:pPr\b[^>]*>[\s\S]*?<\/a:pPr>/g;
  for (const name of Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))) {
    const xml = (await zip.file(name)?.async("string")) ?? "";
    const fixed = xml.replace(/<a:p>([\s\S]*?)<\/a:p>/g, (_, inner: string) => {
      let first = true;
      const once = inner.replace(PPR, (ppr) => {
        if (!first) return "";
        first = false;
        return ppr;
      });
      return `<a:p>${once}</a:p>`;
    });
    zip.file(name, fixed);
  }
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

/** The deck's bytes. */
export async function buildDeck(report: Report, images: Map<string, FigureImage>): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = "Resonance";
  pptx.company = "Resonance";
  pptx.title = report.title;
  pptx.subject = "Outreach focus plan";
  const ctx: Ctx = {
    pptx,
    report,
    refs: referenceNumbers(report.doc),
    figs: figureNumbers(report.doc),
    images,
    footer: `${report.title} · Internal · Synthetic data`,
  };
  coverSlide(ctx);
  if (report.doc.summary) {
    const slide = lightSlide(ctx, "Executive summary", "SUMMARY");
    addBody(slide, report.doc.summary, ctx.refs, { x: M, y: 1.55, w: W - 2 * M, h: H - 2.25 });
  }
  report.doc.sections.forEach((s, i) => {
    sectionSlides(ctx, s, i);
  });
  referencesSlide(ctx);
  return tidy((await pptx.write({ outputType: "nodebuffer" })) as Buffer);
}

/** How many slides a deck of this report has (for the export's description). */
export function slideCount(report: Report, images: Map<string, FigureImage>): number {
  let n = 1 + (report.doc.summary ? 1 : 0) + (report.doc.sources?.length ? 1 : 0);
  for (const s of report.doc.sections) {
    const shown = s.figures.filter((f) => f.kind === "stats" || f.kind === "areas" || images.has(f.id));
    n += 1 + Math.max(0, shown.length - (shown[0] === s.figures[0] ? 1 : 0));
  }
  return n;
}

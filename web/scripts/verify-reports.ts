/**
 * Zero-cost checks for reports in the browser and the deck builder:
 * - the doc write_report saves (agent/tests/fixtures/report-doc.json) passes
 *   the web app's schema, and its references number in order;
 * - the markdown subset: blocks, citations, text still streaming;
 * - a write_report call's partial arguments laid over the saved report;
 * - the deck: one slide per part, native bullets and citations, pictures.
 *
 *   npm run verify:reports
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { buildDeck, slideCount } from "../src/lib/reports/deck";
import { withDraft, writingNow } from "../src/lib/reports/draft";
import { citedIds, parseBlocks, parseInline, plainInline } from "../src/lib/reports/markdown";
import { DocSchema, figureNumbers, type Report, referenceNumbers, slug } from "../src/lib/reports/types";

const failures: string[] = [];
const check = (ok: boolean, msg: string) => {
  console.log(`${ok ? "PASS" : "FAIL"} — ${msg}`);
  if (!ok) failures.push(msg);
};

// ---------------------------------------------------------------- the agent's doc
const raw = JSON.parse(
  readFileSync(path.resolve(__dirname, "../../agent/tests/fixtures/report-doc.json"), "utf8"),
) as unknown;
const parsed = DocSchema.safeParse(raw);
check(parsed.success, `write_report's doc passes the schema${parsed.success ? "" : `: ${parsed.error.message}`}`);
if (!parsed.success) process.exit(1);
const doc = parsed.data;
const report: Report = {
  id: "rpt-1",
  threadId: "t-1",
  title: "Velarin outreach focus plan: Texas",
  doc,
  version: 3,
  editedBy: "agent",
  createdAt: 0,
  updatedAt: 1_762_400_000_000,
};
const refs = referenceNumbers(doc);
check(refs.get("places") === 1 && refs.get("model:drivers") === 2, "references number in the doc's order");
check(doc.highlights?.[1]?.value === "<11" && doc.highlights?.[1]?.suppressed === true, "small counts arrive as <11");
const figs = figureNumbers(doc);
check(figs.size === 6 && [...figs.values()].join() === "1,2,3,4,5,6", "figures number across sections");
check(slug(report.title) === "velarin-outreach-focus-plan-texas", "file names from titles");

// ---------------------------------------------------------------- markdown
const summary = parseBlocks(doc.summary);
check(summary.length === 1 && summary[0].kind === "ul" && summary[0].items.length === 2, "bullets parse as one list");
const first = summary[0].kind === "ul" ? summary[0].items[0] : [];
check(
  first.some((i) => i.kind === "text" && i.bold && i.text === "five") &&
    first.some((i) => i.kind === "cite" && i.ids.join() === "places,model:drivers"),
  "bold and multi-citations inside a bullet",
);
check(plainInline(first, refs) === "Focus on five Valley areas [1, 2].", "plain text numbers citations");
const body = parseBlocks(doc.sections[0].body);
check(body.map((b) => b.kind).join() === "h,p,ol", "headings, paragraphs and numbered lists");
check(
  JSON.stringify(parseInline("still **writ")) === JSON.stringify([{ kind: "text", text: "still **writ" }]),
  "an unclosed ** while streaming stays text",
);
check(
  parseInline("snake_case_name and _italic_").filter((i) => i.kind === "text" && i.italic).length === 1,
  "underscores inside words aren't italics",
);
check(citedIds("a [@x] b [@y; @x]").join() === "x,y", "cited ids in order");

// ---------------------------------------------------------------- the live preview
const [s0, s1, s2] = doc.sections;
const draft = withDraft(
  report,
  {
    update: {
      title: "New title",
      sections: [
        { id: s0.id, heading: "Rewritten", body: "Now", figures: [{ kind: "map", layer: "resonance" }] },
        {
          heading: "Brand new",
          body: "Half a sent",
          figures: [{ kind: "stats", stats: [{ value: 3 }] }, { kind: "x" }],
        },
      ],
      remove: [s1.id],
    },
  },
  "call-1",
);
check(draft.title === "New title" && draft.streaming, "the draft's title");
check(
  draft.doc.sections.map((s) => s.heading).join("|") === `Rewritten|${s2.heading}|Brand new`,
  "rewrites stay in place, removals go, new sections append",
);
check(
  draft.doc.sections[0].draft === true && draft.doc.sections[1].draft === undefined,
  "only the call's sections are drafts",
);
check(draft.doc.sections[2].writing === true && !draft.doc.sections[0].writing, "the last one is being written");
const newFigs = draft.doc.sections[2].figures;
check(newFigs.length === 1 && newFigs[0].kind === "stats", "unknown figure kinds are skipped while streaming");
check(draft.doc.sources.length === doc.sources.length, "saved references stay while the call streams");
const fresh = withDraft(
  report,
  { update: { new_report: true, title: "Other", sections: [{ heading: "Only" }] } },
  "c2",
);
check(fresh.id === null && fresh.doc.sections.length === 1 && fresh.version === 0, "new_report starts empty");
check(withDraft(null, { update: {} }, "c3").doc.sections.length === 0, "nothing yet before the first argument");
check(writingNow({ update: { summary: "x" } }) === "Executive summary", "the chat names the part being written");
check(writingNow({ update: { summary: "x", sections: [{ heading: "Plan" }] } }) === "Plan", "…then the section");

// ---------------------------------------------------------------- the deck
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
const mapFigure = doc.sections[0].figures[0];
const planFigure = doc.sections[1].figures[0];
const images = new Map([
  [mapFigure.id, { data: PNG, width: 800, height: 500 }],
  [planFigure.id, { data: PNG, width: 800, height: 600 }],
]);

void (async () => {
  const deck = await buildDeck(report, images);
  const zip = await JSZip.loadAsync(deck);
  const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
  const expected = slideCount(report, images);
  check(slides.length === expected, `deck has ${slides.length} slides (expected ${expected})`);
  const xml = async (n: number) => (await zip.file(`ppt/slides/slide${n}.xml`)?.async("string")) ?? "";
  const cover = await xml(1);
  check(
    cover.includes("Velarin outreach focus plan: Texas") && cover.includes("&lt;11"),
    "cover: title and highlights",
  );
  const summarySlide = await xml(2);
  check((summarySlide.match(/<a:buChar/g) ?? []).length === 2, "summary bullets are native bullets");
  const paragraphs = (await Promise.all(slides.map((_, i) => xml(i + 1)))).flatMap(
    (x) => x.match(/<a:p>[\s\S]*?<\/a:p>/g) ?? [],
  );
  check(
    paragraphs.every((p) => (p.match(/<a:pPr\b/g) ?? []).length <= 1),
    "one paragraph-properties block per paragraph (pptxgenjs writes one per run)",
  );
  check(/baseline="30000"[^>]*>[\s\S]*?<a:t>1,2<\/a:t>/.test(summarySlide), "citations are superscript numbers");
  const media = Object.keys(zip.files).filter((f) => f.startsWith("ppt/media/") && !f.endsWith("/"));
  check(media.length === 2, "figures captured by the browser become pictures");
  const all = (await Promise.all(slides.map((_, i) => xml(i + 1)))).join("\n");
  check(all.includes("<a:tbl>") && all.includes("78541"), "the focus areas are a native table");
  check(all.includes("References") && all.includes("PLACES: Local Data for Better Health"), "a references slide");
  check(all.includes("Internal · Synthetic data"), "every content slide says what it is");

  if (failures.length) {
    console.error(`\n${failures.length} failed`);
    process.exit(1);
  }
  console.log("\nAll report checks passed.");
})();

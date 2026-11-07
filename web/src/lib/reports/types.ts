import { z } from "zod";
import { StatSchema } from "@/lib/dashboards/types";

/**
 * A report: the outreach focus plan the agent writes (write_report, in
 * agent/tools/report.py) and the user reads, edits, rates and exports. One
 * conversation can hold several; each save is a version. Shared by the server
 * (validation), the reader, the print page and the deck builder.
 *
 * Figures are frozen when written: a map names its features artifact, layer,
 * weights and outlined focus areas; the plan its artifact and budget. Text is
 * markdown with inline citations, `[@places]`, numbered by `doc.sources`.
 */

export const LAYERS = ["opportunity", "resonance", "prevalence"] as const;

export const ReportStatSchema = StatSchema.extend({ suppressed: z.boolean().optional() });
export type ReportStat = z.infer<typeof ReportStatSchema>;

const figureBase = {
  id: z.string().min(1).max(40),
  caption: z.string().max(300).optional(),
  /** Source ids the figure is drawn from (they get reference numbers too). */
  sources: z.array(z.string().max(60)).max(12).optional(),
};

export const FigureSchema = z.discriminatedUnion("kind", [
  z.object({
    ...figureBase,
    kind: z.literal("map"),
    map: z.object({
      features: z.string().max(80),
      state: z.string().max(2),
      layer: z.enum(LAYERS),
      /** ZIP areas outlined (the approved focus). */
      focus: z.array(z.string().max(10)).max(80).optional(),
      /** The opportunity weights when it was written (else the features' defaults). */
      weights: z.record(z.string(), z.number()).optional(),
    }),
  }),
  z.object({ ...figureBase, kind: z.literal("drivers"), drivers: z.string().max(80) }),
  z.object({
    ...figureBase,
    kind: z.literal("plan"),
    plan: z.object({ artifact: z.string().max(80), budget: z.number().nonnegative() }),
  }),
  z.object({
    ...figureBase,
    kind: z.literal("areas"),
    areas: z
      .array(
        z.object({
          zcta: z.string().max(10),
          name: z.string().max(120).optional(),
          why: z.string().max(600).optional(),
          metrics: z.record(z.string(), z.union([z.number(), z.string(), z.null()])).optional(),
        }),
      )
      .max(80),
  }),
  z.object({ ...figureBase, kind: z.literal("chart"), chart: z.string().max(80) }),
  z.object({ ...figureBase, kind: z.literal("stats"), stats: z.array(ReportStatSchema).max(4) }),
]);
export type Figure = z.infer<typeof FigureSchema>;
export type FigureKind = Figure["kind"];

export const SectionSchema = z.object({
  id: z.string().min(1).max(40),
  heading: z.string().max(160),
  body: z.string().max(12000),
  figures: z.array(FigureSchema).max(4).default([]),
  /** Who wrote this version of the section. */
  by: z.enum(["agent", "user"]).default("agent"),
  /** The run that wrote it (its LangSmith trace takes the section's ratings). */
  run: z.string().max(80).optional(),
});
export type Section = z.infer<typeof SectionSchema>;

export const SourceSchema = z.object({
  id: z.string().max(60),
  name: z.string().max(300),
  publisher: z.string().max(120).optional(),
  vintage: z.string().max(80).optional(),
  geography: z.string().max(80).optional(),
  url: z.string().max(500).optional(),
  note: z.string().max(600).optional(),
  /** public (the catalog), brand (the data room) or method (a model in the conversation). */
  kind: z.enum(["public", "brand", "method"]).optional(),
});
export type Source = z.infer<typeof SourceSchema>;

export const DocSchema = z.object({
  subtitle: z.string().max(300).nullish(),
  summary: z.string().max(4000).nullish(),
  highlights: z.array(ReportStatSchema).max(4).nullish(),
  sections: z.array(SectionSchema).max(16).default([]),
  sources: z.array(SourceSchema).max(60).default([]),
  /** Two-letter state the analysis covers. */
  state: z.string().max(2).nullish(),
});
export type ReportDoc = z.infer<typeof DocSchema>;

export interface Report {
  id: string;
  threadId: string | null;
  title: string;
  doc: ReportDoc;
  version: number;
  editedBy: "agent" | "user";
  createdAt: number;
  updatedAt: number;
}

export interface ReportVersion {
  version: number;
  author: "agent" | "user";
  title: string;
  note: string | null;
  sections: number;
  createdAt: number;
}

export interface ReportExportRef {
  id: string;
  kind: string;
  filename: string;
  size: number;
  version: number | null;
  /** Made with the demo mask on. */
  mask: boolean;
  createdAt: number;
}

export interface ReportSummary {
  id: string;
  threadId: string | null;
  threadTitle: string | null;
  title: string;
  subtitle: string | null;
  summary: string | null;
  highlights: ReportStat[];
  sections: number;
  figures: Record<string, number>;
  version: number;
  editedBy: string;
  updatedAt: number;
  exports: ReportExportRef[];
}

/** The pointer write_report leaves in the `report` state key. */
export interface ReportRef {
  id: string;
  version: number;
  title: string;
  at: number;
}

export function readReportRef(state: unknown): ReportRef | null {
  const value = (state as { report?: unknown } | undefined)?.report as ReportRef | undefined;
  return value && typeof value.id === "string" && typeof value.version === "number" ? value : null;
}

// ---------------------------------------------------------------- numbering

/** Reference numbers: a source's place in `doc.sources` (cited first, as they appear; then figures'). */
export function referenceNumbers(doc: Pick<ReportDoc, "sources">): Map<string, number> {
  return new Map((doc.sources ?? []).map((s, i) => [s.id, i + 1]));
}

/** Figure numbers across the report, in reading order. */
export function figureNumbers(doc: { sections: { figures: { id: string }[] }[] }): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of doc.sections ?? []) for (const f of s.figures ?? []) out.set(f.id, out.size + 1);
  return out;
}

export const FIGURE_LABELS: Record<FigureKind, string> = {
  map: "Map",
  drivers: "Driver model",
  plan: "Channel plan",
  areas: "Focus areas",
  chart: "Chart",
  stats: "Key numbers",
};

export const LAYER_TITLES: Record<(typeof LAYERS)[number], string> = {
  opportunity: "Opportunity, percentile",
  resonance: "Resonance index (state = 100)",
  prevalence: "Diagnosed diabetes, % of adults",
};

/** A file name from a title: "Velarin outreach focus plan: Texas" → "velarin-outreach-focus-plan-texas". */
export function slug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "report"
  );
}

export const DISCLAIMER =
  "Internal planning document · Synthetic brand data for the fictional brand Velarin · Not medical advice";

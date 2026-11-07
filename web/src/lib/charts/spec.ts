import { z } from "zod";

/**
 * ChartSpec: how the agent describes a chart. The agent names columns and the
 * chart's job; the rows come from a table (an artifact the render_chart tool
 * published, or a few inline rows in a generated-UI fence). The same spec
 * drives the chat card, dashboard tiles and the Explore quadrant.
 *
 * agent/charts/spec.py is the Python twin; both are checked against
 * agent/tests/fixtures/chart-specs.json.
 */

export const CHART_KINDS = [
  "bar",
  "line",
  "area",
  "scatter",
  "quadrant",
  "radar",
  "parallel",
  "sankey",
  "treemap",
  "heatmap",
  "table",
] as const;
export type ChartKind = (typeof CHART_KINDS)[number];

const Column = z.string().min(1).max(80);
const Text = (max: number) => z.string().max(max);

export const ChartSpecSchema = z
  .object({
    kind: z.enum(CHART_KINDS),
    title: z.string().min(1).max(120),
    subtitle: Text(200).optional(),
    /** Category, time or numeric column on the horizontal axis (bar, line, area, scatter, quadrant, heatmap). */
    x: Column.optional(),
    /** Measure column(s); several make several series (wide format). */
    y: z.union([Column, z.array(Column).min(1).max(8)]).optional(),
    /** Long format: the column whose values name the series (color). */
    series: Column.optional(),
    /** Bubble size (scatter, quadrant). */
    size: Column.optional(),
    /** An id per row (a ZCTA or an NPI): lets the chart cross-filter the map. */
    key: Column.optional(),
    /** What `key` holds, when it links rows to the map. */
    link: z.enum(["zcta", "npi"]).optional(),
    /** A display name per row (tooltips, point labels, radar/parallel entities, treemap leaves). */
    label: Column.optional(),
    /** The measure of a sankey link, treemap leaf or heatmap cell. */
    value: Column.optional(),
    source: Column.optional(),
    target: Column.optional(),
    /** Radar and parallel axes; table columns. */
    dims: z.array(Column).min(1).max(12).optional(),
    /** Line/area: an uncertainty band between two columns. */
    band: z.object({ lower: Column, upper: Column, label: Text(60).optional() }).optional(),
    /** Line/area: the x value where history ends and the forecast starts. */
    split: z.union([z.string(), z.number()]).optional(),
    /** Line/area: columns drawn dashed (forecasts, targets). */
    dashed: z.array(Column).max(8).optional(),
    /** Quadrant: where the axes split (default: medians), corner labels, and the quadrant to emphasize. */
    quadrant: z
      .object({
        x: z.number().optional(),
        y: z.number().optional(),
        labels: z.tuple([Text(40), Text(40), Text(40), Text(40)]).optional(),
        focus: z.enum(["tl", "tr", "bl", "br"]).optional(),
      })
      .optional(),
    orientation: z.enum(["vertical", "horizontal"]).optional(),
    stacked: z.boolean().optional(),
    /** Categories or keys to emphasize; the rest are muted. */
    highlight: z.array(z.string().max(80)).max(50).optional(),
    sort: z.enum(["asc", "desc"]).optional(),
    limit: z.number().int().min(1).max(5000).optional(),
    /** Display names and units by column ("%", "share" for 0-1, "$", "index", or any short unit). */
    labels: z.record(Text(60)).optional(),
    units: z.record(Text(20)).optional(),
    note: Text(300).optional(),
    /** Catalog ids of the data behind it (e.g. places, acs, brand). */
    sources: z.array(z.string().max(40)).max(12).optional(),
  })
  .strict();

export type ChartSpec = z.infer<typeof ChartSpecSchema>;

/** Row-major table: what pandas' `to_json(orient="split")` writes, rows under `rows`. */
export interface ChartData {
  columns: string[];
  rows: unknown[][];
}

/** The columns each kind needs, as spec fields. */
export const REQUIRED: Record<ChartKind, (keyof ChartSpec)[]> = {
  bar: ["x", "y"],
  line: ["x", "y"],
  area: ["x", "y"],
  scatter: ["x", "y"],
  quadrant: ["x", "y"],
  radar: ["dims", "label"],
  parallel: ["dims"],
  sankey: ["source", "target", "value"],
  treemap: ["label", "value"],
  heatmap: ["x", "y", "value"],
  table: [],
};

export function ys(spec: ChartSpec): string[] {
  return spec.y === undefined ? [] : Array.isArray(spec.y) ? spec.y : [spec.y];
}

/** Every column the spec names. */
export function columnsOf(spec: ChartSpec): string[] {
  const out = new Set<string>();
  for (const c of [spec.x, spec.series, spec.size, spec.key, spec.label, spec.value, spec.source, spec.target]) {
    if (c) out.add(c);
  }
  for (const c of [...ys(spec), ...(spec.dims ?? []), ...(spec.dashed ?? [])]) out.add(c);
  if (spec.band) {
    out.add(spec.band.lower);
    out.add(spec.band.upper);
  }
  return [...out];
}

/** Accepts `{columns, rows}`, pandas' `{columns, data}`, or an array of records. */
export function normalizeData(input: unknown): ChartData | null {
  if (Array.isArray(input)) {
    const records = input.filter(
      (r): r is Record<string, unknown> => !!r && typeof r === "object" && !Array.isArray(r),
    );
    const columns = [...new Set(records.flatMap((r) => Object.keys(r)))];
    return { columns, rows: records.map((r) => columns.map((c) => r[c] ?? null)) };
  }
  const v = input as { columns?: unknown; rows?: unknown; data?: unknown } | null;
  if (!v || !Array.isArray(v.columns)) return null;
  const rows = Array.isArray(v.rows) ? v.rows : Array.isArray(v.data) ? v.data : null;
  if (!rows || !rows.every(Array.isArray)) return null;
  return { columns: v.columns.map(String), rows: rows as unknown[][] };
}

/** Problems that would stop the spec from drawing this table (empty when it can). */
export function checkSpec(spec: ChartSpec, data: ChartData): string[] {
  const problems: string[] = [];
  for (const field of REQUIRED[spec.kind]) {
    if (spec[field] === undefined) problems.push(`${spec.kind} needs "${field}"`);
  }
  if (spec.kind === "radar" && (spec.dims?.length ?? 0) < 3) problems.push("radar needs at least 3 dims");
  if (spec.kind === "parallel" && (spec.dims?.length ?? 0) < 2) problems.push("parallel needs at least 2 dims");
  const have = new Set(data.columns);
  for (const c of columnsOf(spec)) if (!have.has(c)) problems.push(`no column "${c}"`);
  if (spec.series && ys(spec).length > 1) problems.push('use either several "y" columns or "series", not both');
  return problems;
}

export function parseSpec(input: unknown): { spec: ChartSpec } | { error: string } {
  const parsed = ChartSpecSchema.safeParse(input);
  if (parsed.success) return { spec: parsed.data };
  return { error: parsed.error.issues.map((i) => `${i.path.join(".") || "spec"}: ${i.message}`).join("; ") };
}

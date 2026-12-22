import type { ComponentType } from "react";
import { z } from "zod";
import { ChartSpecSchema } from "@/lib/charts/spec";
import { createGenerativeUI, standardUI } from "@/lib/copilotkit/genui";

/**
 * The generative UI catalog the agent writes ```a2ui fences against: a slim
 * cut of CopilotKit's standard components plus Resonance's own. Ours take ids
 * (a ZIP area, an NPI, a chart) and read the values from the map's data in the
 * browser, so the model never types the numbers it shows.
 *
 * The prop schemas and descriptions live here, without React: the catalog
 * binds real components (lib/genui/catalog.tsx), and scripts/export-genui.ts
 * builds the same catalog with stubs to write the agent's prompt
 * (agent/genui/catalog.md, checked for drift by `make check`).
 */

export const CATALOG_ID = "resonance/ui@1";

/** Standard components kept: layout, text, data, inputs. Media, maps, charts and overlays go. */
export const STANDARD_KEPT = [
  "Row",
  "Column",
  "Grid",
  "GridItem",
  "Box",
  "Card",
  "Divider",
  "Tabs",
  "Title",
  "Text",
  "Caption",
  "Badge",
  "Table",
  "List",
  "ListItem",
  "Button",
  "Slider",
  "Select",
  "SegmentedControl",
  "ChoicePicker",
  "CheckBox",
  "RadioGroup",
  "TextField",
  "Form",
  "FollowUp",
] as const;

export const AREA_COLUMNS = [
  "opportunity",
  "resonance_index",
  "diabetes_pct",
  "diabetic_adults",
  "obesity_pct",
  "age_45_64_pct",
  "spanish_at_home_pct",
  "median_income",
  "uninsured_pct",
  "medicaid_pct",
  "svi_overall",
  "endos_within_30mi",
  "nearest_endo_mi",
  "class_openness",
  "brand_nbrx",
] as const;

const Zcta = z.string().regex(/^\d{5}$/, "a 5-digit ZCTA");

export const PROPS = {
  AreaCard: z.object({
    zcta: Zcta.describe("The ZIP area (5-digit ZCTA) on the map"),
    note: z.string().max(240).optional().describe("One sentence: why this area matters"),
  }),
  AreaTable: z.object({
    zctas: z.array(Zcta).min(1).max(25).describe("ZIP areas, in the order to list them"),
    columns: z
      .array(z.enum(AREA_COLUMNS))
      .max(5)
      .optional()
      .describe("Values to show (default opportunity, resonance_index, diabetes_pct, diabetic_adults)"),
    title: z.string().max(80).optional(),
  }),
  HcpCard: z.object({
    npi: z
      .string()
      .regex(/^\d{10}$/, "a 10-digit NPI")
      .describe("A prescriber on the map"),
    note: z.string().max(240).optional().describe("One sentence: why this prescriber"),
  }),
  Stat: z.object({
    label: z.string().max(80),
    value: z.union([z.number(), z.string().max(40)]),
    unit: z.string().max(20).optional().describe('"%", "share" (0-1 shown as %), "$", "index" or a short unit'),
    delta: z.number().optional().describe("Signed change, in the value's unit (points for %)"),
    delta_unit: z.enum(["%", "pts"]).optional().describe('"%" for a relative change (6 means +6%)'),
    delta_label: z.string().max(60).optional().describe('e.g. "vs. prior 13 weeks"'),
    good: z.enum(["up", "down"]).optional().describe("Which direction is good news"),
    source: z.string().max(40).optional().describe("Catalog id of the data"),
  }),
  Chart: ChartSpecSchema.partial()
    .extend({
      chart: z
        .string()
        .max(80)
        .optional()
        .describe("A chart id from render_chart: shows that chart; nothing else needed"),
      data: z
        .array(z.record(z.union([z.string(), z.number(), z.null()])))
        .max(60)
        .optional()
        .describe("A few rows inline (≤60); bigger data goes through render_chart"),
    })
    .describe("A chart"),
  ThemeQuote: z.object({
    quote: z.string().max(400).describe("Verbatim from the field notes or documents"),
    theme: z.string().max(80),
    source: z.string().max(80).optional().describe("Where it comes from, e.g. a file name"),
    place: z.string().max(80).optional(),
  }),
  ComplianceFlag: z.object({
    level: z.enum(["info", "caution", "stop"]),
    title: z.string().max(100),
    detail: z.string().max(300).optional(),
  }),
  Sources: z.object({ sources: z.array(z.string().max(40)).min(1).max(8).describe("Catalog ids") }),
  DriverBreakdown: z.object({
    zcta: Zcta.optional().describe("One ZIP area: what pushes its expected resonance. Omit for the whole model"),
    top: z.number().int().min(3).max(10).optional().describe("Drivers to show (default 6)"),
    note: z.string().max(240).optional(),
  }),
  ChannelMix: z.object({
    zcta: Zcta.optional().describe("One focus area's mix. Omit for the whole plan, by area"),
    note: z.string().max(240).optional(),
  }),
};

export const DESCRIPTIONS: Record<keyof typeof PROPS, string> = {
  AreaCard:
    "One ZIP area from the map, with its opportunity percentile (live with the user's weights), resonance, diabetes burden and access, plus buttons to show it on the map and inspect it. Give only the zcta; the values come from the map.",
  AreaTable:
    "A ranked list of ZIP areas with values from the map; rows open the area, and a button picks them all out on the map. Give zctas in your order.",
  HcpCard:
    "One prescriber from the map: specialty, city, GLP-1 class claims, brand share (the name follows the demo mask). Give only the npi.",
  Stat: "One headline number with an optional delta (colored by whether its direction is good) and source.",
  Chart:
    "A chart: either `chart` (an id from render_chart) or a small inline chart: kind, title, x, y and `data` rows. Same fields as render_chart's spec.",
  ThemeQuote: "A quote from the field insights, with its theme and where it came from.",
  ComplianceFlag: "A compliance note: small-cell suppression, label scope, synthetic data. stop for a hard block.",
  Sources: "Provenance chips for catalog ids (places, acs, partd, hpsa, svi, brand…).",
  DriverBreakdown:
    "The driver model from fit_driver_model: which features go with resonance, which way and how much, and the cross-validated fit; with a zcta, what pushes that area's expected resonance up or down. Values come from the model.",
  ChannelMix:
    "The channel plan from plan_channels at the budget the user has on the Focus board: spend and new patients a year by focus area and channel; with a zcta, that area's mix. Values come from the plan.",
};

export const FUNCTIONS = {
  showOnMap: {
    description: "Pick these ZIP areas out on the map and fly to them.",
    parameters: z.object({ zctas: z.array(Zcta).min(1).max(400), label: z.string().max(80).optional() }),
  },
  openDashboard: {
    description: "Put the conversation's dashboard on stage.",
    parameters: z.object({}),
  },
};

type ComponentName = keyof typeof PROPS | (typeof STANDARD_KEPT)[number];

/**
 * Named places outside the chat where the agent can put a surface
 * (```a2ui target=<id>). The browser sends no manifest, so the agent learns
 * them, and what each allows, from agent/genui/catalog.md.
 */
export const TARGETS = {
  "area-brief": {
    where: "The Area tab of the map panel, above the area inspector. About 300 px wide.",
    use: "A brief on one ZIP area, or two or three to compare, when the user asks for a brief, profile or rundown. It stays beside the map while the user works, and the newest brief replaces the one shown.",
    components: [
      "Column",
      "Row",
      "Box",
      "Card",
      "Divider",
      "Title",
      "Text",
      "Caption",
      "Badge",
      "List",
      "ListItem",
      "Button",
      "AreaCard",
      "HcpCard",
      "Stat",
      "DriverBreakdown",
      "ChannelMix",
      "ThemeQuote",
      "ComplianceFlag",
      "Sources",
    ] satisfies readonly ComponentName[],
  },
} as const;

export type Implementations = { [K in keyof typeof PROPS]: ComponentType<z.infer<(typeof PROPS)[K]>> };

/** The catalog with these components (real ones in the app, stubs in the export script). */
export function buildResonanceUI(impl: Implementations) {
  const omitted = [...standardUI.components.keys()].filter(
    (name) => !(STANDARD_KEPT as readonly string[]).includes(name),
  );
  return createGenerativeUI({
    id: CATALOG_ID,
    extends: [standardUI.omit(omitted as never)],
    functions: FUNCTIONS,
    components: Object.fromEntries(
      (Object.keys(PROPS) as (keyof typeof PROPS)[]).map((name) => [
        name,
        { component: impl[name], props: PROPS[name], description: DESCRIPTIONS[name] },
      ]),
    ) as never,
  });
}

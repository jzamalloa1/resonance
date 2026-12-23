/**
 * Writes the agent's generative UI prompt (agent/genui/catalog.md) from the
 * catalog the browser renders (src/lib/genui/definition.ts): CopilotKit's own
 * markdown-transport guideline, Resonance's rules of use, and a compact
 * listing of every component and function. The browser sends no catalog with
 * a run (sendContext: false, includeCatalog: false), so this file is how the
 * model learns it; it sits in the lead's system prompt, where it is cached.
 *
 *   npm run genui:export    rewrite it
 *   npm run genui:check     fail if it is stale (make check)
 */
import fs from "node:fs";
import path from "node:path";
import { buildGenerativeUIMarkdownGuidelines, generativeUIGuideFeatures } from "@copilotkit/shared";
import { exportA2UICatalog } from "../src/lib/copilotkit/genui";
import { buildResonanceUI, CATALOG_ID, type Implementations, PROPS, TARGETS } from "../src/lib/genui/definition";

const OUT = path.resolve(import.meta.dirname, "../../agent/genui/catalog.md");

type Schema = {
  $ref?: string;
  const?: unknown;
  enum?: unknown[];
  anyOf?: Schema[];
  oneOf?: Schema[];
  type?: string | string[];
  items?: Schema;
  properties?: Record<string, Schema>;
  required?: string[];
  description?: string;
  additionalProperties?: Schema | boolean;
};

const BINDINGS = /DataBinding|FunctionCall|DynamicValue/;

/** One short type for a JSON schema: string, "a"|"b", number[], {k: string, j?: number}. */
function short(schema: Schema | undefined, depth = 0): string {
  if (!schema) return "any";
  if (schema.$ref) {
    const name = schema.$ref.split("/").pop() ?? "any";
    return name.charAt(0).toLowerCase() + name.slice(1);
  }
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (schema.enum) return schema.enum.map((v) => JSON.stringify(v)).join("|");
  const union = schema.anyOf ?? schema.oneOf;
  if (union) {
    const parts = [...new Set(union.filter((s) => !BINDINGS.test(s.$ref ?? "")).map((s) => short(s, depth)))];
    return parts.length ? parts.join("|") : "any";
  }
  const type = Array.isArray(schema.type) ? schema.type.find((t) => t !== "null") : schema.type;
  if (type === "array") {
    const item = short(schema.items, depth + 1);
    return item.includes("|") ? `(${item})[]` : `${item}[]`;
  }
  if (type === "object" && schema.properties) {
    if (depth > 1) return "object";
    const required = new Set(schema.required ?? []);
    const fields = Object.entries(schema.properties).map(
      ([k, v]) => `${k}${required.has(k) ? "" : "?"}: ${short(v, depth + 1)}`,
    );
    return `{${fields.join(", ")}}`;
  }
  if (type === "object" && typeof schema.additionalProperties === "object") {
    return `{[key]: ${short(schema.additionalProperties, depth + 1)}}`;
  }
  if (type === "integer") return "number";
  return type ?? "any";
}

function firstSentences(text: string | undefined, n: number): string {
  if (!text) return "";
  const parts = text.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [text];
  return parts.slice(0, n).join("").trim();
}

const stub = () => null;
const ui = buildResonanceUI(Object.fromEntries(Object.keys(PROPS).map((k) => [k, stub])) as unknown as Implementations);
const ours = new Set(Object.keys(PROPS));
const catalog = exportA2UICatalog(ui, { title: "Resonance" });

/** One "key?: type" per prop of a component. */
function propLines(name: string): string[] {
  const props = ui.manifestComponents[name].props as Schema;
  const required = new Set(props.required ?? []);
  return Object.entries(props.properties ?? {}).map(([k, v]) => {
    const line = `${k}${required.has(k) ? "" : "?"}: ${short(v, 1)}`;
    return ours.has(name) && v.description ? `${line} (${v.description})` : line;
  });
}

// The layout props the containers share verbatim, listed once.
const CONTAINERS = ["Box", "Column", "Row", "Grid", "GridItem", "Card", "Form"].filter(
  (c) => c in ui.manifestComponents,
);
const shared = new Set(propLines(CONTAINERS[0]).filter((p) => CONTAINERS.every((c) => propLines(c).includes(p))));

const components: string[] = [];
for (const [name, manifest] of Object.entries(ui.manifestComponents)) {
  const all = propLines(name);
  const layout = shared.size > 0 && [...shared].every((p) => all.includes(p));
  const fields = [...(layout ? ["…layout props"] : []), ...all.filter((p) => !layout || !shared.has(p))];
  const slots = Object.entries(manifest.slots ?? {}).map(
    ([k, kind]) => `${k}: ${kind === "multiple" ? "childList" : "componentId"}`,
  );
  const events = Object.keys(manifest.events ?? {}).map((k) => `${k}: action`);
  const description = ours.has(name) ? manifest.description : firstSentences(manifest.description, 2);
  components.push(
    `- **${name}** ${[...fields, ...slots, ...events].length ? `{${[...fields, ...slots, ...events].join(", ")}}` : "{}"}${
      description ? `\n  ${description}` : ""
    }`,
  );
}

const functions = Object.entries(catalog.functions).map(([name, fn]) => {
  const f = fn as Schema & { properties?: { args?: Schema } };
  return `- **${name}**(${short(f.properties?.args, 1).replace(/^\{|\}$/g, "")})${
    f.description ? ` — ${firstSentences(f.description, name === "series" ? 4 : 1)}` : ""
  }`;
});

const targets = Object.entries(TARGETS).map(
  ([id, target]) => `- **${id}**: ${target.where} ${target.use}\n  Components: ${target.components.join(", ")}.`,
);

const features = generativeUIGuideFeatures({
  components: ui.manifestComponents,
  functions: Object.fromEntries([...ui.functions.keys()].map((k) => [k, { parameters: {} }])),
} as never);

const text = `<!-- Generated by web/scripts/export-genui.ts from web/src/lib/genui/definition.ts. Do not edit. -->
# Showing UI in your replies

${buildGenerativeUIMarkdownGuidelines(features).trim()}

## In Resonance

- A fence with no target shows in the chat. The one page target is area-brief (see Targets). Put
  "catalogId":"${CATALOG_ID}" in createSurface.
- A brief on an area goes to area-brief. Write it in your reply like any fence (there is no a2ui tool): open it with
  \`\`\`a2ui target=area-brief and give each brief a new surfaceId (brief-<zcta>). Lead with AreaCard; then what drives
  the area (DriverBreakdown with its zcta once the driver model is fit, ChannelMix once there is a plan, Stat for a number
  you computed); end with ComplianceFlag if a rule applies, and Sources. In the chat, say in a sentence or two what stands
  out and that the brief is in the map panel; don't repeat the brief there.
- A brief needs the area on the map. When map_context says nothing is mapped yet, say so and offer to map the state
  first (no area can be clicked until then); when "this area" has no selected_area, ask for a ZIP or a click on one.
- Places and prescribers: use AreaCard (one area), AreaTable (a ranked list, up to 25) and HcpCard. Give only the ids; the
  values come from the map in the browser and follow the user's weights. Never type those numbers into a fence.
- Charts of data in the sandbox go through the render_chart tool, not a fence. An inline Chart is for a handful of numbers
  you already have (≤ 60 rows); to place a chart you drew inside a layout, use {"component":"Chart","chart":"<id>"}.
- A dashboard is built with update_dashboard, not with fences.
- Stat for a headline number you computed (with its source), ComplianceFlag when a rule shaped the answer (suppressed
  counts, label scope), ThemeQuote for a verbatim field quote, Sources for provenance.
- A Button can call showOnMap({zctas}) or openDashboard() with {"functionCall": …}; ask for a next step with FollowUp.
- Keep surfaces small and purposeful: one or two per reply, next to the prose that explains them.

## Targets

${targets.join("\n")}

## Components (catalog ${CATALOG_ID})

Any prop can also be bound ({"@path":…}) or computed ({"@call":…}). childList = component ids or a template; action =
{"event":{…}} or {"functionCall":{…}}. "…layout props" stands for: {${[...shared].join(", ")}}.

${components.join("\n")}

## Functions

${functions.join("\n")}
`;

if (process.argv.includes("--check")) {
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
  if (current !== text) {
    console.error("agent/genui/catalog.md is stale: run `npm run genui:export` in web/.");
    process.exit(1);
  }
  console.log(`genui catalog: up to date (${text.length.toLocaleString()} chars)`);
} else {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, text);
  console.log(
    `wrote ${path.relative(process.cwd(), OUT)}: ${components.length} components, ${functions.length} functions, ${targets.length} target(s), ${text.length.toLocaleString()} chars`,
  );
}

import { z } from "zod";

/**
 * Hard constraints: a memory the app enforces, not just reads. The twin of
 * agent/compliance/constraints.py; agent/tests/fixtures/constraints-parity.json
 * holds both to the same exclusions (web/scripts/verify-map.ts).
 *
 * - `label`: the product's approved use. LabelGuard checks outreach against it.
 * - `area`: a test every ZIP area must pass, e.g. the estimated drive to the
 *   nearest endocrinologist at most 45 minutes. Areas that fail (or have no
 *   value to test) are excluded: no Opportunity score, hatched on the map.
 * - `exclude_areas`: ZIP areas the user ruled out by hand.
 */

/** Straight-line miles to an estimated drive: a road detour factor at an average speed. */
export const ROAD_FACTOR = 1.3;
export const SPEED_MPH = 45;

export const AREA_COLUMNS: Record<string, { label: string; unit: string }> = {
  endo_drive_min: { label: "Est. drive to the nearest endocrinologist", unit: "min" },
  nearest_endo_mi: { label: "Nearest endocrinologist", unit: "mi" },
  endos_within_30mi: { label: "Endocrinologists within 30 mi", unit: "prescribers" },
  diabetes_pct: { label: "Diabetes prevalence", unit: "% of adults" },
  diabetic_adults: { label: "Adults with diabetes", unit: "people" },
  adults: { label: "Adults", unit: "people" },
  obesity_pct: { label: "Obesity", unit: "% of adults" },
  age_45_64_pct: { label: "Aged 45–64", unit: "%" },
  age_65_plus_pct: { label: "Aged 65+", unit: "%" },
  uninsured_pct: { label: "Uninsured", unit: "%" },
  medicaid_pct: { label: "On Medicaid", unit: "%" },
  median_income: { label: "Median household income", unit: "$" },
  svi_overall: { label: "Social vulnerability", unit: "0–1" },
  hpsa_designated: { label: "Primary-care shortage area", unit: "flag" },
  class_openness: { label: "GLP-1 class openness", unit: "per 1k 65+" },
  resonance_index: { label: "Resonance index", unit: "state = 100" },
};

export const OPS = ["<=", "<", ">=", ">", "=="] as const;
export const SYMBOL: Record<(typeof OPS)[number], string> = { "<=": "≤", "<": "<", ">=": "≥", ">": ">", "==": "=" };

export const LabelRule = z.object({
  type: z.literal("label"),
  indication: z.string().min(3).max(120),
  min_age: z.number().int().min(0).max(99).nullable().optional(),
  product: z.string().max(60).nullable().optional(),
});
export const AreaRule = z.object({
  type: z.literal("area"),
  column: z.string().refine((c) => c in AREA_COLUMNS, { message: "unknown column" }),
  op: z.enum(OPS),
  value: z.number(),
});
export const ExcludeRule = z.object({
  type: z.literal("exclude_areas"),
  zctas: z
    .array(z.string().regex(/^\d{5}$/))
    .min(1)
    .max(500),
  reason: z.string().max(120).nullable().optional(),
});
export const Rule = z.discriminatedUnion("type", [LabelRule, AreaRule, ExcludeRule]);
export type Rule = z.infer<typeof Rule>;

export function parseRule(raw: unknown): Rule | null {
  const parsed = Rule.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Python's `f"{value:g}"` for the numbers rules use. */
function g(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(6)));
}

/** One line for prompts, reasons and the Memories page (constraints.py says the same). */
export function describe(rule: Rule): string {
  if (rule.type === "label") {
    const who = rule.min_age ? `adults ${rule.min_age}+` : "patients";
    return `Label: ${rule.product ? `${rule.product}, ` : ""}${who} with ${rule.indication}`;
  }
  if (rule.type === "area") {
    const { label, unit } = AREA_COLUMNS[rule.column];
    return `${label} ${SYMBOL[rule.op]} ${g(rule.value)}${unit === "flag" || unit === "0–1" ? "" : ` ${unit}`}`;
  }
  const n = rule.zctas.length;
  return `Excluded by hand: ${n === 1 ? `ZIP ${rule.zctas[0]}` : `${n} ZIP areas`}${rule.reason ? ` (${rule.reason})` : ""}`;
}

export function driveMinutes(miles: number | null | undefined): number | null {
  return miles === null || miles === undefined || Number.isNaN(miles) ? null : ((miles * ROAD_FACTOR) / SPEED_MPH) * 60;
}

/** A feature-matrix column by name; `endo_drive_min` is derived from miles when absent. */
export type Columns = (name: string) => (number | null)[] | null;

function passes(value: number, op: (typeof OPS)[number], target: number): boolean {
  switch (op) {
    case "<=":
      return value <= target;
    case "<":
      return value < target;
    case ">=":
      return value >= target;
    case ">":
      return value > target;
    case "==":
      return value === target;
  }
}

function column(columns: Columns, key: string): (number | null)[] | null {
  const direct = columns(key);
  if (direct) return direct;
  if (key === "endo_drive_min") return columns("nearest_endo_mi")?.map(driveMinutes) ?? null;
  return null;
}

/** ZCTA → why it is excluded, for the areas some rule rules out (constraints.py `excluded`). */
export function excluded(zctas: string[], columns: Columns, rules: Rule[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (z: string, why: string) => out.set(z, [...(out.get(z) ?? []), why]);
  for (const rule of rules) {
    if (rule.type === "exclude_areas") {
      const mine = new Set(rule.zctas);
      for (const z of zctas) if (mine.has(z)) add(z, describe(rule));
    } else if (rule.type === "area") {
      const values = column(columns, rule.column);
      if (!values) continue;
      zctas.forEach((z, i) => {
        const v = values[i];
        if (v === null || v === undefined || !passes(v, rule.op, rule.value)) add(z, describe(rule));
      });
    }
  }
  return out;
}

/** Area rules the matrix has no column for. */
export function untestable(columns: Columns, rules: Rule[]): string[] {
  return rules.filter((r) => r.type === "area" && !column(columns, r.column)).map(describe);
}

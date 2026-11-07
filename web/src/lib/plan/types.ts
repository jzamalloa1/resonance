import type { Artifact } from "@/lib/geo/types";
import type { Curve } from "./optimizer";

/**
 * The focus plan's shapes: what the agent writes into the `drivers` and
 * `focus` state keys (agent/tools/modeling.py, middleware/canvas.py) and what
 * the driver-model and channel-plan artifacts hold.
 */

export interface DriversRef {
  artifact: string;
  state: string;
  r2: number;
  at: number;
}

export interface Driver {
  key: string;
  label: string;
  importance: number;
  /** Of the explanation, 0-1. */
  share: number;
  strength: "strong" | "moderate" | "weak" | "none";
  direction: "up" | "down" | "mixed";
  /** Change in expected resonance per standard deviation, %. */
  per_sd_pct: number;
  linear_coef: number;
}

export interface DriverSummary {
  outcome: string;
  n_areas: number;
  n_fitted: number;
  r2_cv: number;
  r2_cv_linear: number;
  drivers: Driver[];
  state_per_1k: number;
  hotspots: { rule: string; count: number; profile: Record<string, number> };
  suggested_weights: Record<string, number>;
  rationale: string;
  untapped_total: number;
  method: Record<string, unknown>;
  seconds?: number;
}

export interface FocusAreaState {
  zcta: string;
  name: string;
  why: string;
  metrics?: Record<string, number | string | null>;
}

export interface FocusPrescriberState {
  npi: string;
  zcta: string;
  why: string;
  name?: string | null;
  specialty?: string | null;
  city?: string | null;
  class_claims?: number | null;
  brand_share?: number | null;
}

export interface FocusState {
  status: "approved";
  state: string;
  title: string;
  summary: string;
  areas: FocusAreaState[];
  prescribers: FocusPrescriberState[];
  at: number;
  plan: { artifact: string; budget: number; at: number } | null;
}

export function readDrivers(state: unknown): DriversRef | null {
  const value = (state as { drivers?: unknown } | undefined)?.drivers as DriversRef | undefined;
  return value && typeof value.artifact === "string" ? value : null;
}

export function readFocus(state: unknown): FocusState | null {
  const value = (state as { focus?: unknown } | undefined)?.focus as FocusState | undefined;
  return value && Array.isArray(value.areas) && value.areas.length ? value : null;
}

/** What `propose_focus_areas` takes (the pending proposal's arguments). */
export interface FocusProposal {
  title?: string;
  summary?: string;
  areas?: { zcta: string; name: string; why: string }[];
  prescribers?: { npi: string; zcta: string; why: string }[];
}

// ---------------------------------------------------------------- the plan

/** Fixed order: each channel keeps its color slot (--rs-series-N) everywhere. */
export const CHANNELS = ["rep", "digital", "events", "pharmacy", "copay", "bilingual"] as const;
export type Channel = (typeof CHANNELS)[number];

export const CHANNEL_LABELS: Record<Channel, string> = {
  rep: "Rep & peer education",
  digital: "Geo-targeted digital",
  events: "Screening events",
  pharmacy: "Pharmacy partners",
  copay: "Hub & copay",
  bilingual: "Bilingual materials",
};

/** For a chart legend in a narrow panel. */
export const CHANNEL_SHORT: Record<Channel, string> = {
  rep: "Reps",
  digital: "Digital",
  events: "Events",
  pharmacy: "Pharmacy",
  copay: "Copay",
  bilingual: "Bilingual",
};

export function channelColor(channel: string): string {
  const i = CHANNELS.indexOf(channel as Channel);
  return `var(--rs-series-${i < 0 ? 8 : i + 1})`;
}

export interface PlanCurve extends Curve {
  id: string;
  zcta: string;
  channel: Channel;
  basis: "fitted" | "assumed";
  why: string;
}

export interface PlanArea {
  zcta: string;
  name: string;
  potential_nbrx: number;
  saturation: {
    level: "high" | "medium" | "low";
    targets: number;
    calls_per_target: number;
    next_call_vs_first: number;
  };
  overlap: { dma: string | null; campaign_weeks: number };
  abandonment: number;
  notes: string[];
}

export interface PlanMeta {
  state: string;
  channels: Record<string, string>;
  fits: {
    rep: { gamma: number; se?: number; n?: number; assumed?: boolean };
    digital: { beta: number; se: number; markets: number; weeks: number; max_adstock: number } | null;
  };
  areas: PlanArea[];
  assumptions: Record<string, { value: number; means: string }>;
  shared_prescribers: number;
  state_abandonment: number;
  budget: number;
  min_return: number;
}

export function planCurves(artifact: Artifact | null | undefined): PlanCurve[] {
  if (!artifact) return [];
  const cols = artifact.data.columns;
  const at = (name: string) => cols.indexOf(name);
  return artifact.data.data.map((row) => ({
    id: String(row[at("id")]),
    zcta: String(row[at("zcta")]),
    channel: String(row[at("channel")]) as Channel,
    ceiling: Number(row[at("ceiling")]),
    scale: Number(row[at("scale")]),
    basis: row[at("basis")] === "fitted" ? "fitted" : "assumed",
    why: String(row[at("why")] ?? ""),
  }));
}

export function planMeta(artifact: Artifact | null | undefined): PlanMeta | null {
  return artifact?.kind === "plan" ? (artifact.meta as unknown as PlanMeta) : null;
}

export function driverSummary(artifact: Artifact | null | undefined): DriverSummary | null {
  const summary = (artifact?.meta as { summary?: DriverSummary } | undefined)?.summary;
  return artifact?.kind === "drivers" && summary ? summary : null;
}

export function usd(value: number): string {
  if (value >= 1e6) return `$${(value / 1e6).toFixed(value >= 1e7 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (value >= 1e3) return `$${Math.round(value / 1e3).toLocaleString()}k`;
  return `$${Math.round(value).toLocaleString()}`;
}

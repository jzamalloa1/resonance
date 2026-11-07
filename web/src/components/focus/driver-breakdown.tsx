"use client";

import { ArrowDownRight, ArrowUpRight, Minus, Sigma } from "lucide-react";
import { useMemo } from "react";
import { cell } from "@/lib/geo/types";
import { useFocusStage } from "@/lib/plan/stage";
import type { Driver, DriverSummary } from "@/lib/plan/types";
import { cn } from "@/lib/utils";

/**
 * The driver model, drawn: which features go with resonance, which way and how
 * much (SHAP share of the explanation). Up and down carry an arrow and a sign
 * as well as a color, and the same colors as the weight sliders.
 */

const UP = "var(--rs-accent-2)";

/** Driver names short enough for a narrow panel (the full name is on hover). */
export const SHORT: Record<string, string> = {
  diabetes_pct: "Diabetes",
  obesity_pct: "Obesity",
  age_45_64_pct: "Aged 45–64",
  age_65_plus_pct: "Aged 65+",
  spanish_at_home_pct: "Spanish at home",
  median_income: "Income",
  uninsured_pct: "Uninsured",
  medicaid_pct: "Medicaid",
  hpsa_designated: "Shortage area",
  svi_overall: "Vulnerability",
  endos_within_30mi: "Endo access",
  nearest_endo_mi: "Endo distance",
  class_openness: "Class openness",
};
const DOWN = "var(--rs-warning)";

function signed(pct: number): string {
  const v = Math.round(pct);
  return `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v)}%`;
}

export function DriverBars({ drivers, top = 7 }: { drivers: Driver[]; top?: number }) {
  const shown = drivers.filter((d) => d.strength !== "none").slice(0, top);
  const quiet = drivers.filter((d) => d.strength === "none");
  const max = Math.max(...shown.map((d) => d.share), 0.01);
  return (
    <div className="space-y-1.5">
      <ul className="space-y-1.5">
        {shown.map((d) => {
          const Icon = d.direction === "up" ? ArrowUpRight : d.direction === "down" ? ArrowDownRight : Minus;
          const color = d.direction === "up" ? UP : d.direction === "down" ? DOWN : "var(--rs-text-subtle)";
          return (
            <li key={d.key} className="text-[12px]">
              <div className="flex items-baseline gap-1.5">
                <Icon className="size-3.5 shrink-0 self-center" style={{ color }} aria-hidden />
                <span className="min-w-0 flex-1 truncate text-ink">{d.label}</span>
                <span
                  className="shrink-0 font-mono text-[11px] text-muted tabular-nums"
                  title="Change in expected resonance per standard deviation of the feature"
                >
                  {signed(d.per_sd_pct)}/SD
                </span>
                <span className="w-9 shrink-0 text-right text-[11px] text-subtle tabular-nums">
                  {Math.round(d.share * 100)}%
                </span>
              </div>
              <div className="mt-0.5 ml-5 h-1.5 rounded-full bg-hover">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${(d.share / max) * 100}%`, background: color }}
                />
              </div>
            </li>
          );
        })}
      </ul>
      {quiet.length ? (
        <p className="text-[11px] leading-snug text-subtle">
          Near zero: {quiet.map((d) => d.label.toLowerCase()).join(", ")}.
        </p>
      ) : null}
    </div>
  );
}

/** The fit, in one line: R², areas, and the linear check. */
export function FitLine({ summary }: { summary: DriverSummary }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-muted">
      <Sigma className="size-3.5 text-accent" aria-hidden />
      <span>
        Explains <span className="font-medium text-ink">{Math.round(summary.r2_cv * 100)}%</span> of the variation
        (cross-validated)
      </span>
      <span className="text-subtle">
        · {summary.n_fitted.toLocaleString()} areas · linear {Math.round(summary.r2_cv_linear * 100)}%
      </span>
    </p>
  );
}

/** The whole model as a card body: fit, drivers, the caveat. */
export function DriverBreakdownBody({ summary, top }: { summary: DriverSummary; top?: number }) {
  return (
    <div className="space-y-2.5">
      <FitLine summary={summary} />
      <DriverBars drivers={summary.drivers} top={top} />
      <p className="text-[10.5px] text-subtle">
        SHAP share of the explanation · associations across areas, not causes.
      </p>
    </div>
  );
}

/**
 * Why one area: each driver's push on its expected resonance (SHAP, as a %
 * change), largest first, around a center line.
 */
export function AreaWhy({ zcta, top = 5 }: { zcta: string; top?: number }) {
  const stage = useFocusStage();
  const drivers = stage?.drivers;
  const labels = useMemo(
    () => new Map((stage?.summary?.drivers ?? []).map((d) => [d.key, d.label] as const)),
    [stage?.summary],
  );
  const row = useMemo(() => {
    if (!drivers) return -1;
    const keys = drivers.data.columns.indexOf("zcta");
    return drivers.data.data.findIndex((r) => r[keys] === zcta);
  }, [drivers, zcta]);
  const pushes = useMemo(() => {
    if (!drivers || row < 0) return [];
    return drivers.data.columns
      .filter((c) => c.startsWith("shap_"))
      .map((c) => ({ key: c.slice(5), value: Number(cell(drivers, row, c) ?? 0) }))
      .filter((p) => Math.abs(p.value) >= 0.005)
      .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
      .slice(0, top);
  }, [drivers, row, top]);
  // This area's largest push fills half the bar (the other half is for the other direction).
  const scale = Math.max(...pushes.map((p) => Math.abs(p.value)), 0.05);
  if (!drivers || row < 0 || !pushes.length) return null;
  return (
    <ul className="space-y-1" aria-label="What moves this area's expected resonance">
      {pushes.map((p) => {
        const pct = (Math.exp(p.value) - 1) * 100;
        const width = `${(Math.abs(p.value) / scale) * 50}%`;
        const up = p.value > 0;
        return (
          <li key={p.key} className="grid grid-cols-[1fr_84px] items-center gap-2 text-[11.5px]">
            <span className="flex min-w-0 items-baseline gap-1.5">
              <span className="truncate text-muted" title={labels.get(p.key) ?? p.key}>
                {SHORT[p.key] ?? labels.get(p.key) ?? p.key}
              </span>
              <span
                className={cn("shrink-0 font-mono text-[10.5px] tabular-nums", up ? "text-accent-2" : "text-warning")}
              >
                {signed(pct)}
              </span>
            </span>
            <span className="relative h-2 rounded-full bg-hover">
              <span className="absolute inset-y-[-2px] left-1/2 w-px bg-line-strong" aria-hidden />
              <span
                className="absolute inset-y-0 rounded-full"
                style={{
                  background: up ? UP : DOWN,
                  width,
                  ...(up ? { left: "50%" } : { right: "50%" }),
                }}
              />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

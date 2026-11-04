"use client";

import { Crosshair, MessageSquareText, ScanSearch, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { Chart } from "@/components/charts/chart";
import { Segmented } from "@/components/ui/segmented";
import type { ChartData, ChartSpec } from "@/lib/charts/spec";
import { useMapStage } from "@/lib/geo/stage";
import { cell, hasColumn, numbers, strings } from "@/lib/geo/types";
import { useShell } from "@/lib/shell";
import { cn } from "@/lib/utils";

type XKey = "diabetes_pct" | "opportunity" | "diabetic_adults";

const X_OPTIONS: { value: XKey; label: string; title: string }[] = [
  { value: "diabetes_pct", label: "Diabetes %", title: "Diagnosed diabetes, % of adults (CDC PLACES)" },
  { value: "opportunity", label: "Opportunity", title: "Opportunity percentile under the current weights" },
  { value: "diabetic_adults", label: "Patients", title: "Adults with diagnosed diabetes" },
];

const LABEL = "Need × resonance quadrant";

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Need against resonance for every scored ZIP area, over the map. Bottom
 * right is the story: high need, the brand not landing yet. Brushing (or
 * "Select them") picks areas out on the map; a click opens one. Built in the
 * browser from the area features, so it follows the weights live.
 */
export function QuadrantLens({ left, right, bottom }: { left: number; right: number; bottom: number }) {
  const stage = useMapStage();
  const shell = useShell();
  const [xKey, setXKey] = useState<XKey>("diabetes_pct");
  const features = stage.features;
  const ready = !!features && hasColumn(features, "resonance_index");

  const built = useMemo(() => {
    if (!features || !ready) return null;
    const zctas = strings(features, "zcta");
    const county = strings(features, "county_name");
    const xs = xKey === "opportunity" ? zctas.map((z) => stage.opportunity.get(z) ?? null) : numbers(features, xKey);
    const ys = numbers(features, "resonance_index");
    const sizes = numbers(features, "diabetic_adults");
    const rows: unknown[][] = zctas.map((z, i) => [
      z,
      `ZIP ${z}${county[i] ? ` · ${county[i]}` : ""}`,
      xs[i],
      ys[i],
      sizes[i],
    ]);
    const valid = rows.filter((r) => typeof r[2] === "number" && typeof r[3] === "number");
    const splitX = xKey === "opportunity" ? 50 : median(valid.map((r) => r[2] as number));
    const focus = valid.filter((r) => (r[2] as number) >= splitX && (r[3] as number) < 100).map((r) => r[0] as string);
    const spec: ChartSpec = {
      kind: "quadrant",
      title: LABEL,
      x: xKey,
      y: "resonance_index",
      size: xKey === "diabetic_adults" ? undefined : "diabetic_adults",
      key: "zcta",
      link: "zcta",
      label: "name",
      quadrant: { x: splitX, y: 100, focus: "br" },
      labels: {
        diabetes_pct: "Diagnosed diabetes",
        opportunity: "Opportunity",
        diabetic_adults: "Adults with diabetes",
        resonance_index: "Resonance",
      },
      units: { diabetes_pct: "%", resonance_index: "index" },
    };
    const data: ChartData = { columns: ["zcta", "name", xKey, "resonance_index", "diabetic_adults"], rows: valid };
    return { spec, data, focus, plotted: valid.length, total: zctas.length };
  }, [features, ready, xKey, stage.opportunity]);

  const selection = stage.crossfilter;
  const count = selection?.keys.size ?? 0;

  return (
    <AnimatePresence>
      {stage.lensOpen ? (
        <motion.section
          aria-label={LABEL}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={{ type: "spring", stiffness: 380, damping: 34 }}
          className={cn(
            "pointer-events-none absolute z-[15] flex justify-center max-md:!right-3 max-md:!left-3",
            shell.chatOpen && "max-md:hidden",
          )}
          style={{ left: left + 12, right: right + 12, bottom: bottom + 12 }}
        >
          <div className="glass-strong pointer-events-auto w-full max-w-[640px] rounded-2xl p-3">
            <header className="mb-1 flex items-center gap-2">
              <ScanSearch className="size-4 shrink-0 text-accent" />
              <h2 className="truncate text-[13px] font-semibold tracking-tight">Need × resonance</h2>
              <Segmented
                aria-label="Need measure"
                size="xs"
                value={xKey}
                onChange={setXKey}
                options={X_OPTIONS}
                className="ml-auto max-sm:hidden"
              />
              <button
                type="button"
                aria-label="Close the quadrant"
                onClick={() => stage.setLensOpen(false)}
                className="grid size-7 shrink-0 place-items-center rounded-md text-subtle hover:bg-hover hover:text-ink"
              >
                <X className="size-4" />
              </button>
            </header>
            {!built ? (
              <p className="px-1 py-6 text-center text-[12.5px] text-muted">
                The quadrant needs the brand’s resonance index: map the brand data first.
              </p>
            ) : (
              <>
                <Chart
                  spec={built.spec}
                  data={built.data}
                  height={268}
                  brush="rect"
                  selected={selection?.keys ?? null}
                  focus={stage.selected}
                  onBrush={(keys) => stage.setCrossfilter(keys, LABEL)}
                  onPick={(key) => stage.select(key)}
                />
                <footer className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px]">
                  {count ? (
                    <>
                      <span className="font-medium text-ink">
                        {count.toLocaleString()} ZIP {count === 1 ? "area" : "areas"} selected
                      </span>
                      <button
                        type="button"
                        onClick={() => stage.flyTo([...(selection?.keys ?? [])], LABEL)}
                        className="flex items-center gap-1 text-accent hover:underline"
                      >
                        <Crosshair className="size-3.5" /> Zoom to them
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          shell.ask(
                            `Look at the ${count} ZIP areas I selected in the need × resonance quadrant. What do they have in common, and what would it take to reach them?`,
                          )
                        }
                        className="flex items-center gap-1 text-accent hover:underline"
                      >
                        <MessageSquareText className="size-3.5" /> Ask about them
                      </button>
                      <button
                        type="button"
                        onClick={() => stage.setCrossfilter(null)}
                        className="ml-auto text-subtle hover:text-ink"
                      >
                        Clear
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="text-subtle">
                        Drag to select areas · click a point to open it · {built.plotted.toLocaleString()} of{" "}
                        {built.total.toLocaleString()} areas have both values
                      </span>
                      {built.focus.length ? (
                        <button
                          type="button"
                          onClick={() => stage.setCrossfilter(built.focus, "High need, low resonance")}
                          className="ml-auto rounded-md bg-accent-soft px-2 py-0.5 font-medium text-accent-strong hover:bg-accent/20"
                        >
                          Select the {built.focus.length.toLocaleString()} high-need, low-resonance areas
                        </button>
                      ) : null}
                    </>
                  )}
                </footer>
              </>
            )}
          </div>
        </motion.section>
      ) : null}
    </AnimatePresence>
  );
}

/** A chart's selection on the map, when the quadrant isn't open to show it: zoom or clear. */
export function SelectionChip() {
  const stage = useMapStage();
  const selection = stage.crossfilter;
  if (!selection || stage.lensOpen) return null;
  const keys = [...selection.keys];
  const county = (z: string) => {
    const row = stage.rowOf.get(z);
    return row !== undefined && stage.features ? String(cell(stage.features, row, "county_name") ?? "") : "";
  };
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[108px] z-[12] flex justify-center px-3">
      <div className="glass-strong pointer-events-auto flex max-w-full items-center gap-3 rounded-full py-1 pr-1.5 pl-3 text-[12px] shadow-md">
        <span className="truncate text-muted">
          <span className="font-medium text-ink">{keys.length.toLocaleString()} areas</span> from {selection.label}
          {keys.length === 1 && county(keys[0]) ? ` · ${county(keys[0])}` : ""}
        </span>
        <button
          type="button"
          onClick={() => stage.flyTo(keys, selection.label)}
          className="shrink-0 text-accent hover:underline"
        >
          Zoom
        </button>
        <button
          type="button"
          aria-label="Clear the selection"
          onClick={() => stage.setCrossfilter(null)}
          className="grid size-6 shrink-0 place-items-center rounded-full text-subtle hover:bg-hover hover:text-ink"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

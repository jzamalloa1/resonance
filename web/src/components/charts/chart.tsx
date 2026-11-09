"use client";

import type { ECharts } from "echarts/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { columnLabel, formatCategory, formatValue, num } from "@/lib/charts/format";
import { type BrushArea, type Built, buildOption, keysInAreas, tableView } from "@/lib/charts/option";
import type { ChartData, ChartSpec } from "@/lib/charts/spec";
import { type ChartTheme, readChartTheme } from "@/lib/charts/theme";
import { cn } from "@/lib/utils";

/** Narrower than this, a chart labels fewer categories. */
const NARROW_PX = 480;

/** The live chart theme: re-read when the app's theme changes. */
export function useChartTheme(): ChartTheme | null {
  const [theme, setTheme] = useState<ChartTheme | null>(null);
  useEffect(() => {
    const read = () => setTheme(readChartTheme());
    read();
    window.addEventListener("rs-theme", read);
    return () => window.removeEventListener("rs-theme", read);
  }, []);
  return theme;
}

function signature(keys: ReadonlySet<string> | null | undefined): string {
  return keys?.size ? [...keys].sort().join(",") : "";
}

export interface ChartProps {
  spec: ChartSpec;
  data: ChartData;
  /** CSS height of the plot (axis labels included). */
  height?: number | string;
  /** A small tile: fewer labels. */
  dense?: boolean;
  /** Keys selected elsewhere; the rest fade. */
  selected?: ReadonlySet<string> | null;
  /** One key to call out. */
  focus?: string | null;
  /** Brushing a selection (scatter, quadrant, parallel with a key): the keys, or null when cleared. */
  onBrush?: (keys: string[] | null) => void;
  /** Clicking a mark with a key. */
  onPick?: (key: string) => void;
  /** Start in brush mode (rectangle or lasso) where the chart can brush. */
  brush?: "rect" | "polygon" | null;
  /** Called once the chart has finished drawing (a report's print waits for it). */
  onReady?: () => void;
  className?: string;
}

/**
 * One ChartSpec drawn with ECharts (a table kind is drawn as HTML). Charts
 * with a key cross-filter: a brush reports the keys inside it, a click the
 * key under the pointer, and `selected` fades everything else.
 */
export function Chart({
  spec,
  data,
  height = 260,
  dense,
  selected,
  focus,
  onBrush,
  onPick,
  brush,
  onReady,
  className,
}: ChartProps) {
  const theme = useChartTheme();
  const box = useRef<HTMLDivElement>(null);
  const [chart, setChart] = useState<ECharts | null>(null);
  const [narrow, setNarrow] = useState(false);
  const built = useRef<Built | null>(null);
  /** The signature of the selection this chart brushed itself ("" when none). */
  const own = useRef("");
  /** Its brush areas, redrawn after the chart is. */
  const areas = useRef<BrushArea[] | null>(null);
  const drawn = useRef<unknown[]>([]);
  const handlers = useRef({ onBrush, onPick, onReady });
  handlers.current = { onBrush, onPick, onReady };
  const selectedSig = signature(selected);

  useEffect(() => {
    if (spec.kind === "table") return;
    let disposed = false;
    let instance: ECharts | null = null;
    let observer: ResizeObserver | null = null;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const report = (keys: string[] | null) => {
      const sig = signature(keys ? new Set(keys) : null);
      if (sig && sig === own.current) return;
      own.current = sig;
      handlers.current.onBrush?.(keys?.length ? keys : null);
    };
    void import("@/lib/charts/echarts").then(({ echarts }) => {
      if (disposed || !box.current) return;
      instance = echarts.init(box.current, null, { renderer: "canvas" });
      observer = new ResizeObserver(() => {
        instance?.resize();
        if (instance) setNarrow(instance.getWidth() < NARROW_PX);
      });
      observer.observe(box.current);
      instance.on("click", (p) => {
        const params = p as { seriesIndex?: number; dataIndex?: number };
        const key = built.current?.keys[params.seriesIndex ?? -1]?.[params.dataIndex ?? -1];
        if (key) handlers.current.onPick?.(key);
      });
      // A brush reports once, when it ends (or is cleared by a click): a
      // selection made mid-drag would redraw the chart under the pointer.
      instance.on("brushEnd", (p) => {
        const list = (p as { areas?: BrushArea[] }).areas ?? [];
        const keys = list.length && built.current ? keysInAreas(built.current, list) : [];
        areas.current = keys.length ? list : null;
        report(keys);
      });
      // Parallel axes have no end event: report once the brushing pauses.
      instance.on("axisareaselected", () => {
        const model = (
          instance as unknown as { getModel(): { getSeries(): { getRawIndicesByActiveState(s: string): number[] }[] } }
        )
          .getModel()
          .getSeries()[0];
        const active = model?.getRawIndicesByActiveState("active") ?? [];
        const all = built.current?.keys[0] ?? [];
        const keys = active.length === all.length ? null : active.map((i) => all[i]).filter((k): k is string => !!k);
        clearTimeout(settle);
        settle = setTimeout(() => report(keys), 250);
      });
      setChart(instance);
    });
    return () => {
      disposed = true;
      clearTimeout(settle);
      observer?.disconnect();
      instance?.dispose();
      setChart(null);
    };
  }, [spec.kind]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the selection is keyed by its signature
  useEffect(() => {
    if (!chart || !theme) return;
    // The selection this chart brushed itself keeps its brush; one from outside replaces it.
    const mine = !!selectedSig && selectedSig === own.current;
    if (!mine) {
      own.current = "";
      areas.current = null;
    }
    // A parallel chart's axis brush can't be redrawn: when only its own selection
    // came back, the brush already shows it.
    const inputs = [chart, theme, spec, data, focus, dense, brush, narrow];
    const same = inputs.every((v, i) => v === drawn.current[i]);
    drawn.current = inputs;
    if (mine && same && spec.kind === "parallel") return;
    const next = buildOption({ spec, data, theme, selected, focus, dense, narrow });
    built.current = next;
    if (!next) return;
    chart.setOption(next.option, { notMerge: true });
    if (handlers.current.onReady) chart.on("finished", () => handlers.current.onReady?.());
    if (next.brushable && brush && spec.kind !== "parallel") {
      chart.dispatchAction({
        type: "takeGlobalCursor",
        key: "brush",
        brushOption: { brushType: brush, brushMode: "single" },
      });
      if (areas.current && mine) chart.dispatchAction({ type: "brush", areas: areas.current });
    }
  }, [chart, theme, spec, data, selectedSig, focus, dense, brush, narrow]);

  if (spec.kind === "table") return <ChartTable spec={spec} data={data} className={className} />;
  return <div ref={box} className={cn("w-full", className)} style={{ height }} />;
}

/** The table view of any chart, and the `table` kind itself. */
export function ChartTable({
  spec,
  data,
  className,
  maxRows = 200,
}: {
  spec: ChartSpec;
  data: ChartData;
  className?: string;
  maxRows?: number;
}) {
  const view = useMemo(() => tableView(spec, data), [spec, data]);
  const shown = view.rows.slice(0, maxRows);
  // A column is numeric when its values are numbers (ZIP codes and NPIs arrive as strings).
  const numeric = view.columns.map((_, j) => {
    const first = view.rows.find((r) => r[j] !== null && r[j] !== undefined)?.[j];
    return typeof first === "number";
  });
  return (
    <div className={cn("max-h-[320px] overflow-auto rounded-lg border border-line", className)}>
      <table className="w-full border-collapse text-left text-[11.5px]">
        <thead className="sticky top-0 bg-panel-solid">
          <tr>
            {view.columns.map((c) => (
              <th
                key={c}
                scope="col"
                align={numeric[view.columns.indexOf(c)] ? "right" : "left"}
                className="border-b border-line px-2.5 py-1.5 font-medium whitespace-nowrap text-muted"
              >
                {columnLabel(c, spec.labels)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((row, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows have no id of their own
            <tr key={i} className="border-b border-line/60 last:border-0 hover:bg-hover">
              {row.map((v, j) => {
                const isNumber = numeric[j] && num(v) !== null;
                return (
                  <td
                    key={view.columns[j]}
                    className={cn(
                      "px-2.5 py-1 whitespace-nowrap",
                      isNumber ? "text-right text-ink tabular-nums" : "text-muted",
                    )}
                  >
                    {isNumber ? formatValue(v, spec.units?.[view.columns[j]]) : formatCategory(v, true)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {view.rows.length > shown.length ? (
        <p className="px-2.5 py-1.5 text-[11px] text-subtle">
          First {shown.length.toLocaleString()} of {view.rows.length.toLocaleString()} rows.
        </p>
      ) : null}
    </div>
  );
}

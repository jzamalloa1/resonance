"use client";

import { ChartColumn, Table2 } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { type ChartData, type ChartSpec, checkSpec } from "@/lib/charts/spec";
import { cn } from "@/lib/utils";
import { Chart, type ChartProps, ChartTable } from "./chart";
import { SourceChips, type SourceRef } from "./source-chips";

/**
 * A chart with its chrome: title, a chart/table switch (every chart has a
 * table view), the agent's note, how many cells were suppressed and the
 * sources. Used in the chat, on dashboard tiles and in generated UI.
 * `fill` (a dashboard tile, which shows the title itself): no title row, the
 * chart takes the height left, and the footer is one line with the switch.
 */
export function ChartFrame({
  spec,
  data,
  sources,
  suppressed,
  actions,
  fill,
  className,
  ...chart
}: Omit<ChartProps, "spec" | "data"> & {
  spec: ChartSpec;
  data: ChartData;
  sources?: ReadonlyArray<string | SourceRef> | null;
  /** Cells blanked by small-cell suppression, by column. */
  suppressed?: Record<string, number> | null;
  /** Buttons beside the chart/table switch. */
  actions?: ReactNode;
  /** Fill a fixed-height box (a dashboard tile). */
  fill?: boolean;
  className?: string;
}) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const problems = useMemo(() => checkSpec(spec, data), [spec, data]);
  const hidden = Object.values(suppressed ?? {}).reduce((a, b) => a + b, 0);
  const table = spec.kind === "table";

  const toggle = table ? null : (
    <button
      type="button"
      onClick={() => setView((v) => (v === "chart" ? "table" : "chart"))}
      aria-label={view === "chart" ? "Show as a table" : "Show as a chart"}
      title={view === "chart" ? "Table view" : "Chart view"}
      className="grid size-6 place-items-center rounded-md text-subtle hover:bg-hover hover:text-ink"
    >
      {view === "chart" ? <Table2 className="size-3.5" /> : <ChartColumn className="size-3.5" />}
    </button>
  );

  const body = problems.length ? (
    <p className="rounded-lg bg-warning-soft px-2.5 py-2 text-[12px] text-warning">
      Can’t draw this chart: {problems.join("; ")}.
    </p>
  ) : view === "table" || table ? (
    <ChartTable spec={spec} data={data} className={fill ? "max-h-none min-h-0 flex-1" : undefined} />
  ) : (
    <Chart spec={spec} data={data} {...chart} height={fill ? "100%" : chart.height} />
  );

  if (fill) {
    return (
      <figure className={cn("flex h-full min-h-0 min-w-0 flex-col gap-1.5", className)} aria-label={spec.title}>
        <div className="min-h-0 flex-1">{body}</div>
        <footer className="flex min-w-0 items-center gap-2">
          <SourceChips
            sources={sources?.length ? sources : spec.sources}
            className="min-w-0 flex-1 flex-nowrap overflow-hidden"
          />
          {hidden ? (
            <span className="shrink-0 text-[10.5px] text-subtle" title="Values under 11 are hidden (small-cell rule)">
              {hidden.toLocaleString()} hidden
            </span>
          ) : null}
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            {actions}
            {toggle}
          </div>
        </footer>
      </figure>
    );
  }

  return (
    <figure className={cn("flex min-w-0 flex-col gap-2", className)} aria-label={spec.title}>
      <div className="flex items-start gap-2">
        <figcaption className="min-w-0 flex-1">
          <span className="block text-[13px] leading-snug font-semibold tracking-tight text-ink">{spec.title}</span>
          {spec.subtitle ? <span className="block text-[11.5px] leading-snug text-muted">{spec.subtitle}</span> : null}
        </figcaption>
        <div className="flex shrink-0 items-center gap-0.5">
          {actions}
          {toggle}
        </div>
      </div>
      {body}
      {spec.note || hidden || sources?.length || spec.sources?.length ? (
        <footer className="space-y-1.5">
          {spec.note ? <p className="text-[11px] leading-snug text-subtle">{spec.note}</p> : null}
          {hidden ? (
            <p className="text-[11px] text-subtle">
              {hidden.toLocaleString()} {hidden === 1 ? "value" : "values"} under 11 hidden (small-cell rule).
            </p>
          ) : null}
          <SourceChips sources={sources?.length ? sources : spec.sources} />
        </footer>
      ) : null}
    </figure>
  );
}

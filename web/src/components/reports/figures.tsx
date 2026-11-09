"use client";

import { BarChart3, Grid3x3, Map as MapIcon, Sigma, Table2, Wallet } from "lucide-react";
import { Component, createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef } from "react";
import { ChartArtifact } from "@/components/charts/chart-artifact";
import { MiniMap } from "@/components/dashboards/mini-map";
import { StatBody } from "@/components/dashboards/tile-bodies";
import { byChannel, MixBars, mixRows } from "@/components/focus/channel-mix";
import { DriverBars, FitLine } from "@/components/focus/driver-breakdown";
import { Badge } from "@/components/ui/badge";
import type { Stat } from "@/lib/dashboards/types";
import { useArtifact } from "@/lib/geo/data";
import { allocate } from "@/lib/plan/optimizer";
import { CHANNEL_LABELS, driverSummary, planCurves, planMeta, usd } from "@/lib/plan/types";
import { isDraftFigure, type ShownFigure } from "@/lib/reports/draft";
import { FIGURE_LABELS, type Figure, LAYER_TITLES } from "@/lib/reports/types";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------- readiness

/**
 * The print page waits for every figure to draw before the export browser
 * pictures and prints it: each figure registers, then says when it's done (a
 * map once idle, a chart once its animation finished, data once loaded). A
 * figure that can't draw still says so after a while, so one broken figure
 * never holds up an export.
 */
interface Ready {
  register: (id: string) => () => void;
}

const ReadyContext = createContext<Ready | null>(null);
const FALLBACK_MS = 15_000;

export function ReadyProvider({ onReady, children }: { onReady: () => void; children: ReactNode }) {
  const pending = useRef(new Set<string>());
  const seen = useRef(false);
  const fired = useRef(false);
  const done = useRef(onReady);
  done.current = onReady;
  const check = useCallback(() => {
    // What's still drawing, for the export to name if it gives up waiting.
    (window as { __reportPending?: string[] }).__reportPending = [...pending.current];
    if (!fired.current && seen.current && pending.current.size === 0) {
      fired.current = true;
      done.current();
    }
  }, []);
  const value = useMemo<Ready>(
    () => ({
      register(id) {
        seen.current = true;
        pending.current.add(id);
        (window as { __reportPending?: string[] }).__reportPending = [...pending.current];
        // Checked on the next tick: an effect re-run (React's development double run)
        // registers the figure again first, so a figure is never "drawn" by unmounting.
        return () => {
          pending.current.delete(id);
          setTimeout(check, 0);
        };
      },
    }),
    [check],
  );
  // A report with no figures to wait for.
  useEffect(() => {
    const t = setTimeout(() => {
      seen.current = true;
      check();
    }, 600);
    return () => clearTimeout(t);
  }, [check]);
  return <ReadyContext.Provider value={value}>{children}</ReadyContext.Provider>;
}

/** Registers a figure with the print page (if any) and returns its "drawn" callback. */
function useDrawn(id: string, immediately = false): () => void {
  const ready = useContext(ReadyContext);
  const finish = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!ready) return;
    const release = ready.register(id);
    let called = false;
    finish.current = () => {
      if (called) return;
      called = true;
      release();
    };
    if (immediately) finish.current();
    const t = setTimeout(() => finish.current?.(), FALLBACK_MS);
    return () => {
      clearTimeout(t);
      finish.current?.();
    };
  }, [ready, id, immediately]);
  return useCallback(() => finish.current?.(), []);
}

// ---------------------------------------------------------------- the figure frame

const ICONS = { map: MapIcon, drivers: Sigma, plan: Wallet, areas: Table2, chart: BarChart3, stats: Grid3x3 } as const;

function title(f: ShownFigure): string {
  if (f.kind === "map") {
    const layer = isDraftFigure(f) ? f.layer : f.map.layer;
    return LAYER_TITLES[layer as keyof typeof LAYER_TITLES] ?? "Map";
  }
  return FIGURE_LABELS[f.kind];
}

/** One figure: its picture (what the deck shows), then the caption with its sources. */
export function ReportFigure({
  figure,
  number,
  refs,
  print,
}: {
  figure: ShownFigure;
  number?: number;
  refs: Map<string, number>;
  print?: boolean;
}) {
  const sources = isDraftFigure(figure)
    ? []
    : (figure.sources ?? []).map((s) => refs.get(s)).filter((n): n is number => !!n);
  const Icon = ICONS[figure.kind];
  return (
    <figure className="rs-figure my-5 break-inside-avoid">
      <div
        data-figure-picture={isDraftFigure(figure) ? undefined : figure.id}
        className={cn(
          "space-y-2.5 rounded-xl border border-line bg-[var(--rs-bg-elevated)] p-3.5",
          print && "rounded-lg",
        )}
      >
        <p className="flex items-center gap-1.5 text-[10.5px] font-medium tracking-[0.08em] text-subtle uppercase">
          <Icon className="size-3.5 text-accent" aria-hidden />
          {number ? `Figure ${number} · ` : ""}
          {title(figure)}
        </p>
        {!isDraftFigure(figure) ? (
          <FigureBoundary>
            <FigureBody figure={figure} print={print} />
          </FigureBoundary>
        ) : figure.kind === "stats" && figure.stats?.length ? (
          <StatsFigure id={figure.id} stats={figure.stats} />
        ) : (
          <DraftBody kind={figure.kind} />
        )}
      </div>
      {figure.caption || sources.length ? (
        <figcaption className="mt-1.5 px-1 text-[12px] leading-snug text-muted">
          {figure.caption}
          {sources.length ? (
            <span className="text-subtle">
              {figure.caption ? " " : ""}Sources:{" "}
              {sources.map((n, i) => (
                <span key={n}>
                  {i ? ", " : ""}
                  <a href={`#ref-${n}`} className="text-accent hover:underline">
                    {n}
                  </a>
                </span>
              ))}
              .
            </span>
          ) : null}
        </figcaption>
      ) : null}
    </figure>
  );
}

/** One figure that fails to draw says so; the rest of the report stays. */
class FigureBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="grid h-24 place-items-center rounded-lg bg-hover text-[12px] text-subtle">
        This figure couldn’t be drawn. Reload to try again.
      </div>
    );
  }
}

function DraftBody({ kind }: { kind: Figure["kind"] }) {
  return (
    <div className="grid h-40 place-items-center rounded-lg bg-hover">
      <span className="flex items-center gap-2 text-[12px] text-subtle">
        <span className="size-1.5 animate-pulse rounded-full bg-accent" />
        {kind === "map" ? "The map is drawn when the section is saved" : "Drawn when the section is saved"}
      </span>
    </div>
  );
}

function FigureBody({ figure, print }: { figure: Figure; print?: boolean }) {
  switch (figure.kind) {
    case "map":
      return <MapFigure figure={figure} print={print} />;
    case "drivers":
      return <DriversFigure figure={figure} />;
    case "plan":
      return <PlanFigure figure={figure} />;
    case "areas":
      return <AreasFigure figure={figure} />;
    case "chart":
      return <ChartFigure figure={figure} />;
    case "stats":
      return <StatsFigure id={figure.id} stats={figure.stats} />;
  }
}

// ---------------------------------------------------------------- bodies

function MapFigure({ figure, print }: { figure: Extract<Figure, { kind: "map" }>; print?: boolean }) {
  const drawn = useDrawn(figure.id);
  const { map } = figure;
  return (
    <div className="space-y-1.5">
      <div className={cn(print ? "h-[340px]" : "h-[300px] sm:h-[360px]")}>
        <MiniMap
          features={map.features}
          state={map.state}
          layer={map.layer}
          weights={map.weights}
          focus={map.focus}
          frozen
          still={print}
          onReady={drawn}
        />
      </div>
      {map.focus?.length ? (
        <p className="flex items-center gap-1.5 text-[11px] text-subtle">
          <span className="inline-block h-0.5 w-4 rounded bg-accent-2" aria-hidden />
          {map.focus.length} approved focus {map.focus.length === 1 ? "area" : "areas"} outlined
          {map.weights ? " · scored with the weights at the time of writing" : ""}
        </p>
      ) : null}
    </div>
  );
}

function DriversFigure({ figure }: { figure: Extract<Figure, { kind: "drivers" }> }) {
  const { data, error } = useArtifact(figure.drivers);
  const summary = useMemo(() => driverSummary(data), [data]);
  const drawn = useDrawn(figure.id);
  useEffect(() => {
    if (summary || error) drawn();
  }, [summary, error, drawn]);
  if (error) return <p className="text-[12px] text-danger">Couldn’t load the driver model.</p>;
  if (!summary) return <div className="h-48 animate-pulse rounded-lg bg-hover" />;
  return (
    <div className="space-y-2.5">
      <FitLine summary={summary} />
      <DriverBars drivers={summary.drivers} top={8} />
      <p className="text-[10.5px] text-subtle">
        Bars: each driver’s share of the explanation (SHAP); arrows: whether more of it goes with higher resonance.
        Associations across areas, not causes.
      </p>
    </div>
  );
}

function PlanFigure({ figure }: { figure: Extract<Figure, { kind: "plan" }> }) {
  const { data, error } = useArtifact(figure.plan.artifact);
  const drawn = useDrawn(figure.id);
  const curves = useMemo(() => planCurves(data), [data]);
  const meta = useMemo(() => planMeta(data), [data]);
  const allocation = useMemo(
    () => (curves.length && meta ? allocate(curves, figure.plan.budget, meta.min_return ?? 0) : null),
    [curves, meta, figure.plan.budget],
  );
  useEffect(() => {
    if (allocation || error) drawn();
  }, [allocation, error, drawn]);
  if (error) return <p className="text-[12px] text-danger">Couldn’t load the channel plan.</p>;
  if (!meta || !allocation) return <div className="h-56 animate-pulse rounded-lg bg-hover" />;
  const names = new Map(meta.areas.map((a) => [a.zcta, a.name] as const));
  const rows = mixRows(curves, allocation, names);
  const channels = byChannel(curves, allocation);
  const basis = new Map(curves.map((c) => [c.channel, c.basis] as const));
  const perPatient = allocation.totalNbrx ? allocation.spent / allocation.totalNbrx : null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-[24px] leading-7 font-semibold text-ink tabular-nums">
          {Math.round(allocation.totalNbrx).toLocaleString()}
        </span>
        <span className="text-[12.5px] text-muted">new patients a year, estimated, for {usd(allocation.spent)}</span>
        <span className="text-[12px] text-subtle">
          {perPatient ? `· ~${usd(perPatient)} each ` : ""}· budget {usd(figure.plan.budget)}
          {allocation.heldBack >= 1000 ? ` · ${usd(allocation.heldBack)} held back` : ""}
        </span>
      </div>
      <div className="grid gap-4 sm:grid-cols-[1.25fr_1fr]">
        <div className="space-y-1">
          <h4 className="text-[10.5px] font-medium tracking-wide text-subtle uppercase">By area</h4>
          <MixBars rows={rows} />
        </div>
        <div className="space-y-1">
          <h4 className="text-[10.5px] font-medium tracking-wide text-subtle uppercase">By channel</h4>
          <table className="w-full text-[11.5px]">
            <thead className="sr-only">
              <tr>
                <th>Channel</th>
                <th>Curve</th>
                <th>Spend</th>
                <th>New patients a year</th>
              </tr>
            </thead>
            <tbody>
              {channels.map((c) => (
                <tr key={c.channel} className="border-t border-line/60 first:border-t-0">
                  <td className="py-1 pr-2 text-ink">{CHANNEL_LABELS[c.channel]}</td>
                  <td className="py-1 pr-2">
                    <Badge tone={basis.get(c.channel) === "fitted" ? "accent" : "neutral"}>
                      {basis.get(c.channel) === "fitted" ? "fitted" : "benchmark"}
                    </Badge>
                  </td>
                  <td className="py-1 pr-2 text-right text-muted tabular-nums">{usd(c.spend)}</td>
                  <td className="py-1 text-right text-ink tabular-nums">{c.nbrx.toFixed(0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const METRICS: { key: string; label: string; format: (v: number) => string }[] = [
  { key: "diabetic_adults", label: "Diabetic adults", format: (v) => Math.round(v).toLocaleString() },
  { key: "resonance_index", label: "Resonance", format: (v) => Math.round(v).toString() },
  { key: "untapped_nbrx", label: "Untapped NBRx/yr", format: (v) => Math.round(v).toLocaleString() },
  { key: "lookalike_pct", label: "Look-alike", format: (v) => `${Math.round(v)}%` },
];

function AreasFigure({ figure }: { figure: Extract<Figure, { kind: "areas" }> }) {
  useDrawn(figure.id, true);
  const shown = METRICS.filter((m) => figure.areas.some((a) => typeof a.metrics?.[m.key] === "number"));
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[520px] text-left text-[12px]">
        <thead>
          <tr className="border-b border-line text-[10.5px] tracking-wide text-subtle uppercase">
            <th className="px-1 py-1.5 font-medium">Area</th>
            {shown.map((m) => (
              <th key={m.key} className="px-1 py-1.5 text-right font-medium whitespace-nowrap">
                {m.label}
              </th>
            ))}
            <th className="px-1 py-1.5 font-medium">Why here</th>
          </tr>
        </thead>
        <tbody>
          {figure.areas.map((a) => (
            <tr key={a.zcta} className="border-b border-line/60 align-top last:border-b-0">
              <td className="px-1 py-1.5">
                <span className="font-mono text-[11.5px] text-ink">{a.zcta}</span>
                <span className="block text-[11.5px] text-muted">
                  {[a.name, a.metrics?.county_name].filter(Boolean).join(" · ")}
                </span>
              </td>
              {shown.map((m) => {
                const v = a.metrics?.[m.key];
                return (
                  <td key={m.key} className="px-1 py-1.5 text-right text-ink tabular-nums">
                    {typeof v === "number" ? m.format(v) : "—"}
                  </td>
                );
              })}
              <td className="max-w-[300px] px-1 py-1.5 text-[11.5px] leading-snug text-muted">{a.why}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ChartFigure({ figure }: { figure: Extract<Figure, { kind: "chart" }> }) {
  const drawn = useDrawn(figure.id);
  return <ChartArtifact id={figure.chart} height={280} still onReady={drawn} />;
}

export function StatsFigure({ id, stats }: { id: string; stats: Stat[] }) {
  useDrawn(id, true);
  return (
    <div
      className={cn(
        "grid gap-2.5",
        stats.length >= 4 ? "grid-cols-2 sm:grid-cols-4" : stats.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2",
      )}
    >
      {stats.map((s, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: stats have no ids; their order is fixed
          key={i}
          className="min-h-[92px] rounded-lg border border-line bg-hover/50 p-3 [&_p]:overflow-visible [&_p]:whitespace-normal"
        >
          <StatBody stat={s} />
        </div>
      ))}
    </div>
  );
}

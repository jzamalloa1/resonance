"use client";

import type { ReactNode } from "react";
import { normalizeData, parseSpec } from "@/lib/charts/spec";
import { useArtifact } from "@/lib/geo/data";
import { useOptionalMapStage } from "@/lib/geo/stage";
import { cn } from "@/lib/utils";
import type { ChartProps } from "./chart";
import { ChartFrame } from "./chart-frame";
import type { SourceRef } from "./source-chips";

const BRUSHABLE = new Set(["scatter", "quadrant", "parallel"]);

/**
 * A chart the agent published (render_chart), fetched by id. Where its rows
 * are ZIP areas and a map is on screen, brushing it picks those areas out on
 * the map and a click opens one.
 */
export function ChartArtifact({
  id,
  height = 260,
  dense,
  fill,
  actions,
  className,
}: {
  id: string;
  height?: ChartProps["height"];
  dense?: boolean;
  /** Fill a dashboard tile. */
  fill?: boolean;
  actions?: ReactNode;
  className?: string;
}) {
  const { data: artifact, error } = useArtifact(id);
  const stage = useOptionalMapStage();
  if (error) return <p className={cn("text-[12px] text-danger", className)}>Couldn’t load the chart: {error}</p>;
  if (!artifact) {
    return (
      <div
        className={cn("animate-pulse rounded-lg bg-hover", fill && "h-full", className)}
        style={fill ? undefined : { height }}
        aria-busy="true"
      />
    );
  }
  const parsed = parseSpec(artifact.meta.spec);
  const data = normalizeData(artifact.data);
  if ("error" in parsed || !data) {
    return <p className={cn("text-[12px] text-danger", className)}>This chart can’t be drawn.</p>;
  }
  const spec = parsed.spec;
  const linked = spec.link === "zcta" && !!spec.key && !!stage?.features;
  return (
    <ChartFrame
      spec={spec}
      data={data}
      height={height}
      dense={dense}
      fill={fill}
      className={className}
      sources={(artifact.meta.sources as SourceRef[] | undefined) ?? null}
      suppressed={artifact.meta.suppressed ?? null}
      actions={actions}
      selected={linked ? (stage?.crossfilter?.keys ?? null) : null}
      focus={linked ? stage?.selected : null}
      brush={linked && BRUSHABLE.has(spec.kind) ? "rect" : null}
      onBrush={linked ? (keys) => stage?.setCrossfilter(keys, spec.title) : undefined}
      onPick={linked ? (key) => stage?.select(key) : undefined}
    />
  );
}

"use client";

import { useMemo } from "react";
import { Chart } from "@/components/charts/chart";
import type { ChartData, ChartSpec } from "@/lib/charts/spec";

/**
 * The Feedback page's two trends. One measure per chart (never two y-scales):
 * how many ratings came in each week, split good / not good, and the share
 * that were good.
 */
export function QualityCharts({ weekly, weeklyShare }: { weekly: ChartData; weeklyShare: ChartData }) {
  const volume = useMemo<ChartSpec>(
    () => ({
      kind: "bar",
      title: "Ratings per week",
      x: "week",
      y: ["Good", "Not good"],
      stacked: true,
      labels: { Good: "Thumbs up", "Not good": "Thumbs down" },
    }),
    [],
  );
  const share = useMemo<ChartSpec>(
    () => ({
      kind: "line",
      title: "Thumbs-up share",
      x: "week",
      y: "share",
      labels: { share: "Thumbs up" },
      units: { share: "share" },
    }),
    [],
  );
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <figure className="glass rounded-panel p-4">
        <figcaption className="mb-1 text-[13px] font-medium text-ink">Ratings per week</figcaption>
        <Chart spec={volume} data={weekly} height={220} dense />
      </figure>
      <figure className="glass rounded-panel p-4">
        <figcaption className="mb-1 text-[13px] font-medium text-ink">Share rated good, by week</figcaption>
        <Chart spec={share} data={weeklyShare} height={220} dense />
      </figure>
    </div>
  );
}

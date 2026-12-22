"use client";

import { useMemo } from "react";
import { Chart } from "@/components/charts/chart";
import { ordinal } from "@/lib/charts/format";
import type { ChartData, ChartSpec } from "@/lib/charts/spec";
import { useMapStage } from "@/lib/geo/stage";
import { cell, numbers } from "@/lib/geo/types";
import { useFocusStage } from "@/lib/plan/stage";
import { AreaWhy, SHORT } from "./driver-breakdown";

/**
 * The Area panel's "Why here": the driver model's view of one area — what it
 * should resonate at, what it gets, what the gap is worth, how much it looks
 * like the hotspots — and the drivers that push it, with a radar against the
 * hotspots on the strongest ones (percentiles within the state).
 */

function percentile(values: (number | null)[], value: number | null): number | null {
  if (value === null) return null;
  const present = values.filter((v): v is number => v !== null);
  if (!present.length) return null;
  let below = 0;
  let equal = 0;
  for (const v of present) {
    if (v < value) below++;
    else if (v === value) equal++;
  }
  return Math.round(((below + equal / 2) / present.length) * 100);
}

function Radar({ zcta }: { zcta: string }) {
  const map = useMapStage();
  const focus = useFocusStage();
  const summary = focus?.summary;
  const features = map.features;
  const row = map.rowOf.get(zcta);
  const built = useMemo(() => {
    if (!summary || !features || row === undefined) return null;
    const dims = summary.drivers
      .filter((d) => d.strength !== "none" && features.data.columns.includes(d.key))
      .slice(0, 6);
    if (dims.length < 3) return null;
    const here = dims.map((d) => percentile(numbers(features, d.key), cell(features, row, d.key) as number | null));
    const hot = dims.map((d) => Math.round((summary.hotspots.profile[d.key] ?? 0.5) * 100));
    const data: ChartData = {
      columns: ["who", ...dims.map((d) => d.key)],
      rows: [
        [`ZIP ${zcta}`, ...here],
        ["Hotspots (avg)", ...hot],
      ],
    };
    const spec: ChartSpec = {
      kind: "radar",
      title: "Drivers vs the hotspots",
      dims: dims.map((d) => d.key),
      label: "who",
      labels: Object.fromEntries(dims.map((d) => [d.key, SHORT[d.key] ?? d.label])),
      units: Object.fromEntries(dims.map((d) => [d.key, "percentile"])),
    };
    return { spec, data };
  }, [summary, features, row, zcta]);
  if (!built) return null;
  return <Chart spec={built.spec} data={built.data} height={240} dense />;
}

export function WhyHere({ zcta }: { zcta: string }) {
  const focus = useFocusStage();
  const drivers = focus?.drivers;
  const at = useMemo(() => {
    if (!drivers) return -1;
    const i = drivers.data.columns.indexOf("zcta");
    return drivers.data.data.findIndex((r) => r[i] === zcta);
  }, [drivers, zcta]);
  if (!drivers || at < 0) return null;
  const get = (k: string) => cell(drivers, at, k) as number | null | undefined;
  const expected = get("expected_index");
  const actual = get("resonance_index");
  const untapped = get("untapped_nbrx");
  const lookalike = get("lookalike_pct");
  const tiles: [string, string, string][] = [
    ["Expected", typeof expected === "number" ? String(Math.round(expected)) : "—", "index"],
    [
      "Actual",
      typeof actual === "number" ? String(Math.round(actual)) : "<11 NBRx",
      typeof actual === "number" ? "index" : "",
    ],
    ["Untapped NBRx", typeof untapped === "number" ? String(Math.round(untapped)) : "—", "/yr"],
    ["Look-alike", typeof lookalike === "number" ? ordinal(lookalike) : "—", "pctl"],
  ];
  return (
    <section className="space-y-2" aria-label="Why here: the driver model">
      <h4 className="text-[10.5px] font-medium tracking-wide text-subtle uppercase">Why here · driver model</h4>
      <dl className="grid grid-cols-4 gap-1.5">
        {tiles.map(([k, v, unit]) => (
          <div key={k} className="min-w-0 rounded-lg bg-hover px-1.5 py-1">
            <dt className="truncate text-[10px] text-subtle">{k}</dt>
            <dd className="truncate text-[13px] font-semibold text-ink tabular-nums">
              {v}
              {unit ? <span className="ml-0.5 text-[9.5px] font-normal text-subtle">{unit}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
      <AreaWhy zcta={zcta} />
      <Radar zcta={zcta} />
      <p className="text-[10.5px] text-subtle">
        Expected resonance is what the area’s drivers predict (out-of-fold); associations, not causes.
      </p>
    </section>
  );
}

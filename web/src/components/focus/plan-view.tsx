"use client";

import { AlertTriangle, Gauge, Layers2, RotateCcw, TrendingDown } from "lucide-react";
import { useMemo } from "react";
import { Chart } from "@/components/charts/chart";
import { Badge } from "@/components/ui/badge";
import type { ChartData, ChartSpec } from "@/lib/charts/spec";
import { useMapStage } from "@/lib/geo/stage";
import { allocate } from "@/lib/plan/optimizer";
import { useFocusStage } from "@/lib/plan/stage";
import { CHANNEL_LABELS, CHANNEL_SHORT, type Channel, usd } from "@/lib/plan/types";
import { byChannel, MixBars, mixRows } from "./channel-mix";

/**
 * The channel plan for the approved focus areas: a budget slider that
 * re-splits the money as it moves (the optimizer runs here), the mix by area,
 * what each channel buys, the response curves showing diminishing returns,
 * and the warnings (saturation, overlap, abandonment) and assumptions behind
 * it.
 */

const STEP = 25_000;

function budgetRange(agent: number): { min: number; max: number } {
  return { min: STEP * 2, max: Math.max(3_000_000, Math.ceil((agent * 2.5) / 500_000) * 500_000) };
}

function NoteIcon({ note }: { note: string }) {
  const Icon = /next call|saturat/i.test(note)
    ? Gauge
    : /campaign|counted once/i.test(note)
      ? Layers2
      : /abandon/i.test(note)
        ? TrendingDown
        : AlertTriangle;
  return <Icon className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />;
}

/** Each channel's best response when it alone gets the money (optimal across areas). */
function ResponseCurves({ max }: { max: number }) {
  const stage = useFocusStage();
  const curves = stage?.curves ?? [];
  const channels = useMemo(
    () => [...new Set(curves.map((c) => c.channel))].sort((a, b) => order(a) - order(b)),
    [curves],
  );
  const data = useMemo<ChartData>(() => {
    const points = 16;
    const rows: unknown[][] = [];
    for (let i = 0; i <= points; i++) {
      const spend = (max / points) * i;
      rows.push([
        usd(spend),
        ...channels.map((ch) => {
          const own = curves.filter((c) => c.channel === ch);
          return Math.round(allocate(own, spend).totalNbrx * 10) / 10;
        }),
      ]);
    }
    return { columns: ["spend", ...channels], rows };
  }, [curves, channels, max]);
  const spec = useMemo<ChartSpec>(
    () => ({
      kind: "line",
      title: "Response curves",
      x: "spend",
      y: channels,
      labels: Object.fromEntries(channels.map((c) => [c, CHANNEL_SHORT[c]])),
      units: Object.fromEntries(channels.map((c) => [c, "NBRx"])),
    }),
    [channels],
  );
  if (!channels.length) return null;
  return <Chart spec={spec} data={data} height={200} dense />;
}

function order(channel: Channel): number {
  return ["rep", "digital", "events", "pharmacy", "copay", "bilingual"].indexOf(channel);
}

export function PlanView() {
  const stage = useFocusStage();
  const map = useMapStage();
  const meta = stage?.meta;
  const allocation = stage?.allocation;
  const focus = stage?.focus;
  const names = useMemo(() => new Map((focus?.areas ?? []).map((a) => [a.zcta, a.name] as const)), [focus]);
  if (!stage || !meta || !allocation || stage.budget === null || !focus) return null;
  const agentBudget = focus.plan?.budget ?? meta.budget;
  const range = budgetRange(agentBudget);
  const rows = mixRows(
    stage.curves,
    allocation,
    names,
    focus.areas.map((a) => a.zcta),
  );
  const channels = byChannel(stage.curves, allocation);
  const basis = new Map(stage.curves.map((c) => [c.channel, c.basis] as const));
  const perPatient = allocation.totalNbrx ? allocation.spent / allocation.totalNbrx : null;
  const notes = meta.areas.flatMap((a) => a.notes.map((n) => ({ area: names.get(a.zcta) ?? a.zcta, note: n })));
  const rep = meta.fits.rep;
  const digital = meta.fits.digital;

  return (
    <section aria-label="Channel plan" className="space-y-3">
      <div className="rounded-xl border border-line bg-hover px-3 py-2.5">
        <div className="flex items-baseline gap-2">
          <span className="text-[22px] leading-7 font-semibold text-ink tabular-nums">
            {Math.round(allocation.totalNbrx).toLocaleString()}
          </span>
          <span className="text-[12px] text-muted">new patients a year, estimated</span>
        </div>
        <p className="text-[11.5px] text-subtle">
          for {usd(allocation.spent)}
          {perPatient ? ` · ~${usd(perPatient)} each` : ""} · the next $100k buys ~
          {(allocation.marginal * 1e5).toFixed(1)}
        </p>
        {allocation.heldBack >= STEP ? (
          <p className="mt-1 text-[11.5px] text-warning">
            {usd(allocation.heldBack)} held back: past this point an extra $100k buys under{" "}
            {(meta.min_return * 1e5).toFixed(0)} new patient.
          </p>
        ) : null}
      </div>

      <label className="block">
        <span className="flex items-baseline gap-2 text-[12px]">
          <span className="font-medium text-ink">Budget</span>
          <span className="font-mono text-[12px] text-ink tabular-nums">{usd(stage.budget)}</span>
          {stage.budgetSource === "user" ? (
            <button
              type="button"
              onClick={stage.resetBudget}
              className="ml-auto inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
            >
              <RotateCcw className="size-3" /> Agent’s {usd(agentBudget)}
            </button>
          ) : (
            <span className="ml-auto text-[11px] text-subtle">a year · move to re-split</span>
          )}
        </span>
        <input
          type="range"
          min={range.min}
          max={range.max}
          step={STEP}
          value={Math.min(Math.max(stage.budget, range.min), range.max)}
          aria-label="Annual outreach budget"
          onChange={(e) => stage.setBudget(Number(e.target.value))}
          className="rs-range mt-1 w-full"
        />
      </label>

      <div className="space-y-1">
        <h4 className="text-[10.5px] font-medium tracking-wide text-subtle uppercase">By area</h4>
        <MixBars
          rows={rows}
          onPick={(z) => {
            map.select(z);
            map.flyTo([z], names.get(z));
          }}
        />
      </div>

      <div className="space-y-1">
        <h4 className="text-[10.5px] font-medium tracking-wide text-subtle uppercase">By channel</h4>
        <table className="w-full text-[11.5px]">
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

      <figure className="space-y-1">
        <figcaption className="text-[10.5px] font-medium tracking-wide text-subtle uppercase">
          Response curves · new patients a year by channel spend
        </figcaption>
        <ResponseCurves max={range.max / 2} />
      </figure>

      {notes.length ? (
        <div className="space-y-1">
          <h4 className="text-[10.5px] font-medium tracking-wide text-subtle uppercase">Watch for</h4>
          <ul className="space-y-1">
            {notes.map((n) => (
              <li key={`${n.area}-${n.note}`} className="flex gap-1.5 text-[11.5px] leading-snug text-muted">
                <NoteIcon note={n.note} />
                <span>
                  <span className="text-ink">{n.area}:</span> {n.note}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <details className="rounded-lg border border-line px-2.5 py-1.5 text-[11.5px] text-muted">
        <summary className="cursor-pointer text-[12px] text-ink">How the curves were made</summary>
        <ul className="mt-1.5 space-y-1 leading-snug">
          <li>
            <span className="text-ink">Rep calls</span>:{" "}
            {rep.assumed
              ? `benchmark response ${rep.gamma}`
              : `brand Rx rises ${rep.gamma.toFixed(3)} (±${(rep.se ?? 0).toFixed(3)}) per log(1 + calls), from ${(rep.n ?? 0).toLocaleString()} prescriber-quarters`}
          </li>
          <li>
            <span className="text-ink">Digital</span>:{" "}
            {digital
              ? `+${(digital.beta * 100).toFixed(1)}% NBRx (±${(digital.se * 100).toFixed(1)}) per $100k of adstocked spend, ${digital.markets} markets × ${digital.weeks} weeks`
              : "benchmark lift (no campaign data)"}
          </li>
          {Object.entries(meta.assumptions)
            .filter(([k]) => !["rep_gamma", "digital_beta"].includes(k))
            .map(([k, a]) => (
              <li key={k}>
                <span className="font-mono text-[11px] text-ink">{a.value.toLocaleString()}</span> {a.means}
              </li>
            ))}
        </ul>
      </details>
    </section>
  );
}

"use client";

import { Check, Download, FileSpreadsheet, Map as MapIcon, Sigma, Target, X } from "lucide-react";
import { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useArtifact } from "@/lib/geo/data";
import { useOptionalMapStage } from "@/lib/geo/stage";
import { allocate } from "@/lib/plan/optimizer";
import { useFocusStage } from "@/lib/plan/stage";
import { driverSummary, planCurves, usd } from "@/lib/plan/types";
import { toolResultText } from "@/lib/run/tools";
import { cn } from "@/lib/utils";
import { MixBars, mixRows } from "./channel-mix";
import { DriverBreakdownBody } from "./driver-breakdown";

/**
 * The modeling tools in the chat: the driver model as a breakdown, the focus
 * proposal (mirroring the Focus board while it waits), the channel plan at the
 * agent's budget, and the target list as a download. Live numbers come from
 * the artifacts, never from the model's words.
 */

export function resultOf(result: unknown): Record<string, unknown> | null {
  const text = result == null ? "" : toolResultText(result);
  if (!text.startsWith("{")) return null;
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
}

const card = "my-2 space-y-2.5 rounded-xl border border-line bg-panel-solid/70 p-3";

function Head({ icon, title, badge }: { icon: React.ReactNode; title: string; badge?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="bg-aurora grid size-6 shrink-0 place-items-center rounded-md text-white">{icon}</span>
      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{title}</span>
      {badge}
    </div>
  );
}

function ErrorLine({ title, error }: { title: string; error: string }) {
  return (
    <div className="my-2 rounded-xl border border-danger/35 bg-danger-soft px-3 py-2 text-[12.5px]">
      <p className="font-medium text-ink">{title}</p>
      <p className="text-muted">{error}</p>
    </div>
  );
}

/** `fit_driver_model`: the drivers, the fit, and a way to the untapped layer. */
export function DriverCall({ result }: { result?: unknown }) {
  const r = resultOf(result);
  const id = typeof r?.drivers_artifact === "string" ? r.drivers_artifact : null;
  const summary = driverSummary(useArtifact(id).data);
  const map = useOptionalMapStage();
  if (r?.error) return <ErrorLine title="The driver model didn’t run" error={String(r.error)} />;
  if (!summary) return null;
  const top = (r?.top_untapped as { zcta: string }[] | undefined)?.map((t) => t.zcta) ?? [];
  return (
    <div className={card}>
      <Head
        icon={<Sigma className="size-3.5" />}
        title="Why Velarin resonates: the driver model"
        badge={<Badge tone="accent">weights moved</Badge>}
      />
      <DriverBreakdownBody summary={summary} />
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
        {map ? (
          <button
            type="button"
            onClick={() => {
              map.setShown("untapped");
              map.setTab("layers");
              if (top.length) map.flyTo(top.slice(0, 8), "Most untapped");
            }}
            className="inline-flex items-center gap-1 text-accent hover:underline"
          >
            <MapIcon className="size-3.5" /> Untapped potential on the map
          </button>
        ) : null}
        <span className="text-subtle">
          {summary.untapped_total.toLocaleString()} NBRx a year untapped across the state (estimate)
        </span>
      </div>
    </div>
  );
}

/** `propose_focus_areas`: waiting (mirrors the Focus board), approved, or rejected. */
export function FocusCall({ args, status, result }: { args?: unknown; status?: string; result?: unknown }) {
  const stage = useFocusStage();
  const proposal = (args as { proposal?: { title?: string; areas?: unknown[]; prescribers?: unknown[] } } | undefined)
    ?.proposal;
  const done = status === "complete";
  const r = done ? resultOf(result) : null;
  const text = done && result != null ? toolResultText(result) : "";

  if (!done && stage?.pending) {
    const areas = stage.pending.areas?.length ?? 0;
    const kept = areas - stage.dropped.areas.size;
    return (
      <div className={cn(card, "border-accent/35 bg-accent-soft/40")}>
        <Head
          icon={<Target className="size-3.5" />}
          title={stage.pending.title ?? "Focus areas"}
          badge={<Badge tone="accent">waiting for you</Badge>}
        />
        <p className="text-[12px] text-muted">
          {areas} areas and {stage.pending.prescribers?.length ?? 0} prescribers proposed. Review them next to their
          data on the Focus board; they’re outlined on the map.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="primary" onClick={stage.openBoard}>
            <Target /> Review on the Focus board
          </Button>
          <Button size="sm" variant="ghost" disabled={stage.deciding || !kept} onClick={stage.approve}>
            <Check /> Approve {kept === areas ? "all" : kept}
          </Button>
        </div>
      </div>
    );
  }
  if (!done) {
    return (
      <div className="my-1.5 flex items-center gap-2 rounded-lg border border-line bg-hover px-2.5 py-1.5 text-[12px] text-muted">
        <Target className="size-3.5 text-accent" />
        Proposing {proposal?.areas?.length ?? ""} focus areas…
      </div>
    );
  }
  if (r?.approved) {
    const areas = (r.areas as string[] | undefined) ?? [];
    return (
      <div className={card}>
        <Head
          icon={<Target className="size-3.5" />}
          title={proposal?.title ?? "Focus areas approved"}
          badge={<Badge tone="cyan">approved</Badge>}
        />
        <p className="text-[12px] text-muted">
          {areas.length} areas · {String(r.prescribers ?? 0)} prescribers. Outlined on the map.
        </p>
        <ul className="flex flex-wrap gap-1">
          {areas.map((a) => (
            <li key={a} className="rounded-full bg-hover px-2 py-0.5 text-[11px] text-muted">
              {a}
            </li>
          ))}
        </ul>
        {stage ? (
          <button type="button" onClick={stage.openBoard} className="text-[12px] text-accent hover:underline">
            Open the Focus board
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <div className="my-2 flex items-start gap-2 rounded-xl border border-line bg-hover px-3 py-2 text-[12.5px]">
      <X className="mt-0.5 size-4 shrink-0 text-subtle" />
      <span className="min-w-0">
        <span className="block font-medium text-ink">Focus areas not approved</span>
        <span className="block text-muted">{String(r?.error ?? text).slice(0, 300)}</span>
      </span>
    </div>
  );
}

/** `plan_channels`: the plan at the agent's budget, by area. The board's slider re-splits it. */
export function PlanCall({ result }: { result?: unknown }) {
  const r = resultOf(result);
  const stage = useFocusStage();
  const id = typeof r?.plan_artifact === "string" ? r.plan_artifact : null;
  const artifact = useArtifact(id).data;
  const plan = r?.plan as { budget?: number; new_patients_a_year?: number; cost_per_new_patient?: number } | undefined;
  const rows = useMemo(() => {
    if (!artifact || !plan?.budget) return [];
    const curves = planCurves(artifact);
    const meta = artifact.meta as { min_return?: number; areas?: { zcta: string; name: string }[] };
    const names = new Map((meta.areas ?? []).map((a) => [a.zcta, a.name] as const));
    return mixRows(curves, allocate(curves, plan.budget, meta.min_return ?? 0), names);
  }, [artifact, plan?.budget]);
  if (r?.error) return <ErrorLine title="The channel plan didn’t run" error={String(r.error)} />;
  if (!plan) return null;
  return (
    <div className={card}>
      <Head
        icon={<Target className="size-3.5" />}
        title="Channel plan"
        badge={<Badge tone="neutral">{usd(plan.budget ?? 0)} a year</Badge>}
      />
      <p className="text-[12px] text-muted">
        About <span className="font-medium text-ink">{Math.round(plan.new_patients_a_year ?? 0)}</span> new patients a
        year
        {plan.cost_per_new_patient ? `, ~${usd(plan.cost_per_new_patient)} each` : ""} (estimate).
      </p>
      {rows.length ? <MixBars rows={rows} /> : null}
      {stage ? (
        <button type="button" onClick={stage.openBoard} className="text-[12px] text-accent hover:underline">
          Try other budgets on the Focus board
        </button>
      ) : null}
    </div>
  );
}

/** `export_target_list`: the file to download. */
export function ExportCall({ result }: { result?: unknown }) {
  const r = resultOf(result);
  if (r?.error) return <ErrorLine title="The target list wasn’t exported" error={String(r.error)} />;
  if (typeof r?.export !== "string") return null;
  return (
    <div className="my-2 flex items-center gap-3 rounded-xl border border-line bg-panel-solid/70 px-3 py-2.5">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-good-soft text-good">
        <FileSpreadsheet className="size-4.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-ink">{String(r.title ?? "Target list")}</span>
        <span className="block truncate text-[11.5px] text-subtle">
          {Number(r.rows ?? 0).toLocaleString()} prescribers · {String(r.approved_targets ?? 0)} approved targets
          {r.names_left_out ? " · names left out (demo mask)" : ""} · counts under 11 shown as &lt;11
        </span>
      </span>
      <a
        href={`/api/exports/${r.export}`}
        download={String(r.filename ?? "target_list.xlsx")}
        className="bg-aurora inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-[12.5px] font-medium text-white"
      >
        <Download className="size-3.5" /> XLSX
      </a>
    </div>
  );
}

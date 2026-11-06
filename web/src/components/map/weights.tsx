"use client";

import { RotateCcw, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useMapStage } from "@/lib/geo/stage";
import type { ColumnMeta } from "@/lib/geo/types";
import { cn } from "@/lib/utils";

const GROUPS: { id: string; label: string }[] = [
  { id: "need", label: "Need" },
  { id: "receptivity", label: "Receptivity" },
  { id: "barrier", label: "Barriers" },
  { id: "current", label: "Where the brand is today" },
];

const SOURCE_LABEL = {
  default: "Default weights",
  agent: "Proposed by the agent",
  model: "From the driver model",
  user: "Your weights",
} as const;

function signed(value: number): string {
  const v = Math.round(value * 100) / 100;
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)}`;
}

/**
 * The Opportunity score's weights, one slider per feature from −1 (holds
 * back) to +1 (drives). Moving one re-scores the map at once (in the
 * browser); the agent's proposals animate in, and the agent sees the user's
 * own weights as app context.
 */
export function Weights() {
  const stage = useMapStage();
  const columns = new Map(((stage.features?.meta.columns ?? []) as ColumnMeta[]).map((c) => [c.key, c] as const));
  const keys = Object.keys(stage.defaults);
  if (!keys.length) return null;

  return (
    <section aria-label="Opportunity weights" className="space-y-3">
      <div className="flex items-center gap-2">
        <h3 className="text-[12px] font-semibold tracking-tight text-ink">Weights</h3>
        <Badge tone={stage.weightSource === "user" ? "neutral" : "accent"}>
          {stage.weightSource !== "user" && stage.weightSource !== "default" ? <Sparkles /> : null}
          {SOURCE_LABEL[stage.weightSource]}
        </Badge>
        <div className="ml-auto flex gap-1">
          {stage.weightSource === "user" && stage.agentWeights ? (
            <button
              type="button"
              onClick={() => stage.resetWeights("agent")}
              className="rounded-md px-1.5 py-0.5 text-[11px] text-muted hover:bg-hover hover:text-ink"
            >
              Agent’s
            </button>
          ) : null}
          <button
            type="button"
            title="Back to the default weights"
            aria-label="Reset weights to defaults"
            onClick={() => stage.resetWeights("default")}
            className="grid size-6 place-items-center rounded-md text-subtle hover:bg-hover hover:text-ink"
          >
            <RotateCcw className="size-3.5" />
          </button>
        </div>
      </div>
      {(stage.weightSource === "agent" || stage.weightSource === "model") && stage.agentWeights?.rationale ? (
        <p className="rounded-lg bg-accent-soft px-2.5 py-1.5 text-[11.5px] leading-snug text-muted">
          {stage.agentWeights.rationale}
        </p>
      ) : null}
      {GROUPS.map((group) => {
        const inGroup = keys.filter((k) => (columns.get(k)?.group ?? "need") === group.id);
        if (!inGroup.length) return null;
        return (
          <div key={group.id} className="space-y-1.5">
            <div className="text-[10.5px] font-medium tracking-wide text-subtle uppercase">{group.label}</div>
            {inGroup.map((key) => {
              const value = stage.weights[key] ?? 0;
              const column = columns.get(key);
              return (
                <label key={key} className="block" title={column?.description}>
                  <div className="flex items-baseline justify-between gap-2 text-[12px]">
                    <span className={cn("truncate", value === 0 ? "text-subtle" : "text-ink")}>
                      {column?.label ?? key}
                    </span>
                    <span
                      className={cn(
                        "shrink-0 font-mono text-[11px] tabular-nums",
                        value > 0 ? "text-accent-2" : value < 0 ? "text-warning" : "text-subtle",
                      )}
                    >
                      {signed(value)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={value}
                    aria-label={`${column?.label ?? key} weight`}
                    onChange={(e) => stage.setWeight(key, Number(e.target.value))}
                    className="rs-range mt-0.5 w-full"
                  />
                </label>
              );
            })}
          </div>
        );
      })}
    </section>
  );
}

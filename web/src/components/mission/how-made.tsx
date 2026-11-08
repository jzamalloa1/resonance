"use client";

import { FileCode, FileText, GitBranch, MessageSquare, SquareTerminal, Workflow, Wrench } from "lucide-react";
import type { ComponentType } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useArtifact } from "@/lib/geo/data";
import { type LineageKind, lineage, type Provenance, readProvenance } from "@/lib/run/lineage";
import { useRun } from "@/lib/run/use-run";
import { cn } from "@/lib/utils";

const ICONS: Record<LineageKind, ComponentType<{ className?: string }>> = {
  question: MessageSquare,
  delegation: GitBranch,
  command: SquareTerminal,
  script: FileCode,
  file: FileText,
  call: Wrench,
};

/**
 * "How this was made" on a map layer, chart or figure: a small button that
 * opens the chain from the question to the thing on screen (lib/run/lineage).
 * Give it the artifact's `from`, or the artifact id to read it from.
 */
export function HowMade({ from, artifact, className }: { from?: unknown; artifact?: string; className?: string }) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label="How this was made"
        title="How this was made"
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "grid size-6 shrink-0 place-items-center rounded-md text-subtle outline-none hover:bg-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-accent",
          className,
        )}
      >
        <Workflow className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[340px] p-0" onClick={(e) => e.stopPropagation()}>
        <p className="border-b border-line px-3 py-2 text-[12.5px] font-semibold">How this was made</p>
        {artifact && !from ? <FromArtifact id={artifact} /> : <Chain from={readProvenance(from)} />}
      </PopoverContent>
    </Popover>
  );
}

function FromArtifact({ id }: { id: string }) {
  const { data, loading } = useArtifact(id);
  if (loading && !data) return <p className="px-3 py-3 text-[12px] text-subtle">Reading…</p>;
  return <Chain from={readProvenance(data?.meta.from)} />;
}

function Chain({ from }: { from: Provenance | null }) {
  const run = useRun();
  const steps = from ? lineage(from, run.messages, run.lanes, run.workspace, run.console) : [];
  if (!steps.length) {
    return (
      <p className="px-3 py-3 text-[12px] text-subtle">
        This was made before its steps were kept, or in another conversation.
      </p>
    );
  }
  return (
    <ol className="max-h-[50vh] overflow-y-auto px-3 py-2.5">
      {steps.map((step, i) => {
        const Icon = ICONS[step.kind];
        const last = i === steps.length - 1;
        return (
          <li key={`${step.kind}-${i}`} className="relative flex gap-2.5 pb-3 last:pb-0">
            {!last ? <span aria-hidden className="absolute top-6 bottom-0 left-[11px] w-px bg-line" /> : null}
            <span
              className={cn(
                "relative grid size-6 shrink-0 place-items-center rounded-md",
                step.kind === "question" ? "bg-accent-soft text-accent" : "bg-hover text-muted",
              )}
            >
              <Icon className="size-3.5" />
            </span>
            <span className="min-w-0 pt-0.5">
              <span
                className={cn(
                  "block text-[12px] leading-snug text-ink",
                  (step.kind === "command" || step.kind === "file" || step.kind === "script") &&
                    "font-mono text-[11.5px] break-all",
                )}
              >
                {step.label}
              </span>
              {step.detail || step.by ? (
                <span className="mt-0.5 block text-[11px] leading-snug text-subtle">
                  {[step.by, step.detail].filter(Boolean).join(" · ")}
                </span>
              ) : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

"use client";

import { Check, ChevronRight, FileText, GitBranch, Loader2 } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { agentColor, agentName } from "@/lib/run/agents";
import type { Lane } from "@/lib/run/lanes";
import { toolLabel } from "@/lib/run/tools";
import { formatDuration, type Progress, type Timing } from "@/lib/run/use-run";
import { cn } from "@/lib/utils";
import { EmptyTab } from "./empty-tab";

/**
 * One lane per delegation, laid out as a waterfall: each lane's bar spans
 * from when its task started to when it returned, so parallel work lines up.
 */
export function LanesView({
  lanes,
  timings,
  progress,
  now,
}: {
  lanes: Lane[];
  timings: Map<string, Timing>;
  progress: Record<string, Progress>;
  now: number;
}) {
  if (!lanes.length) {
    return (
      <EmptyTab
        icon={<GitBranch />}
        title="No subagents yet"
        body="When the lead hands work to specialists (epidemiologist, HCP scout, access analyst…) each gets a lane here with its live steps."
      />
    );
  }
  const spans = lanes.map((l) => timings.get(l.taskId));
  const t0 = Math.min(...spans.map((s) => s?.start ?? now));
  const t1 = Math.max(...spans.map((s) => s?.end ?? now), t0 + 1000);
  return (
    <ol className="h-full space-y-2 overflow-y-auto p-3">
      {lanes.map((lane) => (
        <LaneRow
          key={lane.taskId}
          lane={lane}
          span={timings.get(lane.taskId)}
          window={[t0, t1]}
          progress={progress}
          now={now}
        />
      ))}
    </ol>
  );
}

function LaneRow({
  lane,
  span,
  window: [t0, t1],
  progress,
  now,
}: {
  lane: Lane;
  span?: Timing;
  window: [number, number];
  progress: Record<string, Progress>;
  now: number;
}) {
  const [open, setOpen] = useState(false);
  const color = agentColor(lane.subagentType);
  const done = lane.steps.filter((s) => s.done).length;
  // The lane's live step: its newest unfinished call that reports progress.
  const live = [...lane.steps].reverse().find((s) => !s.done && progress[s.id]);
  const delegated = progress[lane.taskId];
  const current =
    lane.status === "done" ? undefined : live ? progress[live.id] : delegated?.pct !== 1 ? delegated : undefined;
  const pct =
    lane.status === "done" ? 1 : lane.steps.length ? (done + (current?.pct ?? 0)) / (lane.steps.length + 1) : 0;
  const start = span?.start ?? now;
  const end = span?.end ?? (lane.status === "done" ? start : now);
  const left = ((start - t0) / (t1 - t0)) * 100;
  const width = Math.max(1.5, ((end - start) / (t1 - t0)) * 100);
  const doing = current
    ? [current.step, current.detail].filter(Boolean).join(" · ")
    : [...lane.steps].reverse().find((s) => !s.done)?.label;

  return (
    <li className="overflow-hidden rounded-xl border border-line bg-hover/60">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-3 py-2.5 text-left"
      >
        <span className="h-9 w-1 shrink-0 rounded-full" style={{ background: color }} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="text-[13px] font-semibold text-ink">{agentName(lane.subagentType)}</span>
            <LaneStatus lane={lane} />
            <span className="ml-auto text-[11.5px] tabular-nums text-subtle">
              {span ? formatDuration(Math.round((end - start) / 1000)) : ""}
            </span>
          </span>
          <span className="mt-0.5 block truncate text-[12px] text-muted">
            {lane.status === "working" && doing ? doing : lane.description}
          </span>
        </span>
        <ChevronRight className={cn("size-4 shrink-0 text-subtle transition-transform", open && "rotate-90")} />
      </button>
      {/* Waterfall track */}
      <div className="relative mx-3 mb-2.5 h-1.5 rounded-full bg-hover">
        <motion.span
          className="absolute top-0 h-full rounded-full"
          style={{ left: `${left}%`, background: color, opacity: 0.35 }}
          animate={{ width: `${width}%` }}
        />
        <motion.span
          className="absolute top-0 h-full rounded-full"
          style={{ left: `${left}%`, background: color }}
          animate={{ width: `${width * pct}%` }}
        />
      </div>
      {open ? (
        <div className="border-t border-line px-3 py-2.5">
          {lane.description ? <p className="mb-2 text-[12px] text-muted">{lane.description}</p> : null}
          <ol className="space-y-1">
            {lane.steps.map((s) => (
              <li key={s.id} className="flex items-center gap-2 text-[12px]">
                {s.done ? (
                  <Check className="size-3.5 text-good" />
                ) : (
                  <Loader2 className="size-3.5 animate-spin text-accent-2" />
                )}
                <span className="font-medium text-ink">{toolLabel(s.tool)}</span>
                <span className="truncate font-mono text-[11px] text-subtle">
                  {!s.done && progress[s.id]?.detail ? progress[s.id].detail : s.label}
                </span>
              </li>
            ))}
          </ol>
          {lane.files.length ? (
            <div className="mt-2 flex flex-wrap gap-1">
              {lane.files.map((f) => (
                <span
                  key={f}
                  className="inline-flex items-center gap-1 rounded-md bg-hover px-1.5 py-0.5 font-mono text-[11px] text-muted"
                >
                  <FileText className="size-3" />
                  {f}
                </span>
              ))}
            </div>
          ) : null}
          {lane.result ? (
            <p className="mt-2 line-clamp-6 rounded-lg bg-panel-solid p-2.5 text-[12px] leading-relaxed whitespace-pre-wrap text-muted">
              {lane.result}
            </p>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function LaneStatus({ lane }: { lane: Lane }) {
  if (lane.status === "done")
    return <span className="rounded-full bg-good-soft px-1.5 py-px text-[10.5px] font-medium text-good">done</span>;
  if (lane.status === "working")
    return (
      <span className="rounded-full bg-accent-2-soft px-1.5 py-px text-[10.5px] font-medium text-accent-2">
        working · {lane.steps.length} steps
      </span>
    );
  return <span className="rounded-full bg-hover px-1.5 py-px text-[10.5px] font-medium text-subtle">queued</span>;
}

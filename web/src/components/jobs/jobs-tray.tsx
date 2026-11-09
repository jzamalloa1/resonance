"use client";

import { Check, ChevronDown, CircleAlert, Loader2, MapPinned, Radar } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { isDone, type Job, type JobStatus, jobState, jobTitle, stateName, useJobs } from "@/lib/jobs/jobs";
import { formatDuration } from "@/lib/run/use-run";
import { useShell } from "@/lib/shell";
import { cn } from "@/lib/utils";

const STATUS: Record<
  JobStatus,
  { label: string; tone: "neutral" | "accent" | "cyan" | "good" | "warning" | "danger" }
> = {
  pending: { label: "Queued", tone: "neutral" },
  running: { label: "Running", tone: "cyan" },
  waiting: { label: "Needs you", tone: "warning" },
  success: { label: "Done", tone: "good" },
  error: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  lost: { label: "Lost", tone: "neutral" },
};

/** Seconds since `from` (to `to` once it's done), re-rendered every second while `ticking`. */
function useElapsed(from: string | null, to: string | null, ticking: boolean): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [ticking]);
  if (!from) return null;
  const end = ticking || !to ? now : Date.parse(to);
  return Math.max(0, Math.round((end - Date.parse(from)) / 1000));
}

/**
 * The jobs tray in the command bar: the region scans running in the
 * background, each with a live mini-lane (its current step and progress, its
 * tool calls), its report when done, and a way to put its state on the map.
 * Hidden until the conversation has a job.
 */
export function JobsTray() {
  const { jobs, active, opened, open } = useJobs();
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (opened) setShow(true);
  }, [opened]);
  if (!jobs.length) return null;
  return (
    <Popover
      open={show}
      onOpenChange={(next) => {
        setShow(next);
        if (!next) open(null);
      }}
    >
      <Tooltip content={active ? `${active} background job${active > 1 ? "s" : ""} running` : "Background jobs"}>
        <PopoverTrigger
          aria-label="Background jobs"
          className={cn(
            "flex h-8 items-center gap-1.5 rounded-[10px] border px-2.5 text-[12.5px] font-medium tabular-nums transition-colors",
            active
              ? "border-accent-2/40 bg-accent-2-soft text-ink"
              : "border-line bg-hover text-muted hover:border-line-strong hover:text-ink",
          )}
        >
          <Radar className={cn("size-3.5", active && "animate-[spin_3s_linear_infinite] text-accent-2")} />
          <span className="hidden sm:inline">{active ? `${active} running` : `${jobs.length} done`}</span>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent align="end" className="w-[min(400px,calc(100vw-24px))] p-0">
        <div className="border-b border-line px-3.5 py-2.5">
          <p className="text-[13px] font-semibold">Background jobs</p>
          <p className="text-[11.5px] text-subtle">
            Each runs on its own thread; Resonance is told when it's done and replies in the chat.
          </p>
        </div>
        <ul className="max-h-[min(60vh,560px)] divide-y divide-line overflow-y-auto">
          {[...jobs].reverse().map((job) => (
            <JobRow key={job.id} job={job} highlighted={job.id === opened} onAsk={() => setShow(false)} />
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function JobRow({ job, highlighted, onAsk }: { job: Job; highlighted: boolean; onAsk: () => void }) {
  const shell = useShell();
  const done = isDone(job);
  const elapsed = useElapsed(job.createdAt, job.updatedAt, !done);
  const [expanded, setExpanded] = useState(highlighted);
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (highlighted) row.current?.scrollIntoView({ block: "nearest" });
  }, [highlighted]);
  // A finished step with the job still at work: it's writing its report.
  const working = job.progress.at(-1);
  const writing =
    job.status === "running" && working?.step === "done" && job.steps.every((s) => s.status !== "running");
  const latest = writing ? undefined : working;
  const status = STATUS[job.status];
  const state = jobState(job);
  return (
    <li ref={row} className={cn("px-3.5 py-3", highlighted && "bg-accent-soft/40")}>
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{jobTitle(job)}</span>
        {elapsed !== null ? (
          <span className="text-[11.5px] tabular-nums text-subtle">{formatDuration(elapsed)}</span>
        ) : null}
        <Badge tone={status.tone}>
          {job.status === "running" ? <Loader2 className="animate-spin" /> : null}
          {status.label}
        </Badge>
      </div>
      {job.task ? <p className="mt-0.5 line-clamp-1 text-[11.5px] text-subtle">{job.task}</p> : null}
      {job.status === "lost" ? (
        <p className="mt-1 text-[11.5px] text-muted">
          The agent server restarted before it saved this job; ask again to rerun it.
        </p>
      ) : null}

      {!done ? (
        <div className="mt-2">
          <div className="h-1 overflow-hidden rounded-full bg-hover">
            <div
              className={cn(
                "h-full rounded-full bg-accent-2 transition-[width] duration-500",
                latest?.pct == null && "w-1/3 animate-pulse",
              )}
              style={latest?.pct != null ? { width: `${Math.round(latest.pct * 100)}%` } : undefined}
            />
          </div>
          <p className="mt-1 truncate text-[11.5px] text-muted">
            {latest
              ? `${latest.step}${latest.detail ? ` · ${latest.detail}` : ""}`
              : job.status === "pending"
                ? "Waiting to start…"
                : writing
                  ? "Writing its report…"
                  : "Thinking…"}
          </p>
        </div>
      ) : null}

      {job.steps.length ? (
        <ol className="mt-2 space-y-1">
          {job.steps.map((step) => (
            <li key={step.id} className="flex items-center gap-1.5 text-[11.5px] text-muted">
              {step.status === "running" ? (
                <Loader2 className="size-3 shrink-0 animate-spin text-accent-2" />
              ) : step.status === "error" ? (
                <CircleAlert className="size-3 shrink-0 text-danger" />
              ) : (
                <Check className="size-3 shrink-0 text-good" />
              )}
              <span className="font-mono text-[11px] text-ink">{step.name}</span>
              <span className="truncate">{step.args}</span>
            </li>
          ))}
        </ol>
      ) : null}

      {job.result ? (
        <div className="mt-2">
          <p className={cn("whitespace-pre-wrap text-[12px] leading-relaxed text-muted", !expanded && "line-clamp-3")}>
            {job.result}
          </p>
          <div className="mt-1.5 flex items-center gap-1">
            <button
              type="button"
              onClick={() => setExpanded(!expanded)}
              className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11.5px] text-subtle hover:bg-hover hover:text-ink"
            >
              <ChevronDown className={cn("size-3 transition-transform", expanded && "rotate-180")} />
              {expanded ? "Less" : "The full report"}
            </button>
            {state && job.status === "success" ? (
              <button
                type="button"
                onClick={() => {
                  onAsk();
                  shell.ask(`Put ${stateName(state)} on the map with build_area_features.`);
                }}
                className="ml-auto flex h-6 items-center gap-1 rounded-md px-1.5 text-[11.5px] font-medium text-accent hover:bg-accent-soft"
              >
                <MapPinned className="size-3" />
                Put {stateName(state)} on the map
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </li>
  );
}

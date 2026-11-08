"use client";

import type { ReasoningMessage } from "@ag-ui/core";
import { Brain, Check, ChevronRight, GitBranch, LayoutDashboard, Loader2, Pin, PinOff } from "lucide-react";
import { useEffect, useState } from "react";
import { BrowserPeek, BrowserSession } from "@/components/browser/browser-cards";
import { ChartArtifact } from "@/components/charts/chart-artifact";
import { MaterialCall } from "@/components/compliance/material-call";
import { DriverCall, ExportCall, FocusCall, PlanCall } from "@/components/focus/focus-calls";
import { JobCall } from "@/components/jobs/job-notice";
import { ReportCall, ReportExportCall } from "@/components/reports/report-calls";
import { CopilotChatReasoningMessage, UseAgentUpdate, useAgent } from "@/lib/copilotkit/react";
import { useDashboardStage } from "@/lib/dashboards/stage";
import { agentColor, agentName } from "@/lib/run/agents";
import { type Progress, useToolProgress } from "@/lib/run/live";
import { summarizeResult, summarizeTool, toolLabel, toolResultText } from "@/lib/run/tools";
import { AGENT_ID, useShell } from "@/lib/shell";
import { cn } from "@/lib/utils";
import { ThemeCards } from "./theme-cards";

type Status = "inProgress" | "executing" | "complete" | string;

/**
 * Every tool call in the transcript, as one compact line (the wildcard
 * renderer replaces CopilotKit's default). Mission Control is the detailed
 * view; here a call is a marker of work, expandable when there's a result.
 */
export function ToolCard(props: {
  name?: string;
  toolCallId?: string;
  args?: unknown;
  status?: Status;
  result?: unknown;
}) {
  if (props.name === "task")
    return <DelegationCard toolCallId={props.toolCallId} args={props.args} status={props.status} />;
  if (props.name === "record_themes") return <ThemeCards args={props.args} status={props.status} />;
  if (props.name === "render_chart") return <ChartCall {...props} />;
  if (props.name === "update_dashboard") return <DashboardCall {...props} />;
  if (props.name === "draft_outreach_material") return <MaterialCall {...props} />;
  if (props.name === "propose_focus_areas") return <FocusCall {...props} />;
  if (props.name === "write_report") return <ReportCall {...props} />;
  if (props.name === "start_async_task") return <JobCall args={props.args} result={props.result} />;
  if (props.status === "complete") {
    // Results that are cards; while they run, the usual line with live progress.
    if (props.name === "fit_driver_model") return <DriverCall result={props.result} />;
    if (props.name === "plan_channels") return <PlanCall result={props.result} />;
    if (props.name === "export_target_list") return <ExportCall result={props.result} />;
    if (props.name === "export_report") return <ReportExportCall result={props.result} />;
  }
  return <CallCard {...props} />;
}

function resultJson(result: unknown): Record<string, unknown> | null {
  const text = result == null ? "" : toolResultText(result);
  if (!text.startsWith("{")) return null;
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** A chart the agent drew: the chart itself, with a pin to the dashboard. */
function ChartCall(props: { name?: string; toolCallId?: string; args?: unknown; status?: Status; result?: unknown }) {
  const board = useDashboardStage();
  const chart = props.status === "complete" ? resultJson(props.result)?.chart : undefined;
  if (typeof chart !== "string") return <CallCard {...props} />;
  const pinned = !!board?.dashboard?.tiles.some((t) => t.chart === chart);
  return (
    <div className="my-2 rounded-xl border border-line bg-panel-solid/70 p-3">
      <ChartArtifact
        id={chart}
        actions={
          board ? (
            <button
              type="button"
              disabled={pinned}
              onClick={() => void board.pin(chart)}
              aria-label={pinned ? "On the dashboard" : "Pin to the dashboard"}
              title={pinned ? "On the dashboard" : "Pin to the dashboard"}
              className="grid size-6 place-items-center rounded-md text-subtle hover:bg-hover hover:text-ink disabled:text-accent disabled:hover:bg-transparent"
            >
              {pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
            </button>
          ) : null
        }
      />
    </div>
  );
}

/** The agent building the dashboard: its tiles stream onto the canvas as it writes them. */
function DashboardCall({
  toolCallId,
  args,
  status,
  result,
}: {
  toolCallId?: string;
  args?: unknown;
  status?: Status;
  result?: unknown;
}) {
  const board = useDashboardStage();
  const done = status === "complete";
  const setDraft = board?.setDraft;
  useEffect(() => {
    if (!setDraft || !toolCallId) return;
    setDraft(toolCallId, done ? null : (args ?? null));
  }, [setDraft, toolCallId, args, done]);
  useEffect(
    () => () => {
      if (toolCallId) setDraft?.(toolCallId, null);
    },
    [setDraft, toolCallId],
  );

  const r = done ? resultJson(result) : null;
  const update = (args as { update?: { title?: string; tiles?: unknown[] } } | undefined)?.update;
  const errors = Array.isArray(r?.errors) ? (r.errors as string[]) : [];
  const line = r?.error
    ? String(r.error)
    : done
      ? `${String(r?.title ?? "Dashboard")} · ${(r?.tiles as unknown[] | undefined)?.length ?? 0} tiles${
          r?.added ? `, ${r.added} new` : ""
        }${errors.length ? ` · ${errors.length} couldn’t be added` : ""}`
      : `Adding ${update?.tiles?.length ?? 0} tiles${update?.title ? ` to “${update.title}”` : ""}…`;
  return (
    <button
      type="button"
      onClick={() => board?.setView("dashboard")}
      title={errors.join("\n") || undefined}
      className="my-1.5 flex w-full items-center gap-2.5 rounded-xl border border-accent/25 bg-accent-soft px-3 py-2 text-left transition-colors hover:border-accent/50"
    >
      <span className="bg-aurora grid size-6 shrink-0 place-items-center rounded-md text-white">
        {done ? <LayoutDashboard className="size-3.5" /> : <Loader2 className="size-3.5 animate-spin" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12.5px] font-medium text-ink">Dashboard</span>
        <span className={cn("block truncate text-[12px]", r?.error ? "text-danger" : "text-muted")}>{line}</span>
      </span>
      <span className="shrink-0 text-[12px] text-accent">Open</span>
    </button>
  );
}

function CallCard({
  name = "tool",
  toolCallId,
  args,
  status,
  result,
}: {
  name?: string;
  toolCallId?: string;
  args?: unknown;
  status?: Status;
  result?: unknown;
}) {
  const [open, setOpen] = useState(false);
  const done = status === "complete";
  const progress = useToolProgress(done ? undefined : toolCallId);
  const text = typeof result === "string" ? result : result != null ? JSON.stringify(result, null, 2) : "";
  const label =
    (done && summarizeResult(name, text)) ||
    (!done && progress?.detail) ||
    summarizeTool(name, (args ?? {}) as Record<string, unknown>);
  const canExpand = done && text.trim().length > 0;
  return (
    <div className="my-1">
      <button
        type="button"
        onClick={() => canExpand && setOpen((v) => !v)}
        disabled={!canExpand}
        aria-expanded={canExpand ? open : undefined}
        className="flex w-full items-center gap-2 rounded-lg border border-line bg-hover px-2.5 py-1.5 text-left text-[12px] transition-colors hover:border-line-strong disabled:cursor-default"
      >
        <StatusGlyph done={done} />
        <span className="shrink-0 font-medium text-ink">{toolLabel(name)}</span>
        {label ? <span className="truncate font-mono text-[11.5px] text-subtle">{label}</span> : null}
        {canExpand ? (
          <ChevronRight
            className={cn("ml-auto size-3.5 shrink-0 text-subtle transition-transform", open && "rotate-90")}
          />
        ) : null}
      </button>
      {!done && progress?.pct != null ? (
        <span className="mx-2.5 mt-0.5 block h-0.5 overflow-hidden rounded-full bg-hover">
          <span
            className="bg-aurora block h-full rounded-full transition-[width] duration-300"
            style={{ width: `${Math.round(progress.pct * 100)}%` }}
          />
        </span>
      ) : null}
      {open ? (
        <pre className="mt-1 max-h-56 overflow-auto rounded-lg border border-line bg-panel-solid p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-muted">
          {text}
        </pre>
      ) : null}
    </div>
  );
}

/** A delegation to a subagent: its type and task, and a way into its lane. */
function DelegationCard({ toolCallId, args, status }: { toolCallId?: string; args?: unknown; status?: Status }) {
  const a = (args ?? {}) as { description?: string; subagent_type?: string };
  const done = status === "complete";
  const progress = useToolProgress(done ? undefined : toolCallId);
  return (
    <>
      <DelegationRow a={a} done={done} progress={progress} />
      {done && a.subagent_type === "insights-miner" ? <PublishedThemes /> : null}
      {a.subagent_type === "access-inspector" ? (
        done ? (
          <BrowserSession task={toolCallId} />
        ) : (
          <BrowserPeek task={toolCallId} />
        )
      ) : null}
    </>
  );
}

/** Themes the insights miner published (a subagent's own calls stay out of the chat). */
function PublishedThemes() {
  const { agent } = useAgent({ agentId: AGENT_ID, updates: [UseAgentUpdate.OnStateChanged] });
  const themes = (agent?.state as { themes?: unknown[] } | undefined)?.themes;
  return themes?.length ? <ThemeCards args={{ themes }} status="complete" /> : null;
}

function DelegationRow({
  a,
  done,
  progress,
}: {
  a: { description?: string; subagent_type?: string };
  done: boolean;
  progress?: Progress;
}) {
  const shell = useShell();
  return (
    <button
      type="button"
      onClick={() => shell.setMissionOpen(true)}
      className="my-1.5 flex w-full items-start gap-2.5 rounded-xl border border-accent/25 bg-accent-soft px-3 py-2.5 text-left transition-colors hover:border-accent/50"
    >
      <span
        className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md text-white"
        style={{ background: a.subagent_type ? agentColor(a.subagent_type) : "var(--rs-aurora)" }}
      >
        <GitBranch className="size-3.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-[12.5px] font-medium text-ink">
          {a.subagent_type ? agentName(a.subagent_type) : "Subagent"}
          <span className={cn("text-[11px] font-normal", done ? "text-good" : "text-accent-strong")}>
            {done ? "done" : "working…"}
          </span>
        </span>
        {a.description ? <span className="mt-0.5 line-clamp-2 text-[12px] text-muted">{a.description}</span> : null}
        {!done && progress?.step && progress.step !== "done" ? (
          <span className="mt-1.5 block">
            <span className="block truncate font-mono text-[11px] text-accent-2">
              {[progress.step, progress.detail].filter(Boolean).join(" · ")}
            </span>
            {progress.pct != null ? (
              <span className="mt-1 block h-0.5 overflow-hidden rounded-full bg-hover">
                <span
                  className="bg-aurora block h-full rounded-full transition-[width] duration-300"
                  style={{ width: `${Math.round(progress.pct * 100)}%` }}
                />
              </span>
            ) : null}
          </span>
        ) : null}
      </span>
      <ChevronRight className="mt-1 size-3.5 shrink-0 text-subtle" />
    </button>
  );
}

function StatusGlyph({ done }: { done: boolean }) {
  return done ? (
    <span className="grid size-4 shrink-0 place-items-center rounded-full bg-good-soft text-good">
      <Check className="size-2.5" strokeWidth={3} />
    </span>
  ) : (
    <Loader2 className="size-4 shrink-0 animate-spin text-accent-2" />
  );
}

/** The lead's thinking summary: open while it streams, folded once the answer starts. */
function ReasoningCardView({
  message,
  isRunning,
  isLatest,
}: {
  message: ReasoningMessage;
  isRunning?: boolean;
  isLatest?: boolean;
}) {
  const streaming = Boolean(isRunning && isLatest);
  const [open, setOpen] = useState<boolean | null>(null);
  const expanded = open ?? streaming;
  const text = typeof message.content === "string" ? message.content : "";
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  return (
    <div className="my-1.5">
      <button
        type="button"
        onClick={() => setOpen(!expanded)}
        aria-expanded={expanded}
        className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-[12px] text-muted transition-colors hover:bg-hover"
      >
        <span className="grid size-5 place-items-center rounded-md bg-accent-soft text-accent-strong">
          <Brain className="size-3" />
        </span>
        {streaming ? (
          <span className="shimmer font-medium">Thinking…</span>
        ) : (
          <span className="font-medium text-ink">Reasoning</span>
        )}
        {!streaming && words ? <span className="text-subtle">· {words} words</span> : null}
        <ChevronRight className={cn("size-3 text-subtle transition-transform", expanded && "rotate-90")} />
      </button>
      {expanded && text ? (
        <div className="mt-1 ml-[13px] max-h-72 overflow-auto border-l-2 border-accent/30 pl-3 text-[12px] leading-relaxed whitespace-pre-wrap text-muted italic">
          {text}
        </div>
      ) : null}
    </div>
  );
}

/** Typed as CopilotKit's slot, sub-parts included, to fit `messageView.reasoningMessage`. */
export const ReasoningCard = Object.assign(ReasoningCardView, {
  Header: CopilotChatReasoningMessage.Header,
  Content: CopilotChatReasoningMessage.Content,
  Toggle: CopilotChatReasoningMessage.Toggle,
});

"use client";

import { Download, FileText, Loader2, Presentation, ScrollText } from "lucide-react";
import { useEffect } from "react";
import { resultOf } from "@/components/focus/focus-calls";
import { useDashboardStage } from "@/lib/dashboards/stage";
import { writingNow } from "@/lib/reports/draft";
import { useReportStage } from "@/lib/reports/stage";
import { cn } from "@/lib/utils";

/**
 * The report in the chat. write_report: a line that follows the writing
 * (which section is streaming) and opens the report on stage; its arguments
 * feed the stage's live preview. export_report: the files, ready to download.
 */

type Status = "inProgress" | "executing" | "complete" | string;

export function ReportCall({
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
  const stage = useReportStage();
  const done = status === "complete";
  const setDraft = stage?.setDraft;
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

  const r = done ? resultOf(result) : null;
  const errors = Array.isArray(r?.errors) ? (r.errors as string[]) : [];
  const dropped = Array.isArray(r?.dropped_citations) ? (r.dropped_citations as string[]) : [];
  const sections = Array.isArray(r?.sections) ? r.sections.length : 0;
  const now = writingNow(args);
  const line = r?.error
    ? String(r.error)
    : done
      ? `${String(r?.title ?? "Report")} · ${sections} ${sections === 1 ? "section" : "sections"} · version ${String(
          r?.version ?? "",
        )}${errors.length ? ` · ${errors.length} ${errors.length === 1 ? "note" : "notes"}` : ""}`
      : now
        ? `Writing “${now}”…`
        : "Starting the report…";
  return (
    <button
      type="button"
      onClick={() => board?.setView("report")}
      title={
        [...errors, ...(dropped.length ? [`Citations dropped: ${dropped.join(", ")}`] : [])].join("\n") || undefined
      }
      className="my-1.5 flex w-full items-center gap-2.5 rounded-xl border border-accent/25 bg-accent-soft px-3 py-2 text-left transition-colors hover:border-accent/50"
    >
      <span className="bg-aurora grid size-6 shrink-0 place-items-center rounded-md text-white">
        {done ? <ScrollText className="size-3.5" /> : <Loader2 className="size-3.5 animate-spin" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12.5px] font-medium text-ink">Report</span>
        <span className={cn("block truncate text-[12px]", r?.error ? "text-danger" : "text-muted")}>{line}</span>
      </span>
      <span className="shrink-0 text-[12px] text-accent">Open</span>
    </button>
  );
}

function size(bytes: number): string {
  return bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

export function ReportExportCall({ result }: { result?: unknown }) {
  const stage = useReportStage();
  const r = resultOf(result);
  const files = Array.isArray(r?.exports)
    ? (r.exports as { id: string; kind: string; filename: string; size: number; detail?: string }[])
    : [];
  const addExports = stage?.addExports;
  const report = typeof r?.report === "string" ? r.report : null;
  const version = typeof r?.version === "number" ? r.version : null;
  const ids = files.map((f) => f.id).join(",");
  const mine = !!report && stage?.report?.id === report;
  // Files the agent made show up in the report's own export buttons too.
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the files' ids
  useEffect(() => {
    if (!addExports || !ids || !mine) return;
    addExports(files.map((f) => ({ ...f, version, mask: r?.mask === true, createdAt: Date.now() })));
  }, [ids, mine, addExports]);
  if (r?.error) {
    return (
      <p className="my-2 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
        The report wasn’t exported: {String(r.error)}
      </p>
    );
  }
  if (!files.length) return null;
  return (
    <div className="my-2 space-y-1.5 rounded-xl border border-line bg-panel-solid/70 p-2.5">
      <p className="px-0.5 text-[11.5px] text-subtle">
        {String(r?.title ?? "Report")}
        {version ? ` · version ${version}` : ""}
      </p>
      {files.map((f) => {
        const pdf = f.kind === "report_pdf";
        const Icon = pdf ? FileText : Presentation;
        return (
          <div key={f.id} className="flex items-center gap-3 rounded-lg px-1 py-1">
            <span
              className={cn(
                "grid size-9 shrink-0 place-items-center rounded-lg",
                pdf ? "bg-danger-soft text-danger" : "bg-warning-soft text-warning",
              )}
            >
              <Icon className="size-4.5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium text-ink">{f.filename}</span>
              <span className="block truncate text-[11.5px] text-subtle">
                {pdf ? "PDF" : "PowerPoint"} · {f.detail ? `${f.detail} · ` : ""}
                {size(f.size)}
              </span>
            </span>
            <a
              href={`/api/exports/${f.id}`}
              download={f.filename}
              className="bg-aurora inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-[12.5px] font-medium text-white"
            >
              <Download className="size-3.5" /> {pdf ? "PDF" : "PPTX"}
            </a>
          </div>
        );
      })}
    </div>
  );
}

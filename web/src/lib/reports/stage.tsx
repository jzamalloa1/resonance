"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { UseAgentUpdate, useAgent, useAgentContext } from "@/lib/copilotkit/react";
import { useDashboardStage } from "@/lib/dashboards/stage";
import { useRatings } from "@/lib/feedback/client";
import { AGENT_ID, useShell } from "@/lib/shell";
import { type DocEdit, getReport, getThreadReport, saveEdit } from "./client";
import { type ShownReport, shown, withDraft } from "./draft";
import { type Report, type ReportExportRef, readReportRef } from "./types";

/**
 * Explore's report: the conversation's current report as saved (the agent's
 * versions and the user's edits), with the write_report call in flight laid
 * over it while its arguments stream, so the stage shows the report taking
 * shape. The agent's writing brings the report on stage (unless the user
 * picked a view this run). The agent sees the report's outline, the sections
 * the user edited and their ratings as app context.
 */

export interface ReportStage {
  report: Report | null;
  /** What to show: the saved report, or it with the call in flight applied. */
  view: ShownReport | null;
  writing: boolean;
  exports: ReportExportRef[];
  setDraft: (callId: string, args: unknown) => void;
  edit: (fn: DocEdit, note: string, title?: string) => Promise<void>;
  addExports: (list: ReportExportRef[]) => void;
}

const ReportContext = createContext<ReportStage | null>(null);

export function useReportStage(): ReportStage | null {
  return useContext(ReportContext);
}

/** How long a finished call's draft stays up while its saved version is fetched. */
const SETTLE_MS = 4000;

export function ReportStageProvider({ children }: { children: ReactNode }) {
  const { threadId } = useShell();
  const board = useDashboardStage();
  const bring = board?.bring;
  const { agent } = useAgent({ agentId: AGENT_ID, updates: [UseAgentUpdate.OnStateChanged] });
  const pointer = readReportRef(agent?.state);
  const [report, setReport] = useState<Report | null>(null);
  const [exports, setExports] = useState<ReportExportRef[]>([]);
  const current = useRef<Report | null>(null);
  current.current = report;
  const [draft, setDraftState] = useState<{ callId: string; args: unknown; settling?: number } | null>(null);

  const adopt = useCallback((next: Report | null, list?: ReportExportRef[]) => {
    if (!next) return;
    const now = current.current;
    if (now && now.id === next.id && now.version > next.version) return;
    setReport(next);
    if (list) setExports(list);
    setDraftState((d) => (d?.settling ? null : d));
  }, []);

  // The conversation's latest report, once per thread.
  useEffect(() => {
    let live = true;
    getThreadReport(threadId)
      .then((r) => (r && live ? getReport(r.id) : null))
      .then((r) => live && r && adopt(r.report, r.exports))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [threadId, adopt]);

  // The agent saved a version (or started another report): fetch it.
  useEffect(() => {
    if (!pointer) return;
    const now = current.current;
    if (now && now.id === pointer.id && now.version >= pointer.version) return;
    getReport(pointer.id)
      .then((r) => adopt(r.report, r.exports))
      .catch(() => {});
  }, [pointer, adopt]);

  const setDraft = useCallback(
    (callId: string, args: unknown) => {
      setDraftState((d) => {
        if (args === null) return d && d.callId === callId ? { ...d, settling: Date.now() } : d;
        return { callId, args };
      });
      if (args !== null) bring?.("report");
    },
    [bring],
  );

  // A finished call's draft gives way to its saved version, or after a while (the call failed).
  useEffect(() => {
    if (!draft?.settling) return;
    const t = setTimeout(() => setDraftState((d) => (d?.settling ? null : d)), SETTLE_MS);
    return () => clearTimeout(t);
  }, [draft?.settling]);

  const view = useMemo(() => {
    if (draft) return withDraft(report, draft.args, draft.callId);
    return report ? shown(report) : null;
  }, [report, draft]);

  const edit = useCallback(
    async (fn: DocEdit, note: string, title?: string) => {
      const base = current.current;
      if (!base) return;
      setReport({ ...base, doc: fn(base.doc), title: title ?? base.title });
      try {
        adopt(await saveEdit(base, fn, note, title));
      } catch (e) {
        setReport(base);
        toast.error(`Couldn’t save the report: ${(e as Error).message}`);
      }
    },
    [adopt],
  );

  const addExports = useCallback((list: ReportExportRef[]) => {
    setExports((old) => [...list, ...old.filter((e) => !list.some((n) => n.id === e.id))]);
  }, []);

  // What the agent sees: the outline as the user has it, their edits and their ratings.
  const ratings = useRatings(threadId);
  const context = useMemo(() => {
    const value: Record<string, string | number | boolean | Record<string, string | number>[]> = {};
    if (!report) return value;
    value.report_id = report.id;
    value.title = report.title;
    value.version = report.version;
    value.last_edited_by = report.editedBy;
    value.on_stage = board?.view === "report";
    value.sections = report.doc.sections.map((s) => ({
      id: s.id,
      heading: s.heading,
      ...(s.by === "user" ? { edited_by: "user" } : {}),
    }));
    const rated: Record<string, string | number>[] = [];
    for (const r of ratings.values()) {
      const section = r.targetKind === "section" ? report.doc.sections.find((s) => s.id === r.targetId) : null;
      if (!section && !(r.targetKind === "report" && r.targetId === report.id)) continue;
      rated.push({
        on: section ? section.id : "the whole report",
        rating: r.score === 1 ? "good" : "not good",
        ...(r.reason ? { reason: r.reason } : {}),
        ...(r.comment ? { comment: r.comment } : {}),
      });
    }
    if (rated.length) value.ratings = rated;
    return value;
  }, [report, board?.view, ratings]);
  useAgentContext({ description: "resonance.report", value: context });

  const value: ReportStage = {
    report,
    view,
    writing: !!draft && !draft.settling,
    exports,
    setDraft,
    edit,
    addExports,
  };
  return <ReportContext.Provider value={value}>{children}</ReportContext.Provider>;
}

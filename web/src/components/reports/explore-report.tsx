"use client";

import { ExternalLink, Loader2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { LinkIcon } from "@/components/ui/link-pending";
import { useDashboardStage } from "@/lib/dashboards/stage";
import { useReportStage } from "@/lib/reports/stage";
import { useShell } from "@/lib/shell";
import { cn, timeAgo } from "@/lib/utils";
import { ExportButtons } from "./export-buttons";
import { ReportDocument } from "./report-document";

/**
 * The conversation's report over the map: it streams in as the agent writes
 * (following the newest text unless the reader scrolled up), then reads,
 * rates and exports like the full page. Keeps the chat on the right and
 * Mission Control below.
 */
export function ExploreReport({ right, bottom }: { right: number; bottom: number }) {
  const board = useDashboardStage();
  const stage = useReportStage();
  const shell = useShell();
  const scroller = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const view = stage?.view;
  const open = board?.view === "report" && !!view;

  // While the agent writes, keep the newest text in view unless the reader scrolled away.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !stage?.writing || !follow.current) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  });
  useEffect(() => {
    if (stage?.writing) follow.current = true;
  }, [stage?.writing]);

  const report = stage?.report;
  const sections = view?.doc.sections.length ?? 0;
  return (
    <AnimatePresence>
      {open && stage && view ? (
        <motion.section
          aria-label="Report"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ type: "spring", stiffness: 360, damping: 34 }}
          className={cn(
            "glass-strong absolute top-[108px] left-3 z-[14] flex flex-col overflow-hidden rounded-2xl max-md:!right-3 max-md:!bottom-[84px]",
            shell.chatOpen && "max-md:hidden",
          )}
          style={{ right: right + 12, bottom: bottom + 12 }}
        >
          <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-[15px] font-semibold tracking-tight">
                {view.title || "Writing the report…"}
              </h2>
              <p className="flex items-center gap-1.5 truncate text-[11.5px] text-subtle">
                {stage.writing ? (
                  <>
                    <Loader2 className="size-3 animate-spin text-accent" />
                    The agent is writing · {sections} {sections === 1 ? "section" : "sections"} so far
                  </>
                ) : report ? (
                  `Version ${report.version} · ${report.editedBy === "agent" ? "written by the agent" : "edited by you"} ${timeAgo(report.updatedAt)} · rate or edit any section`
                ) : (
                  "Saving…"
                )}
              </p>
            </div>
            {report && !stage.writing ? (
              <>
                <ExportButtons
                  reportId={report.id}
                  version={report.version}
                  exports={stage.exports}
                  onExported={stage.addExports}
                />
                <Link
                  href={`/reports/${report.id}`}
                  className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12px] text-muted hover:bg-hover hover:text-ink"
                >
                  <LinkIcon>
                    <ExternalLink className="size-3.5" />
                  </LinkIcon>{" "}
                  Full page
                </Link>
              </>
            ) : null}
          </header>
          <div
            ref={scroller}
            onScroll={(e) => {
              const el = e.currentTarget;
              follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
            }}
            className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6"
          >
            <ReportDocument
              report={view}
              mask={shell.mask}
              threadId={shell.threadId}
              editable={!!report && !stage.writing}
              onEditSection={(id, patch) =>
                stage.edit(
                  (doc) => ({
                    ...doc,
                    sections: doc.sections.map((s) => (s.id === id ? { ...s, ...patch, by: "user" as const } : s)),
                  }),
                  `Edited “${patch.heading}”`,
                )
              }
              onRemoveSection={(id) =>
                void stage.edit(
                  (doc) => ({ ...doc, sections: doc.sections.filter((s) => s.id !== id) }),
                  "Removed a section",
                )
              }
            />
          </div>
        </motion.section>
      ) : null}
    </AnimatePresence>
  );
}

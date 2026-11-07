"use client";

import { ExternalLink, LayoutDashboard, Map as MapIcon, ScrollText } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useEffect } from "react";
import { LinkIcon } from "@/components/ui/link-pending";
import { Segmented } from "@/components/ui/segmented";
import { useDashboardStage } from "@/lib/dashboards/stage";
import { useReportStage } from "@/lib/reports/stage";
import { useShell } from "@/lib/shell";
import { cn, timeAgo } from "@/lib/utils";
import { DashboardCanvas } from "./canvas";
import { useVersionPreview, VersionBanner, VersionHistory } from "./history";

/** Map, dashboard or report on Explore's stage; shown once the conversation has a dashboard or a report. */
export function StageSwitch({ left, right }: { left: number; right: number }) {
  const board = useDashboardStage();
  const report = useReportStage();
  const hasDashboard = !!board && (!!board.dashboard || !!board.draft.length);
  const hasReport = !!report?.view;
  if (!board || (!hasDashboard && !hasReport)) return null;
  return (
    <div
      className="pointer-events-none absolute top-[64px] z-[16] flex justify-center max-md:!right-3 max-md:!left-3"
      style={{ left: left + 12, right: right + 12 }}
    >
      <Segmented
        aria-label="What's on stage"
        size="xs"
        value={board.view}
        onChange={board.setView}
        className="glass-strong pointer-events-auto shadow-md"
        options={[
          {
            value: "map",
            label: (
              <>
                <MapIcon /> Map
              </>
            ),
          },
          ...(hasDashboard
            ? [
                {
                  value: "dashboard" as const,
                  label: (
                    <>
                      <LayoutDashboard /> Dashboard
                      {board.draft.length ? <span className="size-1.5 animate-pulse rounded-full bg-accent" /> : null}
                    </>
                  ),
                },
              ]
            : []),
          ...(hasReport
            ? [
                {
                  value: "report" as const,
                  label: (
                    <>
                      <ScrollText /> Report
                      {report?.writing ? <span className="size-1.5 animate-pulse rounded-full bg-accent" /> : null}
                    </>
                  ),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}

/**
 * The conversation's dashboard over the map: tiles stream in while the agent
 * builds, and the user arranges them; it keeps the chat on the right and
 * Mission Control below.
 */
export function ExploreDashboard({ right, bottom }: { right: number; bottom: number }) {
  const board = useDashboardStage();
  const shell = useShell();
  const versions = useVersionPreview(board?.dashboard?.id ?? null);
  const drafting = !!board?.draft.length;
  const { show } = versions;
  // The agent is adding tiles: show the dashboard as it is now.
  useEffect(() => {
    if (drafting) show(null);
  }, [drafting, show]);
  const open = board?.view === "dashboard" && (board.dashboard || board.draft.length);
  const dashboard = board?.dashboard ?? {
    id: "",
    threadId: shell.threadId,
    title: "Building the dashboard…",
    description: null,
    tiles: [],
    version: 0,
    editedBy: "agent" as const,
    updatedAt: Date.now(),
  };
  const preview = versions.preview;
  const shown = preview?.dashboard ?? dashboard;
  return (
    <AnimatePresence>
      {open && board ? (
        <motion.section
          aria-label="Dashboard"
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
          <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-[15px] font-semibold tracking-tight">{shown.title}</h2>
              <p className="truncate text-[11.5px] text-subtle">
                {preview
                  ? `Version ${preview.dashboard.version} · ${shown.tiles.length} tiles · read-only`
                  : board.draft.length
                    ? `The agent is adding ${board.draft.length} ${board.draft.length === 1 ? "tile" : "tiles"}…`
                    : `${dashboard.tiles.length} tiles · ${
                        dashboard.editedBy === "agent" ? "built by the agent" : "edited by you"
                      } ${timeAgo(dashboard.updatedAt)} · drag titles to rearrange`}
              </p>
            </div>
            {board.dashboard ? (
              <>
                <VersionHistory
                  id={board.dashboard.id}
                  current={board.dashboard.version}
                  viewing={preview?.dashboard.version ?? null}
                  onView={show}
                />
                <Link
                  href={`/dashboards/${board.dashboard.id}`}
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
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {preview && board.dashboard ? (
              <VersionBanner
                className="mb-3"
                preview={preview}
                current={board.dashboard.version}
                onRestore={() => void board.restore(preview.dashboard.version).then(() => show(null))}
                onClose={() => show(null)}
              />
            ) : null}
            <DashboardCanvas
              dashboard={shown}
              draft={preview ? [] : board.draft}
              editable={!!board.dashboard && !preview}
              onEdit={board.edit}
              onAsk={
                preview
                  ? undefined
                  : (tile) =>
                      shell.ask(
                        `About the “${tile.title}” tile on the dashboard: what is it telling us, and what should we do about it?`,
                      )
              }
            />
          </div>
        </motion.section>
      ) : null}
    </AnimatePresence>
  );
}

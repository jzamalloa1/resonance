"use client";

import {
  ArrowLeft,
  Braces,
  File,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  FolderOpen,
  RefreshCw,
} from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { agentColor, agentName } from "@/lib/run/agents";
import { toolLabel } from "@/lib/run/tools";
import {
  type FileKind,
  type FileRow,
  fileKind,
  formatBytes,
  groupFiles,
  mergeWorkspace,
  type Workspace,
} from "@/lib/run/workspace";
import { cn, timeAgo } from "@/lib/utils";
import { EmptyTab } from "./empty-tab";
import { FilePreview } from "./file-preview";

const ICONS: Record<FileKind, typeof File> = {
  table: FileSpreadsheet,
  json: Braces,
  text: FileCode,
  image: FileImage,
  pdf: FileText,
  video: FileVideo,
  binary: File,
};

/** Seconds a file counts as new after it lands. */
const FRESH = 90;

/**
 * The conversation's sandbox: every file under /workspace, who made it (the
 * agent and the tool call), and a preview. The list is the agent's index,
 * live; "Refresh" also lists the sandbox itself.
 */
export function WorkspaceView({ workspace, threadId }: { workspace: Workspace; threadId: string }) {
  const [listed, setListed] = useState<Workspace | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const merged = listed ? mergeWorkspace(listed, workspace) : workspace;
  const groups = groupFiles(merged);
  const count = Object.keys(merged.files).length;
  const now = Date.now();

  async function refresh() {
    setRefreshing(true);
    setNote(null);
    try {
      const res = await fetch(`/api/workspace/${encodeURIComponent(threadId)}?refresh=1`);
      const body = (await res.json()) as Workspace & { status?: string };
      if (res.ok) setListed({ sandbox: body.sandbox, files: body.files });
      if (body.status === "stopped") setNote("The sandbox is asleep; open a file to wake it.");
      else if (body.status === "unavailable") setNote("The workspace bridge isn't running (make bridge).");
    } finally {
      setRefreshing(false);
    }
  }

  if (!count) {
    return (
      <EmptyTab
        icon={<FolderOpen />}
        title="The sandbox is empty"
        body="Files land here as the agents work: public data they pull, your uploads, scripts and results. Each shows who made it."
      />
    );
  }

  const current = selected ? merged.files[selected] : undefined;
  return (
    <div className="grid h-full min-h-0 md:grid-cols-[minmax(260px,340px)_1fr]">
      <div className={cn("flex min-h-0 flex-col border-line md:border-r", selected && "hidden md:flex")}>
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3 text-[11.5px] text-subtle">
          <span className="shrink-0 whitespace-nowrap tabular-nums">
            {count} file{count === 1 ? "" : "s"}
          </span>
          {merged.sandbox ? (
            <Tooltip content={`Sandbox ${merged.sandbox}`}>
              <span className="min-w-0 truncate font-mono">{merged.sandbox}</span>
            </Tooltip>
          ) : null}
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto"
            aria-label="Refresh from the sandbox"
            onClick={refresh}
            disabled={refreshing}
          >
            <RefreshCw className={cn(refreshing && "animate-spin")} />
          </Button>
        </div>
        {note ? <p className="border-b border-line px-3 py-1.5 text-[11.5px] text-warning">{note}</p> : null}
        <div className="min-h-0 flex-1 overflow-y-auto py-1">
          {groups.map((g) => (
            <section key={g.folder || "/"}>
              <h3 className="sticky top-0 z-[1] bg-panel-solid/90 px-3 pt-2 pb-1 font-mono text-[10.5px] tracking-wide text-subtle backdrop-blur">
                {g.folder ? `${g.folder}/` : "/"}
              </h3>
              <ul>
                {g.files.map((f) => (
                  <FileItem
                    key={f.path}
                    row={f}
                    fresh={now / 1000 - f.entry.mtime < FRESH}
                    active={f.path === selected}
                    onSelect={() => setSelected(f.path)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
      <div className={cn("min-h-0", !selected && "hidden md:block")}>
        {selected && current ? (
          <div className="flex h-full flex-col">
            <Button variant="ghost" size="xs" className="m-1 self-start md:hidden" onClick={() => setSelected(null)}>
              <ArrowLeft />
              Files
            </Button>
            <div className="min-h-0 flex-1">
              <FilePreview threadId={threadId} path={selected} version={current.mtime} />
            </div>
          </div>
        ) : (
          <div className="grid h-full place-items-center p-6 text-center text-[12.5px] text-subtle">
            Pick a file to preview it.
          </div>
        )}
      </div>
    </div>
  );
}

function FileItem({
  row,
  fresh,
  active,
  onSelect,
}: {
  row: FileRow;
  fresh: boolean;
  active: boolean;
  onSelect: () => void;
}) {
  const Icon = ICONS[fileKind(row.path)];
  const by = row.entry.by;
  const agent = by?.agent;
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={active ? "true" : undefined}
        className={cn(
          "flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-hover",
          active && "bg-accent-soft hover:bg-accent-soft",
        )}
      >
        <Icon className="size-4 shrink-0 text-subtle" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[12.5px] text-ink">{row.name}</span>
            {fresh ? (
              <span className="rounded-full bg-accent-2-soft px-1.5 text-[10px] font-medium text-accent-2">new</span>
            ) : null}
          </span>
          <span className="flex items-center gap-1.5 text-[11px] whitespace-nowrap text-subtle">
            <span className="shrink-0 tabular-nums">{formatBytes(row.entry.size)}</span>
            <span aria-hidden>·</span>
            <span className="shrink-0">{timeAgo(row.entry.mtime * 1000)}</span>
            {agent ? (
              <>
                <span aria-hidden>·</span>
                <span className="inline-flex min-w-0 items-center gap-1 truncate">
                  <span className="size-1.5 shrink-0 rounded-full" style={{ background: agentColor(agent) }} />
                  {agent === "resonance" ? "Lead" : agentName(agent)}
                  {by?.tool ? <span className="truncate text-subtle/80">· {toolLabel(by.tool)}</span> : null}
                </span>
              </>
            ) : null}
          </span>
        </span>
      </button>
    </li>
  );
}

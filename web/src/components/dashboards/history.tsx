"use client";

import { Eye, History, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getVersion } from "@/lib/dashboards/client";
import type { DashboardVersion, VersionPreview } from "@/lib/dashboards/types";
import { cn, timeAgo } from "@/lib/utils";

/**
 * Every saved version, newest first. Picking an older one opens it to look
 * at (read-only, under a VersionBanner); restoring it is a separate step.
 */
export function VersionHistory({
  id,
  current,
  viewing,
  onView,
}: {
  id: string;
  current: number;
  /** The version open for a look, if any. */
  viewing: number | null;
  /** Open a version; null goes back to the current one. */
  onView: (version: number | null) => void;
}) {
  const [versions, setVersions] = useState<DashboardVersion[] | null>(null);
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (!open) return;
        fetch(`/api/dashboards/${id}/versions`, { credentials: "same-origin" })
          .then((r) => r.json())
          .then((b: { versions?: DashboardVersion[] }) => setVersions(b.versions ?? []))
          .catch(() => setVersions([]));
      }}
    >
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12px] hover:bg-hover hover:text-ink",
            viewing ? "bg-accent-soft text-accent-strong" : "text-muted",
          )}
        >
          <History className="size-3.5" /> {viewing ? `Viewing v${viewing}` : `v${current}`}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 w-72 overflow-y-auto">
        <DropdownMenuLabel>Versions</DropdownMenuLabel>
        {versions === null ? <p className="px-2 py-1.5 text-[12px] text-subtle">Loading…</p> : null}
        {versions?.map((v) => {
          const isCurrent = v.version === current;
          const open = v.version === (viewing ?? current);
          return (
            <DropdownMenuItem
              key={v.version}
              onSelect={() => onView(isCurrent ? null : v.version)}
              className={cn("flex-col items-start gap-0", open && "bg-hover")}
            >
              <span className="flex w-full items-center gap-2 text-[12px]">
                <span className="font-medium text-ink">v{v.version}</span>
                <span className={cn("text-[11px]", v.author === "agent" ? "text-accent-strong" : "text-muted")}>
                  {v.author === "agent" ? "agent" : "you"}
                </span>
                {isCurrent ? <span className="text-[11px] text-subtle">· current</span> : null}
                <span className="ml-auto text-[11px] text-subtle">{timeAgo(v.createdAt)}</span>
              </span>
              <span className="line-clamp-1 text-[11.5px] text-subtle">{v.note ?? `${v.tiles} tiles`}</span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The version open from History, if any; it closes when the dashboard changes. */
export function useVersionPreview(id: string | null) {
  const [preview, setPreview] = useState<VersionPreview | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a different dashboard closes the preview
  useEffect(() => setPreview(null), [id]);
  const show = useCallback(
    (version: number | null) => {
      if (version === null || !id) {
        setPreview(null);
        return;
      }
      getVersion(id, version)
        .then(setPreview)
        .catch((e: Error) => toast.error(`Couldn’t open version ${version}: ${e.message}`));
    },
    [id],
  );
  return { preview, show };
}

/** Above an old version on the canvas: what it is, and restore it or go back. */
export function VersionBanner({
  preview,
  current,
  onRestore,
  onClose,
  className,
}: {
  preview: VersionPreview;
  current: number;
  onRestore: () => void;
  onClose: () => void;
  className?: string;
}) {
  const v = preview.dashboard;
  return (
    <output
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-accent/40 bg-accent-soft px-3 py-2",
        className,
      )}
    >
      <Eye className="size-4 shrink-0 text-accent" />
      <p className="min-w-0 flex-1 text-[12.5px] text-muted">
        <span className="font-medium text-ink">
          Viewing version {v.version} of {current}
        </span>{" "}
        · {v.editedBy === "agent" ? "by the agent" : "by you"} {timeAgo(v.updatedAt)}
        {preview.note ? ` · ${preview.note}` : ""}. Read-only: restoring it saves it as version {current + 1}.
      </p>
      <div className="flex items-center gap-1.5">
        <Button size="xs" variant="primary" onClick={onRestore}>
          <RotateCcw className="size-3.5" /> Restore this version
        </Button>
        <Button size="xs" variant="ghost" onClick={onClose}>
          Back to current
        </Button>
      </div>
    </output>
  );
}

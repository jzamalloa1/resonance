"use client";

import { History } from "lucide-react";
import { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { DashboardVersion } from "@/lib/dashboards/types";
import { cn, timeAgo } from "@/lib/utils";

/** Every saved version, newest first; picking an older one restores it as the newest. */
export function VersionHistory({
  id,
  current,
  onRestore,
}: {
  id: string;
  current: number;
  onRestore: (version: number) => void;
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
          className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12px] text-muted hover:bg-hover hover:text-ink"
        >
          <History className="size-3.5" /> v{current}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 w-72 overflow-y-auto">
        <DropdownMenuLabel>Versions</DropdownMenuLabel>
        {versions === null ? <p className="px-2 py-1.5 text-[12px] text-subtle">Loading…</p> : null}
        {versions?.map((v) => (
          <DropdownMenuItem
            key={v.version}
            disabled={v.version === current}
            onSelect={() => onRestore(v.version)}
            className="flex-col items-start gap-0"
          >
            <span className="flex w-full items-center gap-2 text-[12px]">
              <span className="font-medium text-ink">v{v.version}</span>
              <span className={cn("text-[11px]", v.author === "agent" ? "text-accent-strong" : "text-muted")}>
                {v.author === "agent" ? "agent" : "you"}
              </span>
              <span className="ml-auto text-[11px] text-subtle">{timeAgo(v.createdAt)}</span>
            </span>
            <span className="line-clamp-1 text-[11.5px] text-subtle">
              {v.version === current ? "Current · " : "Restore · "}
              {v.note ?? `${v.tiles} tiles`}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

"use client";

import { ArrowLeft, MessageSquareText, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { PageFrame } from "@/components/page/page-frame";
import { type Edit, restoreVersion, saveEdit } from "@/lib/dashboards/client";
import type { Dashboard } from "@/lib/dashboards/types";
import { timeAgo } from "@/lib/utils";
import { DashboardCanvas } from "./canvas";
import { VersionHistory } from "./history";

/** One dashboard on its own page: rearrange, rename, restore a version, go back to its conversation. */
export function DashboardPage({ initial }: { initial: Dashboard }) {
  const [dashboard, setDashboard] = useState(initial);
  const router = useRouter();

  const edit = async (fn: Edit, note: string, title?: string) => {
    const base = dashboard;
    setDashboard({ ...base, tiles: fn(base.tiles), title: title ?? base.title });
    try {
      setDashboard(await saveEdit(base, fn, note, title));
    } catch (e) {
      setDashboard(base);
      toast.error(`Couldn’t save: ${(e as Error).message}`);
    }
  };

  const conversation = dashboard.threadId ? `/explore/${dashboard.threadId}` : null;
  return (
    <PageFrame
      wide
      title={dashboard.title}
      description={
        <span className="flex flex-wrap items-center gap-x-2 text-[13px]">
          <Link href="/dashboards" className="inline-flex items-center gap-1 text-accent hover:underline">
            <ArrowLeft className="size-3.5" /> Dashboards
          </Link>
          <span className="text-subtle">
            · {dashboard.tiles.length} tiles · {dashboard.editedBy === "agent" ? "built by the agent" : "edited by you"}{" "}
            {timeAgo(dashboard.updatedAt)}
          </span>
        </span>
      }
      actions={
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              const title = window.prompt("Dashboard title", dashboard.title)?.trim();
              if (title && title !== dashboard.title) void edit((t) => t, `Renamed to “${title}”`, title);
            }}
            className="h-7 rounded-lg px-2 text-[12px] text-muted hover:bg-hover hover:text-ink"
          >
            Rename
          </button>
          <VersionHistory
            id={dashboard.id}
            current={dashboard.version}
            onRestore={(v) =>
              void restoreVersion(dashboard.id, v)
                .then(setDashboard)
                .catch((e: Error) => toast.error(e.message))
            }
          />
          {conversation ? (
            <Link
              href={conversation}
              className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12px] text-muted hover:bg-hover hover:text-ink"
            >
              <MessageSquareText className="size-3.5" /> Conversation
            </Link>
          ) : null}
          <button
            type="button"
            aria-label="Delete the dashboard"
            onClick={async () => {
              if (!window.confirm(`Delete “${dashboard.title}” and its history?`)) return;
              const res = await fetch(`/api/dashboards/${dashboard.id}`, {
                method: "DELETE",
                credentials: "same-origin",
              });
              if (res.ok) router.push("/dashboards");
              else toast.error("Couldn’t delete the dashboard");
            }}
            className="grid size-7 place-items-center rounded-lg text-subtle hover:bg-danger-soft hover:text-danger"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>
      }
    >
      <DashboardCanvas
        dashboard={dashboard}
        editable
        onEdit={(fn, note) => void edit(fn, note)}
        onAsk={
          conversation
            ? (tile) =>
                router.push(
                  `${conversation}?ask=${encodeURIComponent(`About the “${tile.title}” tile on the dashboard: what is it telling us, and what should we do about it?`)}`,
                )
            : undefined
        }
      />
    </PageFrame>
  );
}

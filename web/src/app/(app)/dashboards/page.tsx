import { ChartColumn, Hash, LayoutDashboard, Map as MapIcon, StickyNote } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageFrame } from "@/components/page/page-frame";
import { Skeleton } from "@/components/ui/skeleton";
import { listDashboards } from "@/lib/server/dashboards";
import { requireUser } from "@/lib/server/identity";
import { timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboards" };

const KINDS = [
  { kind: "stat", icon: Hash, label: "stat" },
  { kind: "chart", icon: ChartColumn, label: "chart" },
  { kind: "map", icon: MapIcon, label: "map" },
  { kind: "text", icon: StickyNote, label: "note" },
] as const;

export default function DashboardsPage() {
  return (
    <PageFrame
      wide
      title="Dashboards"
      description="Ask for a dashboard and watch it build itself, tile by tile; then make it yours. Every change, the agent's or yours, is kept as a version."
    >
      <Suspense fallback={<Skeleton className="h-40 w-full rounded-panel" />}>
        <List />
      </Suspense>
    </PageFrame>
  );
}

async function List() {
  const user = await requireUser();
  const dashboards = listDashboards(user.id);
  if (!dashboards.length) {
    return (
      <div className="glass rounded-panel px-6 py-10 text-center">
        <LayoutDashboard className="mx-auto mb-3 size-8 text-accent" />
        <p className="text-[14px] font-medium text-ink">No dashboards yet</p>
        <p className="mx-auto mt-1.5 max-w-md text-[13px] leading-relaxed text-muted">
          In a conversation, ask “Build a brand performance dashboard”: the tiles stream onto a canvas you can
          rearrange, and charts you like can be pinned to it from the chat.
        </p>
        <Link
          href={`/explore?ask=${encodeURIComponent("Build a brand performance dashboard for Velarin in Texas.")}`}
          className="bg-aurora mt-5 inline-flex rounded-lg px-4 py-2 text-[13px] font-medium text-white"
        >
          Build one now
        </Link>
      </div>
    );
  }
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {dashboards.map((d) => (
        <li key={d.id}>
          <Link
            href={`/dashboards/${d.id}`}
            className="glass group flex h-full flex-col gap-2 rounded-panel p-4 transition-colors hover:border-accent/40"
          >
            <span className="flex items-start gap-2">
              <LayoutDashboard className="mt-0.5 size-4 shrink-0 text-accent" />
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-semibold tracking-tight text-ink">{d.title}</span>
                {d.threadTitle ? (
                  <span className="block truncate text-[12px] text-subtle">From “{d.threadTitle}”</span>
                ) : null}
              </span>
            </span>
            {d.description ? (
              <p className="line-clamp-2 text-[12.5px] leading-relaxed text-muted">{d.description}</p>
            ) : null}
            <span className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11.5px] text-subtle">
              {KINDS.filter((k) => d.kinds[k.kind]).map(({ kind, icon: Icon, label }) => (
                <span key={kind} className="flex items-center gap-1">
                  <Icon className="size-3" /> {d.kinds[kind]} {label}
                  {d.kinds[kind] === 1 ? "" : "s"}
                </span>
              ))}
              <span className="ml-auto">
                v{d.version} · {d.editedBy === "agent" ? "agent" : "you"} · {timeAgo(d.updatedAt)}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

import { ExternalLink, MessageSquareText, ThumbsDown, ThumbsUp } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { QualityCharts } from "@/components/feedback/quality-charts";
import { PageFrame } from "@/components/page/page-frame";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { feedbackStats, type Split } from "@/lib/feedback/stats";
import { TARGET_KINDS, TARGET_LABELS } from "@/lib/feedback/types";
import { ratingsWithThreads } from "@/lib/server/feedback";
import { requireUser } from "@/lib/server/identity";
import { langsmithOn, traceUrl } from "@/lib/server/langsmith";
import { timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Feedback" };

const WINDOW_DAYS = 90;

export default function FeedbackPage() {
  return (
    <PageFrame
      wide
      title="Feedback"
      description="How well the agent is doing, from your ratings on its replies, areas, prescribers, tiles and drafts. Each rating also lands on the run’s trace in LangSmith."
    >
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-panel" />}>
        <Quality />
      </Suspense>
    </PageFrame>
  );
}

async function Quality() {
  const user = await requireUser();
  const now = Date.now();
  const ratings = ratingsWithThreads(user.id, now - WINDOW_DAYS * 86_400_000);
  const stats = feedbackStats(ratings, now);
  const recent = ratings.slice(0, 40);
  const traces = new Map(
    await Promise.all(
      recent
        .filter((r) => r.runId && r.langsmith === "sent")
        .map(async (r) => [r.id, await traceUrl(r.runId as string)] as const),
    ),
  );

  if (!stats.total) {
    return (
      <div className="glass rounded-panel px-6 py-14 text-center">
        <ThumbsUp className="mx-auto mb-3 size-8 text-accent" />
        <p className="text-[15px] font-semibold text-ink">No ratings yet</p>
        <p className="mx-auto mt-1 max-w-md text-[13px] text-muted">
          Use the thumbs under any reply, on an area or a prescriber in the Area panel, on a dashboard tile or on a
          draft. Your ratings show up here, and on the run’s trace in LangSmith.
        </p>
        <Link href="/explore" className="mt-4 inline-block text-[13px] font-medium text-accent hover:underline">
          Go to Explore
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi title="Ratings" value={stats.total.toLocaleString()} note={`last ${WINDOW_DAYS} days`} />
        <Kpi
          title="Rated good"
          value={`${stats.share ?? 0}%`}
          note={`${stats.up} up · ${stats.total - stats.up} down`}
        />
        <Kpi title="With a comment" value={stats.comments.toLocaleString()} note="read them below" />
        <Kpi
          title="On LangSmith traces"
          value={langsmithOn() ? `${stats.onTrace}` : "off"}
          note={langsmithOn() ? `of ${stats.total} ratings` : "tracing is off: kept here only"}
        />
      </div>

      <QualityCharts weekly={stats.weekly} weeklyShare={stats.weeklyShare} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel title="By what was rated">
          {TARGET_KINDS.filter((k) => stats.byKind[k].up + stats.byKind[k].down).map((k) => (
            <SplitBar key={k} label={TARGET_LABELS[k]} split={stats.byKind[k]} />
          ))}
        </Panel>
        <Panel title="Quick vs Deep (replies and the rest)">
          <SplitBar label="Quick (Sonnet 5.5)" split={stats.byDepth.quick} />
          <SplitBar label="Deep (Opus 5.5)" split={stats.byDepth.deep} />
          <p className="pt-1 text-[11.5px] text-subtle">From the run each rating is about.</p>
        </Panel>
        <Panel title="Reasons given">
          {stats.reasons.length ? (
            <ul className="space-y-1.5">
              {stats.reasons.slice(0, 8).map((r) => (
                <li key={`${r.score}:${r.reason}`} className="flex items-center gap-2 text-[12.5px]">
                  {r.score === 1 ? (
                    <ThumbsUp className="size-3.5 shrink-0 text-good" />
                  ) : (
                    <ThumbsDown className="size-3.5 shrink-0 text-danger" />
                  )}
                  <span className="min-w-0 flex-1 truncate text-ink">{r.reason}</span>
                  <span className="text-muted tabular-nums">{r.count}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12.5px] text-subtle">No reasons picked yet.</p>
          )}
        </Panel>
      </div>

      <section className="glass overflow-x-auto rounded-panel">
        <h2 className="border-b border-line px-4 py-3 text-[14px] font-semibold text-ink">Latest ratings</h2>
        <table className="w-full min-w-[720px] text-[12.5px]">
          <thead>
            <tr className="border-b border-line text-left text-[11.5px] text-subtle">
              <th className="px-4 py-2 font-medium">When</th>
              <th className="px-4 py-2 font-medium">Rated</th>
              <th className="px-4 py-2 font-medium" />
              <th className="px-4 py-2 font-medium">Reason and comment</th>
              <th className="px-4 py-2 font-medium">Conversation</th>
              <th className="px-4 py-2 font-medium">Trace</th>
            </tr>
          </thead>
          <tbody>
            {recent.map((r) => {
              const trace = traces.get(r.id);
              return (
                <tr key={r.id} className="border-b border-line/60 align-top last:border-0">
                  <td className="px-4 py-2.5 whitespace-nowrap text-muted">{timeAgo(r.updatedAt)}</td>
                  <td className="max-w-[240px] px-4 py-2.5">
                    <Badge tone="outline" className="mb-0.5">
                      {TARGET_LABELS[r.targetKind].replace(/s$/, "")}
                    </Badge>
                    <span className="line-clamp-2 block text-ink">{r.targetLabel ?? r.targetId}</span>
                  </td>
                  <td className="px-2 py-2.5">
                    {r.score === 1 ? (
                      <ThumbsUp className="size-4 fill-current text-good" aria-label="Good" />
                    ) : (
                      <ThumbsDown className="size-4 fill-current text-danger" aria-label="Not good" />
                    )}
                  </td>
                  <td className="max-w-[320px] px-4 py-2.5 text-muted">
                    {r.reason ? <span className="font-medium text-ink">{r.reason}</span> : null}
                    {r.comment ? (
                      <span className="mt-0.5 flex gap-1">
                        <MessageSquareText className="mt-0.5 size-3 shrink-0" /> {r.comment}
                      </span>
                    ) : null}
                    {!r.reason && !r.comment ? <span className="text-subtle">—</span> : null}
                  </td>
                  <td className="max-w-[200px] px-4 py-2.5">
                    {r.threadId ? (
                      <Link href={`/explore/${r.threadId}`} className="line-clamp-2 text-accent hover:underline">
                        {r.threadTitle ?? "Open"}
                      </Link>
                    ) : (
                      <span className="text-subtle">—</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {trace ? (
                      <a
                        href={trace}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-accent hover:underline"
                      >
                        LangSmith <ExternalLink className="size-3" />
                      </a>
                    ) : (
                      <span className="text-[11.5px] text-subtle">{TRACE_NOTE[r.langsmith] ?? "—"}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}

const TRACE_NOTE: Record<string, string> = {
  pending: "sending…",
  failed: "not sent",
  no_run: "no run yet",
  off: "tracing off",
  sent: "sent",
};

function Kpi({ title, value, note }: { title: string; value: string; note: string }) {
  return (
    <div className="glass rounded-panel px-4 py-3">
      <p className="text-[12px] text-subtle">{title}</p>
      <p className="text-[24px] leading-8 font-semibold tracking-tight text-ink tabular-nums">{value}</p>
      <p className="text-[11.5px] text-muted">{note}</p>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="glass space-y-2.5 rounded-panel p-4">
      <h2 className="text-[13px] font-medium text-ink">{title}</h2>
      {children}
    </section>
  );
}

/** Up and down as one bar (2px gap between the parts), with the share as text. */
function SplitBar({ label, split }: { label: string; split: Split }) {
  const n = split.up + split.down;
  return (
    <div className="space-y-1">
      <div className="flex items-baseline gap-2 text-[12.5px]">
        <span className="min-w-0 flex-1 truncate text-ink">{label}</span>
        <span className="text-muted tabular-nums">{n ? `${split.share}% good · ${n}` : "no ratings"}</span>
      </div>
      <div className="flex h-2 gap-[2px] overflow-hidden rounded-full bg-hover" aria-hidden>
        {n ? (
          <>
            <span className="rounded-full bg-good" style={{ width: `${(split.up / n) * 100}%` }} />
            <span className="rounded-full bg-danger" style={{ width: `${(split.down / n) * 100}%` }} />
          </>
        ) : null}
      </div>
    </div>
  );
}

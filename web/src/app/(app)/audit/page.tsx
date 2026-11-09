import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageFrame } from "@/components/page/page-frame";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { auditView, AUDIT_VIEWS as VIEWS } from "@/lib/audit/views";
import { listAudit } from "@/lib/server/audit";
import { requireUser } from "@/lib/server/identity";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Audit log" };

type Tone = "neutral" | "accent" | "cyan" | "good" | "warning" | "danger";

const ACTIONS: Record<string, { label: string; tone: Tone }> = {
  "auth.sign_up": { label: "Account created", tone: "good" },
  "auth.sign_in": { label: "Signed in", tone: "neutral" },
  "auth.sign_in_failed": { label: "Sign-in failed", tone: "warning" },
  "auth.sign_out": { label: "Signed out", tone: "neutral" },
  "passkey.add": { label: "Passkey added", tone: "accent" },
  "passkey.delete": { label: "Passkey removed", tone: "warning" },
  "thread.create": { label: "Analysis started", tone: "cyan" },
  "thread.run": { label: "Agent run", tone: "neutral" },
  "thread.denied": { label: "Access denied", tone: "danger" },
  "thread.rename": { label: "Renamed", tone: "neutral" },
  "thread.delete": { label: "Deleted", tone: "warning" },
  "agent.tool": { label: "Tool call", tone: "neutral" },
  "dataset.upload": { label: "File uploaded", tone: "cyan" },
  "dataset.blocked": { label: "Blocked by PHI shield", tone: "danger" },
  "dataset.delete": { label: "File deleted", tone: "warning" },
  "dataset.download": { label: "File downloaded", tone: "neutral" },
  "dataset.mapping": { label: "Mapping approved", tone: "accent" },
  "artifact.publish": { label: "Map layer, chart or draft published", tone: "accent" },
  "dashboard.save": { label: "Dashboard saved", tone: "accent" },
  "dashboard.delete": { label: "Dashboard deleted", tone: "neutral" },
  "workspace.download": { label: "Sandbox file downloaded", tone: "neutral" },
  "memory.save": { label: "Memory saved", tone: "accent" },
  "memory.update": { label: "Memory edited", tone: "neutral" },
  "memory.delete": { label: "Memory forgotten", tone: "warning" },
  "feedback.rate": { label: "Rated", tone: "cyan" },
  "feedback.remove": { label: "Rating removed", tone: "neutral" },
  "compliance.flag": { label: "LabelGuard flag", tone: "warning" },
  "compliance.block": { label: "LabelGuard blocked a draft", tone: "danger" },
  "material.draft": { label: "Draft saved for MLR", tone: "warning" },
  "material.decision": { label: "MLR gate decision", tone: "accent" },
  "browser.session": { label: "Browser session", tone: "cyan" },
  "browser.handoff": { label: "Browser handed to you", tone: "warning" },
};

const PAGE = 100;

export default function AuditPage({ searchParams }: { searchParams: Promise<{ view?: string; before?: string }> }) {
  return (
    <PageFrame
      wide
      title="Audit log"
      description="Every sign-in, agent run and tool call, upload, PHI shield block, LabelGuard flag, MLR decision, memory, rating and download on your account, newest first."
    >
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-panel" />}>
        <Filtered searchParams={searchParams} />
      </Suspense>
    </PageFrame>
  );
}

/** The filter row and the table: they read the URL, so they render behind Suspense. */
async function Filtered({ searchParams }: { searchParams: Promise<{ view?: string; before?: string }> }) {
  const { view, before } = await searchParams;
  const current = auditView(view);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <nav aria-label="Filter" className="-mx-1 flex min-w-0 flex-1 gap-1 overflow-x-auto px-1 pb-1">
          {VIEWS.map((v) => (
            <Link
              key={v.id}
              href={v.id === "all" ? "/audit" : `/audit?view=${v.id}`}
              aria-current={v.id === current.id ? "page" : undefined}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1 text-[12.5px] transition-colors",
                v.id === current.id
                  ? "border-accent/45 bg-accent-soft text-accent-strong"
                  : "border-line text-muted hover:border-line-strong hover:text-ink",
              )}
            >
              {v.label}
            </Link>
          ))}
        </nav>
        <a
          href={`/api/audit/export?view=${current.id}`}
          className="glass inline-flex h-8 shrink-0 items-center gap-2 rounded-[10px] px-3 text-[12.5px] font-medium text-ink hover:bg-hover"
        >
          <Download className="size-4" /> Export CSV
        </a>
      </div>
      <Suspense key={`${current.id}:${before ?? ""}`} fallback={<Skeleton className="h-64 w-full rounded-panel" />}>
        <AuditTable view={current} before={before ? Number(before) : undefined} />
      </Suspense>
    </>
  );
}

function detailText(action: string, detail: Record<string, unknown> | null): string {
  if (!detail) return "";
  if (action === "agent.tool") return String(detail.tool ?? "");
  return Object.entries(detail)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v)}`)
    .join(" · ");
}

async function AuditTable({ view, before }: { view: (typeof VIEWS)[number]; before?: number }) {
  const user = await requireUser();
  const rows = listAudit(user.id, { limit: PAGE, before, prefixes: view.prefixes });
  const older = rows.length === PAGE ? rows.at(-1)?.id : undefined;
  const base = view.id === "all" ? "/audit?" : `/audit?view=${view.id}&`;
  return (
    <>
      <div className="glass overflow-x-auto rounded-panel">
        <table className="w-full min-w-[640px] text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[11.5px] text-subtle">
              <th className="px-4 py-2.5 font-medium">When</th>
              <th className="px-4 py-2.5 font-medium">Event</th>
              <th className="px-4 py-2.5 font-medium">Target</th>
              <th className="px-4 py-2.5 font-medium">Detail</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const a = ACTIONS[r.action] ?? { label: r.action, tone: "neutral" as const };
              return (
                <tr key={r.id} className="border-b border-line/60 last:border-0">
                  <td className="px-4 py-2.5 whitespace-nowrap text-muted tabular-nums">
                    {new Date(r.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "medium" })}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge tone={a.tone}>{a.label}</Badge>
                  </td>
                  <td
                    className="max-w-[220px] truncate px-4 py-2.5 font-mono text-[12px] text-muted"
                    title={r.target ?? ""}
                  >
                    {r.target ?? "—"}
                  </td>
                  <td
                    className={cn(
                      "max-w-[460px] px-4 py-2.5 text-[12px] text-subtle",
                      r.action === "agent.tool" && "font-mono text-muted",
                    )}
                  >
                    <span className="line-clamp-2">{detailText(r.action, r.detail)}</span>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-subtle">
                  Nothing here yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex items-center gap-3 text-[12.5px]">
        {before ? (
          <Link href={base.slice(0, -1)} className="text-accent hover:underline">
            ← Newest
          </Link>
        ) : null}
        {older ? (
          <Link href={`${base}before=${older}`} className="ml-auto text-accent hover:underline">
            Older →
          </Link>
        ) : null}
      </div>
    </>
  );
}

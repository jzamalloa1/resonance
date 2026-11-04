import type { Metadata } from "next";
import { Suspense } from "react";
import { PageFrame } from "@/components/page/page-frame";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { listAudit } from "@/lib/server/audit";
import { requireUser } from "@/lib/server/identity";

export const metadata: Metadata = { title: "Audit log" };

const ACTIONS: Record<string, { label: string; tone: "neutral" | "accent" | "cyan" | "good" | "warning" | "danger" }> =
  {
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
    "dataset.upload": { label: "File uploaded", tone: "cyan" },
    "dataset.blocked": { label: "Blocked by PHI shield", tone: "danger" },
    "dataset.delete": { label: "File deleted", tone: "warning" },
    "dataset.download": { label: "File downloaded", tone: "neutral" },
    "dataset.mapping": { label: "Mapping approved", tone: "accent" },
    "artifact.publish": { label: "Map layer or chart published", tone: "accent" },
    "dashboard.save": { label: "Dashboard saved", tone: "accent" },
    "dashboard.delete": { label: "Dashboard deleted", tone: "neutral" },
    "workspace.download": { label: "Sandbox file downloaded", tone: "neutral" },
  };

export default function AuditPage() {
  return (
    <PageFrame
      wide
      title="Audit log"
      description="Every sign-in, passkey change, agent run, upload, PHI shield block, approved mapping and download on your account, newest first."
    >
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-panel" />}>
        <AuditTable />
      </Suspense>
    </PageFrame>
  );
}

async function AuditTable() {
  const user = await requireUser();
  const rows = listAudit(user.id, { limit: 200 });
  return (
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
                  {new Date(r.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
                </td>
                <td className="px-4 py-2.5">
                  <Badge tone={a.tone}>{a.label}</Badge>
                </td>
                <td className="max-w-[220px] truncate px-4 py-2.5 font-mono text-[12px] text-muted">
                  {r.target ?? "—"}
                </td>
                <td className="px-4 py-2.5 text-[12px] text-subtle">
                  {r.detail
                    ? Object.entries(r.detail)
                        .map(([k, v]) => `${k}: ${String(v)}`)
                        .join(" · ")
                    : ""}
                </td>
              </tr>
            );
          })}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={4} className="px-4 py-10 text-center text-subtle">
                Nothing yet.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

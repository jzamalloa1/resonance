import { ShieldAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MaterialChips, MaterialPaper } from "@/components/compliance/material";
import { PrintButton } from "@/components/compliance/print-button";
import { PageFrame } from "@/components/page/page-frame";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { materialOf, WATERMARK } from "@/lib/compliance/types";
import { artifactJson } from "@/lib/server/artifacts";
import { requireUser } from "@/lib/server/identity";

export const metadata: Metadata = { title: "Draft for MLR review" };

/** One outreach draft, as saved at the MLR gate: watermarked, with what MLR needs to review it. */
export default function MaterialPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="m-8 h-96 rounded-panel" />}>
      <Material params={params} />
    </Suspense>
  );
}

async function Material({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const json = await artifactJson(id, user.id);
  if (!json) notFound();
  const artifact = JSON.parse(json) as {
    kind: string;
    title: string;
    threadId: string | null;
    createdAt: number;
    meta: Record<string, unknown>;
    data: { columns: string[]; data: unknown[][] };
  };
  if (artifact.kind !== "material") notFound();
  const m = materialOf(artifact);
  const meta = artifact.meta;
  const claims = (meta.claims as { term: string; reason: string; field: string }[] | undefined) ?? [];
  return (
    <PageFrame
      title={artifact.title}
      description={
        <>
          Saved {new Date(artifact.createdAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })} at
          the MLR gate. {WATERMARK}.
        </>
      }
      actions={<PrintButton />}
    >
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_280px]">
        <MaterialPaper m={m} className="shadow-sm" />
        <aside className="space-y-3 text-[12.5px] print:hidden">
          <div className="glass space-y-2 rounded-panel p-4">
            <Badge tone="warning">Draft · pending MLR review</Badge>
            <MaterialChips m={m} />
            {meta.audience_note ? <p className="text-muted">{String(meta.audience_note)}</p> : null}
            <p className="text-muted">
              Label checked against: <span className="text-ink">{String(meta.label ?? "no label saved")}</span>
            </p>
            {artifact.threadId ? (
              <Link href={`/explore/${artifact.threadId}`} className="inline-block text-accent hover:underline">
                Open the conversation
              </Link>
            ) : null}
          </div>
          {claims.length ? (
            <div className="glass space-y-1.5 rounded-panel p-4">
              <p className="flex items-center gap-1.5 font-medium text-ink">
                <ShieldAlert className="size-4 text-warning" /> Claims MLR will ask about
              </p>
              <ul className="space-y-1 text-muted">
                {claims.map((c) => (
                  <li key={`${c.field}-${c.term}`}>
                    “{c.term}” in {c.field}: {c.reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {meta.rationale ? (
            <div className="glass rounded-panel p-4">
              <p className="mb-1 font-medium text-ink">Why this message (internal)</p>
              <p className="text-muted">{String(meta.rationale)}</p>
            </div>
          ) : null}
        </aside>
      </div>
    </PageFrame>
  );
}

import { Globe2 } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { DataRoom } from "@/components/data-room/data-room";
import type { DatasetView } from "@/components/data-room/upload";
import { PageFrame, Section } from "@/components/page/page-frame";
import { Skeleton } from "@/components/ui/skeleton";
import { listDatasets, publicSources } from "@/lib/server/datasets";
import { requireUser } from "@/lib/server/identity";

export const metadata: Metadata = { title: "Data room" };

export default function DataPage() {
  return (
    <PageFrame
      wide
      title="Data room"
      description="Where the brand team's drop lands. Raw files go in; patient identifiers never get past the PHI shield; the agents profile, map and analyze what's left, beside the public data they pull."
    >
      <Suspense fallback={<Skeleton className="h-48 w-full rounded-panel" />}>
        <Files />
      </Suspense>
      <Suspense fallback={null}>
        <Sources />
      </Suspense>
    </PageFrame>
  );
}

async function Files() {
  const user = await requireUser();
  return <DataRoom initial={listDatasets(user.id) as unknown as DatasetView[]} />;
}

async function Sources() {
  await requireUser();
  const sources = await publicSources();
  if (!sources.length) return null;
  return (
    <div className="mt-5">
      <Section
        title="Public data"
        description="Fetched by the agents' tools in the agent process (the sandbox has no internet), cached, and cited with their vintage in every answer."
      >
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {sources.map((s) => (
            <li key={s.id} className="rounded-xl border border-line bg-hover/50 p-3">
              <p className="flex items-start gap-2 text-[13px] font-medium text-ink">
                <Globe2 className="mt-0.5 size-4 shrink-0 text-accent-2" />
                <span>
                  {s.name}
                  <span className="block text-[11.5px] font-normal text-subtle">
                    {s.publisher} · {s.vintage} · {s.geography}
                  </span>
                </span>
              </p>
              {s.note ? <p className="mt-1.5 text-[12px] leading-relaxed text-muted">{s.note}</p> : null}
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

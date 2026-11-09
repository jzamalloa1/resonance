import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AboutTabs } from "@/components/docs/about-tabs";
import { ArchitectureView } from "@/components/docs/architecture-view";
import { PageFrame } from "@/components/page/page-frame";
import { Skeleton } from "@/components/ui/skeleton";
import { architectureDocs } from "@/lib/server/docs";

export const metadata: Metadata = { title: "How it works" };

export default function HowItWorksPage() {
  return (
    <PageFrame
      wide
      title="How it works"
      description={
        <>
          The architecture, from the diagrams the code ships with (docs/architecture/, checked by every build): the
          system, the agent and its specialists, the interface, and one question from start to finish. The method the
          agent follows is in{" "}
          <Link href="/skills" className="text-accent hover:underline">
            Skills
          </Link>
          .
        </>
      }
      actions={<AboutTabs current="/how-it-works" />}
    >
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-panel" />}>
        <Docs />
      </Suspense>
    </PageFrame>
  );
}

async function Docs() {
  return <ArchitectureView docs={await architectureDocs()} />;
}

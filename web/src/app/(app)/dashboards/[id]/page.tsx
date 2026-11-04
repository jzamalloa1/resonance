import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DashboardPage } from "@/components/dashboards/dashboard-page";
import { Skeleton } from "@/components/ui/skeleton";
import { getDashboard } from "@/lib/server/dashboards";
import { requireUser } from "@/lib/server/identity";

export const metadata: Metadata = { title: "Dashboard" };

export default function Page(props: PageProps<"/dashboards/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="absolute inset-x-8 top-24 h-64 rounded-panel" />}>
      <Load {...props} />
    </Suspense>
  );
}

async function Load({ params }: PageProps<"/dashboards/[id]">) {
  const user = await requireUser();
  const dashboard = getDashboard((await params).id, user.id);
  if (!dashboard) notFound();
  return <DashboardPage initial={dashboard} />;
}

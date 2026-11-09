import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ReportReader } from "@/components/reports/report-reader";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/server/identity";
import { getReport, reportExports, threadAttachments } from "@/lib/server/reports";

export const metadata: Metadata = { title: "Report" };

/** One report: read it, edit and rate its sections, look back through versions, export it. */
export default function ReportPage({ params }: PageProps<"/reports/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="m-8 h-[70vh] rounded-panel" />}>
      <Reader params={params} />
    </Suspense>
  );
}

async function Reader({ params }: { params: PageProps<"/reports/[id]">["params"] }) {
  const { id } = await params;
  const user = await requireUser();
  const report = getReport(id, user.id);
  if (!report) notFound();
  return (
    <ReportReader
      key={report.id}
      initial={report}
      initialExports={reportExports(user.id, report.id)}
      attachments={threadAttachments(user.id, report.threadId)}
    />
  );
}

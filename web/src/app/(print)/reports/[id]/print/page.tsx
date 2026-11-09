import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { PrintFrame } from "@/components/reports/print-frame";
import { currentUser } from "@/lib/server/identity";
import { verifyPrintToken } from "@/lib/server/print-token";
import { getReport } from "@/lib/server/reports";

export const metadata: Metadata = { title: "Print", robots: { index: false } };

/**
 * A report laid out for paper: what the PDF is printed from and the deck's
 * pictures are taken of. The export browser comes with a five-minute pass
 * (`?token=`); a signed-in user can open it too (`?print=1` prints at once).
 */
export default function PrintPage(props: PageProps<"/reports/[id]/print">) {
  return (
    <Suspense fallback={null}>
      <Print {...props} />
    </Suspense>
  );
}

async function Print({ params, searchParams }: PageProps<"/reports/[id]/print">) {
  // Request time only: the pass is checked against the clock.
  await connection();
  const { id } = await params;
  const query = await searchParams;
  const token = typeof query.token === "string" ? query.token : null;
  const userId = verifyPrintToken(token, id) ?? (await currentUser(await headers()))?.id;
  if (!userId) notFound();
  const report = getReport(id, userId);
  if (!report) notFound();
  return (
    <PrintFrame
      report={report}
      token={token && verifyPrintToken(token, id) ? token : null}
      mask={query.mask === "1"}
      autoPrint={query.print === "1"}
    />
  );
}

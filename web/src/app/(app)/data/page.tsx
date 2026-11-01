import { Database } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/page/coming-soon";

export const metadata: Metadata = { title: "Data room" };

export default function DataPage() {
  return (
    <ComingSoon
      title="Data room"
      description="Where the brand team's weekly drop lands: raw files in, clean, mapped, PHI-free aggregates out."
      icon={Database}
      phase="Phase 2"
      features={[
        "Drag in NBRx, HCP activity, hub enrollments, DTC campaigns, field notes and PDFs",
        "A PHI shield scans every file: patient identifiers blocked, cells under 11 flagged",
        "Schema mapper: approve how each column maps to geography, time, metric and entity",
        "Live sandbox workspace: every file the agents write, with previews and who made it",
      ]}
    />
  );
}

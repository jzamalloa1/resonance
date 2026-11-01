import { FileText } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/page/coming-soon";

export const metadata: Metadata = { title: "Reports" };

export default function ReportsPage() {
  return (
    <ComingSoon
      title="Reports"
      description="The outreach focus plan, written live and exported for the brand team."
      icon={FileText}
      phase="Phase 7"
      features={[
        "Streams into a live preview with maps, scorecards and the channel plan",
        "PDF, PowerPoint and an Excel doctor target list",
        "Every figure cites its dataset and vintage",
        "Rate sections and tell the agent what to fix",
      ]}
    />
  );
}

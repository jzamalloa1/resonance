import { LayoutDashboard } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/page/coming-soon";

export const metadata: Metadata = { title: "Dashboards" };

export default function DashboardsPage() {
  return (
    <ComingSoon
      title="Dashboards"
      description="Ask for a dashboard and watch it build itself, tile by tile, then make it yours."
      icon={LayoutDashboard}
      phase="Phase 4"
      features={[
        "Tiles stream in as the agent builds them: NBRx trend with forecast band, hub funnel, share by specialty",
        "Drag, resize and edit; the agent sees your changes",
        "Charts cross-filter the map: brush a quadrant, see those ZIP areas light up",
        "Versions kept per user",
      ]}
    />
  );
}

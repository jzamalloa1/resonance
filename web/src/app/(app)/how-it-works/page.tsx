import { Workflow } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/page/coming-soon";

export const metadata: Metadata = { title: "How it works" };

export default function HowItWorksPage() {
  return (
    <ComingSoon
      title="How it works"
      description="The architecture, live: how a question becomes a plan, rendered from the same diagrams the code ships with."
      icon={Workflow}
      phase="Phase 8"
      features={[
        "System overview, agent workflow, UI workflow and query lifecycle, as interactive diagrams",
        "The skills the agent can load, and when it used them",
        "Today these live in docs/architecture/ in the repo",
      ]}
    />
  );
}
